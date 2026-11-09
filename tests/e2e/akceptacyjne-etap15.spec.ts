import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { expect, test, type Page } from '@playwright/test';

/*
 * E15-04 — test akceptacyjny etapu 15 (ADR-040), wzorzec `wnetrze-kuchnia-lazienka`: dom 10 × 8 m, parter
 * z kuchnią (ciąg szafek, zlew, płyta, lodówka, stół z 4 krzesłami), przedpokojem i łazienką, piętro z sypialnią,
 * styl „skandynawski”, jedna celowa kolizja (krzesło 4 w stole) i jedna za mała strefa (WC przy wannie).
 * Przebieg: wczytanie → 2D (meble kuchni i łazienki, czerwone obrysy) → wstawienie mebla z palety, przeciągnięcie
 * pod ścianę, obrót R, zmiana stylu, cofnięcie → 3D (hak `__scena.meble`, obwiednie z ręcznego rachunku) →
 * spacer (stół blokuje pieszego) → PDF z meblami → zapis i ponowne wczytanie bez zmian. Osobny test: pomiar
 * zastępczy spaceru po wnętrzu (rysowania, trójkąty, czas klatki — w załączniku). Desktop i telefon.
 * Kryterium ≥ 30 kl./s na urządzeniu potwierdza właściciel (ADR-025) — tu tylko pomiar zastępczy (SwiftShader).
 */

const TEKST = readFileSync(
  new URL('../wzorcowe/wnetrze-kuchnia-lazienka.planer.json', import.meta.url),
  'utf8',
);
interface Oczekiwane {
  przynaleznosc: Record<string, string>;
  ostrzezenia: Record<string, { mebelId: string; rodzaj: string }[]>;
  liczbaMebli: Record<string, number>;
  obwiednie: Record<string, { min: number[]; max: number[] }>;
  trojkaty: { razem: number; limit: number };
}
const OCZEKIWANE = JSON.parse(
  readFileSync(
    new URL('../wzorcowe/wnetrze-kuchnia-lazienka.oczekiwane.json', import.meta.url),
    'utf8',
  ),
) as Oczekiwane;

/** Trójkąty szafki na buty z danych katalogu (prostopadłościan 12, walec 4 × segmenty) — wstawiana w teście. */
const TROJKATY_SZAFKI_NA_BUTY = (
  JSON.parse(readFileSync(new URL('../../dane/meble/katalog.json', import.meta.url), 'utf8')) as {
    pozycje: { id: string; bryla: { ksztalt: string; segmenty?: number }[] }[];
  }
).pozycje
  .find((p) => p.id === 'szafka-na-buty')
  ?.bryla.reduce(
    (s, e) => s + (e.ksztalt === 'prostopadloscian' ? 12 : 4 * (e.segmenty ?? 0)),
    0,
  ) as number;

interface MebelPliku {
  id: string;
  catalogId: string;
  pos: number[];
  rot: number;
  size: number[];
}
interface PlikProjektu {
  objects: {
    id: string;
    interiorStyle?: string;
    floors?: { id: string; furniture: MebelPliku[] }[];
  }[];
}
const MEBLE_PARTERU = (JSON.parse(TEKST) as PlikProjektu).objects[0]?.floors?.[0]
  ?.furniture as MebelPliku[];

