import { readFileSync } from 'node:fs';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { dprPoziomu, poziomJakosci } from '../../src/scena3d/jakosc';
import { klikNaglowka } from './naglowek';

/*
 * E3-05 (ADR-025) — wydajność sceny: instancje zieleni, statyczne cienie, poziomy jakości,
 * pomiar zastępczy i panel diagnostyczny (`?diagnostyka=1`). Wzorzec `wydajnosc-spacer`
 * (30 obiektów). Asercje są deterministyczne (obwiednie, liczby instancji, budżet wywołań
 * rysowania, przebieg cieni). Kryterium ≥ 30 kl./s na telefonie sprawdza właściciel na
 * urządzeniu (ADR-025); pomiar zastępczy (CPU ×4, SwiftShader) tylko raportuje wynik i pilnuje
 * minimum: ≥ 30 próbek oraz (poziom niższy od startowego albo p95 ≤ 33,3 ms).
 */

type Vec3 = [number, number, number];
interface Pudlo {
  min: Vec3;
  max: Vec3;
}
interface Klatka {
  numer: number;
  czas: number;
  obiekty: Record<string, Pudlo>;
}
interface Wydajnosc {
  probki: number;
  klS: number | null;
  p50: number | null;
  p95: number | null;
  poziom: number;
  poziomStartowy: number;
  dpr: number;
  rozmiarCieni: number | null;
  cienieWKlatce: boolean;
  trojkaty: number;
  instancje: Record<string, number>;
}
interface Haki {
  klatki: Klatka[];
  srodek: [number, number];
  rysowania: number;
  wydajnosc: Wydajnosc;
  jakosc: { tryb: 'auto' | 0 | 1 | 2 | 3 | 4; poziom: number };
  spacer: { pozycja: [number, number]; odchylenie: number } | null;
  ustawPoziom(poziom: number): void;
}
interface ZapisKlatki {
  numer: number;
  cienie: boolean;
  rysowania: number;
}

const hak = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

const KATALOG = new URL('../wzorcowe/', import.meta.url);
const NAZWA = 'wydajnosc-spacer';
const TEKST_WZORCA = readFileSync(new URL(`${NAZWA}.planer.json`, KATALOG), 'utf8');
const OCZEKIWANE = JSON.parse(
  readFileSync(new URL(`${NAZWA}.oczekiwane.json`, KATALOG), 'utf8'),
) as {
  instancje: Record<string, number>;
  budzet: { U: number; R: number };
  obwiednie3dMm: Record<string, { min: Vec3; max: Vec3 }>;
  spacer: { start: { pozycjaMm: [number, number] } };
};
const { U, R } = OCZEKIWANE.budzet;
const ID_ZIELENI = Object.keys(OCZEKIWANE.obwiednie3dMm);
const LICZBA_OBIEKTOW = 30;
const BUDZET_BEZ_CIENI = U + R + 4;
const BUDZET_Z_CIENIAMI = 2 * (U + R) + 4;
const MM = 0.001;

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');
const panelDiag = (page: Page) => page.getByTestId('diagnostyka-3d');

/** Panel jest domyślnie zwinięty do jednej linii; „Szczegóły” rozwija pola i przyciski. */
async function rozwinPanel(page: Page) {
  const szczegoly = panelDiag(page).getByRole('button', { name: 'Szczegóły', exact: true });
  if ((await szczegoly.getAttribute('aria-expanded')) !== 'true') await szczegoly.click();
  await expect(szczegoly).toHaveAttribute('aria-expanded', 'true');
}

function ma<T>(v: T | null | undefined): T {
  if (v === null || v === undefined) throw new Error('brak wartości w teście');
  return v;
}

function naScene(o: { min: Vec3; max: Vec3 }, srodek: [number, number]): Pudlo {
  const m = (v: number) => v / 1000;
  return {
    min: [m(o.min[0] - srodek[0]), m(o.min[2]), -m(o.max[1] - srodek[1])],
    max: [m(o.max[0] - srodek[0]), m(o.max[2]), -m(o.min[1] - srodek[1])],
  };
}

