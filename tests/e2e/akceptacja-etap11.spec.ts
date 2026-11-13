import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { tekstPdf } from './tekstPdf';

/*
 * E11-09 — test akceptacyjny etapu 11 (geoportal), szkic e2e: desktop + telefon, na wzorcu
 * `geoportal-dzialka` (działka z origin2180, dom, taras, drzewa, ogrodzenie) i oczekiwanych z
 * `geoportal-licz.py` (bez kodu aplikacji). Odpowiedzi /api/gis z fikstur (kafel `kafel-a.jpg`, NMT =
 * powierzchnia z opisu wzorca, plan `mpzp-info-tabela.html`); przeglądarka nie łączy się z `*.gov.pl`.
 * Ścieżka: plik projektu → „Zdjęcie i teren” → zdjęcie, warstwice i liczby terenu w rzucie → teren,
 * dom na rzędnej i tekstura w 3D → plan z mapy → wstawienie z migawką → Cofnij / Ponów → zapis i odczyt
 * pliku (plik bez danych geoportalu) → offline z pamięci → JS startowy ≤ 487 271 B.
 * Dalej: pomiar na zdjęciu (bok = bok z ULDK, pole = pole działki, plik bajt w bajt), PDF ze zdjęciem
 * (atrybucja i zastrzeżenia w tekście PDF, bez opcji — bez nich), spacer po stoku (oko = teren + 1650 mm
 * wg powierzchni wzorca), zrzut porównawczy terenu 3D (tolerancja jak w scena3d-zrzuty), 503 (edycja
 * działa) i wyłącznik. Czas aplikacji jest ustalony (`page.clock`), więc daty w asercjach są stałe.
 * Zrzuty wzorcowe terenu 3D (`akceptacja-etap11.spec.ts-snapshots/`) wygenerowano świadomie:
 * `npx playwright test akceptacja-etap11 -g zrzut --update-snapshots` na SwiftShader (jak scena3d-zrzuty).
 */

interface Wzorzec {
  origin2180: [number, number];
  north: number;
  powierzchnia: {
    nRef: number;
    spadekMmNa1m: number;
    garb: { e: number; n: number; wysokosc: number; promien: number };
  };
  teren: {
    warstwice: { otwarte: number; zamkniete: number }[];
    roznica: { roznicaMm: number };
    spadek: { sredniSetne: number; najwiekszySetne: number; kierunekGeograficznySetne: number };
    bazaScenyMm: number;
    poziomDomuWzgledemBazyMm: number;
    poziomTarasuWzgledemBazyMm: number;
    posadowienieDomuMm: number;
    posadowienieTarasuMm: number;
  };
  planZMapy: { zapytanie: string; reference: string; date: string; punkt2180Mm: [number, number] };
}
const W = JSON.parse(
  readFileSync('tests/wzorcowe/geoportal-dzialka.geoportal.json', 'utf8'),
) as Wzorzec;
const PLIK = readFileSync('tests/wzorcowe/geoportal-dzialka.planer.json');
const KAFEL = readFileSync('tests/fikstury/gis/kafel-a.jpg');
const PLANY = (
  JSON.parse(readFileSync('tests/fikstury/gis/mpzp-oczekiwane.json', 'utf8')) as Record<
    string,
    { plany: unknown[] }
  >
)['mpzp-info-tabela.html']?.plany;
const ZRODLA = JSON.parse(readFileSync('dane/gis/zrodla.json', 'utf8')) as {
  zrodla: { id: string; atrybucja: string }[];
  zastrzezeniaPdf: { rysunek: string; granicaUldk: string; terenOrientacyjny: string };
};
const ZASTRZEZENIA = ZRODLA.zastrzezeniaPdf;
/** Tolerancja wysokości oka względem wzorca (mm): NMT interpolowany dwuliniowo z węzłów co 1 m. */
const TOLERANCJA_OKA_MM = 150;
/** Stały „dzisiaj” aplikacji (page.clock) — data pobrania w tekstach UI i PDF. */
const DATA = '2026-11-13';
const dzisiaj = () => DATA;
const atrybucja = (id: string) =>
  (ZRODLA.zrodla.find((z) => z.id === id)?.atrybucja ?? '').replaceAll('{dataPobrania}', dzisiaj());

