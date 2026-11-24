import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { otworzMenu } from './naglowek';
import { expect, test, type Page } from '@playwright/test';
import {
  DZIALKA,
  cofnij,
  kreatorPierwszeOpcje,
  naglowek,
  otworzAsystenta,
  panel,
  podlacz,
  postep,
  powodyMigawek,
  przycisk,
  tresc,
  wejscie as wejscieAsystenta,
  wymiary,
  zapiszTekst,
  type Zapisany,
} from './asystentPomocnicze';

/*
 * E12-04 — test akceptacyjny etapu 12 (asystent prowadzący), desktop + telefon. Wzorzec
 * `tests/wzorcowe/asystent-od-zera.*`, oczekiwane z `asystent-od-zera-licz.py` (bez kodu aplikacji):
 * start → asystent (≤ 10 pytań) → dom na działce → 4 × Cofnij i 4 × Ponów → podsumowanie → „Co dalej?” →
 * plan budowy → pomoc panelu → poradnik → zapis i odczyt pliku (schemat 16, plik bez stanu rozmowy) →
 * offline (asystent z wymiarami działki, pomoc) → ULDK 503 → wyłączniki → żadnego żądania poza naszą
 * domeną (nasłuch w `podlacz`) → JS startowy ≤ 487 271 B.
 */

const czytaj = <T>(sciezka: string): T => JSON.parse(readFileSync(sciezka, 'utf8')) as T;
interface Wejscie {
  przyklad: string;
  fikstura: { plik: string; nazwa: string };
  identyfikator: string;
  odpowiedzi: { droga: number; plan: string; kreator: Record<string, string> };
}
interface Oczekiwane {
  liczbaEkranowZPytaniem: number;
  granica: number[][];
  bokDrogi: number;
  rodzajPlanu: string;
  ukladySpelniajaceKryteria: string[];
  uklady: Record<
    string,
    {
      dodawaneObiekty: string[];
      coDalej: Record<'ostrzezenia-0' | 'ostrzezenia-3', string[]>;
    }
  >;
}
const W = 'tests/wzorcowe/asystent-od-zera';
const wzorzec = czytaj<Wejscie>(`${W}.wejscie.json`);
const oczek = czytaj<Oczekiwane>(`${W}.oczekiwane.json`);
const przyklad = czytaj<{ site: { boundary: number[][] }; objects: { id: string }[] }>(
  wzorzec.przyklad,
);
const WKT =
  czytaj<{ nazwa: string; wkt: string }[]>(wzorzec.fikstura.plik).find(
    (f) => f.nazwa === wzorzec.fikstura.nazwa,
  )?.wkt ?? '';
const KATALOG = czytaj<{ uklady: { id: string; nazwa: string }[] }>('dane/gotowce/katalog.json');
const POMOC = czytaj<{
  panele: { panel: string; tytul: string; krotko: string; poradnik?: string }[];
}>('dane/scenariusze/pomoc-paneli.json').panele;
const INDEKS = czytaj<{ poradniki: { slug: string; tytul: string }[] }>(
  'dane/poradniki/indeks.json',
).poradniki;

const DZIALKA_WZORCA = {
  ok: true,
  dzialka: { ...DZIALKA.dzialka, teryt: wzorzec.identyfikator, geometriaWkt: WKT },
};

const pomoc = (page: Page, panelId: string) => page.locator(`button[data-pomoc="${panelId}"]`);
const daneOPomocy = (panelId: string) => {
  const p = POMOC.find((x) => x.panel === panelId);
  if (!p) throw new Error(`brak pomocy ${panelId}`);
  return p;
};
const ponow = (page: Page) => page.getByRole('button', { name: 'Ponów', exact: true });

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

/** Klucze (rekurencyjnie) całego pliku — do sprawdzenia, że nie ma w nim stanu rozmowy. */
function klucze(w: unknown, wynik: string[] = []): string[] {
  if (Array.isArray(w)) w.forEach((x) => klucze(x, wynik));
  else if (typeof w === 'object' && w !== null) {
    for (const [k, v] of Object.entries(w)) {
      wynik.push(k);
      klucze(v, wynik);
    }
  }
  return wynik;
}