async function otworz3D(page: Page, adres = '/') {
  await page.goto(adres);
  // Aplikacja gotowa niezależnie od zapamiętanego widoku (ADR-026: drugie wejście w tej
  // samej karcie wraca do widoku 3D, więc rzut 2D może być ukryty).
  await expect(przycisk(page, '3D')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: `${NAZWA}.planer.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(TEKST_WZORCA),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await expect
    .poll(
      () => hak(page, (h) => Object.keys(h.klatki[h.klatki.length - 1]?.obiekty ?? {}).length),
      {
        message: 'scena nie narysowała wszystkich obiektów wzorca',
      },
    )
    .toBe(LICZBA_OBIEKTOW);
}

/** Czeka, aż scena przestanie rysować klatki (rysowanie na żądanie): numer nie rośnie przez 600 ms. */
async function sceneSpokojna(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 80 && stale < 3; i++) {
    await page.waitForTimeout(200);
    const numer = await hak(page, (h) => h.klatki[h.klatki.length - 1]?.numer ?? 0);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się').toBeGreaterThanOrEqual(3);
}

/**
 * Nagrywa, w każdym `requestAnimationFrame`, numer ostatniej klatki sceny, czy klatka liczyła
 * mapę cieni i wywołania rysowania — po jednym wpisie na klatkę (stan spójny: oba odczyty
 * pochodzą z `useFrame` tej samej klatki).
 */
async function zacznijNagrywac(page: Page) {
  await page.evaluate(`(() => {
    const zapis = [];
    window.__nagranie = zapis;
    const krok = () => {
      const s = window.__scena;
      const k = s && s.klatki[s.klatki.length - 1];
      if (k && (zapis.length === 0 || zapis[zapis.length - 1].numer !== k.numer)) {
        zapis.push({ numer: k.numer, cienie: s.wydajnosc.cienieWKlatce, rysowania: s.rysowania });
      }
      requestAnimationFrame(krok);
    };
    requestAnimationFrame(krok);
  })()`);
}
const nagranie = (page: Page) =>
  page.evaluate(() =>
    (window as never as { __nagranie: ZapisKlatki[] }).__nagranie.slice(),
  ) as Promise<ZapisKlatki[]>;

/**
 * Utrata kontekstu WebGL (`WEBGL_lose_context`) i jego przywrócenie. Przed utratą zapamiętujemy
 * obecny hak (`window.__starySceny`) i zaczynamy nagrywać klatki **nowego** haka
 * (`window.__nagranieNowe`): po przywróceniu scena buduje nowy `Canvas`, a stary hak znika.
 */
async function utracKontekst(page: Page) {
  const jest = await page.evaluate(() => {
    const plotno = document.querySelector('[data-testid="scena-3d"] canvas') as HTMLCanvasElement;
    const gl = plotno.getContext('webgl2') ?? plotno.getContext('webgl');
    const w = window as never as { __utrata?: WEBGL_lose_context | null };
    w.__utrata = gl?.getExtension('WEBGL_lose_context') ?? null;
    return Boolean(w.__utrata);
  });
  expect(jest, 'brak rozszerzenia WEBGL_lose_context').toBe(true);
  await page.evaluate(`(() => {
    const stary = window.__scena;
    window.__starySceny = stary;
    const zapis = [];
    window.__nagranieNowe = zapis;
    const krok = () => {
      const s = window.__scena;
      const k = s && s !== stary ? s.klatki[s.klatki.length - 1] : null;
      if (k && (zapis.length === 0 || zapis[zapis.length - 1].numer !== k.numer)) {
        zapis.push({ numer: k.numer, cienie: s.wydajnosc.cienieWKlatce, rysowania: s.rysowania });
      }
      requestAnimationFrame(krok);
    };
    requestAnimationFrame(krok);
  })()`);
  await page.evaluate(() =>
    (window as never as { __utrata: WEBGL_lose_context }).__utrata.loseContext(),
  );
}
const przywrocKontekst = (page: Page) =>
  page.evaluate(() =>
    (window as never as { __utrata: WEBGL_lose_context }).__utrata.restoreContext(),
  );
/** Czeka na hak nowej sceny (inny obiekt niż przed utratą) z co najmniej jedną klatką. */
const czekajNaNowaScene = (page: Page) =>
  page.waitForFunction(() => {
    const w = window as never as { __scena?: { klatki: unknown[] }; __starySceny?: unknown };
    return Boolean(w.__scena && w.__scena !== w.__starySceny && w.__scena.klatki.length > 0);
  });
const nagranieNowe = (page: Page) =>
  page.evaluate(() =>
    (window as never as { __nagranieNowe: ZapisKlatki[] }).__nagranieNowe.slice(),
  ) as Promise<ZapisKlatki[]>;

async function zaznacz(page: Page, id: string) {
  await page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${id}"]`).click();
  await expect(panelObiektu(page)).toHaveAttribute('data-obiekt-id', id);
}

async function wpisz(page: Page, etykieta: string, tekst: string) {
  const pole = panelObiektu(page).getByLabel(etykieta, { exact: true });
  await pole.click();
  await pole.fill(tekst);
  await pole.press('Enter');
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

/** Jedna pętla trasy: marsz 3 s w głąb pasa, obrót o 180° (2 s przy π/2 rad/s), marsz z powrotem. */
async function trasaDo(page: Page, probek: number, maksMs: number) {
  const koniec = Date.now() + maksMs;
  while (Date.now() < koniec) {
    await trzymaj(page, 'KeyW', 3000);
    await trzymaj(page, 'ArrowLeft', 2000);
    if ((await hak(page, (h) => h.wydajnosc.probki)) >= probek) return;
  }
}

async function zapiszPlik(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}
const liczbaZmian = async (page: Page) =>
  (await page
    .locator('main')
    .getByText(/zmian w historii: \d+/)
    .textContent()) ?? '';

async function dlawienie(page: Page, rate: number): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  return cdp;
}