/** Powierzchnia z opisu we wzorcu (mm n.p.m.) — ta sama, z której Python liczył oczekiwane. */
function powierzchnia(e: number, n: number): number {
  const { nRef, spadekMmNa1m, garb } = W.powierzchnia;
  const r = Math.hypot(e - garb.e, n - garb.n);
  const bump = Math.max(0, Math.round(garb.wysokosc - (r * garb.wysokosc) / garb.promien));
  return 150_000 - spadekMmNa1m * Math.floor((n - nRef) / 1000) + bump;
}
const metry2 = (mm: number) => (mm / 1000).toFixed(2).replace('.', ',');
const procent = (setne: number) => `${(setne / 100).toFixed(2).replace('.', ',')} %`;
const KIERUNKI = [
  'północ',
  'północny wschód',
  'wschód',
  'południowy wschód',
  'południe',
  'południowy zachód',
  'zachód',
  'północny zachód',
];
const kierunek = (setne: number) => KIERUNKI[Math.floor(setne / 4500 + 0.5) % 8] as string;

async function podlacz(page: Page, stalyCzas = true) {
  // (spacer liczy kroki z zegara — tam czas płynie normalnie)
  if (stalyCzas) await page.clock.setFixedTime(new Date(`${DATA}T10:00:00Z`));
  const zadania: string[] = [];
  const inne: string[] = [];
  page.on('request', (r) => {
    if (/\.gov\.pl/.test(new URL(r.url()).hostname)) inne.push(r.url());
  });
  await page.route('**/api/gis**', (r) => {
    const url = r.request().url();
    zadania.push(url);
    const q = new URL(url).searchParams;
    const usluga = q.get('usluga');
    if (usluga === 'orto') return r.fulfill({ contentType: 'image/jpeg', body: KAFEL });
    if (usluga === 'mpzp-info') return r.fulfill({ json: { ok: true, plany: PLANY } });
    const e0 = Math.round(Number(q.get('e0')) * 1000);
    const n0 = Math.round(Number(q.get('n0')) * 1000);
    const krok = Math.round(Number(q.get('krok')) * 1000);
    const [kol, wie] = [Number(q.get('kolumny')), Number(q.get('wiersze'))];
    const h: number[] = [];
    for (let j = 0; j < wie; j++)
      for (let i = 0; i < kol; i++) h.push(powierzchnia(e0 + i * krok, n0 + j * krok));
    return r.fulfill({
      json: {
        ok: true,
        siatka: {
          e0Mm: e0,
          n0Mm: n0,
          krokMm: krok,
          kolumny: kol,
          wiersze: wie,
          h,
          uklad: 'PL-EVRF2007-NH',
        },
      },
    });
  });
  return { zadania, inne };
}

async function wczytaj(page: Page, tresc: Buffer | string = PLIK) {
  await expect(page.getByTestId('wybor-pliku')).toBeAttached();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'geoportal-dzialka.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}

const panel = (page: Page) => page.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' });
const sekcjaPlanu = (page: Page) => page.getByRole('region', { name: 'Plan miejscowy / WZ' });
const wiersze = (page: Page) => page.getByTestId('geoportal-atrybucja-wiersz');

async function otworzIPobierz(page: Page, adres = '/', stalyCzas = true) {
  const siec = await podlacz(page, stalyCzas);
  await page.goto(adres);
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytaj(page);
  const przed = await zapiszTekst(page);
  await panel(page).getByRole('button', { name: 'Pobierz zdjęcie i teren' }).click();
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('warstwica').first()).toBeAttached();
  return { siec, przed };
}

interface Haki {
  klatki: unknown[];
  jakosc: { poziom: number };
  terenNmt: {
    aktywny: boolean;
    bazaMm: number | null;
    podloza: { id: string; poziomMm: number }[];
    tekstura: { zywych: number };
  };
  ustawPoziom(p: number): void;
}
const scena = <T>(page: Page, f: (h: Haki) => T) =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;

