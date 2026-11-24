import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E14-04 — test akceptacyjny etapu 14 (gotowe układy), desktop + telefon, na wzorcu `gotowiec-na-dzialce`
 * (działka trapezowa z drogą, MPZP, garaż i dom do zastąpienia; układ piętrowy z odbiciem i obrotem).
 * Oczekiwane wartości z niezależnego skryptu `tests/wzorcowe/gotowiec-na-dzialce-licz.py`
 * (`.gotowce.json`, `.ustawienie.json`, `.planer.json`), a rachunek odległości i wskaźników — w tych plikach.
 *  1. Wybór z listy → propozycje (kąty, odległości) → „Zastąp dom” → wstawienie propozycji 1 → Cofnij.
 *  2. Kreator (pytania + budżet) → propozycja → ustawienie (R, Odbij) → ocena → „Zastąp dom” po migawce
 *     „przed-gotowcem” → 2D i 3D (dom widoczny, wywołania rysowania w budżecie) → zapis/odczyt bez zmian →
 *     jedno „Cofnij”.
 *  3. JS startowy ≤ 490 kB (gotowce i kreator poza startem).
 */

const KAT = 'tests/wzorcowe/';
const PRZED = `${KAT}gotowiec-na-dzialce-przed.planer.json`;
const ID_UKLADU = 'pietrowy-4-sypialnie-garaz';

interface Ocz {
  dom: { pos: [number, number]; rot: number; size: [number, number]; rect: number[] };
  zastap: { scianyDzialowe: number; otwory: number; pokojeZNazwa: number; pokoje: number };
  wskazniki: { udzialZabudowy: number; udzialBiologicznieCzynnej: number; intensywnosc: number };
  odlegloscOdBokowMm: Record<string, number[]>;
  linieZabudowy: { bok: number; odlegloscMm: number }[];
}
interface PropozycjaOcz {
  kat: number;
  pos: [number, number];
  najmniejszaOdlegloscMm: number;
}
const json = <T>(sciezka: string): T => JSON.parse(readFileSync(sciezka, 'utf8')) as T;
const OCZ = json<Ocz>(`${KAT}gotowiec-na-dzialce.gotowce.json`);
const PROPOZYCJE = json<{ propozycje: Record<'bez-odbicia' | 'odbicie', PropozycjaOcz[]> }>(
  `${KAT}gotowiec-na-dzialce.ustawienie.json`,
).propozycje;
const PO = json<{ objects: Obiekt[] }>(`${KAT}gotowiec-na-dzialce.planer.json`);
const KATALOG = json<{ uklady: { id: string; nazwa: string }[] }>('dane/gotowce/katalog.json');
const NAZWA_UKLADU = KATALOG.uklady.find((u) => u.id === ID_UKLADU)?.nazwa ?? '';

interface Obiekt {
  id: string;
  type: string;
  pos?: [number, number];
  rot?: number;
}
interface Zapisany {
  objects: Obiekt[];
}

/** Obiekty bez id ścian działowych (id nadaje operacja wklejenia, plik wzorcowy zachowuje id układu). */
const bezIdScian = (o: Obiekt[]) =>
  o.map((x) => (x.type === 'partition' ? { ...x, id: 'sciana' } : x));

const mDol = (mm: number) => `${(Math.floor(mm / 10) / 100).toFixed(2).replace('.', ',')} m`;
const procent = (setne: number) =>
  `${Math.trunc(setne / 100)},${String(setne % 100).padStart(2, '0')} %`;

async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}
const zapisz = async (page: Page) => JSON.parse(await zapiszTekst(page)) as Zapisany;

const powodyMigawek = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('migawki:indeks');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () =>
            resolve(((odczyt.result ?? []) as { powod: string }[]).map((m) => m.powod));
        };
      }),
  );