interface MebleDomu {
  liczba: number;
  trojkaty: number;
  obwiednie: Record<string, { min: number[]; max: number[] }>;
}
interface Hak {
  klatki: { numer: number }[];
  srodek: [number, number];
  rysowania: number;
  meble: Record<string, MebleDomu>;
  spacer: { pozycja: [number, number] } | null;
  jakosc: { poziom: number };
  ustawPoziom(n: number): void;
  wydajnosc: {
    probki: number;
    klS: number | null;
    p50: number | null;
    p95: number | null;
    poziom: number;
    cienieWKlatce: boolean;
    trojkaty: number;
  };
}
const hak = <T>(page: Page, f: (h: Hak) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

async function wczytaj(page: Page, tresc = TEKST, nawiguj = true) {
  if (nawiguj) {
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
  }
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wnetrze.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}
const zapiszProjekt = async (page: Page) => JSON.parse(await zapisz(page)) as PlikProjektu;
const domZPliku = (p: PlikProjektu) => p.objects.find((o) => o.id === 'dom-1');

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const mebel = (page: Page, id: string) => page.locator(`[data-testid="mebel"][data-id="${id}"]`);
const pokoje = (page: Page) => page.getByTestId('pokoj');
const kondygnacja = (page: Page, nazwa: string) =>
  page.getByTestId('przelacznik-kondygnacji').getByRole('button', { name: nazwa, exact: true });
const sekcja = (page: Page) => page.getByTestId('sekcja-mebli');
const katalog = (page: Page) => sekcja(page).getByRole('list', { name: 'Katalog mebli' });
const karta = (page: Page) => page.getByTestId('karta-stylow');

async function wejdzW3d(page: Page) {
  await przycisk(page, '3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(() => (window as unknown as { __scena?: Hak }).__scena !== undefined);
  // Poziom jakości przypięty (adaptacja na SwiftShader pod obciążeniem wyłączyłaby meble — poziom 4).
  await hak(page, (h) => h.ustawPoziom(3));
  await expect.poll(() => hak(page, (h) => h.jakosc.poziom)).toBe(3);
}

/** Czeka, aż mebel parteru z listy będzie w warstwie 2D (warstwa mebli doczytuje się leniwie z katalogiem). */
async function czekajNaMeble2d(page: Page, ile: number) {
  await expect(page.getByTestId('mebel')).toHaveCount(ile);
}

/** Klik w pokój w lokalnym punkcie domu (x, y); pokój ma obwiednię x0…x1 × y0…y1 (north u góry). */
async function klikWPokoj(
  page: Page,
  klucz: string,
  obw: [number, number, number, number],
  [x, y]: [number, number],
) {
  const pudlo = await pokoje(page).locator(`xpath=self::*[@data-klucz="${klucz}"]`).boundingBox();
  if (!pudlo) throw new Error(`Brak pokoju ${klucz} na rzucie`);
  const [x0, y0, x1, y1] = obw;
  await page.mouse.click(
    pudlo.x + (pudlo.width * (x - x0)) / (x1 - x0),
    pudlo.y + (pudlo.height * (y1 - y)) / (y1 - y0),
  );
}

/** Środek rzutu mebla na ekranie i skala (px/mm) z obrysu domu (10 000 mm, bez obwódki). */
async function srodekMebla(page: Page, id: string) {
  const r = await mebel(page, id).getByTestId('obrys-mebla').boundingBox();
  const dom = await page
    .locator('[data-testid="obiekt"][data-id="dom-1"]')
    .getByTestId('obrys-obiektu')
    .boundingBox();
  if (!r || !dom) throw new Error('brak mebla albo domu');
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, pxNaMm: (dom.width - 1.5) / 10000 };
}

/** Przeciągnięcie o (dx, dy) mm świata (oś y świata rośnie ku górze ekranu). */
async function przeciagnij(page: Page, id: string, dxMm: number, dyMm: number) {
  const { x, y, pxNaMm } = await srodekMebla(page, id);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + (dxMm * pxNaMm) / 2, y - (dyMm * pxNaMm) / 2, { steps: 4 });
  await page.mouse.move(x + dxMm * pxNaMm, y - dyMm * pxNaMm, { steps: 4 });
  await page.mouse.up();
}