test('zdjęcie i warstwice w rzucie: atrybucja, liczby terenu = wzorzec, plik projektu bez zmian', async ({
  page,
}) => {
  const { siec, przed } = await otworzIPobierz(page);

  // Zdjęcie pod granicą; atrybucja z danych (pełny tekst, z datą pobrania).
  const kolejnosc = await page.evaluate(() => {
    const z = document.querySelector('[data-testid="geoportal-zdjecie"]');
    const g = document.querySelector('[data-testid="dzialka"]');
    return !!z && !!g && !!(z.compareDocumentPosition(g) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  expect(kolejnosc).toBe(true);
  expect((await wiersze(page).allTextContents()).join(' ')).toBe(
    `${atrybucja('orto')} ${atrybucja('nmt')}`,
  );

  // Warstwice: tyle linii, ile w wzorcu (otwarte + zamknięte na każdym poziomie).
  const linie = W.teren.warstwice.reduce((s, w) => s + w.otwarte + w.zamkniete, 0);
  await expect(page.getByTestId('warstwica')).toHaveCount(linie);

  // Liczby terenu z wzorca (mm → tekst interfejsu).
  await expect(page.getByTestId('geoportal-roznica')).toContainText(
    `Różnica wysokości w działce: ${metry2(W.teren.roznica.roznicaMm)} m`,
  );
  await expect(page.getByTestId('geoportal-spadek')).toHaveText(
    `Spadek średni ${procent(W.teren.spadek.sredniSetne)}, największy ${procent(W.teren.spadek.najwiekszySetne)}; teren opada w kierunku: ${kierunek(W.teren.spadek.kierunekGeograficznySetne)}`,
  );

  // Nic poza /api/gis; plik projektu bajt w bajt ten sam (dane geoportalu poza plikiem).
  expect(siec.inne).toEqual([]);
  expect(siec.zadania.length).toBeGreaterThan(0);
  expect(siec.zadania.every((u) => new URL(u).pathname === '/api/gis')).toBe(true);
  expect(await zapiszTekst(page)).toBe(przed);
});

test('3D: teren z NMT, tekstura zdjęcia i dom na rzędnej posadowienia', async ({ page }) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await otworzIPobierz(page);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await page.evaluate(() => (window as never as { __scena: Haki }).__scena.ustawPoziom(1));
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.terenNmt.tekstura.zywych === 1,
  );
  const t = await scena(page, (h) => h.terenNmt);
  expect(t.aktywny).toBe(true);
  expect(t.bazaMm).toBe(W.teren.bazaScenyMm);
  const poziom = (id: string) => t.podloza.find((p) => p.id === id)?.poziomMm;
  // Hak podaje posadowienie bezwzględnie (mm n.p.m.); względem bazy sceny — poziom z wzorca.
  expect(poziom('dom-1')).toBe(W.teren.posadowienieDomuMm);
  expect(poziom('taras-1')).toBe(W.teren.posadowienieTarasuMm);
  expect((poziom('dom-1') as number) - (t.bazaMm as number)).toBe(W.teren.poziomDomuWzgledemBazyMm);
  expect((poziom('taras-1') as number) - (t.bazaMm as number)).toBe(
    W.teren.poziomTarasuWzgledemBazyMm,
  );
  // Dom stoi na rzędnej posadowienia: dolna krawędź obwiedni w scenie (m) = poziom względem bazy.
  const dolDomu = await page.evaluate(() => {
    const k = (
      window as never as { __scena: { klatki: { obiekty: Record<string, { min: number[] }> }[] } }
    ).__scena.klatki;
    return k[k.length - 1]?.obiekty['dom-1']?.min[1];
  });
  expect(
    Math.abs((dolDomu as number) * 1000 - W.teren.poziomDomuWzgledemBazyMm),
  ).toBeLessThanOrEqual(1);
  expect(t.podloza.map((p) => p.id).sort()).toEqual(['dom-1', 'taras-1']);
  // Atrybucja zdjęcia w nakładce 3D (tekst z danych).
  // Nakładka sceny: źródła terenu i zdjęcia (NMT, potem ortofotomapa), każde z datą pobrania.
  await expect(page.getByTestId('atrybucja-geoportalu-3d')).toHaveText(
    `${atrybucja('nmt')} · ${atrybucja('orto')}`,
  );
  expect(bledy).toEqual([]);
});

test('plan z mapy: odczyt w punkcie środka działki, wstawienie z migawką, Cofnij i Ponów, zapis i odczyt', async ({
  page,
}) => {
  const { siec, przed } = await otworzIPobierz(page);
  await panel(page).getByRole('button', { name: 'Odczytaj z mapy planów' }).click();
  await expect(page.getByTestId('plan-mapa-symbol')).toHaveText('1MN');
  const zapytanie = siec.zadania.find((u) => u.includes('usluga=mpzp-info')) ?? '';
  expect(zapytanie).toContain(W.planZMapy.zapytanie);
  expect(siec.inne).toEqual([]);

  await page
    .getByTestId('plan-mapa-wynik')
    .getByRole('button', { name: 'Wstaw do formularza' })
    .click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Wstaw do formularza' }).click();
  const numer = sekcjaPlanu(page).getByLabel('Numer uchwały / decyzji');
  await expect(numer).toHaveValue(W.planZMapy.reference);
  await expect(sekcjaPlanu(page).getByLabel('Data uchwały / decyzji')).toHaveValue(
    W.planZMapy.date,
  );

  // Migawka przed wstawieniem jest w historii wersji.
  await page.getByRole('button', { name: 'Historia wersji' }).click();
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed wstawieniem planu miejscowego z mapy',
  );
  await page.keyboard.press('Escape');

  // Zmiana tylko w planie; plik po wstawieniu różni się od pierwotnego, ale nie zawiera danych geoportalu.
  const po = await zapiszTekst(page);
  expect(po).not.toBe(przed);
  expect(po).toContain(W.planZMapy.reference);
  expect(po).not.toMatch(/orto|nmt|mozaik|warstwic|geoportal/i);

  // Jedno Cofnij przywraca stan sprzed wstawienia (plik bajt w bajt), Ponów — stan po.
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  // bez planu formularz nie ma pól ustaleń (jak przed wstawieniem)
  await expect(numer).toHaveCount(0);
  expect(await zapiszTekst(page)).toBe(przed);
  await page.getByRole('button', { name: /^Ponów/ }).click();
  await expect(numer).toHaveValue(W.planZMapy.reference);
  expect(await zapiszTekst(page)).toBe(po);

  // Odczyt zapisanego pliku: te same wartości, a ponowny zapis jest identyczny.
  await wczytaj(page, po);
  await expect(numer).toHaveValue(W.planZMapy.reference);
  expect(await zapiszTekst(page)).toBe(po);
});

