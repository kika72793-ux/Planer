import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  klawiaturaEkranowa,
  przeciagnij,
  sesjaDotyku,
  srodekElementu,
  stuknij,
  szczypnij,
  type Punkt,
} from './dotyk';
import { klikNaglowka, otworzMenu } from './naglowek';

/*
 * E20-06 — test akceptacyjny etapu 20 („Planer w kieszeni”), profile `telefon` i `tablet`, każdy
 * w układzie pionowym i poziomym (4 układy), na wzorcu `budowa-dom-pietrowy`:
 *  instalacja (podstawione `beforeinstallprompt`) → „Przygotuj do pracy bez sieci” → offline →
 *  rzut: szczypanie, przesuw, przeciągnięcie domu (dokładnie 1 operacja) → obrót ekranu (rzut nie
 *  przemontowany, stan zachowany) → pole liczbowe działki przy klawiaturze ekranowej → 3D: szczypanie
 *  i zaznaczenie stuknięciem → notatnik: zdjęcie z pliku wzorcowego (bez EXIF) → udostępnienie PDF
 *  (podstawka Web Share) → przeładowanie offline → projekt i zdjęcie zachowane, zapis i odczyt pliku
 *  bez zmian względem wzorca (poza zmianami z operacji). Na końcu budżet JS startowego.
 * Gesty przez CDP (Chromium); na desktopie spec się pomija (warunek urządzenia).
 */

const NAZWA = 'budowa-dom-pietrowy';
const TEKST_WZORCA = readFileSync(
  new URL(`../wzorcowe/${NAZWA}.planer.json`, import.meta.url),
  'utf8',
);
const WZORZEC = JSON.parse(TEKST_WZORCA) as Zapisany;
const GENERATOR = join(process.cwd(), 'tests/wzorcowe/zdjecia/generuj.mjs');
const DOM = 'dom-1';
const OBRYS = `[data-testid="obiekt"][data-id="${DOM}"] [data-testid="obrys-obiektu"]`;

interface Zapisany {
  objects: { id: string; pos: [number, number] }[];
  history: { op: { type: string; id?: string; to?: [number, number] } }[];
  construction: { journal: { id: string; text: string; photos: string[] }[] };
  [klucz: string]: unknown;
}
interface Generator {
  zrobJpeg(o: { szerokosc: number; wysokosc: number; orientacja?: number }): Buffer;
}
interface Udostepniony {
  nazwa: string;
  typ: string;
  rozmiar: number;
  naglowek: string;
}
interface Klatka {
  zaznaczone: string[];
}
type Trojka = [number, number, number];
interface Kamera {
  pozycja: Trojka;
  cel: Trojka;
}
type Scena = {
  klatki: Klatka[];
  kamera: Kamera;
  punktEkranu(id: string): [number, number] | null;
};

const UKLADY = [
  { nazwa: 'pionowo', obrot: false },
  { nazwa: 'poziomo', obrot: true },
] as const;

/* ---------- pomocnicy ---------- */

const rzut = (page: Page) => page.getByTestId('rzut');
const notatnik = (page: Page) => page.getByTestId('notatnik-budowy');
const formularz = (page: Page) => notatnik(page).getByTestId('formularz-wpisu');
const wpisy = (page: Page) => notatnik(page).getByTestId('wpis');

const skala = async (page: Page) => Number(await rzut(page).getAttribute('data-skala'));
const srodekDomu = (page: Page) => srodekElementu(page.locator(OBRYS));

/** Punkt rzutu, w którym dotyk trafia w dom (środek zasłaniają ściany działowe innych obiektów). */
async function punktChwytuDomu(page: Page): Promise<Punkt> {
  const p = await page.locator(OBRYS).evaluate((el, id) => {
    const r = el.getBoundingClientRect();
    for (let y = r.top + 6; y < r.bottom - 6; y += 6) {
      for (let x = r.left + 6; x < r.right - 6; x += 6) {
        const e = document.elementFromPoint(x, y);
        if (e?.closest('[data-testid="obiekt"]')?.getAttribute('data-id') === id) return { x, y };
      }
    }
    return null;
  }, DOM);
  if (!p) throw new Error('brak punktu chwytu na domu');
  return p;
}