test('wnętrze kuchni i łazienki: 2D → wstaw, przeciągnij, obróć, styl, cofnij → 3D → spacer → PDF → zapis i wczytanie', async ({
  page,
}) => {
  test.setTimeout(300_000);
  await wczytaj(page);

  // ── Zapis bez zmian: wzorzec w formacie bieżącym = zapis (v14, interiorStyle, 23 meble).
  expect(JSON.parse(await zapisz(page))).toEqual(JSON.parse(TEKST));

  // ── 2D parter: 20 mebli kuchni i łazienki; czerwone obrysy dokładnie tam, gdzie ręczny rachunek.
  await czekajNaMeble2d(page, OCZEKIWANE.liczbaMebli['dom-1-parter'] as number);
  for (const m of MEBLE_PARTERU) await expect(mebel(page, m.id), m.id).toHaveCount(1);
  const ostrzezone = OCZEKIWANE.ostrzezenia['dom-1-parter'] as {
    mebelId: string;
    rodzaj: string;
  }[];
  const wszystkieOstrzezone = page.locator('[data-testid="mebel"][data-ostrzezenie="true"]');
  await expect(wszystkieOstrzezone).toHaveCount(new Set(ostrzezone.map((x) => x.mebelId)).size);
  for (const id of new Set(ostrzezone.map((x) => x.mebelId))) {
    const rodzaje = ostrzezone.filter((x) => x.mebelId === id).map((x) => x.rodzaj);
    await expect(mebel(page, id), `ostrzeżenie ${id}`).toHaveAttribute('data-ostrzezenie', 'true');
    for (const r of rodzaje)
      await expect(mebel(page, id)).toHaveAttribute('data-rodzaje', new RegExp(r));
  }
  await expect(mebel(page, 'm-zlew')).not.toHaveAttribute('data-ostrzezenie', 'true');
  await expect(mebel(page, 'm-wanna')).not.toHaveAttribute('data-ostrzezenie', 'true');
  await expect(page.getByTestId('pokoj')).toHaveCount(3);

  // ── 2D piętro: tylko meble sypialni; powrót na parter.
  await kondygnacja(page, 'Piętro').click();
  await czekajNaMeble2d(page, OCZEKIWANE.liczbaMebli['dom-1-pietro'] as number);
  await expect(mebel(page, 'm-lozko')).toBeVisible();
  await expect(mebel(page, 'm-stol')).toHaveCount(0);
  await kondygnacja(page, 'Parter').click();
  await czekajNaMeble2d(page, 20);

  // ── Wstawienie z palety (przedpokój: szafka na buty), przeciągnięcie pod południową ścianę, obrót R.
  await klikWPokoj(page, 'pokoj-przedpokoj', [6550, 300, 9700, 4350], [8800, 3000]);
  await expect(sekcja(page)).toContainText('Wstawianie w środek pokoju: Przedpokój');
  await sekcja(page).getByLabel('Szukaj mebla').fill('na buty');
  await expect(katalog(page).getByRole('button')).toHaveCount(1);
  await katalog(page)
    .getByRole('button', { name: /na buty/i })
    .click();
  await expect(page.getByTestId('panel-mebla')).toBeVisible();
  await expect(mebel(page, 'mebel-1')).toHaveAttribute('data-zaznaczony', 'true');
  const poWstawieniu = domZPliku(await zapiszProjekt(page))?.floors?.[0]?.furniture.find(
    (m) => m.id === 'mebel-1',
  );
  if (!poWstawieniu) throw new Error('Brak wstawionej szafki w pliku');
  expect(poWstawieniu.catalogId).toBe('szafka-na-buty');
  expect(poWstawieniu.size).toEqual([800, 300, 1000]);
  const srodekPrzedpokoju = (6550 + 9700) / 2;
  expect(poWstawieniu.pos[0]).toBeGreaterThanOrEqual(6550);
  expect((poWstawieniu.pos[0] as number) + 800).toBeLessThanOrEqual(9700);
  expect(Math.abs((poWstawieniu.pos[0] as number) + 400 - srodekPrzedpokoju)).toBeLessThan(1000);

  // Tył ~60 mm od lica południowej ściany (y = 300): kandydat pos.y ≈ 360, przyciąganie → 300, obrót 0.
  const [cx, cy] = [(poWstawieniu.pos[0] as number) + 400, (poWstawieniu.pos[1] as number) + 150];
  await przeciagnij(page, 'mebel-1', 8000 - cx, 510 - cy);
  await expect
    .poll(async () => await mebel(page, 'mebel-1').getAttribute('data-pos'))
    .toMatch(/,300$/);
  await expect(mebel(page, 'mebel-1')).toHaveAttribute('data-rot', '0');
  const poPrzeciagnieciu = domZPliku(await zapiszProjekt(page))?.floors?.[0]?.furniture.find(
    (m) => m.id === 'mebel-1',
  );
  expect(poPrzeciagnieciu?.pos[1]).toBe(300);
  expect(Math.abs((poPrzeciagnieciu?.pos[0] as number) + 400 - 8000)).toBeLessThanOrEqual(150);

  await page.keyboard.press('r');
  await expect(mebel(page, 'mebel-1')).toHaveAttribute('data-rot', '9000');

  // ── Zmiana stylu (jedna operacja) i jedno „Cofnij” przywracające styl wzorca.
  await klikWPokoj(page, 'pokoj-kuchnia', [300, 300, 6450, 7700], [1500, 2000]);
  await expect(karta(page)).toBeVisible();
  await expect(karta(page).getByTestId('aktualny-styl')).toContainText('Skandynawski');
  await karta(page)
    .getByRole('radio', { name: /Klasyczny/ })
    .check();
  await karta(page).getByRole('button', { name: 'Zastosuj', exact: true }).click();
  await expect(karta(page).getByTestId('aktualny-styl')).toContainText('Klasyczny');
  expect(domZPliku(await zapiszProjekt(page))?.interiorStyle).toBe('klasyczny');
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(karta(page).getByTestId('aktualny-styl')).toContainText('Skandynawski');
  const poCofnieciu = domZPliku(await zapiszProjekt(page));
  expect(poCofnieciu?.interiorStyle).toBe('skandynawski');
  // Szafka zostaje (obrócona), bo cofnięto tylko styl.
  const szafka = poCofnieciu?.floors?.[0]?.furniture.find((m) => m.id === 'mebel-1');
  expect(szafka?.rot).toBe(9000);
  expect(poCofnieciu?.floors?.[0]?.furniture).toHaveLength(21);

  // ── 3D: 24 meble (23 + wstawiony), obwiednie 23 mebli wzorca zgodne ±1 mm z ręcznym rachunkiem.
  await wejdzW3d(page);
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(24);
  const { meble, srodek } = await hak(page, (h) => ({ meble: h.meble, srodek: h.srodek }));
  const dom3d = meble['dom-1'] as MebleDomu;
  expect(dom3d.trojkaty).toBeLessThanOrEqual(OCZEKIWANE.trojkaty.limit);
  expect(dom3d.trojkaty).toBe(OCZEKIWANE.trojkaty.razem + TROJKATY_SZAFKI_NA_BUTY);
  expect(Object.keys(dom3d.obwiednie)).toContain('mebel-1');
  for (const [id, o] of Object.entries(OCZEKIWANE.obwiednie)) {
    const w = (v: number[]) => [
      (v[0] as number) * 1000 + srodek[0],
      -(v[2] as number) * 1000 + srodek[1],
      (v[1] as number) * 1000,
    ];
    const a = w((dom3d.obwiednie[id] as { min: number[] }).min);
    const b = w((dom3d.obwiednie[id] as { max: number[] }).max);
    const min = [a[0], Math.min(a[1] as number, b[1] as number), a[2]];
    const max = [b[0], Math.max(a[1] as number, b[1] as number), b[2]];
    for (let k = 0; k < 3; k++) {
      expect(
        Math.abs((min[k] as number) - (o.min[k] as number)),
        `${id} min[${k}]`,
      ).toBeLessThanOrEqual(1);
      expect(
        Math.abs((max[k] as number) - (o.max[k] as number)),
        `${id} max[${k}]`,
      ).toBeLessThanOrEqual(1);
    }
  }
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Parter' });
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(21);
  await page.getByTestId('kondygnacje-pokaz-do').selectOption({ label: 'Wszystkie' });
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(24);

  // ── Spacer po parterze: pieszy wchodzi drzwiami i staje przed stołem (≥ promień 250 mm od jego obrysu).
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  const poz = () => hak(page, (h) => h.spacer?.pozycja ?? null);
  await expect.poll(poz).toEqual([10000, 1500]);
  await page.keyboard.down('Shift');
  await page.keyboard.down('KeyW');
  // Stół blokuje na y ≈ 7750 (8000 − promień 250); wcześniej na linii x = 10000 nic nie stoi (krzesła nie blokują).
  await expect
    .poll(async () => ((await poz()) ?? [0, 0])[1], { timeout: 170_000 })
    .toBeGreaterThanOrEqual(7700);
  await page.waitForTimeout(800);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('Shift');
  const [px, py] = (await poz()) as [number, number];
  // Stół (plot) zaczyna się w y = 8000; pieszy staje w odległości ≥ 249 mm i nie dalej niż 260 mm.
  expect(8000 - py, 'odległość od stołu').toBeGreaterThanOrEqual(250 - 1);
  expect(8000 - py, 'zatrzymany tuż przed stołem').toBeLessThanOrEqual(260);
  expect(px).toBeCloseTo(10000, 0);
  await przycisk(page, 'Zakończ spacer').click();
  await expect(przycisk(page, 'Spacer')).toBeVisible();

  // ── PDF: rzut działki + parter + piętro (bez raportu) = 3 strony; z meblami większy niż bez mebli.
  await przycisk(page, '2D').click();
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const eksport = page.getByTestId('panel-eksportu-pdf');
  await expect(eksport).toBeVisible();
  await eksport.getByLabel('Dołącz raport zgodności').uncheck();
  await eksport.getByLabel('Rzuty kondygnacji').selectOption('wszystkie');
  const pobierz = async () => {
    const pobranie = page.waitForEvent('download');
    await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
    return readFileSync(await (await pobranie).path());
  };
  await expect(eksport.getByLabel('Meble na rzutach')).toBeChecked();
  const zMeblami = await pobierz();
  expect((await PDFDocument.load(zMeblami)).getPageCount()).toBe(3);
  await eksport.getByLabel('Meble na rzutach').uncheck();
  const bezMebli = await pobierz();
  expect((await PDFDocument.load(bezMebli)).getPageCount()).toBe(3);
  expect(zMeblami.length, 'PDF z meblami ma więcej treści').toBeGreaterThan(bezMebli.length);
  await eksport.getByRole('button', { name: 'Zamknij' }).click();
  await expect(eksport).toHaveCount(0);

  // ── Zapis i ponowne wczytanie bez zmian (wraz z wstawioną szafką i stylem wzorca).
  const zapisany = JSON.parse(await zapisz(page)) as PlikProjektu;
  expect(domZPliku(zapisany)?.interiorStyle).toBe('skandynawski');
  expect(domZPliku(zapisany)?.floors?.[0]?.furniture).toHaveLength(21);
  await wczytaj(page, JSON.stringify(zapisany));
  await czekajNaMeble2d(page, 21);
  await expect(mebel(page, 'mebel-1')).toHaveAttribute('data-rot', '9000');
  expect(JSON.parse(await zapisz(page))).toEqual(zapisany);
});