test.describe.configure({ timeout: 120_000 });

test.describe('wydajność sceny (E3-05)', () => {
  test('instancje: obwiednie wszystkich 30 obiektów, zieleń = ręcznie policzone (1 mm), liczby instancji', async ({
    page,
  }) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await otworz3D(page);
    const srodek = await hak(page, (h) => h.srodek);
    expect(srodek).toEqual([20000, 30000]);
    const klatka = ma(await hak(page, (h) => h.klatki[h.klatki.length - 1]));
    // Jeden prostopadłościan na obiekt (instancje pnia i korony połączone po id).
    expect(Object.keys(klatka.obiekty)).toHaveLength(LICZBA_OBIEKTOW);
    for (const id of ID_ZIELENI) {
      const a = ma(klatka.obiekty[id]);
      const b = naScene(ma(OCZEKIWANE.obwiednie3dMm[id]), srodek);
      for (const k of ['min', 'max'] as const)
        for (let i = 0; i < 3; i++) {
          expect(
            Math.abs(ma(a[k][i]) - ma(b[k][i])),
            `${id} ${k}[${i}]: ${a[k][i]} ≠ ${b[k][i]}`,
          ).toBeLessThanOrEqual(MM);
        }
    }
    // Obiekty rysowane zwykłym modelem mają niepuste, skończone prostopadłościany.
    for (const [id, p] of Object.entries(klatka.obiekty)) {
      for (const v of [...p.min, ...p.max]) expect(Number.isFinite(v), id).toBe(true);
      expect(p.max[1], `${id}: pion`).toBeGreaterThan(p.min[1]);
    }
    expect((await hak(page, (h) => h.wydajnosc)).instancje).toEqual(OCZEKIWANE.instancje);
    expect(bledy).toEqual([]);
  });

  test('budżet wywołań rysowania i przebieg cieni: z cieniami ≤ 2(U+R)+4, w spacerze bez cieni ≤ U+R+4', async ({
    page,
  }) => {
    // Adaptacja jakości wyłączona (panel diagnostyczny): zmiana poziomu legalnie przelicza cienie,
    // a SwiftShader jest na tyle wolny, że adaptacja zeszłaby w trakcie marszu.
    await otworz3D(page, '/?diagnostyka=1');
    await rozwinPanel(page);
    await panelDiag(page).getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
    await sceneSpokojna(page);
    await zacznijNagrywac(page);
    const numerPrzed = ma(await hak(page, (h) => h.klatki.at(-1))).numer;

    // Zmiana projektu (operacja z panelu poza spacerem) → najbliższa klatka liczy mapę cieni.
    await zaznacz(page, 'drzewo-1');
    await wpisz(page, 'Wysokość', '7');
    await expect
      .poll(async () => (await nagranie(page)).some((z) => z.numer > numerPrzed && z.cienie), {
        message: 'po zmianie projektu brak klatki z przebiegiem cieni',
      })
      .toBe(true);
    await sceneSpokojna(page);
    const poZmianie = (await nagranie(page)).filter((z) => z.numer > numerPrzed);
    const zCieniami = poZmianie.filter((z) => z.cienie);
    expect(zCieniami.length).toBeGreaterThan(0);
    for (const z of zCieniami) {
      expect(z.rysowania, `klatka ${z.numer}`).toBeGreaterThan(0);
      expect(z.rysowania, `klatka ${z.numer}`).toBeLessThanOrEqual(BUDZET_Z_CIENIAMI);
    }
    // Klatki bez przebiegu cieni (jeśli były) mieszczą się w mniejszym budżecie.
    for (const z of poZmianie.filter((x) => !x.cienie)) {
      expect(z.rysowania).toBeLessThanOrEqual(BUDZET_BEZ_CIENI);
    }
    const maksZCieniami = Math.max(...zCieniami.map((z) => z.rysowania));

    // Spacer: po 1 s ruchu klatki rysują tylko przebieg główny.
    await wejdzWSpacer(page);
    const numerSpacer = ma(await hak(page, (h) => h.klatki.at(-1))).numer;
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(1000);
    const odKtorej = ma(await hak(page, (h) => h.klatki.at(-1))).numer;
    await page.waitForTimeout(2000);
    await page.keyboard.up('KeyW');
    const wSpacerze = (await nagranie(page)).filter((z) => z.numer > odKtorej);
    expect(numerSpacer).toBeGreaterThan(0);
    expect(wSpacerze.length, 'za mało klatek w spacerze').toBeGreaterThanOrEqual(3);
    for (const z of wSpacerze) {
      expect(z.cienie, `klatka ${z.numer} liczy cienie`).toBe(false);
      expect(z.rysowania, `klatka ${z.numer}`).toBeGreaterThan(0);
      expect(z.rysowania, `klatka ${z.numer}`).toBeLessThanOrEqual(BUDZET_BEZ_CIENI);
      expect(z.rysowania, `klatka ${z.numer}: przebieg cieni dokłada wywołania`).toBeLessThan(
        maksZCieniami,
      );
    }
    expect((await hak(page, (h) => h.wydajnosc)).cienieWKlatce).toBe(false);
  });

  test('przebieg cieni po: zmianie poziomu, zmianie działki (site), utracie i przywróceniu kontekstu; poziom 4 bez cieni', async ({
    page,
  }) => {
    // Poziom wymuszamy hakiem `ustawPoziom` (build e2e) przy wyłączonej adaptacji — tylko tak
    // zmiana poziomu jest deterministyczna (adaptacja zależy od szybkości SwiftShadera).
    await otworz3D(page, '/?diagnostyka=1');
    await rozwinPanel(page);
    await panelDiag(page).getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
    await sceneSpokojna(page);
    await zacznijNagrywac(page);
    const numerKlatki = async () => ma(await hak(page, (h) => h.klatki.at(-1))).numer;
    /** Po zdarzeniu `akcja` pojawia się klatka z przebiegiem cieni (w budżecie wywołań). */
    const poZdarzeniuSaCienie = async (opis: string, akcja: () => Promise<void>) => {
      const przed = await numerKlatki();
      await akcja();
      await expect
        .poll(async () => (await nagranie(page)).some((z) => z.numer > przed && z.cienie), {
          message: `${opis}: brak klatki z przebiegiem cieni`,
        })
        .toBe(true);
      await sceneSpokojna(page);
      for (const z of (await nagranie(page)).filter((x) => x.numer > przed && x.cienie)) {
        expect(z.rysowania, `${opis}: klatka ${z.numer}`).toBeLessThanOrEqual(BUDZET_Z_CIENIAMI);
      }
    };

    // 1. Zmiana poziomu (3: mapa 512 px — nowa mapa o innym rozmiarze).
    await poZdarzeniuSaCienie('zmiana poziomu na 3', async () => {
      await hak(page, (h) => h.ustawPoziom(3));
    });
    const w3 = await hak(page, (h) => h.wydajnosc);
    expect(w3.poziom).toBe(3);
    expect(w3.rozmiarCieni).toBe(512);

    // 2. Zmiana działki (site): inny bok od drogi → inna operacja na `site`, nowe słońce/kamera cienia.
    await poZdarzeniuSaCienie('zmiana działki (bok od drogi)', async () => {
      await page.getByLabel('Bok od drogi').selectOption({ index: 2 });
    });

    // 3. Utrata i przywrócenie kontekstu WebGL. Po utracie renderer już nie rysuje (WebGPURenderer:
    //    `_isDeviceLost` na stałe), choć klatki haka dalej rosną, więc scena musi zbudować nowy `Canvas`
    //    (nowy renderer i hak, numeracja klatek od 1). Sprawdzamy faktyczne rysowania nowego haka.
    await utracKontekst(page);
    await expect(page.getByTestId('scena-3d-komunikat')).toContainText('Utracono kontekst');
    await przywrocKontekst(page);
    await expect(page.getByTestId('scena-3d-komunikat')).toHaveCount(0);
    await czekajNaNowaScene(page);
    // Stary `Canvas` jest usunięty z DOM (nie zostaje drugie płótno ze zepsutym rendererem).
    await expect(page.locator('[data-testid="scena-3d"] canvas')).toHaveCount(1);
    await expect
      .poll(async () => (await nagranieNowe(page)).some((z) => z.cienie && z.rysowania > 0), {
        message: 'po przywróceniu kontekstu scena nie narysowała klatki z przebiegiem cieni',
      })
      .toBe(true);
    await sceneSpokojna(page);
    const poOdtworzeniu = await nagranieNowe(page);
    for (const z of poOdtworzeniu) {
      expect(z.rysowania, `klatka ${z.numer}: scena nie rysuje po przywróceniu`).toBeGreaterThan(0);
      if (z.cienie) expect(z.rysowania, `klatka ${z.numer}`).toBeLessThanOrEqual(BUDZET_Z_CIENIAMI);
    }
    // Poziom jakości przeżywa odtworzenie sceny (stan jest w `Scena3D`, nie w `Canvas`).
    expect((await hak(page, (h) => h.wydajnosc)).poziom).toBe(3);
    // Dalsze nagrywanie w teście dotyczy już nowego haka (numeracja od 1).
    await zacznijNagrywac(page);

    // 4. Poziom 4: bez cieni — także po zmianie projektu; powrót na 3 przywraca cienie.
    await hak(page, (h) => h.ustawPoziom(4));
    await sceneSpokojna(page);
    const przed4 = await numerKlatki();
    await zaznacz(page, 'drzewo-1');
    await wpisz(page, 'Wysokość', '8');
    await expect.poll(numerKlatki).toBeGreaterThan(przed4);
    await sceneSpokojna(page);
    const w4 = await hak(page, (h) => h.wydajnosc);
    expect(w4.poziom).toBe(4);
    expect(w4.rozmiarCieni).toBeNull();
    expect(w4.cienieWKlatce).toBe(false);
    expect((await nagranie(page)).filter((z) => z.numer > przed4 && z.cienie)).toEqual([]);
    await expect(panelDiag(page).getByTestId('diag-cienie')).toHaveText('nie');
    await poZdarzeniuSaCienie('powrót na poziom 3', async () => {
      await hak(page, (h) => h.ustawPoziom(3));
    });
  });

  test('utrata kontekstu przy ręcznym Ultra: po odtworzeniu poziom niżej (sesja), wybór w pamięci zostaje', async ({
    page,
  }) => {
    await otworz3D(page);
    await page.getByRole('button', { name: /^Jakość:/ }).click();
    await page
      .getByRole('listbox', { name: 'Jakość widoku 3D' })
      .getByRole('option', { name: 'Ultra' })
      .click();
    await expect.poll(async () => (await hak(page, (h) => h.wydajnosc)).poziom).toBe(0);
    await sceneSpokojna(page);
    const klucz = 'planer-dzialki-jakosc-3d';
    expect(await page.evaluate((k) => localStorage.getItem(k), klucz)).toBe('0');

    await utracKontekst(page);
    await expect(page.getByTestId('scena-3d-komunikat')).toContainText('Utracono kontekst');
    await przywrocKontekst(page);
    await expect(page.getByTestId('scena-3d-komunikat')).toHaveCount(0);
    await czekajNaNowaScene(page);
    await expect(page.locator('[data-testid="scena-3d"] canvas')).toHaveCount(1);

    // Jednozdaniowa informacja, poziom 1 (Wysoka) i zapamiętane Ultra bez zmian.
    await expect(page.getByTestId('scena-3d-status')).toContainText('Ultra');
    await expect(page.getByTestId('scena-3d-status')).toContainText('Wysoka');
    await expect(page.getByRole('button', { name: /^Jakość:/ })).toHaveText('Jakość: Wysoka');
    await expect.poll(() => hak(page, (h) => h.jakosc)).toEqual({ tryb: 1, poziom: 1 });
    expect(await page.evaluate((k) => localStorage.getItem(k), klucz)).toBe('0');
    await expect
      .poll(async () => (await nagranieNowe(page)).some((z) => z.rysowania > 0), {
        message: 'po odtworzeniu scena nie rysuje',
      })
      .toBe(true);
  });

  test('poziom startowy i DPR: telefon 1 (DPR ≤ 1,5), komputer 0; rozmiar mapy cieni z tabeli', async ({
    page,
    isMobile,
  }) => {
    await otworz3D(page);
    const w = await hak(page, (h) => h.wydajnosc);
    const dprUrzadzenia = await page.evaluate(() => window.devicePixelRatio);
    expect(w.poziomStartowy).toBe(isMobile ? 1 : 0);
    expect(w.poziom).toBe(w.poziomStartowy);
    expect(w.rozmiarCieni).toBe(poziomJakosci(w.poziom).rozmiarCieni);
    expect(w.dpr).toBeCloseTo(Math.max(1, dprPoziomu(w.poziom, dprUrzadzenia)), 6);
    if (isMobile) expect(w.dpr).toBeLessThanOrEqual(1.5);
  });

  test('pomiar zastępczy: CPU ×4, trasa klawiszami; raport w załączniku, minimum próbek i reakcja adaptacji', async ({
    page,
  }, testInfo) => {
    await otworz3D(page);
    await sceneSpokojna(page);
    await wejdzWSpacer(page);
    const cdp = await dlawienie(page, 4);
    try {
      await trasaDo(page, 60, 40_000);
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
    const dprUrzadzenia = await page.evaluate(() => window.devicePixelRatio);
    // Poziom i DPR czytamy razem; DPR bufora dochodzi do poziomu po zatwierdzeniu zmiany w Reakcie.
    await expect
      .poll(
        async () => {
          const w = await hak(page, (h) => h.wydajnosc);
          return w.dpr - Math.max(1, dprPoziomu(w.poziom, dprUrzadzenia));
        },
        { message: 'DPR bufora różni się od DPR poziomu jakości' },
      )
      .toBeCloseTo(0, 6);
    const w = await hak(page, (h) => h.wydajnosc);
    const rysowania = await hak(page, (h) => h.rysowania);
    const renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'nieznany';
    });
    const raport = {
      profil: testInfo.project.name,
      cpuThrottlingRate: 4,
      dprUrzadzenia,
      renderer,
      ...w,
      rysowania,
    };
    await testInfo.attach('pomiar-zastepczy.json', {
      body: JSON.stringify(raport, null, 2),
      contentType: 'application/json',
    });
    testInfo.annotations.push({
      type: 'pomiar-zastepczy',
      description:
        `kl./s ${w.klS?.toFixed(1)}, p50 ${w.p50?.toFixed(1)} ms, p95 ${w.p95?.toFixed(1)} ms, ` +
        `próbki ${w.probki}, poziom ${w.poziom} (start ${w.poziomStartowy}), DPR ${w.dpr}, ` +
        `rysowania ${rysowania}, trójkąty ${w.trojkaty}, ${renderer}, CPU ×4`,
    });
    // Brak progu kl./s (SwiftShader, ADR-025). Twardo: minimum próbek i reakcja adaptacji.
    expect(w.probki, 'za mało próbek pomiaru').toBeGreaterThanOrEqual(30);
    expect(w.p95).not.toBeNull();
    expect(
      w.poziom > w.poziomStartowy || ma(w.p95) <= 1000 / 30,
      `p95 ${w.p95} ms na poziomie ${w.poziom} (start ${w.poziomStartowy}) — adaptacja nie zareagowała`,
    ).toBe(true);
    expect(w.poziom).toBeLessThanOrEqual(4);
    expect(w.rozmiarCieni).toBe(poziomJakosci(w.poziom).rozmiarCieni);
  });
});

