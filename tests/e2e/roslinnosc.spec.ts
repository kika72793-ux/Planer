import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import type { Punkt } from '../../src/geometria/odcinki';
import { polozeniePunktu } from '../../src/geometria/wielokat';
import { rzutObiektu, type ObiektProstokatny } from '../../src/projekt/obiekty';
import { czyBlisko } from '../../src/scena3d/grafika/roslinnosc';
import { poziomJakosci } from '../../src/scena3d/jakosc';

/*
 * E9-04 — roślinność i teren: drzewa i krzewy o indywidualnym kształcie (losowość z id obiektu),
 * LOD wg odległości od kamery i poziomu jakości, trawa wokół pieszego, ruch na wietrze tylko
 * w spacerze, obrzeże działki. Wszystko przez hak `__scena.roslinnosc` (tylko odczyt). Poziom
 * wymuszamy hakiem `ustawPoziom` przy wyłączonej adaptacji (jak w wydajnosc.spec.ts), bo adaptacja
 * na SwiftShader zeszłaby w trakcie testu.
 *
 * Wydajność (kryterium planu: „50 drzew bez spadku poniżej progu kl./s”) sprawdza zastępczo
 * test na końcu: ≥ 30 kl./s na urządzeniu mierzy właściciel (ADR-025), a na SwiftShader
 * porównujemy czas klatki z 50 drzewami i bez nich oraz liczbę wywołań rysowania.
 */

type Vec3 = [number, number, number];
interface Korona {
  rodzaj: string;
  macierz: number[];
  losowe: [number, number, number, number] | null;
  lod: 0 | 1 | null;
}
interface Roslinnosc {
  bogate: boolean;
  lod: { blisko: number; daleko: number };
  korony: Record<string, Korona>;
  trawa: { liczba: number; kepki: [number, number][] };
  wiatr: { sila: number; czas: number };
  obrzeze: boolean;
}
interface Haki {
  klatki: { numer: number; czas: number; obiekty: Record<string, unknown> }[];
  srodek: [number, number];
  rysowania: number;
  kamera: { pozycja: Vec3; cel: Vec3 };
  spacer: { pozycja: [number, number]; odchylenie: number } | null;
  roslinnosc: Roslinnosc;
  wydajnosc: { poziom: number; instancje: Record<string, number> };
  ustawPoziom(poziom: number): void;
}
interface ObiektWzorca {
  id: string;
  type: string;
  pos?: [number, number];
  size?: [number, number];
  [klucz: string]: unknown;
}
interface Wzorzec {
  site: { boundary: [number, number][] };
  objects: ObiektWzorca[];
}

const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const KATALOG = new URL('../wzorcowe/', import.meta.url);
const NAZWA = 'wydajnosc-spacer';
const WZORZEC = JSON.parse(
  readFileSync(new URL(`${NAZWA}.planer.json`, KATALOG), 'utf8'),
) as Wzorzec;
const ZIELEN = WZORZEC.objects.filter((o) => o.type === 'tree' || o.type === 'shrub');
/** Obiekty, w których obrysie nie może być trawy (rzut z `rzutObiektu`, jak w rzucie 2D). */
const TYPY_ZABUDOWY = [
  'house',
  'garage',
  'outbuilding',
  'carport',
  'gazebo',
  'terrace',
  'driveway',
  'parking',
  'septic',
  'well',
];

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const panelDiag = (page: Page) => page.getByTestId('diagnostyka-3d');

function ma<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('brak wartości w teście');
  return v;
}

/** Zbiera błędy konsoli i wyjątki strony; warningi (np. „GPU stall” SwiftShader) pomijamy. */
function zbierajBledy(page: Page): string[] {
  const bledy: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  page.on('pageerror', (e) => bledy.push(e.message));
  return bledy;
}