/** Liczba zmian w historii z panelu (rozwija go, gdy jest zwinięty). */
async function zmianWHistorii(page: Page, n: number) {
  const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
  if (await rozwin.isVisible()) await rozwin.click();
  await expect(page.getByText(`zmian w historii: ${n}`).first()).toBeVisible();
}

async function zwinPanel(page: Page) {
  const zwin = page.getByRole('button', { name: 'Zwiń panel' });
  if (await zwin.isVisible()) await zwin.click();
}

async function wczytajPlik(page: Page, nazwa: string, tresc: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: nazwa,
    mimeType: 'application/json',
    buffer: Buffer.from(tresc),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

/** „Zapisz plik”: potwierdzenie RODO (plik ma wykonawców i notatnik), zamknięcie okna „Udostępnij”. */
async function zapisz(page: Page): Promise<{ tekst: string; dane: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const rodo = page.getByRole('alertdialog');
  await expect(rodo).toBeVisible();
  await rodo.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  const poZapisie = page.getByTestId('po-zapisie');
  await expect(poZapisie).toBeVisible();
  await poZapisie.getByRole('button', { name: 'Zamknij' }).click();
  await expect(poZapisie).toHaveCount(0);
  return { tekst, dane: JSON.parse(tekst) as Zapisany };
}

/** Podstawka `beforeinstallprompt` (po załadowaniu strony, liczy wywołania `prompt`). */
async function podstawInstalacje(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __prompty: number };
    w.__prompty = 0;
    window.addEventListener('load', () => {
      const e = new Event('beforeinstallprompt', { cancelable: true });
      (e as unknown as { prompt: () => Promise<void> }).prompt = () => {
        w.__prompty += 1;
        return Promise.resolve();
      };
      window.dispatchEvent(e);
    });
  });
}

/** Podstawka Web Share: zapisuje nazwę, typ, rozmiar i pierwsze bajty przekazanego pliku. */
async function podstawUdostepnianie(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __udostepnione: unknown[] };
    w.__udostepnione = [];
    Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (dane: { files?: File[] }) => {
        for (const f of dane.files ?? []) {
          const naglowek = await f.slice(0, 5).text();
          w.__udostepnione.push({ nazwa: f.name, typ: f.type, rozmiar: f.size, naglowek });
        }
      },
    });
  });
}

const udostepnione = (page: Page) =>
  page.evaluate(
    () => (window as unknown as { __udostepnione: Udostepniony[] }).__udostepnione ?? [],
  );

const kamera = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: Scena }).__scena.kamera);
const dystans = (a: Trojka, b: Trojka) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const odleglosc = (k: Kamera) => dystans(k.pozycja, k.cel);
const zaznaczone3D = (page: Page) =>
  page.evaluate(() => {
    const k = (window as never as { __scena: Scena }).__scena.klatki;
    return (k[k.length - 1] as Klatka).zaznaczone;
  });

async function stabilnaKamera(page: Page) {
  let poprzednia = '';
  for (let i = 0; i < 80; i++) {
    await page.waitForTimeout(150);
    const k = await kamera(page);
    const teraz = JSON.stringify([...k.pozycja, ...k.cel].map((v) => Math.round(v * 20)));
    if (teraz === poprzednia) return;
    poprzednia = teraz;
  }
  throw new Error('kamera się nie ustabilizowała');
}

/** Pole całe w widocznym obszarze i nieprzykryte (jak w `mobilne-klawiatura.spec.ts`). */
const widoczneINieprzykryte = (pole: Locator) =>
  pole.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const v = window.visualViewport;
    const wys = v ? v.height : window.innerHeight;
    if (r.top < 0 || r.bottom > wys + 0.5 || r.left < 0 || r.right > window.innerWidth + 0.5) {
      return false;
    }
    const wierzch = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return wierzch === el || (wierzch !== null && el.contains(wierzch));
  });