test.describe('tryb diagnostyczny (E3-05)', () => {
  test('bez parametru panelu nie ma, także w spacerze', async ({ page }) => {
    await otworz3D(page);
    await expect(panelDiag(page)).toHaveCount(0);
    await wejdzWSpacer(page);
    await expect(panelDiag(page)).toHaveCount(0);
    await expect(page.getByText('Zeruj pomiar')).toHaveCount(0);
  });

  test('?diagnostyka=0 i ?diagnostyka=1x też nie włączają panelu', async ({ page }) => {
    for (const adres of ['/?diagnostyka=0', '/?diagnostyka=1x']) {
      await otworz3D(page, adres);
      await expect(panelDiag(page)).toHaveCount(0);
    }
  });

  test('?diagnostyka=1: panel z polami, „Zeruj pomiar”, „Kopiuj wynik”, przełącznik; projekt i historia bez zmian', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await otworz3D(page, '/?diagnostyka=1');
    const panel = panelDiag(page);
    await expect(panel).toBeVisible();
    // Domyślnie zwinięty: tylko linia kl./s / p95 / poziom i „Szczegóły”.
    await expect(panel.getByTestId('diag-skrot')).toBeVisible();
    await expect(panel.getByTestId('diag-probki')).toBeHidden();
    await expect(panel.getByRole('button', { name: 'Zeruj pomiar' })).toBeHidden();
    await expect(panel.getByRole('button', { name: 'Szczegóły', exact: true })).toHaveAttribute(
      'aria-controls',
      'diag-szczegoly',
    );
    await expect(panel.locator('#diag-szczegoly')).toBeHidden();
    await rozwinPanel(page);
    for (const id of [
      'diag-kls',
      'diag-p50',
      'diag-p95',
      'diag-probki',
      'diag-rysowania',
      'diag-trojkaty',
      'diag-cienie',
      'diag-dpr',
      'diag-poziom',
      'diag-gpu',
    ]) {
      await expect(panel.getByTestId(id), id).toBeVisible();
    }
    for (const nazwa of ['Zeruj pomiar', 'Kopiuj wynik']) {
      await expect(panel.getByRole('button', { name: nazwa, exact: true })).toBeVisible();
    }
    const przelacznik = panel.getByRole('checkbox', { name: 'Adaptacja jakości' });
    await expect(przelacznik).toBeChecked();
    await expect(panel.getByTestId('diag-probki')).toHaveText('0');
    // Panel jest zwykłym tekstem dla czytników: sekcja ma nazwę.
    await expect(page.getByRole('region', { name: 'Diagnostyka widoku 3D' })).toBeVisible();

    const plikPrzed = await zapiszPlik(page);
    const zmianPrzed = await liczbaZmian(page);

    await wejdzWSpacer(page);
    await expect(panel).toBeVisible();
    await trzymaj(page, 'KeyW', 2500);
    await trzymaj(page, 'ArrowLeft', 500);

    // Pola odświeżają się co 500 ms: po ruchu są próbki i wartości liczbowe.
    await expect
      .poll(async () => Number(await panel.getByTestId('diag-probki').textContent()), {
        message: 'diag-probki nie wzrosło po ruchu',
      })
      .toBeGreaterThan(0);
    await expect(panel.getByTestId('diag-kls')).toHaveText(/^\d+\.\d$/);
    await expect(panel.getByTestId('diag-p50')).toHaveText(/^\d+\.\d ms$/);
    await expect(panel.getByTestId('diag-p95')).toHaveText(/^\d+\.\d ms$/);
    await expect(panel.getByTestId('diag-rysowania')).toHaveText(/^\d+$/);
    await expect(panel.getByTestId('diag-trojkaty')).toHaveText(/^\d+$/);
    await expect(panel.getByTestId('diag-dpr')).toHaveText(/^\d+\.\d\d \/ \d+ × \d+$/);
    const w = await hak(page, (h) => h.wydajnosc);
    await expect(panel.getByTestId('diag-poziom')).toContainText(`poziom ${w.poziom}`);
    await expect(panel.getByTestId('diag-poziom')).toContainText(
      w.rozmiarCieni === null ? 'mapa cieni: brak' : `mapa cieni: ${w.rozmiarCieni} px`,
    );
    await expect(panel.getByTestId('diag-cienie')).toHaveText(/^(tak|nie)$/);
    await expect(panel.getByTestId('diag-gpu')).not.toHaveText('');

    // Kliknięcie w panel w spacerze nie obraca pieszego i nie rusza go z miejsca.
    const pieszyPrzed = await hak(page, (h) => h.spacer);
    const pPrzed = Number(await panel.getByTestId('diag-probki').textContent());
    expect(pPrzed).toBeGreaterThan(0);

    // „Kopiuj wynik”: treść schowka (uprawnienia nadane kontekstowi).
    await panel.getByRole('button', { name: 'Kopiuj wynik', exact: true }).click();
    await expect(panel).toContainText('Skopiowano wynik.');
    const schowek = await page.evaluate(() => navigator.clipboard.readText());
    expect(schowek.split('\n')).toHaveLength(1);
    for (const fragment of [
      'kl./s ',
      'p50 ',
      'p95 ',
      'próbki ',
      `poziom ${w.poziom}`,
      'mapa cieni ',
      'DPR ',
      'bufor ',
      'rysowania ',
      'trójkąty ',
      'adaptacja wł.',
      'GPU ',
      'przeglądarka ',
    ]) {
      expect(schowek, fragment).toContain(fragment);
    }
    const probkiWSchowku = Number(/próbki (\d+)/.exec(schowek)?.[1]);
    expect(probkiWSchowku).toBeGreaterThanOrEqual(pPrzed);

    // Przełącznik adaptacji: wył. widać w skopiowanym wyniku.
    await przelacznik.uncheck();
    await expect(przelacznik).not.toBeChecked();
    await panel.getByRole('button', { name: 'Kopiuj wynik', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('adaptacja wył.');
    await przelacznik.check();
    await panel.getByRole('button', { name: 'Kopiuj wynik', exact: true }).click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('adaptacja wł.');

    // „Zeruj pomiar” → 0 próbek (panel i hak), pieszy bez zmian.
    await panel.getByRole('button', { name: 'Zeruj pomiar', exact: true }).click();
    await expect(panel.getByTestId('diag-probki')).toHaveText('0');
    await expect(panel.getByTestId('diag-kls')).toHaveText('—');
    expect((await hak(page, (h) => h.wydajnosc)).probki).toBe(0);
    expect(await hak(page, (h) => h.spacer)).toEqual(pieszyPrzed);

    // Projekt i historia bez zmian po całym przebiegu (spacer, schowek, przełącznik, zerowanie).
    await przycisk(page, 'Zakończ spacer').click();
    expect(await zapiszPlik(page)).toBe(plikPrzed);
    expect(await liczbaZmian(page)).toBe(zmianPrzed);
  });

  test('układ: panel (zwinięty i rozwinięty) mieści się w scenie i nie zachodzi na przyciski sceny ani joystick', async ({
    page,
    isMobile,
  }) => {
    await otworz3D(page, '/?diagnostyka=1');
    await wejdzWSpacer(page);
    await expect(page.getByTestId('scena-3d-status')).not.toBeEmpty();
    const scena = ma(await page.getByTestId('scena-3d').boundingBox());
    const panel = panelDiag(page);
    const sprawdz = async (stan: string) => {
      const p = ma(await panel.boundingBox());
      expect(p.x, `${stan}: lewa krawędź`).toBeGreaterThanOrEqual(scena.x - 0.5);
      expect(p.y, `${stan}: górna krawędź`).toBeGreaterThanOrEqual(scena.y - 0.5);
      expect(p.x + p.width, `${stan}: prawa krawędź`).toBeLessThanOrEqual(
        scena.x + scena.width + 0.5,
      );
      expect(p.y + p.height, `${stan}: dolna krawędź`).toBeLessThanOrEqual(
        scena.y + scena.height + 0.5,
      );
      const rozlaczne = (b: { x: number; y: number; width: number; height: number }) =>
        p.x + p.width <= b.x ||
        b.x + b.width <= p.x ||
        p.y + p.height <= b.y ||
        b.y + b.height <= p.y;
      // Przyciski sceny („Zakończ spacer”) i pasek narzędzi aplikacji („Zapisz plik”, 2D/3D).
      // Na telefonie „Zapisz plik” jest w arkuszu „Menu” (E23-01b) — liczy się tylko obecny w DOM.
      for (const nazwa of ['Zakończ spacer', 'Zapisz plik', '2D', '3D']) {
        const el = przycisk(page, nazwa);
        const b = (await el.count()) ? await el.boundingBox() : null;
        if (b) expect(rozlaczne(b), `${stan}: panel zachodzi na „${nazwa}”`).toBe(true);
      }
      // Komunikat spaceru zajmuje lewą połowę sceny, panel — prawą.
      const status = ma(await page.getByTestId('scena-3d-status').boundingBox());
      expect(status.width, `${stan}: komunikat spaceru niewidoczny`).toBeGreaterThan(4);
      expect(rozlaczne(status), `${stan}: panel zachodzi na komunikat spaceru`).toBe(true);
      if (isMobile) {
        const j = await page.getByTestId('joystick').boundingBox();
        if (j) expect(rozlaczne(j), `${stan}: panel zachodzi na joystick`).toBe(true);
      }
    };
    await sprawdz('zwinięty');
    await rozwinPanel(page);
    await sprawdz('rozwinięty');
    // Przycisk „Zakończ spacer” pozostaje klikalny przy rozwiniętym panelu.
    await przycisk(page, 'Zakończ spacer').click();
    await expect(przycisk(page, 'Spacer')).toBeVisible();
  });

  test('„Kopiuj wynik” bez navigator.clipboard (http://<IP>): linia w polu tekstowym, zaznaczona, bez błędu', async ({
    page,
  }) => {
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    await otworz3D(page, '/?diagnostyka=1');
    expect(await page.evaluate(() => navigator.clipboard)).toBeUndefined();
    await rozwinPanel(page);
    const panel = panelDiag(page);
    await panel.getByRole('button', { name: 'Kopiuj wynik', exact: true }).click();
    await expect(panel).toContainText('Zaznacz i skopiuj ręcznie');
    const pole = panel.getByRole('textbox', { name: 'Wynik pomiaru do skopiowania' });
    await expect(pole).toBeVisible();
    await expect(pole).toHaveJSProperty('readOnly', true);
    const wartosc = await pole.inputValue();
    expect(wartosc.split('\n')).toHaveLength(1);
    for (const fragment of ['kl./s ', 'poziom ', 'GPU ', 'przeglądarka ']) {
      expect(wartosc, fragment).toContain(fragment);
    }
    // Cała linia jest zaznaczona (Ctrl+C od razu ją skopiuje).
    expect(
      await pole.evaluate((el: HTMLTextAreaElement) => [
        el.selectionStart,
        el.selectionEnd,
        el.value.length,
      ]),
    ).toEqual([0, wartosc.length, wartosc.length]);
    expect(bledy).toEqual([]);
  });

  test('klik w panel w spacerze nie obraca pieszego (tap/klik nie przechodzi do sceny)', async ({
    page,
  }) => {
    await otworz3D(page, '/?diagnostyka=1');
    await wejdzWSpacer(page);
    await rozwinPanel(page);
    const przed = await hak(page, (h) => h.spacer);
    const panel = panelDiag(page);
    for (const nazwa of ['Zeruj pomiar', 'Kopiuj wynik']) {
      await panel.getByRole('button', { name: nazwa, exact: true }).click();
    }
    await panel.getByRole('checkbox', { name: 'Adaptacja jakości' }).click();
    await page.waitForTimeout(500);
    expect(await hak(page, (h) => h.spacer)).toEqual(przed);
    await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  });

  test('adaptacja wyłączona trzyma poziom startowy mimo dławienia CPU ×6', async ({ page }) => {
    await otworz3D(page, '/?diagnostyka=1');
    await wejdzWSpacer(page);
    await rozwinPanel(page);
    const panel = panelDiag(page);
    await panel.getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
    const cdp = await dlawienie(page, 6);
    try {
      // Okno do 60 s: na SwiftShader klatka ~0,4–0,5 s niezależnie od dławienia (rasteryzacja
      // programowa), więc 20 s dawało 25–40 próbek tuż przy progu. Próg 30 próbek bez zmian.
      await trasaDo(page, 80, 60_000);
    } finally {
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    }
    const w = await hak(page, (h) => h.wydajnosc);
    expect(w.probki).toBeGreaterThanOrEqual(30);
    expect(w.poziom).toBe(w.poziomStartowy);
  });
});