const migawkiGotowca = async (page: Page) =>
  (await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem').length;

const wejscie = (page: Page) => page.getByRole('button', { name: 'Gotowe układy', exact: true });
const lista = (page: Page) => page.getByTestId('gotowe-uklady');
const kreator = (page: Page) => page.getByTestId('kreator-ukladu');
const ustawienie = (page: Page) => page.getByTestId('ustawienie-gotowca');
const przyciskKreatora = (page: Page, nazwa: string) =>
  kreator(page).getByRole('button', { name: nazwa, exact: true });
const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });
const wstaw = (page: Page) =>
  ustawienie(page).getByRole('button', { name: /^(Wstaw|Zastąp dom \()/ });

async function otworzPrzed(page: Page, plik = PRZED): Promise<Zapisany> {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles(plik);
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  // Stan sprzed otwarcia okna (zapis pliku nie działa pod oknem modalnym).
  return zapisz(page);
}

async function zastapDom(page: Page) {
  await ustawienie(page)
    .getByLabel(/^Zastąp dom \(.*\) tym układem$/)
    .check();
  await expect(ustawienie(page).getByRole('button', { name: /^Propozycja 1:/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
}

const tekstPropozycji = (p: PropozycjaOcz, i: number) =>
  `Propozycja ${i + 1}: obrót ${p.kat / 100}°, najmniej ${mDol(p.najmniejszaOdlegloscMm)} od granicy`;

test('propozycje ustawienia w interfejsie = rachunek siłowy (cztery kierunki, kolejność, odległości)', async ({
  page,
}) => {
  await otworzPrzed(page);
  await wejscie(page).click();
  await page
    .getByRole('button', { name: `Ustaw na działce — ${NAZWA_UKLADU}`, exact: true })
    .click();
  await expect(ustawienie(page)).toBeVisible();
  await zastapDom(page);
  const przyciski = ustawienie(page).getByRole('button', { name: /^Propozycja \d:/ });
  await expect(przyciski).toHaveCount(4);
  for (const [i, p] of PROPOZYCJE['bez-odbicia'].entries()) {
    await expect(przyciski.nth(i), `propozycja ${i + 1}`).toContainText(tekstPropozycji(p, i));
  }
});

test('wybór z listy: propozycja 1 z rachunku, „Zastąp dom”, propozycja 1 bez zmian, jedno Cofnij', async ({
  page,
}) => {
  const przed = await otworzPrzed(page);
  await wejscie(page).click();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await page
    .getByRole('button', { name: `Ustaw na działce — ${NAZWA_UKLADU}`, exact: true })
    .click();
  await expect(ustawienie(page)).toBeVisible();
  await expect(page.getByTestId('gotowiec-duch')).toBeVisible();

  await zastapDom(page);
  const przyciski = ustawienie(page).getByRole('button', { name: /^Propozycja \d:/ });
  await expect(przyciski).toHaveCount(4);
  const oczekiwane = PROPOZYCJE['bez-odbicia'];
  await expect(przyciski.first()).toContainText(tekstPropozycji(oczekiwane[0] as PropozycjaOcz, 0));

  // Wstaw propozycję 1 bez zmian (przez „Zastąp dom”): pos i rot jak w rachunku, stary dom zniknął.
  await wstaw(page).click();
  await page
    .getByTestId('potwierdzenie')
    .getByRole('button', { name: 'Zastąp dom', exact: true })
    .click();
  await expect(lista(page)).toBeHidden();
  const po = await zapisz(page);
  const dom = po.objects.find((o) => o.type === 'house');
  expect(po.objects.filter((o) => o.type === 'house')).toHaveLength(1);
  expect(dom?.pos).toEqual(oczekiwane[0]?.pos);
  expect(dom?.rot).toBe(oczekiwane[0]?.kat);
  expect(await migawkiGotowca(page)).toBe(1);

  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
  await expect(cofnij(page)).toBeDisabled();
});

test('kreator → propozycja → R i Odbij → ocena → „Zastąp dom” po migawce → 2D i 3D → zapis/odczyt → Cofnij', async ({
  page,
  browser,
}, testInfo) => {
  const przed = await otworzPrzed(page);
  await wejscie(page).click();
  await page.getByRole('button', { name: 'Dobierz układ pytaniami', exact: true }).click();
  await expect(kreator(page)).toBeVisible();
  const naglowek = page.getByTestId('kreator-naglowek');
  await expect(naglowek).toContainText('Pytanie 1 z 5');

  await kreator(page).getByLabel('Więcej osób, duża rodzina').check();
  await przyciskKreatora(page, 'Dalej').click();
  await kreator(page).getByLabel('Piętrowy, z pełnym piętrem').check();
  await przyciskKreatora(page, 'Dalej').click();
  await kreator(page).getByLabel('Tak, w bryle domu').check();
  await przyciskKreatora(page, 'Dalej').click();
  await kreator(page).getByLabel('Nie jest potrzebny').check();
  await przyciskKreatora(page, 'Dalej').click();
  await expect(naglowek).toContainText('Pytanie 5 z 5');
  // 850 000 zł przy 5 000 zł/m² → najwyżej 170 m² (rachunek: 850000 / 5000).
  const kwota = kreator(page).getByLabel('Twoja kwota na budowę (zł)');
  const stawka = kreator(page).getByLabel('Twój koszt 1 m² (zł)');
  await kwota.focus();
  await kwota.fill('850 000');
  await stawka.focus();
  await stawka.fill('5000');
  await przyciskKreatora(page, 'Dalej').click();

  await expect(naglowek).toHaveText('Propozycje dla Ciebie');
  const karty = kreator(page)
    .getByRole('list', { name: 'Propozycje układów' })
    .locator('[data-propozycja]');
  // Spełnia wszystkie kryteria tylko układ ze wzorca (164,01 m²); dalej dwa z 3 kryteriami (rachunek w teście jednostkowym).
  await expect(karty).toHaveCount(3);
  await expect(karty.nth(0)).toHaveAttribute('data-propozycja', ID_UKLADU);
  await expect(karty.nth(1)).toHaveAttribute(
    'data-propozycja',
    'pietrowy-4-sypialnie-gabinet-garaz-czterospadowy',
  );
  await expect(karty.nth(2)).toHaveAttribute(
    'data-propozycja',
    'pietrowy-3-sypialnie-garaz-dwuspadowy',
  );
  await expect(karty.nth(0).getByTestId('kreator-dlaczego')).toContainText(
    'Spełnia wszystkie Twoje kryteria',
  );
  await karty
    .nth(0)
    .getByRole('button', { name: `Ustaw na działce — ${NAZWA_UKLADU}`, exact: true })
    .click();
  await expect(ustawienie(page)).toBeVisible();
  await expect(page.getByTestId('gotowiec-duch')).toBeVisible();

  // „Zastąp dom”: propozycje liczone bez starego domu; pierwsza = rachunek (kąt 0°, rect 14000…26000 × 10500…19500).
  await zastapDom(page);
  await expect(ustawienie(page).getByRole('button', { name: /^Propozycja 1:/ })).toContainText(
    tekstPropozycji(PROPOZYCJE['bez-odbicia'][0] as PropozycjaOcz, 0),
  );

  // R (+90° wokół środka) i „Odbij”: stan z pliku wzorcowego `gotowiec-na-dzialce`.
  await ustawienie(page).getByRole('button', { name: 'Obróć o 90° (R)', exact: true }).click();
  const odbij = ustawienie(page).getByRole('button', { name: 'Odbij', exact: true });
  await expect(odbij).toHaveAttribute('aria-pressed', 'false');
  await odbij.click();
  await expect(odbij).toHaveAttribute('aria-pressed', 'true');

  // Ocena wstawianego układu (rachunek: odległości, linie zabudowy i wskaźniki z `.gotowce.json`).
  const ocena = page.getByTestId('ocena-ustawienia');
  await expect(ocena).toContainText(
    'Mieści się w granicach działki i nie koliduje z innymi obiektami',
  );
  const odl = OCZ.odlegloscOdBokowMm['dom-1'] ?? [];
  await expect(ocena).toContainText(`Bok 1 (przy drodze): ${mDol(odl[0] ?? 0)}`);
  for (const [i, d] of odl.slice(1).entries()) {
    await expect(ocena).toContainText(`Bok ${i + 2}: ${mDol(d)}`);
  }
  await expect(ocena).toContainText('Sprawdzanie przepisów jest w przygotowaniu');
  const punkt = (tekst: RegExp) => ocena.locator('li').filter({ hasText: tekst });
  await expect(
    punkt(new RegExp(`Powierzchnia zabudowy: ${procent(OCZ.wskazniki.udzialZabudowy)}`)),
  ).toContainText('spełnia');
  await expect(
    punkt(
      new RegExp(
        `Powierzchnia biologicznie czynna: ${procent(OCZ.wskazniki.udzialBiologicznieCzynnej)}`,
      ),
    ),
  ).toContainText('nie spełnia');
  await expect(
    punkt(new RegExp(`Intensywność zabudowy: ${procent(OCZ.wskazniki.intensywnosc)}`)),
  ).toContainText('wymaga sprawdzenia');
  for (const l of OCZ.linieZabudowy) {
    await expect(punkt(new RegExp(`Linia zabudowy \\(bok ${l.bok + 1}\\)`))).toContainText(
      'spełnia',
    );
  }
  // Duch na rzucie: w pionie (9 × 12 m po obrocie).
  const korpus = await page.getByTestId('gotowiec-korpus').boundingBox();
  expect(korpus).not.toBeNull();
  const proporcja = (korpus?.width ?? 0) / (korpus?.height ?? 1);
  expect(proporcja).toBeGreaterThan(0.7);
  expect(proporcja).toBeLessThan(0.8);

  // Wstaw: „Zastąp dom” z potwierdzeniem liczb usuwanych elementów; migawka dopiero przy zgodzie.
  expect(await migawkiGotowca(page)).toBe(0);
  await wstaw(page).click();
  const potwierdzenie = page.getByTestId('potwierdzenie');
  await expect(potwierdzenie).toContainText(`Ściany działowe: ${OCZ.zastap.scianyDzialowe}`);
  await expect(potwierdzenie).toContainText(`Okna i drzwi: ${OCZ.zastap.otwory}`);
  await expect(potwierdzenie).toContainText(`Pomieszczenia z nazwą: ${OCZ.zastap.pokojeZNazwa}`);
  expect(await migawkiGotowca(page)).toBe(0);
  await potwierdzenie.getByRole('button', { name: 'Zastąp dom', exact: true }).click();
  await expect(kreator(page)).toBeHidden();
  await expect(ustawienie(page)).toBeHidden();
  await expect(page.getByTestId('gotowiec-duch')).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
  await expect(page.locator('main').getByRole('status')).toContainText('Zastąpiono dom układem');
  expect(await migawkiGotowca(page)).toBe(1);

  // Wynik = plik wzorcowy co do mm (pos, rot, ściany, otwory, pokoje, schody, ściany działowe).
  const tekstPo = await zapiszTekst(page);
  const po = JSON.parse(tekstPo) as Zapisany;
  expect(bezIdScian(po.objects)).toEqual(bezIdScian(PO.objects));
  const dom = po.objects.find((o) => o.type === 'house');
  expect([dom?.pos, dom?.rot]).toEqual([OCZ.dom.pos, OCZ.dom.rot]);

  // 2D: dom stoi w pionie (9 × 12 m), garaż obok.
  await expect(page.locator('[data-testid="obiekt"][data-id="garaz-1"]')).toBeVisible();
  const dom2d = page.locator('[data-testid="obiekt"][data-typ="house"]');
  await expect(dom2d).toHaveCount(1);
  const ramka = await dom2d.boundingBox();
  expect((ramka?.width ?? 0) / (ramka?.height ?? 1)).toBeLessThan(0.85);

  // Zapis i odczyt bez zmian: ten sam plik wczytany w nowej karcie i zapisany ponownie daje identyczny tekst.
  const kontekst = await browser.newContext(testInfo.project.use);
  const druga = await kontekst.newPage();
  await druga.goto('/');
  await expect(druga.getByTestId('dzialka')).toBeVisible();
  await druga.getByTestId('wybor-pliku').setInputFiles({
    name: 'po.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekstPo),
  });
  await expect(druga.locator('main').getByRole('status')).toContainText('Otwarto plik');
  expect(await zapiszTekst(druga)).toBe(tekstPo);
  await kontekst.close();

  // 3D: dom widoczny w rzucie 9 × 12 m na środku wyznaczonym rachunkiem, wywołania rysowania w budżecie.
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as unknown as { __scena?: unknown }).__scena !== undefined,
  );
  interface Bryla {
    min: number[];
    max: number[];
  }
  interface Hak {
    klatki: { obiekty: Record<string, Bryla> }[];
    srodek: [number, number];
    rysowania: number;
  }
  const hak = <T>(f: (h: Hak) => T): Promise<T> =>
    page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
  await expect.poll(() => hak((h) => h.klatki.at(-1)?.obiekty['dom-1'] ?? null)).not.toBeNull();
  const { b, srodek } = await hak((h) => ({
    b: h.klatki.at(-1)?.obiekty['dom-1'] as Bryla,
    srodek: h.srodek,
  }));
  // Oś x sceny = x działki, oś z sceny = −y działki (metry względem środka sceny); okap ±0,5 m wokół rzutu.
  const [x0, y0, x1, y1] = OCZ.dom.rect as [number, number, number, number];
  const [bx0 = 0, , bz0 = 0] = b.min;
  const [bx1 = 0, , bz1 = 0] = b.max;
  expect(((bx0 + bx1) / 2) * 1000 + srodek[0]).toBeCloseTo((x0 + x1) / 2, -2);
  expect((-(bz0 + bz1) / 2) * 1000 + srodek[1]).toBeCloseTo((y0 + y1) / 2, -2);
  expect(bx1 - bx0).toBeGreaterThanOrEqual((x1 - x0) / 1000);
  expect(bx1 - bx0).toBeLessThan((x1 - x0) / 1000 + 1.2);
  expect(bz1 - bz0).toBeGreaterThanOrEqual((y1 - y0) / 1000);
  expect(bz1 - bz0).toBeLessThan((y1 - y0) / 1000 + 1.2);
  // Budżet: wywołania rysowania ≤ 2 × (obiekty + 4) (ADR-025), tu 14 obiektów.
  await expect.poll(() => hak((h) => h.rysowania)).toBeGreaterThan(0);
  const rysowania = await hak((h) => h.rysowania);
  expect(rysowania, `wywołania rysowania: ${rysowania}`).toBeLessThanOrEqual(
    2 * (PO.objects.length + 4),
  );
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('dzialka')).toBeVisible();

  // Jedno „Cofnij” przywraca działkę sprzed wstawienia (dom i ściana działowa wracają).
  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
  await expect(cofnij(page)).toBeDisabled();
});

test('budżet: JS startowy ≤ 490 kB (gotowce, kreator, przekształcenia i ocena poza startem)', async ({
  browser,
}, testInfo) => {
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  const przedOtwarciem = await page.evaluate(() => performance.getEntriesByType('resource').length);
  await wejscie(page).click();
  await expect(lista(page)).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => performance.getEntriesByType('resource').length))
    .toBeGreaterThan(przedOtwarciem); // dialog doczytuje się leniwie
  await kontekst.close();
  expect(js, `JS startowy: ${js} B`).toBeGreaterThan(0);
  expect(js, `JS startowy: ${js} B`).toBeLessThanOrEqual(490_000);
});