/**
 * Punkt sceny, w którym oba palce (±odstęp / 2) trafiają w płótno, a nie w nakładki z przyciskami.
 * Na telefonie poziomo scena ma ok. 190 px wysokości i prawie całą zasłaniają nakładki, więc przy
 * braku miejsca na 60 px zmniejszamy odstęp palców.
 */
async function wolnyPunktSceny(page: Page): Promise<{ punkt: Punkt; odstep: number }> {
  for (const odstep of [60, 40, 28]) {
    const punkt = await page.getByTestId('scena-3d').evaluate((el, pol) => {
      const r = el.getBoundingClientRect();
      const wolny = (x: number, y: number) => document.elementFromPoint(x, y)?.tagName === 'CANVAS';
      for (let y = r.top + 2; y < r.bottom - 2; y += 2) {
        for (let x = r.left + 8 + pol; x < r.right - 8 - pol; x += 8) {
          if (wolny(x - pol, y) && wolny(x, y) && wolny(x + pol, y)) return { x, y };
        }
      }
      return null;
    }, odstep / 2);
    if (punkt) return { punkt, odstep };
  }
  throw new Error('brak wolnego punktu na scenie 3D');
}

/** Zdjęcia zapisane w IndexedDB: wymiary po zdekodowaniu i obecność metadanych w bajtach. */
const zapisaneZdjecia = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((ok, blad) => {
      const r = indexedDB.open('planer-dzialki-zdjecia');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => blad(r.error);
    });
    if (!db.objectStoreNames.contains('zdjecia')) return [];
    const wpisy = await new Promise<{ obraz: Blob }[]>((ok, blad) => {
      const r = db.transaction('zdjecia').objectStore('zdjecia').getAll();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => blad(r.error);
    });
    const wynik = [];
    for (const w of wpisy) {
      const tekst = Array.from(new Uint8Array(await w.obraz.arrayBuffer()), (b) =>
        String.fromCharCode(b),
      ).join('');
      const bmp = await createImageBitmap(w.obraz);
      wynik.push({
        szerokosc: bmp.width,
        wysokosc: bmp.height,
        exif: tekst.includes('Exif'),
        gps: tekst.includes('GPS'),
      });
    }
    return wynik;
  });

test.beforeEach(({ isMobile, browserName }) => {
  test.skip(!isMobile || browserName !== 'chromium', 'spec dotykowy (telefon, tablet; Chromium)');
});

/* ---------- scenariusz w czterech układach ---------- */