/** Pozycja pieszego z haka; ruch klawiszem W przez `ms`. */
async function idzNaprzod(page: Page, ms: number) {
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(ms);
  await page.keyboard.up('KeyW');
}

/** Największa liczba wywołań rysowania w klatkach spaceru bez przebiegu cieni (próbki co ~150 ms, pieszy idzie). */
async function rysowaniaSpaceru(page: Page): Promise<number> {
  const wartosci: number[] = [];
  await page.keyboard.down('KeyW');
  try {
    for (let i = 0; i < 12; i++) {
      await page.waitForTimeout(150);
      const k = await hak(page, (h) => ({ c: h.wydajnosc.cienieWKlatce, r: h.rysowania }));
      if (!k.c && k.r > 0) wartosci.push(k.r);
    }
  } finally {
    await page.keyboard.up('KeyW');
  }
  return wartosci.length > 0 ? Math.max(...wartosci) : 0;
}

test('pomiar zastępczy spaceru po wnętrzu: meble = +1 wywołanie na dom, trójkąty w budżecie, czas klatki w załączniku', async ({
  page,
}, testInfo) => {
  test.setTimeout(300_000);
  // Ręczny tryb jakości „Niska” (poziom 3) wyłącza adaptację: na telefonie (SwiftShader) adaptacja
  // zeszłaby w marszu do poziomu 4, który nie rysuje mebli, i pomiar przestałby dotyczyć mebli.
  await page.addInitScript(() => {
    try {
      localStorage.setItem('planer-dzialki-jakosc-3d', '3');
    } catch {
      /* brak dostępu — test i tak ustawia poziom hakiem */
    }
  });
  const bezMebli = JSON.parse(TEKST) as PlikProjektu;
  for (const f of domZPliku(bezMebli)?.floors ?? []) f.furniture = [];

  await wczytaj(page, JSON.stringify(bezMebli));
  await wejdzW3d(page);
  expect(await hak(page, (h) => Object.keys(h.meble))).toEqual([]);
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  await idzNaprzod(page, 1500);
  const rysowaniaBez = await rysowaniaSpaceru(page);
  await przycisk(page, 'Zakończ spacer').click();

  await wczytaj(page, TEKST, false);
  await hak(page, (h) => h.ustawPoziom(3));
  await expect.poll(() => hak(page, (h) => h.meble['dom-1']?.liczba)).toBe(23);
  // Siatka mebli czytana przed marszem: adaptacja jakości na słabym urządzeniu może ją wyłączyć (poziom 4, ADR-040).
  const meble = await hak(page, (h) => h.meble['dom-1'] as MebleDomu);
  await przycisk(page, 'Spacer').click();
  await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
  await idzNaprzod(page, 1500);
  const rysowaniaZ = await rysowaniaSpaceru(page);
  expect(rysowaniaBez, 'klatki spaceru bez mebli').toBeGreaterThan(0);
  expect(rysowaniaZ - rysowaniaBez, 'dom z meblami = +1 wywołanie na dom').toBe(1);

  // Trasa po wnętrzu: do stołu, potem obrót w miejscu — próbki czasu klatki.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(5000);
  await page.keyboard.up('KeyW');
  await page.keyboard.down('ArrowLeft');
  await page.waitForTimeout(3000);
  await page.keyboard.up('ArrowLeft');
  const w = await hak(page, (h) => h.wydajnosc);
  const rysowania = await hak(page, (h) => h.rysowania);
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'nieznany';
  });
  const raport = {
    profil: testInfo.project.name,
    renderer,
    trojkatyMebli: meble.trojkaty,
    trojkatyKlatki: w.trojkaty,
    rysowania,
    rysowaniaBezMebli: rysowaniaBez,
    rysowaniaZMeblami: rysowaniaZ,
    probki: w.probki,
    klS: w.klS,
    p50: w.p50,
    p95: w.p95,
    poziom: w.poziom,
  };
  await testInfo.attach('pomiar-zastepczy-wnetrze.json', {
    body: JSON.stringify(raport, null, 2),
    contentType: 'application/json',
  });
  testInfo.annotations.push({
    type: 'pomiar-zastepczy',
    description:
      `kl./s ${w.klS?.toFixed(1)}, p50 ${w.p50?.toFixed(1)} ms, p95 ${w.p95?.toFixed(1)} ms, próbki ${w.probki}, ` +
      `poziom ${w.poziom}, rysowania ${rysowania} (bez mebli ${rysowaniaBez}), trójkąty klatki ${w.trojkaty}, ` +
      `trójkąty mebli ${meble.trojkaty}, ${renderer}`,
  });
  // Brak progu kl./s (SwiftShader, ADR-025): ≥ 30 kl./s na urządzeniu potwierdza właściciel.
  expect(meble.trojkaty).toBe(OCZEKIWANE.trojkaty.razem);
  expect(meble.trojkaty).toBeLessThanOrEqual(OCZEKIWANE.trojkaty.limit);
  expect(w.trojkaty).toBeGreaterThan(meble.trojkaty);
  expect(w.probki, 'brak próbek czasu klatki w spacerze').toBeGreaterThan(0);
});