/** Otwiera plik w 3D (adaptacja jakości wyłączona w panelu diagnostycznym) i czeka na obiekty. */
async function otworz3D(
  page: Page,
  tekst: string,
  liczbaObiektow: number,
  /** `?trawa=1`: trawa mimo ograniczenia renderowania programowego (SwiftShader w trybie Auto). */
  trawa = false,
) {
  await page.goto(trawa ? '/?diagnostyka=1&trawa=1' : '/?diagnostyka=1');
  await expect(przycisk(page, '3D')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: `${NAZWA}.planer.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  const szczegoly = panelDiag(page).getByRole('button', { name: 'Szczegóły', exact: true });
  if ((await szczegoly.getAttribute('aria-expanded')) !== 'true') await szczegoly.click();
  await panelDiag(page).getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
  await expect
    .poll(() => hak(page, (h) => Object.keys(h.klatki.at(-1)?.obiekty ?? {}).length), {
      message: 'scena nie narysowała wszystkich obiektów',
    })
    .toBe(liczbaObiektow);
}

/** Czeka, aż scena przestanie rysować klatki (rysowanie na żądanie): numer nie rośnie przez 600 ms. */
async function sceneSpokojna(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 100 && stale < 3; i++) {
    await page.waitForTimeout(200);
    const numer = await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się').toBeGreaterThanOrEqual(3);
}

/** Wymusza poziom jakości i czeka, aż hak go pokaże, a scena się uspokoi. */
async function ustawPoziom(page: Page, numer: number) {
  await page.evaluate((n) => (window as never as { __scena: Haki }).__scena.ustawPoziom(n), numer);
  await expect.poll(() => hak(page, (h) => h.wydajnosc.poziom)).toBe(numer);
  await sceneSpokojna(page);
}

async function wejdzWSpacer(page: Page) {
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as never as { __scena?: { spacer: unknown } }).__scena?.spacer),
  );
}

/** Trzyma klawisz `ms` milisekund. */
async function trzymaj(page: Page, kod: string, ms: number) {
  await page.keyboard.down(kod);
  await page.waitForTimeout(ms);
  await page.keyboard.up(kod);
}

/** Pozycja pieszego (mm) z haka. */
const pieszy = async (page: Page): Promise<Punkt> => ma(await hak(page, (h) => h.spacer)).pozycja;

/** Idzie naprzód (+y), aż pieszy przekroczy `y` (mm). */
async function idzDoY(page: Page, y: number, maksMs = 90_000) {
  const koniec = Date.now() + maksMs;
  while (Date.now() < koniec && (await pieszy(page))[1] < y) await trzymaj(page, 'KeyW', 1500);
  expect((await pieszy(page))[1], 'pieszy nie doszedł').toBeGreaterThanOrEqual(y);
  await sceneSpokojna(page);
}

/** Instancja korony: środek (m, układ sceny) i średnica (m) z macierzy instancji (bez obrotu). */
function wymiaryKorony(k: Korona): { srodek: Vec3; srednica: number } {
  return {
    srodek: [k.macierz[12] as number, k.macierz[13] as number, k.macierz[14] as number],
    srednica: 2 * (k.macierz[0] as number),
  };
}

/** Oczekiwany LOD korony z tego samego wzoru co scena; `null` w paśmie histerezy (zależy od historii). */
function oczekiwanyLod(k: Korona, kamera: Vec3, prog: number): 0 | 1 | null {
  const { srodek, srednica } = wymiaryKorony(k);
  const odleglosc = Math.hypot(...srodek.map((v, i) => v - (kamera[i] as number)));
  if (czyBlisko(srednica, odleglosc, prog, false)) return 1;
  return czyBlisko(srednica, odleglosc, prog, true) ? null : 0;
}

/** Punkty trawy (m, układ sceny) → mm w układzie działki. */
const doMm = (srodek: [number, number], [x, z]: [number, number]): Punkt => [
  srodek[0] + x * 1000,
  srodek[1] - z * 1000,
];

test.describe.configure({ timeout: 240_000 });

test.describe('roślinność i teren (E9-04)', () => {
  test('różne drzewa i krzewy mają różne macierze i losowe z id; to samo id daje to samo po ponownym wczytaniu', async ({
    page,
  }) => {
    const bledy = zbierajBledy(page);
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await sceneSpokojna(page);
    const r = await hak(page, (h) => h.roslinnosc);
    expect(r.bogate).toBe(true);
    expect(Object.keys(r.korony).sort()).toEqual(ZIELEN.map((o) => o.id).sort());
    expect(ZIELEN.length).toBe(19);
    const k = Object.entries(r.korony);
    // Każda korona ma własne ziarna i własną macierz (pozycja + skala).
    for (const klucz of [0, 1, 2, 3] as const) {
      const wartosci = k.map(([, v]) => ma(v.losowe)[klucz]);
      expect(new Set(wartosci).size, `losowe[${klucz}]`).toBe(k.length);
    }
    expect(new Set(k.map(([, v]) => JSON.stringify(v.macierz))).size).toBe(k.length);
    for (const [id, v] of k) {
      const [a, b, faza, odcien] = ma(v.losowe);
      for (const w of [a, b, odcien]) {
        expect(w, id).toBeGreaterThanOrEqual(0);
        expect(w, id).toBeLessThan(1);
      }
      expect(faza, id).toBeLessThan(2 * Math.PI);
      expect([0, 1], id).toContain(v.lod);
    }
    // Drzewa o tym samym rodzaju i rozmiarze też się różnią (kształt zależy od id, nie od rozmiaru).
    const lisciaste = ZIELEN.filter((o) => o.type === 'tree' && o.kind === 'deciduous');
    expect(lisciaste.length).toBeGreaterThan(2);

    // Ponowne wczytanie: te same id → te same losowe (deterministyczne, bez Math.random).
    await page.reload();
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await sceneSpokojna(page);
    const po = await hak(page, (h) => h.roslinnosc.korony);
    for (const [id, v] of k) expect(po[id]?.losowe, id).toEqual(v.losowe);
    expect(bledy).toEqual([]);
  });

  test('LOD: pełna bryła zależy od odległości kamery i poziomu jakości (ten sam wzór co scena)', async ({
    page,
  }) => {
    const bledy = zbierajBledy(page);
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    const sprawdz = async (numer: number, opis: string) => {
      await ustawPoziom(page, numer);
      const prog = poziomJakosci(numer).roslinnosc.lodProg;
      const [r, kamera] = await Promise.all([
        hak(page, (h) => h.roslinnosc),
        hak(page, (h) => h.kamera.pozycja),
      ]);
      let rozstrzygniete = 0;
      for (const [id, k] of Object.entries(r.korony)) {
        const oczekiwany = oczekiwanyLod(k, kamera, prog);
        if (oczekiwany === null) continue;
        rozstrzygniete++;
        expect(k.lod, `${opis}: ${id}`).toBe(oczekiwany);
      }
      expect(rozstrzygniete, opis).toBeGreaterThan(10);
      expect(r.lod.blisko + r.lod.daleko).toBe(19);
      return r.lod;
    };
    // Orbita: im niższy poziom, tym mniej koron w pełnej bryle (próg rośnie z numerem poziomu).
    const l0 = await sprawdz(0, 'orbita, poziom 0');
    const l1 = await sprawdz(1, 'orbita, poziom 1');
    const l2 = await sprawdz(2, 'orbita, poziom 2');
    expect(l0.blisko).toBeGreaterThanOrEqual(l1.blisko);
    expect(l1.blisko).toBeGreaterThanOrEqual(l2.blisko);
    expect(l2.blisko, 'poziom 2 w orbicie ma i pełne, i uproszczone korony').toBeGreaterThan(0);
    expect(l2.daleko).toBeGreaterThan(0);
    expect(l0.blisko).toBeGreaterThan(l2.blisko);

    // Spacer: kamera przy ziemi (mniejsza odległość do bliskich koron) — liczby znów zgodne ze wzorem.
    await wejdzWSpacer(page);
    await sceneSpokojna(page);
    await sprawdz(2, 'spacer, początek, poziom 2');
    await idzDoY(page, 14_000);
    await sprawdz(2, 'spacer, w głębi działki, poziom 2');

    // Poziomy bez bogatych brył: bez LOD i bez losowych (dawna bryła, 132 trójkąty na koronę).
    for (const n of [3, 4]) {
      await ustawPoziom(page, n);
      const r = await hak(page, (h) => h.roslinnosc);
      expect(r.bogate, `poziom ${n}`).toBe(false);
      expect(r.lod, `poziom ${n}`).toEqual({ blisko: 0, daleko: 0 });
      for (const k of Object.values(r.korony)) {
        expect(k.lod).toBeNull();
        expect(k.losowe).toBeNull();
      }
    }
    expect(bledy).toEqual([]);
  });

  test('trawa: w spacerze na Ultra i Wysokiej, nigdy w orbicie ani na niższych poziomach, nigdy w obrysie budynków', async ({
    page,
  }) => {
    const bledy = zbierajBledy(page);
    // Dom przesunięty tak, żeby cały mieścił się w promieniu trawy od startu pieszego (20 m, 1,5 m).
    const wzorzec = structuredClone(WZORZEC);
    const dom = ma(wzorzec.objects.find((o) => o.type === 'house'));
    dom.pos = [12_000, 5000];
    await otworz3D(page, JSON.stringify(wzorzec), wzorzec.objects.length, true);
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba, 'orbita').toBe(0);

    await wejdzWSpacer(page);
    const obrysy = wzorzec.objects
      .filter((o) => TYPY_ZABUDOWY.includes(o.type))
      .map((o) => ({ id: o.id, obrys: rzutObiektu(o as unknown as ObiektProstokatny) }));
    expect(obrysy.length).toBeGreaterThanOrEqual(8);
    const granica = wzorzec.site.boundary as Punkt[];
    let liczbaUltra = 0;
    for (const numer of [0, 1]) {
      await ustawPoziom(page, numer);
      const promien = poziomJakosci(numer).roslinnosc.trawaPromienM;
      const [trawa, srodek, kamera] = await Promise.all([
        hak(page, (h) => h.roslinnosc.trawa),
        hak(page, (h) => h.srodek),
        hak(page, (h) => h.kamera.pozycja),
      ]);
      expect(trawa.liczba, `poziom ${numer}`).toBeGreaterThan(numer === 0 ? 300 : 100);
      expect(trawa.kepki).toHaveLength(trawa.liczba);
      for (const [x, z] of trawa.kepki) {
        // W promieniu poziomu plus zapas: zestaw (promień + 2 m) buduje się wokół pieszego dopiero
        // po przejściu 1,5 m od środka poprzedniego.
        expect(
          Math.hypot(x - (kamera[0] as number), z - (kamera[2] as number)),
        ).toBeLessThanOrEqual(promien + 3.6);
      }
      const wBudynku = trawa.kepki.flatMap((p) => {
        const mm = doMm(srodek, p);
        const trafione = obrysy.filter((o) => polozeniePunktu(mm, o.obrys) !== 'na-zewnatrz');
        return trafione.map((o) => `${o.id} (${mm.map(Math.round).join(', ')})`);
      });
      expect(wBudynku, `poziom ${numer}: kępki w obrysie obiektów`).toEqual([]);
      for (const p of trawa.kepki) {
        expect(polozeniePunktu(doMm(srodek, p), granica)).toBe('wewnatrz');
      }
      if (numer === 0) liczbaUltra = trawa.liczba;
      else expect(trawa.liczba, 'Wysoka: promień 10 m, rzadziej').toBeLessThan(liczbaUltra);
    }

    // Średnia, Niska i Oszczędna: bez trawy (tekstura trawy terenu zostaje).
    for (const numer of [2, 3, 4]) {
      await ustawPoziom(page, numer);
      expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba, `poziom ${numer}`).toBe(0);
    }
    // Powrót na Ultra przywraca trawę, wyjście ze spaceru — usuwa.
    await ustawPoziom(page, 0);
    expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba).toBeGreaterThan(300);
    await przycisk(page, 'Zakończ spacer').click();
    await expect(przycisk(page, 'Spacer')).toBeVisible();
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba).toBe(0);
    expect(bledy).toEqual([]);
  });

  test('trawa na renderowaniu programowym: tryb Auto jej nie rysuje, ręczny wybór poziomu i ?trawa=1 to znoszą, ?trawa=0 wyłącza', async ({
    page,
    isMobile,
  }) => {
    // Auto (SwiftShader w e2e): brak trawy mimo poziomu 0 — spacer kosztowałby o ćwierć więcej.
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await wejdzWSpacer(page);
    await ustawPoziom(page, 0);
    expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba, 'Auto').toBe(0);
    await przycisk(page, 'Zakończ spacer').click();

    // Ręczny wybór „Wysoka” (poziom 1): ograniczenie zniesione, trawa jest.
    const dotknij = (cel: ReturnType<Page['locator']>) => (isMobile ? cel.tap() : cel.click());
    await dotknij(page.getByRole('button', { name: /^Jakość:/ }));
    await dotknij(
      page
        .getByRole('listbox', { name: 'Jakość widoku 3D' })
        .getByRole('option', { name: 'Wysoka' }),
    );
    await expect.poll(() => hak(page, (h) => h.wydajnosc.poziom)).toBe(1);
    await sceneSpokojna(page);
    await wejdzWSpacer(page);
    await sceneSpokojna(page);
    await expect
      .poll(async () => (await hak(page, (h) => h.roslinnosc.trawa)).liczba, {
        message: 'ręczny wybór Wysokiej powinien włączyć trawę',
      })
      .toBeGreaterThan(100);

    // ?trawa=0 wyłącza trawę nawet przy ręcznym wyborze (zapamiętanym w localStorage).
    await page.goto('/?diagnostyka=1&trawa=0');
    await expect(przycisk(page, '3D')).toBeVisible();
    await przycisk(page, '3D').click();
    await page.waitForFunction(
      () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
    );
    await wejdzWSpacer(page);
    await sceneSpokojna(page);
    expect(await hak(page, (h) => h.wydajnosc.poziom), 'zapamiętany wybór ręczny').toBe(1);
    expect((await hak(page, (h) => h.roslinnosc.trawa)).liczba, '?trawa=0').toBe(0);
  });

  test('trawa jest deterministyczna: te same kępki po ponownym wejściu w spacer w tym samym miejscu', async ({
    page,
  }) => {
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length, true);
    await wejdzWSpacer(page);
    await ustawPoziom(page, 1);
    const a = await hak(page, (h) => h.roslinnosc.trawa.kepki);
    expect(a.length).toBeGreaterThan(100);
    await przycisk(page, 'Zakończ spacer').click();
    await expect(przycisk(page, 'Spacer')).toBeVisible();
    await wejdzWSpacer(page);
    await sceneSpokojna(page);
    const b = await hak(page, (h) => h.roslinnosc.trawa.kepki);
    expect(b).toEqual(a);
  });

  test('wiatr: tylko w spacerze na poziomach 0–2; nie zamawia klatek (scena stoi w bezruchu)', async ({
    page,
  }) => {
    const bledy = zbierajBledy(page);
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).sila, 'orbita').toBe(0);

    await wejdzWSpacer(page);
    await trzymaj(page, 'KeyW', 800);
    await sceneSpokojna(page);
    const wSpacerze = await hak(page, (h) => h.roslinnosc.wiatr);
    expect(wSpacerze.sila, 'spacer, poziom startowy').toBe(1);
    // Czas wiatru biegnie z zegarem klatek: kolejny ruch przesuwa czas do przodu.
    await trzymaj(page, 'KeyW', 800);
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).czas).toBeGreaterThan(wSpacerze.czas);
    // Bez wejścia pieszego nie ma klatek, mimo wiatru: numer klatki stoi.
    const numer = await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
    await page.waitForTimeout(1500);
    expect(await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0)).toBe(numer);

    await ustawPoziom(page, 3);
    await trzymaj(page, 'KeyW', 500);
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).sila, 'poziom 3').toBe(0);
    await ustawPoziom(page, 2);
    await trzymaj(page, 'KeyW', 500);
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).sila, 'poziom 2').toBe(1);

    await przycisk(page, 'Zakończ spacer').click();
    await expect(przycisk(page, 'Spacer')).toBeVisible();
    await sceneSpokojna(page);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).sila, 'po spacerze').toBe(0);
    expect(bledy).toEqual([]);
  });

  test('orbita: po ruchu kamery scena się uspokaja (drzewa, trawa i wiatr nie zamawiają klatek)', async ({
    page,
  }) => {
    const bledy = zbierajBledy(page);
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await sceneSpokojna(page);
    const scena = ma(await page.getByTestId('scena-3d').boundingBox());
    // Zoom kółkiem myszy (przesunięcie kamery bez tłumienia obrotu, które bywa długie przy wolnych
    // klatkach): każdy krok to kilka klatek, potem scena stoi.
    await page.mouse.move(scena.x + scena.width / 2, scena.y + scena.height / 2);
    const przed = await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
    const kameraPrzed = await hak(page, (h) => h.kamera.pozycja);
    for (let i = 0; i < 3; i++) {
      await page.mouse.wheel(0, -300);
      await page.waitForTimeout(150);
    }
    await sceneSpokojna(page);
    expect(await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0)).toBeGreaterThan(przed);
    expect(await hak(page, (h) => h.kamera.pozycja)).not.toEqual(kameraPrzed);
    // Kolejne 2 s bez ruchu: żadnej klatki, a wiatr w orbicie wyłączony.
    const spokojny = await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);
    await page.waitForTimeout(2000);
    expect(await hak(page, (h) => h.klatki.at(-1)?.numer ?? 0)).toBe(spokojny);
    expect((await hak(page, (h) => h.roslinnosc.wiatr)).sila).toBe(0);
    // Drzewa zachowują LOD i losowe po ruchu kamery (instancje nie są przebudowywane).
    expect(Object.keys(await hak(page, (h) => h.roslinnosc.korony)).length).toBe(19);
    expect(bledy).toEqual([]);
  });

  test('obrzeże: pas zamiast linii granicy na poziomach 0–3, bez zmiany liczby wywołań rysowania', async ({
    page,
  }) => {
    await otworz3D(page, JSON.stringify(WZORZEC), WZORZEC.objects.length);
    await ustawPoziom(page, 3);
    expect(await hak(page, (h) => h.roslinnosc.obrzeze), 'poziom 3: pas obrzeża').toBe(true);
    const zObrzezem = await hak(page, (h) => h.rysowania);
    await ustawPoziom(page, 4);
    expect(await hak(page, (h) => h.roslinnosc.obrzeze), 'poziom 4: linia granicy').toBe(false);
    await ustawPoziom(page, 0);
    expect(await hak(page, (h) => h.roslinnosc.obrzeze)).toBe(true);
    // Pas to jedno wywołanie rysowania, tak jak dotąd linia granicy (budżet w wydajnosc.spec.ts).
    await ustawPoziom(page, 3);
    expect(await hak(page, (h) => h.rysowania)).toBe(zObrzezem);
  });
});

test.describe('wydajność 50 drzew (E9-04, pomiar zastępczy na SwiftShader)', () => {
  /** Dokładnie 50 drzew liściastych i iglastych na siatce (reszta projektu bez zieleni). */
  function projektZDrzewami(liczba: number): string {
    const p = structuredClone(WZORZEC);
    p.objects = p.objects.filter((o) => o.type !== 'tree' && o.type !== 'shrub');
    for (let i = 0; i < liczba; i++) {
      const rozmiar = 4000 + (i % 3) * 1000;
      p.objects.push({
        id: `drzewo-wyd-${i}`,
        type: 'tree',
        pos: [3000 + (i % 10) * 3600, 8000 + Math.floor(i / 10) * 8000],
        rot: 0,
        size: [rozmiar, rozmiar],
        kind: i % 4 === 3 ? 'conifer' : 'deciduous',
        height: 7000 + (i % 5) * 600,
      });
    }
    return JSON.stringify(p);
  }

  /**
   * Mediana odstępu między klatkami (ms) przy ciągłym przybliżaniu i oddalaniu orbity kółkiem myszy
   * (każdy krok to klatka; tłumienie obrotu OrbitControls wydłużałoby ogon klatek po puszczeniu).
   */
  async function medianaKlatki(page: Page, ms = 5000): Promise<number> {
    const scena = ma(await page.getByTestId('scena-3d').boundingBox());
    await page.mouse.move(scena.x + scena.width / 2, scena.y + scena.height / 2);
    const start = Date.now();
    for (let i = 0; Date.now() - start < ms; i++) {
      await page.mouse.wheel(0, i % 2 === 0 ? -120 : 120);
      await page.waitForTimeout(40);
    }
    await sceneSpokojna(page);
    const czasy = await hak(page, (h) => h.klatki.map((k) => k.czas));
    // Odstępy dłuższe niż 1,5 s to przerwy (wczytanie pliku), nie koszt klatki.
    const odstepy = czasy.slice(1).map((c, i) => c - (czasy[i] as number));
    odstepy.splice(0, odstepy.length, ...odstepy.filter((o) => o < 1500));
    expect(odstepy.length, 'za mało klatek do pomiaru').toBeGreaterThanOrEqual(8);
    return odstepy.sort((a, b) => a - b)[Math.floor(odstepy.length / 2)] as number;
  }

  /**
   * Graniczny przyrost czasu klatki z 50 drzewami względem sceny bez drzew (poziom Ultra, wszystkie
   * korony w pełnej bryle — najcięższy przypadek). Pomiar na SwiftShader (CPU, orbita, zoom kółkiem):
   * +33…+50% w 6 pomiarach (desktop i telefon), +21% z dawnymi bryłami na poziomie 3. Próg 75% to
   * ok. 1,5 × najgorszy pomiar: łapie utratę instancjowania lub pracę O(n²) w klatce, a nie szum
   * procesora (rozrzut powtórzeń ±15 pp).
   */
  const MAKS_PRZYROST = 0.75;

  test(`50 drzew: czas klatki ≤ +${MAKS_PRZYROST * 100}% względem sceny bez drzew, wywołań rysowania nie więcej o więcej niż 4`, async ({
    page,
  }) => {
    test.setTimeout(420_000);
    const bledy = zbierajBledy(page);
    await otworz3D(page, projektZDrzewami(0), WZORZEC.objects.length - ZIELEN.length);
    await ustawPoziom(page, 0);
    const bez: number[] = [];
    const z: number[] = [];
    let rysowaniaBez = 0;
    let rysowaniaZ = 0;
    // Naprzemiennie (bez, z, bez, z, bez, z), mediany powtórzeń: dryf obciążenia procesora kasuje się.
    for (const liczba of [0, 50, 0, 50, 0, 50]) {
      await page.getByTestId('wybor-pliku').setInputFiles({
        name: `${NAZWA}.planer.json`,
        mimeType: 'application/json',
        buffer: Buffer.from(projektZDrzewami(liczba)),
      });
      await expect
        .poll(() => hak(page, (h) => Object.keys(h.roslinnosc.korony).length), {
          message: `po wczytaniu ${liczba} drzew`,
        })
        .toBe(liczba);
      await ustawPoziom(page, 0);
      const czas = await medianaKlatki(page);
      const rysowania = await hak(page, (h) => h.rysowania);
      (liczba === 0 ? bez : z).push(czas);
      if (liczba === 0) rysowaniaBez = rysowania;
      else rysowaniaZ = rysowania;
      if (liczba === 50) {
        const r = await hak(page, (h) => h.roslinnosc);
        expect(r.lod.blisko + r.lod.daleko).toBe(50);
        expect(r.lod.blisko, 'wszystkie 50 koron w pełnej bryle (najcięższy przypadek)').toBe(50);
      }
    }
    const med = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] as number;
    const przyrost = med(z) / med(bez) - 1;
    test.info().annotations.push({
      type: 'pomiar-zastepczy',
      description:
        `bez drzew ${med(bez).toFixed(0)} ms, z 50 drzewami ${med(z).toFixed(0)} ms ` +
        `(+${(przyrost * 100).toFixed(0)}%), powtórzenia ${bez.map((v) => v.toFixed(0))} / ${z.map((v) => v.toFixed(0))}, ` +
        `rysowania ${rysowaniaBez} → ${rysowaniaZ}`,
    });
    // Instancjowanie: 50 drzew to te same wywołania rysowania co 0 (pień, trzy rodzaje koron).
    expect(rysowaniaZ - rysowaniaBez, 'wywołania rysowania z 50 drzewami').toBeLessThanOrEqual(4);
    expect(
      przyrost,
      `czas klatki z 50 drzewami: +${(przyrost * 100).toFixed(0)}%`,
    ).toBeLessThanOrEqual(MAKS_PRZYROST);
    expect(bledy).toEqual([]);
  });
});