test('offline po pobraniu: zdjęcie i teren z pamięci z napisem o dacie, bez żądań', async ({
  page,
  context,
}) => {
  const { siec } = await otworzIPobierz(page);
  const zapytania = siec.zadania.length;
  await context.setOffline(true);
  await panel(page).getByRole('button', { name: 'Odśwież zdjęcie i teren' }).click();
  await expect(page.getByTestId('geoportal-opis-stanu')).toHaveText(
    `Offline — pokazuję zapisane dane z dnia ${dzisiaj()}`,
  );
  await expect(page.getByTestId('geoportal-mozaika')).toBeAttached();
  await expect(page.getByTestId('warstwica').first()).toBeAttached();
  await expect(page.getByTestId('geoportal-roznica')).toContainText(
    `Różnica wysokości w działce: ${metry2(W.teren.roznica.roznicaMm)} m`,
  );
  expect(siec.zadania.length).toBe(zapytania);
  expect(siec.inne).toEqual([]);
  await context.setOffline(false);
});

test('budżet: JS startowy ≤ 487 271 B (zero bajtów netto po etapie 11; geoportal poza startem)', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(120_000);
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
  await kontekst.close();
  expect(js, `JS startowy: ${js} B`).toBeGreaterThan(0);
  expect(js, `JS startowy: ${js} B`).toBeLessThanOrEqual(490_000);
  // Cel liczymy sumą plików z `dist/index.html` (script + modulepreload) w buildzie PRODUKCYJNYM — jak
  // w akceptacja-etap19 (build e2e ma haki testowe i jest większy o ok. 0,3 kB).
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-${testInfo.project.name}-`));
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    487_271,
  );
});

/** Narożniki granicy (ścieżka „dzialka”) we współrzędnych strony — rzut musi być widoczny. */
async function naroza(page: Page): Promise<[number, number][]> {
  const rzut = page.getByTestId('rzut');
  await rzut.scrollIntoViewIfNeeded();
  const ramka = await rzut.boundingBox();
  const d = (await page.getByTestId('dzialka').getAttribute('d')) ?? '';
  const liczby = (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  const pary: [number, number][] = [];
  for (let i = 0; i + 1 < liczby.length; i += 2) {
    pary.push([
      (ramka?.x ?? 0) + (liczby[i] as number),
      (ramka?.y ?? 0) + (liczby[i + 1] as number),
    ]);
  }
  return pary;
}

test('pomiar na zdjęciu: bok = bok z ULDK, pole = pole działki, plik bajt w bajt', async ({
  page,
  isMobile,
}) => {
  const { przed } = await otworzIPobierz(page);
  const opis = page.getByTestId('pomiar-opis');
  const klik = async (n: number) => {
    const p = (await naroza(page))[n] as [number, number];
    if (isMobile) await page.touchscreen.tap(p[0], p[1]);
    else await page.mouse.click(p[0], p[1]);
  };
  await panel(page).getByRole('button', { name: 'Zmierz długość' }).click();
  await klik(0);
  await klik(1);
  // przyciąganie do narożników: różnica względem boku granicy dokładnie 0,00 %
  await expect(opis).toContainText('różnica 0,00 %');
  await panel(page).getByRole('button', { name: 'Zakończ pomiar' }).click();

  const naroz = await naroza(page);
  await panel(page).getByRole('button', { name: 'Zmierz pole' }).click();
  for (let n = 0; n < naroz.length; n++) await klik(n);
  const polaDzialki = (await page.getByTestId('pole-dzialki').innerText()).replace(/\s+/g, ' ');
  const pole = /([\d\s]+,\d{2}) m²/.exec(polaDzialki)?.[1]?.trim() ?? '';
  await expect(opis).toContainText(`Pole: ${pole} m²`);
  expect(await zapiszTekst(page)).toBe(przed);
});

test('PDF ze zdjęciem: atrybucja i zastrzeżenia w tekście, bez opcji — bez nich', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'desktop', 'Pobieranie sprawdzamy na desktopie.');
  await otworzIPobierz(page);
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  const eksport = page.getByTestId('panel-eksportu-pdf');
  const pobierzPdf = async () => {
    const pobranie = page.waitForEvent('download');
    await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
    return readFileSync((await (await pobranie).path()) ?? '');
  };
  const bez = (t: string) => t.replace(/\s+/g, '');
  const opcja = eksport.getByLabel('Dołącz zdjęcie i warstwice');
  await expect(opcja).not.toBeChecked();
  const bezOpcji = bez(await tekstPdf(await pobierzPdf()));
  expect(bezOpcji).not.toContain(bez(atrybucja('orto')));
  expect(bezOpcji).not.toContain(bez(ZASTRZEZENIA.rysunek));
  await opcja.check();
  const zOpcja = bez(await tekstPdf(await pobierzPdf()));
  for (const t of [
    atrybucja('orto'),
    atrybucja('nmt'),
    ZASTRZEZENIA.rysunek,
    ZASTRZEZENIA.granicaUldk,
    ZASTRZEZENIA.terenOrientacyjny,
  ]) {
    expect(zOpcja).toContain(bez(t));
  }
});

/** Otwiera 3D z danymi z panelu, stały poziom jakości (bez adaptacji) i spokojna scena. */
async function scena3dZTerenem(page: Page, stalyCzas = true) {
  await otworzIPobierz(page, '/?diagnostyka=1', stalyCzas);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  const diag = page.getByTestId('diagnostyka-3d');
  const szczegoly = diag.getByRole('button', { name: 'Szczegóły', exact: true });
  if ((await szczegoly.getAttribute('aria-expanded')) !== 'true') await szczegoly.click();
  await diag.getByRole('checkbox', { name: 'Adaptacja jakości' }).uncheck();
  await szczegoly.click();
  await page.evaluate(() => (window as never as { __scena: Haki }).__scena.ustawPoziom(2));
  await page.waitForFunction(
    () => (window as never as { __scena: Haki }).__scena.terenNmt.tekstura.zywych === 1,
  );
}

test('zrzut porównawczy terenu 3D (NMT + zdjęcie, dom na rzędnej)', async ({ page }) => {
  test.setTimeout(120_000);
  await scena3dZTerenem(page);
  await page.getByRole('button', { name: 'Dopasuj widok', exact: true }).click();
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 100 && stale < 4; i++) {
    await page.waitForTimeout(250);
    const numer = await scena(
      page,
      (h) => (h.klatki as { numer: number }[])[h.klatki.length - 1]?.numer ?? 0,
    );
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się').toBeGreaterThanOrEqual(4);
  await expect(page.getByTestId('scena-3d')).toHaveScreenshot('teren-nmt-orbita.png', {
    mask: ['diagnostyka-3d', 'scena-3d-status', 'joystick'].map((id) => page.getByTestId(id)),
    maxDiffPixelRatio: 0.02,
    animations: 'disabled',
  });
});

test('spacer po stoku: oko = teren + 1650 mm wg powierzchni wzorca, pod górę wyżej niż na starcie', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await scena3dZTerenem(page, false);
  await page.getByRole('button', { name: 'Spacer', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Zakończ spacer' })).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as never as { __scena?: { spacer: unknown } }).__scena?.spacer),
  );
  const baza = (await scena(page, (h) => h.terenNmt.bazaMm)) as number;
  const probka = async () => {
    const st = (await page.evaluate(() => {
      const h = (
        window as never as {
          __scena: { spacer: { pozycja: [number, number] }; kamera: { pozycja: number[] } };
        }
      ).__scena;
      return { p: h.spacer.pozycja, oko: (h.kamera.pozycja[1] as number) * 1000 };
    })) as { p: [number, number]; oko: number };
    // powierzchnia wzorca w punkcie działki (mm n.p.m.) → względem bazy sceny
    const teren = powierzchnia(W.origin2180[0] + st.p[0], W.origin2180[1] + st.p[1]) - baza;
    return { oko: st.oko, odchylka: Math.abs(st.oko - (teren + 1650)), p: st.p };
  };
  const odleglosc = (a: [number, number], b: [number, number]) =>
    Math.hypot(a[0] - b[0], a[1] - b[1]);
  const start = await probka();
  expect(start.odchylka).toBeLessThanOrEqual(TOLERANCJA_OKA_MM);
  // Marsz do `mm` albo do przeszkody (dom, ogrodzenie zatrzymują pieszego) — najwyżej 6 s.
  const idz = async (klawisz: string, mm: number, od: [number, number]) => {
    await page.keyboard.down('Shift');
    await page.keyboard.down(klawisz);
    await page
      .waitForFunction(
        ([x, y, dl]) => {
          const p = (window as never as { __scena: { spacer: { pozycja: [number, number] } } })
            .__scena.spacer.pozycja;
          return Math.hypot(p[0] - (x as number), p[1] - (y as number)) > (dl as number);
        },
        [od[0], od[1], mm],
        { timeout: 6000 },
      )
      .catch(() => undefined);
    await page.keyboard.up(klawisz);
    await page.keyboard.up('Shift');
    return probka();
  };
  // Do przodu i do tyłu: kierunek „pod górę” zależy od ustawienia pieszego, więc sprawdzamy oba.
  const przod = await idz('KeyW', 3000, start.p);
  expect(przod.odchylka).toBeLessThanOrEqual(TOLERANCJA_OKA_MM);
  const tyl = await idz('KeyS', odleglosc(przod.p, start.p) + 3000, przod.p);
  expect(tyl.odchylka).toBeLessThanOrEqual(TOLERANCJA_OKA_MM);
  expect(odleglosc(przod.p, start.p) + odleglosc(tyl.p, przod.p)).toBeGreaterThan(1500);
  const oka = [start.oko, przod.oko, tyl.oko];
  expect(Math.max(...oka) - Math.min(...oka)).toBeGreaterThan(100);
});

test('503 geoportalu: komunikat, edycja projektu działa', async ({ page }) => {
  await page.clock.setFixedTime(new Date(`${DATA}T10:00:00Z`));
  await page.route('**/api/gis**', (r) =>
    r.fulfill({
      status: 503,
      json: { ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } },
    }),
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytaj(page);
  await panel(page).getByRole('button', { name: 'Pobierz zdjęcie i teren' }).click();
  await expect(page.getByTestId('geoportal-blad')).toContainText(
    'Usługa geoportalu jest niedostępna',
  );
  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.getByRole('button', { name: /^garaż „garaz-/ }).first()).toBeVisible();
  await expect(page.getByTestId('geoportal-zdjecie')).toHaveCount(0);
});

test('wyłącznik GEOPORTAL_WLACZONY = false: brak sekcji, odczytu planu i opcji PDF', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (
      window as unknown as { __PLANER_GEOPORTAL_WLACZONY__: boolean }
    ).__PLANER_GEOPORTAL_WLACZONY__ = false;
  });
  const siec = await podlacz(page);
  await page.goto('/');
  await expect(page.getByTestId('wybor-podkladu')).toBeAttached();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Odczytaj z mapy planów' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Eksport PDF' }).click();
  await expect(
    page.getByTestId('panel-eksportu-pdf').getByLabel('Dołącz raport zgodności'),
  ).toBeVisible();
  await expect(
    page.getByTestId('panel-eksportu-pdf').getByLabel('Dołącz zdjęcie i warstwice'),
  ).toHaveCount(0);
  expect(siec.zadania).toEqual([]);
});