test('od zera: start → asystent ≤ 10 pytań → dom na działce → 4 × Cofnij i 4 × Ponów → podsumowanie → „Co dalej?” → plan budowy → pomoc → poradnik → zapis i odczyt', async ({
  page,
}) => {
  test.setTimeout(240_000);
  const obce = await podlacz(page, 200, DZIALKA_WZORCA);
  await start(page);

  // start: przykładowy projekt = przykład wzorca (granica i obiekty)
  const przed = await zapiszTekst(page);
  const poStarcie = JSON.parse(przed) as Zapisany & { schemaVersion: number };
  expect(poStarcie.schemaVersion).toBe(19);
  expect(poStarcie.site.boundary).toEqual(przyklad.site.boundary);
  expect(poStarcie.objects.map((o) => o.id)).toEqual(przyklad.objects.map((o) => o.id));
  await expect(cofnij(page)).toBeDisabled();

  // asystent: licznik w napisie rośnie o 1 na każdym ekranie z pytaniem
  await otworzAsystenta(page);
  let ekranow = 0;
  const zapamietaj = async () => {
    ekranow += 1;
    await expect(postep(page)).toContainText(
      ekranow === 10 ? 'Ostatnie pytanie' : `Pytanie ${String(ekranow)} —`,
    );
  };
  await expect(naglowek(page)).toHaveText(tresc('dzialka'));
  await zapamietaj();
  const pole = panel(page).getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill(wzorzec.identyfikator);
  await panel(page).getByRole('button', { name: 'Szukaj' }).click();
  await panel(page).getByRole('button', { name: 'Importuj granicę' }).click();

  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await zapamietaj();
  const bok = wzorzec.odpowiedzi.droga + 1;
  await panel(page)
    .getByLabel(new RegExp(`^Bok ${String(bok)}–`))
    .check();
  await przycisk(page, 'Ustaw drogę i dalej').click();

  await expect(naglowek(page)).toHaveText(tresc('plan'));
  await zapamietaj();
  await panel(page).getByRole('radio', { name: 'Mam warunki zabudowy', exact: true }).check();
  await przycisk(page, 'Dalej').click();

  await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
  await kreatorPierwszeOpcje(page, zapamietaj, wzorzec.odpowiedzi.kreator);

  await zapamietaj();
  const karta = panel(page)
    .getByRole('button', { name: /^Ustaw na działce — / })
    .first();
  await expect(karta).toBeVisible();
  const nazwaKarty = (await karta.getAttribute('aria-label')) ?? (await karta.innerText());
  const wybrany = KATALOG.uklady.find((u) => nazwaKarty.includes(u.nazwa));
  expect(wybrany, `karta układu: ${nazwaKarty}`).toBeDefined();
  // wybrany układ jest wśród spełniających kryteria (i mieszczących się) według skryptu
  expect(oczek.ukladySpelniajaceKryteria).toContain(wybrany?.id);
  await karta.click();

  await zapamietaj();
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  expect(ekranow).toBe(oczek.liczbaEkranowZPytaniem);
  expect(ekranow).toBeLessThanOrEqual(10);

  // dom na działce: granica, droga, plan i obiekty układu zgodne ze skryptem
  const po = await zapiszTekst(page);
  const koniec = JSON.parse(po) as Zapisany;
  expect(koniec.site.source).toBe('uldk');
  expect(koniec.site.boundary).toEqual(oczek.granica);
  expect(koniec.site.road).toEqual({ edge: oczek.bokDrogi });
  expect(koniec.site.rules.local?.kind).toBe(oczek.rodzajPlanu);
  expect(koniec.objects.map((o) => o.type)).toEqual(
    oczek.uklady[wybrany?.id ?? '']?.dodawaneObiekty,
  );
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-asystentem')).toHaveLength(1);

  // „Co dalej?” na podsumowaniu = wzorzec dla wybranego układu; zestaw aplikacji nie zgłasza tu żadnej uwagi
  // reguł (działka 20 × 30 m z planem miejscowym), więc obowiązuje wariant „ostrzezenia-0”
  const co = panel(page).getByTestId('co-dalej');
  await expect(co).toBeVisible();
  const ids = await co
    .locator('[data-wskazowka]')
    .evaluateAll((el) => el.map((e) => e.getAttribute('data-wskazowka') ?? ''));
  const wzor = oczek.uklady[wybrany?.id ?? ''];
  expect(ids).toEqual(wzor?.coDalej['ostrzezenia-0']);

  // 4 × Cofnij → przykład, 4 × Ponów → projekt po asystencie
  for (let i = 0; i < 4; i++) {
    await expect(cofnij(page)).toBeEnabled();
    await cofnij(page).click();
  }
  await expect(cofnij(page)).toBeDisabled();
  expect(JSON.parse(await zapiszTekst(page))).toEqual(JSON.parse(przed));
  for (let i = 0; i < 4; i++) {
    await otworzMenu(page);
    await expect(ponow(page)).toBeEnabled();
    await ponow(page).click();
  }
  await otworzMenu(page);
  await expect(ponow(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  expect(JSON.parse(await zapiszTekst(page))).toEqual(JSON.parse(po));

  // „Co dalej?”: pierwsza wskazówka prowadzi do panelu (fokus na jego nagłówku)
  const wskazowka = co.locator('[data-cel="panel"]').first();
  await wskazowka.scrollIntoViewIfNeeded();
  await wskazowka.click();
  const cel = await page.evaluate(() => {
    const a = document.activeElement;
    return {
      znacznik: a?.tagName ?? '',
      tekst: a?.textContent?.trim() ?? '',
      wAsystencie: !!a?.closest('[data-testid="asystent"]'),
    };
  });
  // fokus trafił na nagłówek panelu poza asystentem (cel wskazówki), nie został na przycisku
  expect(cel.znacznik).toMatch(/^H[1-4]$/);
  expect(cel.tekst.length).toBeGreaterThan(0);
  expect(cel.wAsystencie).toBe(false);
  await expect(cofnij(page)).toBeEnabled(); // 4 operacje asystenta; wskazówka nie dodała żadnej
  await panel(page).getByRole('button', { name: 'Zamknij', exact: true }).click();

  // plan budowy: utworzenie planu (jedna operacja), pomoc panelu z danych
  const plan = page.getByTestId('plan-budowy');
  await plan.scrollIntoViewIfNeeded();
  await plan.getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await expect(plan.getByRole('list', { name: 'Etapy budowy' })).toBeVisible();
  const pb = pomoc(page, 'plan-budowy');
  await pb.scrollIntoViewIfNeeded();
  await pb.click();
  const regionPb = page.getByRole('region', { name: `Pomoc: ${daneOPomocy('plan-budowy').tytul}` });
  await expect(regionPb.getByTestId('pomoc-krotko')).toHaveText(daneOPomocy('plan-budowy').krotko);
  await page.keyboard.press('Escape');
  await expect(pb).toBeFocused();

  // poradnik z pomocy „Zgodność z przepisami”
  const zg = daneOPomocy('zgodnosc');
  const przyciskZg = pomoc(page, 'zgodnosc');
  await przyciskZg.scrollIntoViewIfNeeded();
  await przyciskZg.click();
  const regionZg = page.getByRole('region', { name: `Pomoc: ${zg.tytul}`, exact: true });
  await expect(regionZg.getByTestId('pomoc-krotko')).toHaveText(zg.krotko);
  await regionZg.getByRole('button', { name: 'Więcej w poradniku' }).click();
  const okno = page.getByRole('dialog');
  await expect(okno).toContainText(INDEKS.find((p) => p.slug === zg.poradnik)?.tytul ?? '???');
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);

  // zapis: schemat 16, plan budowy w pliku, żadnego stanu rozmowy
  const zapis = await zapiszTekst(page);
  const plik = JSON.parse(zapis) as Zapisany & {
    schemaVersion: number;
    construction?: unknown;
  };
  expect(plik.schemaVersion).toBe(19);
  expect(plik.construction).toBeDefined();
  expect(
    klucze(plik).filter((k) => /asystent|rozmow|assistant|conversation|krok/i.test(k)),
  ).toEqual([]);
  expect(Object.keys(plik).sort()).toEqual(
    [...new Set([...Object.keys(poStarcie), 'construction'])].sort(),
  );

  // odczyt: świeże uruchomienie, otwarcie zapisanego pliku → ten sam projekt; asystent wznawia się z projektu
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'projekt.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(zapis),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  expect(JSON.parse(await zapiszTekst(page))).toEqual(JSON.parse(zapis));
  await otworzAsystenta(page);
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();

  expect(obce).toEqual([]);
});

test('offline po instalacji service workera: asystent z wymiarami działki i pomoc działają', async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const obce = await podlacz(page, 200, DZIALKA_WZORCA);
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await start(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // z siecią doczytujemy do pamięci kawałki asystenta i pomocy
  await otworzAsystenta(page);
  await przycisk(page, 'Zamknij').click();
  await pomoc(page, 'dzialka').click();
  await expect(page.getByTestId('pomoc-krotko')).toBeVisible();
  await page.keyboard.press('Escape');

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await otworzAsystenta(page);
  await expect(naglowek(page)).toHaveText(tresc('dzialka'));
  await wymiary(page, '20', '30');
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  expect(JSON.parse(await zapiszTekst(page)).site.boundary).toEqual([
    [0, 0],
    [20_000, 0],
    [20_000, 30_000],
    [0, 30_000],
  ]);
  await pomoc(page, 'paleta').click();
  await expect(page.getByTestId('pomoc-krotko')).toHaveText(daneOPomocy('paleta').krotko);
  await context.setOffline(false);
  expect(obce).toEqual([]);
});

test('ULDK 503: komunikat, przejście do wymiarów, rysowanie i edycja działają', async ({
  page,
}) => {
  const obce = await podlacz(page, 503);
  await start(page);
  await otworzAsystenta(page);
  const pole = panel(page).getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill(wzorzec.identyfikator);
  await panel(page).getByRole('button', { name: 'Szukaj' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('niedostępn');
  await panel(page).getByRole('button', { name: 'Narysuj granicę ręcznie' }).click();
  await wymiary(page, '20', '30');
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(
    page.locator('[aria-label="Obiekty"] [data-obiekt-id^="garaz-"]').first(),
  ).toBeVisible();
  expect(obce).toEqual([]);
});

test('wyłączniki: ASYSTENT_WLACZONY = false bez wejścia, POMOC_WLACZONA = false bez przycisków pomocy', async ({
  browser,
}, testInfo) => {
  const nowa = async (flaga: string) => {
    const kontekst = await browser.newContext(testInfo.project.use);
    const strona = await kontekst.newPage();
    await strona.addInitScript((f) => {
      (window as unknown as Record<string, boolean>)[f] = false;
    }, flaga);
    const obce = await podlacz(strona, 200, DZIALKA_WZORCA);
    await start(strona);
    return { kontekst, strona, obce };
  };

  const a = await nowa('__PLANER_ASYSTENT_WLACZONY__');
  await expect(wejscieAsystenta(a.strona)).toHaveCount(0);
  await expect(a.strona.getByRole('button', { name: 'Asystent — krok po kroku' })).toHaveCount(0);
  await expect(pomoc(a.strona, 'dzialka')).toHaveCount(1); // pomoc działa bez asystenta
  expect(a.obce).toEqual([]);
  await a.kontekst.close();

  const p = await nowa('__PLANER_POMOC_WLACZONA__');
  await expect(p.strona.getByRole('region', { name: 'Na start' })).toBeVisible();
  await expect(p.strona.locator('button[data-pomoc]')).toHaveCount(0);
  await expect(wejscieAsystenta(p.strona)).toBeVisible(); // asystent działa bez pomocy
  expect(p.obce).toEqual([]);
  await p.kontekst.close();
});

test('budżet: JS startowy ≤ 487 271 B (zero bajtów netto: asystent i pomoc poza startem)', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(180_000);
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await start(page);
  await page.waitForLoadState('networkidle');
  const js = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(js, `JS startowy: ${js} B`).toBeGreaterThan(0);
  // Cel liczymy sumą plików z `dist/index.html` w buildzie PRODUKCYJNYM — jak w akceptacja-etap11 i 19
  // (build e2e ma haki testowe i jest większy o ok. 0,3 kB).
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-e12-${testInfo.project.name}-`));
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