for (const uklad of UKLADY) {
  test(`akceptacja etapu 20: od instalacji po zapis pliku offline — ${uklad.nazwa}`, async ({
    page,
    context,
  }, testInfo) => {
    test.setTimeout(240_000);
    const start = page.viewportSize();
    if (!start) throw new Error('brak rozmiaru widoku');
    const pionowy = {
      width: Math.min(start.width, start.height),
      height: Math.max(start.width, start.height),
    };
    const poziomy = { width: pionowy.height, height: pionowy.width };
    const wyjsciowy = uklad.obrot ? poziomy : pionowy;
    const obrocony = uklad.obrot ? pionowy : poziomy;
    await page.setViewportSize(wyjsciowy);

    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
    await podstawInstalacje(page);
    await podstawUdostepnianie(page);
    const generator = (await import(pathToFileURL(GENERATOR).href)) as Generator;
    const cdp = await sesjaDotyku(page);

    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await wczytajPlik(page, `${NAZWA}.planer.json`, TEKST_WZORCA);
    await expect(rzut(page)).toHaveAttribute('data-skala', /.+/);
    await zmianWHistorii(page, 0);

    // 1. Instalacja: podstawione zdarzenie → przycisk w pomocy → jedno wywołanie `prompt`.
    //    E23-17: na telefonie przycisk jest w arkuszu „Menu” (pomoc: „Pomoc i dane”), na tablecie w pomocy.
    const pomoc = page.getByRole('region', { name: 'Skróty klawiaturowe' });
    const naTelefonie = await page.getByRole('button', { name: 'Menu', exact: true }).isVisible();
    if (naTelefonie) await otworzMenu(page);
    else {
      await klikNaglowka(page, 'Skróty');
      await expect(pomoc).toBeVisible();
    }
    const instaluj = page.getByRole('button', { name: 'Zainstaluj aplikację' });
    await expect(instaluj).toBeVisible();
    await instaluj.click();
    await expect
      .poll(() => page.evaluate(() => (window as never as { __prompty: number }).__prompty))
      .toBe(1);
    await expect(instaluj).toBeHidden();
    if (naTelefonie) {
      await klikNaglowka(page, 'Skróty');
      await expect(pomoc).toBeVisible();
    }

    // 2. „Przygotuj do pracy bez sieci” → gotowe → sieć wyłączona.
    const offline = page.getByTestId('praca-offline');
    await offline.getByRole('button', { name: /^Przygotuj do pracy bez sieci/ }).click();
    await expect(offline.getByRole('status')).toContainText('Gotowe', { timeout: 60_000 });
    await context.setOffline(true);

    // 3. Rzut: szczypanie i przesuw (0 operacji), przeciągnięcie domu (dokładnie 1 operacja).
    await klikNaglowka(page, 'Skróty');
    await expect(pomoc).toBeHidden();
    await page.waitForTimeout(500);
    const pudelko = await rzut(page).boundingBox();
    if (!pudelko) throw new Error('brak rzutu');
    const c: Punkt = { x: pudelko.x + pudelko.width / 2, y: pudelko.y + pudelko.height / 2 };
    const s0 = await skala(page);
    await szczypnij(cdp, c, 1.5, { odstep: 100 });
    await expect.poll(async () => (await skala(page)) / s0).toBeGreaterThan(1.4);
    await szczypnij(cdp, c, 1 / 1.5, { odstep: 100 });
    await expect.poll(async () => Math.abs((await skala(page)) / s0 - 1)).toBeLessThan(0.05);
    await zmianWHistorii(page, 0);

    await page.locator(`[aria-label="Obiekty"] [data-obiekt-id="${DOM}"]`).click();
    await zwinPanel(page);
    await expect(page.locator(OBRYS)).toBeVisible();
    const srodekPrzed = await srodekDomu(page);
    const przed = await punktChwytuDomu(page);
    await przeciagnij(cdp, przed, { x: przed.x + 40, y: przed.y + 20 }, 10);
    await zmianWHistorii(page, 1);
    await zwinPanel(page);
    await expect
      .poll(async () => {
        const po = await srodekDomu(page);
        return Math.hypot(po.x - srodekPrzed.x, po.y - srodekPrzed.y);
      }, 'dom się przesunął')
      .toBeGreaterThan(5);

    // 4. Obrót ekranu: rzut nie przemontowany, zaznaczenie i historia zachowane.
    await page.evaluate((o) => {
      (window as unknown as { __rzut: Element | null }).__rzut = document.querySelector(o);
    }, '[data-testid="rzut"]');
    const rozwin = page.getByRole('button', { name: 'Rozwiń panel' });
    if (await rozwin.isVisible()) await rozwin.click();
    const panelObiektu = page.getByTestId('panel-obiektu');
    await expect(panelObiektu).toBeVisible();
    const pole = panelObiektu.locator('input:not([type=checkbox]):not([type=radio])').first();
    await pole.focus();
    // Sekcje panelu doczytują się leniwie — porównujemy treść już ustaloną.
    let opis = '';
    await expect
      .poll(
        async () => {
          const teraz = await panelObiektu.innerText();
          const stala = teraz === opis;
          opis = teraz;
          return stala;
        },
        { intervals: [500] },
      )
      .toBe(true);
    for (const rozmiar of [obrocony, wyjsciowy]) {
      await page.setViewportSize(rozmiar);
      await page.waitForTimeout(300);
      await expect(page.getByTestId('dzialka')).toBeVisible();
      await expect(panelObiektu).toBeVisible();
      expect(await panelObiektu.innerText()).toBe(opis);
      await expect(pole).toBeFocused();
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __rzut: Element | null }).__rzut ===
            document.querySelector('[data-testid="rzut"]'),
        ),
        'rzut przemontowany po obrocie',
      ).toBe(true);
      await zmianWHistorii(page, 1);
    }

    // 5. Zakładka działki: pole liczbowe widoczne mimo klawiatury ekranowej.
    if (await rozwin.isVisible()) await rozwin.click();
    const bok = page.getByLabel(/^Bok 1–2/);
    await bok.scrollIntoViewIfNeeded();
    await bok.focus();
    await klawiaturaEkranowa(page, 0.55);
    await expect(bok).toBeFocused();
    await expect(page.locator('html')).toHaveClass(/klawiatura/);
    await expect.poll(() => widoczneINieprzykryte(bok)).toBe(true);
    await klawiaturaEkranowa(page, 1);
    await expect(page.locator('html')).not.toHaveClass(/klawiatura/);
    await zmianWHistorii(page, 1);

    // 6. Scena 3D (offline, z pamięci): szczypanie zmienia odległość kamery, stuknięcie zaznacza dom.
    await zwinPanel(page);
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('widok-3d-blad')).toHaveCount(0);
    await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
    await page.waitForFunction(
      () => (window as never as { __scena?: Scena }).__scena?.klatki.length,
    );
    await stabilnaKamera(page);
    const { punkt: srodek3D, odstep: odstep3D } = await wolnyPunktSceny(page);
    const odl0 = odleglosc(await kamera(page));
    await szczypnij(cdp, srodek3D, 2, { odstep: odstep3D });
    await expect.poll(async () => odleglosc(await kamera(page))).toBeLessThan(odl0 * 0.9);
    await stabilnaKamera(page);
    // Zaznaczenie z rzutu (dom) zdejmujemy, żeby stuknięcie było dowodem: najpierw puste, potem dom.
    await page.keyboard.press('Escape');
    await expect.poll(() => zaznaczone3D(page)).toEqual([]);
    const punkt = await page.evaluate(
      (id) => (window as never as { __scena: Scena }).__scena.punktEkranu(id),
      DOM,
    );
    expect(punkt, 'punkt ekranu domu').not.toBeNull();
    const cel: Punkt = {
      x: (punkt as [number, number])[0],
      y: (punkt as [number, number])[1] + 12,
    };
    const pod = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x as number, y as number)?.tagName ?? 'brak',
      [cel.x, cel.y],
    );
    expect(pod, 'dom w scenie 3D nie jest zasłonięty nakładką z przyciskami').toBe('CANVAS');
    await stuknij(cdp, cel);

    await expect(page.getByTestId('panel-obiektu')).toContainText('Dom');
    await expect.poll(() => zaznaczone3D(page)).toEqual([DOM]);
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await zmianWHistorii(page, 1);

    // 7. Notatnik: zdjęcie z pliku wzorcowego (z EXIF i GPS) → zapisane bez metadanych.
    const zrodlo = generator.zrobJpeg({ szerokosc: 4000, wysokosc: 3000, orientacja: 6 });
    expect(zrodlo.includes('Exif') && zrodlo.includes('GPS'), 'plik wzorcowy niesie EXIF').toBe(
      true,
    );
    await expect(notatnik(page)).toBeVisible();
    const wpisowPrzed = await wpisy(page).count();
    expect(wpisowPrzed).toBe(WZORZEC.construction.journal.length);
    await formularz(page).getByTestId('zdjecie-aparat').setInputFiles({
      name: 'IMG_0001.jpg',
      mimeType: 'image/jpeg',
      buffer: zrodlo,
    });
    await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
    await formularz(page).getByLabel('Treść wpisu').fill('Zdjęcie z telefonu bez sieci');
    await formularz(page).getByRole('button', { name: 'Dodaj wpis' }).click();
    await expect(wpisy(page)).toHaveCount(wpisowPrzed + 1);
    expect(await zapisaneZdjecia(page)).toEqual([
      { szerokosc: 1536, wysokosc: 2048, exif: false, gps: false },
    ]);

    // 8. Udostępnienie PDF rzutu (podstawka Web Share), offline.
    await klikNaglowka(page, 'Eksport PDF');
    const panelPdf = page.getByTestId('panel-eksportu-pdf');
    await expect(panelPdf).toBeVisible();
    await panelPdf.getByRole('button', { name: 'Udostępnij PDF' }).click();
    await expect.poll(async () => (await udostepnione(page)).length).toBe(1);
    const [pdf] = await udostepnione(page);
    expect(pdf?.nazwa).toMatch(/\.pdf$/);
    expect(pdf?.typ).toBe('application/pdf');
    expect(pdf?.naglowek).toBe('%PDF-');
    expect(pdf?.rozmiar).toBeGreaterThan(1000);
    await panelPdf.getByRole('button', { name: 'Zamknij' }).click();

    // 9. Przeładowanie offline: projekt (autozapis) i zdjęcie zachowane.
    await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');
    await page.reload();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(notatnik(page)).toBeVisible();
    await expect(wpisy(page)).toHaveCount(wpisowPrzed + 1);
    await expect(wpisy(page).filter({ hasText: 'Zdjęcie z telefonu bez sieci' })).toHaveCount(1);
    await expect(
      wpisy(page).filter({ hasText: 'Zdjęcie z telefonu bez sieci' }).getByTestId('miniatura'),
    ).toBeVisible();
    expect(await zapisaneZdjecia(page)).toHaveLength(1);

    // 10. Zapis pliku: wzorzec + tylko zmiany z operacji (pozycja domu, nowy wpis); odczyt bez zmian.
    const zapis = await zapisz(page);
    const dom = zapis.dane.objects.find((o) => o.id === DOM);
    const domWzorca = WZORZEC.objects.find((o) => o.id === DOM);
    expect(dom?.pos.every(Number.isInteger), 'pozycja domu w całych mm').toBe(true);
    expect(dom?.pos).not.toEqual(domWzorca?.pos);
    const nowyWpis = zapis.dane.construction.journal.find(
      (w) => w.text === 'Zdjęcie z telefonu bez sieci',
    );
    expect(nowyWpis?.photos).toHaveLength(1);
    expect(nowyWpis?.photos[0]).toMatch(/^zdj-/);
    expect(zapis.tekst).not.toContain('data:');
    // Historia pliku: dokładnie dwie operacje — jedno przesunięcie domu (gesty widoku nic nie dodały)
    // i jeden wpis dziennika; przesunięcie kończy się w pozycji domu z pliku.
    expect(zapis.dane.history.map((h) => h.op.type)).toEqual(['move', 'setJournalEntry']);
    expect(zapis.dane.history[0]?.op).toMatchObject({ id: DOM, to: dom?.pos });
    // Normalizacja: pozycja domu i nowy wpis wracają do stanu wzorca — reszta musi być identyczna.
    const znormalizowany = structuredClone(zapis.dane);
    const zDom = znormalizowany.objects.find((o) => o.id === DOM);
    if (zDom && domWzorca) zDom.pos = domWzorca.pos;
    znormalizowany.history = [];
    znormalizowany.construction.journal = znormalizowany.construction.journal.filter(
      (w) => w.id !== nowyWpis?.id,
    );
    expect(znormalizowany).toEqual(WZORZEC);

    await wczytajPlik(page, 'zapis.planer.json', zapis.tekst);
    await expect(wpisy(page)).toHaveCount(wpisowPrzed + 1);
    expect((await zapisz(page)).dane).toEqual(zapis.dane);
    await context.setOffline(false);
    expect(bledy).toEqual([]);
    testInfo.annotations.push({ type: 'uklad', description: uklad.nazwa });
  });
}

/* ---------- budżet JS startowego ---------- */

test('budżet: JS startowy ≤ 487 271 B (bez zmian względem etapów 11–19)', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(180_000);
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
  // Cel liczymy sumą plików z `dist/index.html` w buildzie PRODUKCYJNYM (jak w akceptacja-etap18/19):
  // build e2e ma haki testowe i jest większy o ok. 0,3 kB.
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-e20-${testInfo.project.name}-`));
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
