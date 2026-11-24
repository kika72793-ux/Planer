import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { dataPl } from './dataPl';
import { klikNaglowka } from './naglowek';
import { tekstPdf } from './tekstPdf';

/*
 * E22-13 — test akceptacyjny etapu 22 („Budowa dla profesjonalisty”), desktop + telefon.
 * Wzorzec `profesjonalista-dom` (`listy-dom-pietrowy` + schemat 19: 4 transze z dowodami, kredyt, 6 zmian,
 * 3 przerwy z karty i rezerwa 14 dni, 6 protokołów, 3 `repeat`, 2 `period`, 5 przegród) z `.oczekiwane.json`
 * z niezależnego skryptu `tests/wzorcowe/profesjonalista-dom-licz.py` (bez kodu aplikacji).
 * „Dziś” = 2028-09-15 (zegar zamrożony); cennik, progi U i okres to dane FIKCYJNE (akt TEST) — dane produkcyjne
 * (przerwy, wskaźniki, progi U) są puste, bo zadania właściciela (E22-01b, 06d, 07b, 12) są poza bramką.
 * Scenariusz z planu rozbity na testy, każdy startuje od czystej przeglądarki:
 *  1. bez preferencji jak przed etapem → „Ekspert” (energia: U) → przerwa z karty przesuwa krok → transza z propozycji,
 *     faktura jako dowód, braki maleją → zmiana przyjęta → „Cofnij” do pliku z wzorca (bajt w bajt),
 *  2. protokół próby z PDF i przypomnienia okresowe (zestaw okresów fikcyjny i produkcyjny — puste),
 *  3. okno „Eksport”: DXF, wpisy dla kierownika budowy, raport postępu „z kwotami” i „dla rodziny”; warstwy rzutu,
 *  4. wariant zapisany, porównany, przywrócony → „Prosty” (nowe funkcje znikają poza raportem; „Zapisz plik”
 *     bajt w bajt) → wyłączenie i włączenie funkcji bez zmiany pliku → zapis/odczyt pliku schematu 19,
 *  5. offline po instalacji service workera (nowe dane w precache),
 *  6. budżet JS startowego (≤ 487 088 B; przyrost etapu ≤ 4 000 B; sieć ≤ 487 000 B).
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const NAZWA = 'profesjonalista-dom';
const TEKST_WZORCA = wzor(`${NAZWA}.planer.json`);
const WZORZEC = JSON.parse(TEKST_WZORCA) as {
  construction: { steps: Record<string, unknown>; gaps: unknown };
  costs: { tranches: { id: string }[] };
};
type Kroki = Record<string, [string, string]>;
interface Oczekiwane {
  dzien: string;
  plan: { z3: Kroki; z4: Kroki; bezPrzerw: Kroki };
  przerwy: { czwarta: { id: string; dni: number } };
  hrf: {
    id: string;
    planKosztuGr: number | null;
    wydatkiDoDniaGr: number;
    roznicaGr: number;
    dataPlanu: string | null;
  }[];
  kompletnosc: Record<
    string,
    {
      brakuje: { faktury: number; zdjecia: number; wpisy: number; punkty: string[] };
      komplet: boolean;
    }
  >;
  kompletnoscTr4PoFakturze: { brakuje: { faktury: number }; komplet: boolean };
  nowaTranszaZPropozycji: {
    nazwa: string;
    kwotaGr: number;
    hrf: { planKosztuGr: number; wydatkiDoDniaGr: number; roznicaGr: number; dataPlanu: string };
  };
  rata: { liczbaRat: number; sumaGr: number };
  wplyw: { przyjeteGr: number; proponowaneGr: number; odrzuconeGr: number };
  wplywPoPrzyjeciuZ04Gr: number;
  protokoly: { kind: string; on: string; punktId: string }[];
  przypomnienia: {
    zRegulami: { rodzaj: string; punktId: string; termin: string | null; dni: number | null }[];
    bezRegul: { rodzaj: string; punktId: string; termin: string | null; dni: number | null }[];
  };
  przegrody: { przegrodaId: string; uMW: number | null; status: string; powod?: string }[];
  uScianyZPlytaMW: number;
  dxf: Record<string, [number, number][]>;
  rezerwa: { koniecPlanuZRezerwa: string };
}
const OCZ = JSON.parse(wzor(`${NAZWA}.oczekiwane.json`)) as Oczekiwane;
const REGULY = JSON.parse(wzor(`${NAZWA}.reguly-fikcyjne.json`)) as {
  zestawU: unknown;
  zestawOkresow: unknown;
};
const CSV_WPISOW = wzor(`${NAZWA}.wpisy.oczekiwane.csv`);
const POSTEP = (
  JSON.parse(wzor('listy-dom-pietrowy.oczekiwane.json')) as {
    postepCalosci: { zrobione: number; obowiazujace: number; procent: number };
  }
).postepCalosci;
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
const ZALOZENIA = {
  id: 'zalozenia-testowe',
  wersja: '0.1.0',
  zweryfikowane: false,
  uwaga: 'Założenia testowe.',
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};
const KLUCZ = 'planer-dzialki:funkcje';
const KLUCZ_WARSTW = 'planer-dzialki:warstwy-rzutu';
/** Przyrost etapu liczony od pomiaru E22-00a (suma `.js` z `dist/index.html` przed etapem). */
const START_PRZED_ETAPEM = 478_602;

test.use({ actionTimeout: 15_000 });

/** Nasłuch wszystkich żądań kontekstu: obce = poza naszą domeną. */
function nasluchuj(page: Page, baseURL: string | undefined): string[] {
  const obce: string[] = [];
  const wlasny = new URL(baseURL ?? 'http://localhost').origin;
  page.context().on('request', (r) => {
    const url = r.url();
    if (/^(data|blob|about):/.test(url)) return;
    if (new URL(url).origin !== wlasny) obce.push(url);
  });
  return obce;
}

interface Opcje {
  /** Czyste: bez wczytywania wzorca (domyślnie wzorzec). */
  bezWzorca?: boolean;
  sw?: boolean;
  /** Bez zestawów FIKCYJNYCH (progi U, okresy): jak produkcja. */
  produkcyjne?: boolean;
}

async function start(page: Page, o: Opcje = {}) {
  await page.clock.setFixedTime(new Date(`${OCZ.dzien}T10:00:00`));
  await page.addInitScript(
    ([kosztorys, zestawU, zestawOkresow, sw]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = kosztorys;
      if (zestawU !== null) w.__PLANER_ZESTAW__ = zestawU;
      if (zestawOkresow !== null) w.__PLANER_ZESTAW_PROCEDUR__ = zestawOkresow;
      if (sw) localStorage.setItem('planer-sw', '1');
    },
    [
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY },
      o.produkcyjne === true ? null : REGULY.zestawU,
      o.produkcyjne === true ? null : REGULY.zestawOkresow,
      o.sw === true,
    ] as const,
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (o.bezWzorca !== true) await wczytajPlik(page, TEKST_WZORCA);
}

async function wczytajPlik(page: Page, tekst: string | Buffer) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: `${NAZWA}.planer.json`,
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(
    page.locator('main').getByRole('status').filter({ hasText: 'Otwarto plik' }),
  ).toBeVisible();
}

/** „Zapisz plik”; przy danych osobowych i finansowych najpierw potwierdzenie RODO. */
async function zapiszPlik(page: Page): Promise<Buffer> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Zapisz plik' })
    .click({ timeout: 3000 })
    .catch(() => undefined);
  return readFileSync((await (await pobieranie).path()) ?? '');
}
const jakoProjekt = (b: Buffer) => JSON.parse(b.toString('utf8')) as Record<string, unknown>;

async function otworzUstawienia(page: Page): Promise<Locator> {
  await klikNaglowka(page, 'Ustawienia');
  const okno = page.getByRole('dialog', { name: 'Ustawienia — funkcje' });
  await expect(okno).toBeVisible();
  return okno;
}
const zestaw = (okno: Locator, nazwa: RegExp) =>
  okno.getByRole('radiogroup', { name: 'Zestaw funkcji' }).getByRole('radio', { name: nazwa });
async function wybierzZestaw(page: Page, nazwa: RegExp) {
  const okno = await otworzUstawienia(page);
  await zestaw(okno, nazwa).click();
  await expect(zestaw(okno, nazwa)).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
const preferencje = (page: Page) =>
  page.evaluate((k) => localStorage.getItem(k), KLUCZ) as Promise<string | null>;

async function otworzKrok(page: Page, etap: string, krok: string) {
  const e = plan(page).getByTestId(`etap-${etap}`);
  const przycisk = e.getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const k = plan(page).getByTestId(`krok-${krok}`);
  const naglowek = k.getByRole('button').first();
  if ((await naglowek.getAttribute('aria-expanded')) !== 'true') await naglowek.click();
  return k;
}

type Przypomnienie = { rodzaj: string; punktId: string; termin: string | null; dni: number | null };
/** „Na dziś” planu: wszystko poza zaległymi okresami; karta „Co teraz”: zaległe okresy („okres minął”). */
async function sprawdzPrzypomnienia(page: Page, oczekiwane: Przypomnienie[]) {
  const wPlanie = oczekiwane.filter((p) => p.rodzaj !== 'okres-minal');
  // E22-14f2 (po E22-14a): zaległe = okres minął albo cykliczny termin dziś lub wcześniej (`dni` ≤ 0).
  const zalegle = oczekiwane.filter(
    (p) => p.rodzaj === 'okres-minal' || (p.rodzaj === 'powtorzenie' && (p.dni ?? 1) <= 0),
  );
  const sekcja = plan(page).getByTestId('przypomnienia-okresowe');
  if (wPlanie.length === 0) await expect(sekcja).toHaveCount(0);
  else {
    const wiersze = sekcja.getByTestId('przypomnienie-okresowe');
    await expect(wiersze).toHaveCount(wPlanie.length);
    for (const [i, p] of wPlanie.entries()) {
      if (p.termin === null)
        await expect(wiersze.nth(i)).toContainText('sprawdź okres w umowie / u prawnika');
      else await expect(wiersze.nth(i)).toContainText(dataPl(p.termin));
    }
  }
  // Karta „Co teraz” pokazuje tylko zaległe (liczba z pliku oczekiwanego).
  await expect(
    page.getByTestId('karta-co-teraz').getByTestId('przypomnienie-okresowe'),
  ).toHaveCount(zalegle.length);
}

const kosztorys = (page: Page) => page.getByTestId('kosztorys');
const finanse = (page: Page) => page.getByTestId('finanse-budowy');
const transza = (page: Page, id: string) =>
  finanse(page).locator(`[data-testid="transza"][data-id="${id}"]`);
async function wejdzWFinanse(page: Page) {
  await kosztorys(page).getByRole('tab', { name: 'Finanse' }).click();
  await expect(finanse(page)).toBeVisible();
}
/** Etykieta U jak w interfejsie (W/(m²·K), trzy miejsca) — z oczekiwanych mW, bez kodu aplikacji. */
const wU = (mw: number) => `${Math.floor(mw / 1000)},${String(mw % 1000).padStart(3, '0')}`;

async function otworzOknoEksportu(page: Page): Promise<Locator> {
  await klikNaglowka(page, 'Eksport');
  const okno = page.getByTestId('okno-eksportu');
  await expect(okno).toBeVisible();
  return okno;
}
async function pobierz(page: Page, klik: () => Promise<void>) {
  const pobranie = page.waitForEvent('download');
  await klik();
  const plik = await pobranie;
  return { nazwa: plik.suggestedFilename(), bajty: readFileSync((await plik.path()) ?? '') };
}

/* ================================================================================================
 * 1. Bez preferencji → „Ekspert” → energia, przerwa, finanse → „Cofnij”
 * ============================================================================================== */

test('scenariusz: jak przed etapem → „Ekspert” → przegrody z U → przerwa z karty → transza z propozycji, faktura, zmiana → „Cofnij” do pliku z wzorca', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const obce = nasluchuj(page, baseURL);
  const bledy: string[] = [];
  page.on('pageerror', (b) => bledy.push(b.message));
  await start(page);

  // (a) Bez preferencji aplikacja jak przed etapem: zestaw „Pełny”, nic nie zapisano, „Energii” nie ma,
  //     nowe funkcje (finanse, przerwy, „Eksport”, „Warstwy”) są w nowych zakładkach i sekcjach.
  expect(await preferencje(page)).toBeNull();
  await expect(cofnij(page)).toBeDisabled();
  await expect(page.getByTestId('panel-energii')).toHaveCount(0);
  await expect(kosztorys(page).getByRole('tab', { name: 'Finanse' })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Warstwy( \(|$)/ })).toBeVisible();
  const przed = await zapiszPlik(page);
  expect(jakoProjekt(przed)).toEqual(JSON.parse(TEKST_WZORCA));
  expect(przed.toString('utf8')).toContain('"schemaVersion": 19');

  // (b) „Ekspert”: preferencja urządzenia (bez operacji), pojawia się panel „Energia”.
  await wybierzZestaw(page, /Ekspert/);
  expect(JSON.parse((await preferencje(page)) ?? 'null')).toMatchObject({ v: 1, z: 'ekspert' });
  await expect(cofnij(page)).toBeDisabled();
  const energia = page.getByTestId('panel-energii');
  await expect(energia).toBeVisible();
  await expect(energia.getByTestId('przegroda')).toHaveCount(OCZ.przegrody.length);
  for (const w of OCZ.przegrody) {
    const karta = energia.locator(`[data-testid="przegroda"][data-id="${w.przegrodaId}"]`);
    await expect(karta).toHaveAttribute('data-umw', String(w.uMW ?? ''));
    await expect(karta).toHaveAttribute('data-status', w.status);
    if (w.uMW !== null)
      await expect(karta.getByTestId('wartosc-u')).toContainText(`U = ${wU(w.uMW)} W/(m²·K)`);
    await expect(karta.getByTestId('plakietka-energii')).toContainText('orientacyjnie');
    if (w.powod === 'czeka-na-tekst')
      await expect(karta.getByTestId('ocena-wt')).toContainText(
        'Brak wartości granicznej — czeka na tekst jednolity',
      );
  }
  // Dodanie warstwy = jedna operacja, U wg niezależnego rachunku; „Cofnij” przywraca.
  const sciana = energia.locator('[data-testid="przegroda"][data-id="sciana-zew"]');
  await sciana.getByRole('button', { name: 'Dodaj warstwę: Ściana zewnętrzna' }).click();
  const formWarstwy = sciana.getByRole('form', { name: 'Nowa warstwa: Ściana zewnętrzna' });
  await formWarstwy.getByLabel('Nazwa warstwy').fill('Płyta');
  await formWarstwy.getByLabel('Grubość warstwy (mm)').fill('13');
  await formWarstwy.getByLabel('λ nowej warstwy (W/(m·K))').fill('0,230');
  await formWarstwy.getByRole('button', { name: 'Zapisz warstwę' }).click();
  await expect(sciana).toHaveAttribute('data-umw', String(OCZ.uScianyZPlytaMW));
  await cofnij(page).click();
  await expect(sciana).toHaveAttribute('data-umw', String(OCZ.przegrody[0]?.uMW));
  await expect(cofnij(page)).toBeDisabled();

  // (c) Przerwa z karty przesuwa krok: wpis „zasypka → płyta” (20 dni) + „Zaplanuj od daty”.
  const krok = await otworzKrok(page, 'stan-zero', 'plyta-posadzkowa');
  const wiersz = krok.getByTestId(`przerwa-${OCZ.przerwy.czwarta.id}`);
  await expect(wiersz.getByTestId('przerwa-brak')).toBeVisible();
  await wiersz.getByRole('button', { name: /^Wpisz z karty/ }).click();
  await wiersz.getByLabel(/^Dni przerwy z karty/).fill(String(OCZ.przerwy.czwarta.dni));
  await wiersz.getByLabel(/^Adres karty/).fill('https://example.com/karta.pdf');
  await wiersz.getByRole('button', { name: 'Zapisz przerwę' }).click();
  await expect(wiersz.getByTestId('przerwa-wartosc')).toContainText('20 dni');
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  const zaplanowany = jakoProjekt(await zapiszPlik(page)) as {
    construction: {
      steps: Record<string, { planStart?: string; planEnd?: string }>;
      gaps: unknown;
    };
  };
  for (const [id, [start0, koniec]] of Object.entries(OCZ.plan.z4)) {
    expect(zaplanowany.construction.steps[id]?.planStart, `${id} start`).toBe(start0);
    expect(zaplanowany.construction.steps[id]?.planEnd, `${id} koniec`).toBe(koniec);
  }
  // Przerwa faktycznie przesunęła krok względem planu z 3 przerw.
  expect(OCZ.plan.z4['plyta-posadzkowa']?.[0]).not.toBe(OCZ.plan.z3['plyta-posadzkowa']?.[0]);
  expect(Object.keys(zaplanowany.construction.gaps as object)).toHaveLength(4);
  await cofnij(page).click();
  await cofnij(page).click();
  await expect(cofnij(page)).toBeDisabled();

  // (d) Finanse: HRF, braki, rata i wpływ zmian = oczekiwane.
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('transza')).toHaveCount(OCZ.hrf.length);
  for (const w of OCZ.hrf) {
    const t = transza(page, w.id);
    await expect(t.getByTestId('wydatki-transzy')).toHaveAttribute(
      'data-gr',
      String(w.wydatkiDoDniaGr),
    );
    await expect(t.getByTestId('roznica-transzy')).toHaveAttribute('data-gr', String(w.roznicaGr));
    await expect(t.getByTestId('plan-kosztu')).toHaveAttribute(
      'data-gr',
      String(w.planKosztuGr ?? ''),
    );
    await expect(t.getByTestId('data-planu')).toContainText(
      w.dataPlanu ? dataPl(w.dataPlanu) : 'brak',
    );
    const k = OCZ.kompletnosc[w.id];
    const braki = t.getByTestId('braki-transzy');
    await expect(braki).toHaveAttribute('data-faktury', String(k?.brakuje.faktury));
    await expect(braki).toHaveAttribute('data-zdjecia', String(k?.brakuje.zdjecia));
    await expect(braki).toHaveAttribute('data-wpisy', String(k?.brakuje.wpisy));
    await expect(braki).toHaveAttribute('data-punkty', (k?.brakuje.punkty ?? []).join(' '));
    await expect(braki).toHaveAttribute('data-komplet', String(k?.komplet));
  }
  // Odwołanie bez kaskady pokazane uczciwie: usunięty wydatek nadal wymieniony w dowodach transzy 1.
  await expect(transza(page, 'tr-1')).toContainText('Dowody usunięte z projektu: 1');
  // Rata informacyjna: do pierwszej pełnej raty od wypłaty (2028-08-31) mija 0 miesięcy — brak sumy rat.
  expect(OCZ.rata.liczbaRat).toBe(0);
  await expect(finanse(page).getByTestId('rata')).toBeVisible();
  await expect(finanse(page).getByTestId('rata-suma')).toHaveCount(0);
  for (const [klucz, wartosc] of [
    ['przyjete', OCZ.wplyw.przyjeteGr],
    ['proponowane', OCZ.wplyw.proponowaneGr],
    ['odrzucone', OCZ.wplyw.odrzuconeGr],
  ] as const) {
    await expect(finanse(page).getByTestId(`wplyw-${klucz}`)).toHaveAttribute(
      'data-gr',
      String(wartosc),
    );
  }

  // (e) Transza z propozycji (kwotę wpisuje użytkownik): wiersz HRF = oczekiwany.
  const nowa = OCZ.nowaTranszaZPropozycji;
  await finanse(page)
    .getByRole('button', { name: `Z propozycji: ${nowa.nazwa}` })
    .click();
  const f = finanse(page).getByTestId('formularz-transzy');
  await expect(f.getByLabel('Nazwa transzy')).toHaveValue(nowa.nazwa);
  await f.getByLabel('Kwota transzy (zł)').fill('12 345,67');
  await f.getByRole('button', { name: 'Dodaj transzę do projektu' }).click();
  await expect(finanse(page).getByTestId('transza')).toHaveCount(OCZ.hrf.length + 1);
  const dodana = finanse(page).getByTestId('transza').last();
  await expect(dodana.getByTestId('kwota-transzy')).toHaveAttribute(
    'data-gr',
    String(nowa.kwotaGr),
  );
  await expect(dodana.getByTestId('plan-kosztu')).toHaveAttribute(
    'data-gr',
    String(nowa.hrf.planKosztuGr),
  );
  await expect(dodana.getByTestId('wydatki-transzy')).toHaveAttribute(
    'data-gr',
    String(nowa.hrf.wydatkiDoDniaGr),
  );
  await expect(dodana.getByTestId('roznica-transzy')).toHaveAttribute(
    'data-gr',
    String(nowa.hrf.roznicaGr),
  );
  await expect(dodana.getByTestId('data-planu')).toContainText(dataPl(nowa.hrf.dataPlanu));

  // (f) Faktura jako dowód: braki maleją o 1 (transza 4 staje się kompletna), „Cofnij” przywraca.
  const t4 = transza(page, 'tr-4');
  await expect(t4.getByTestId('braki-transzy')).toHaveAttribute('data-faktury', '1');
  await t4.getByRole('button', { name: 'Dowody i wymagania' }).click();
  await t4.getByRole('checkbox', { name: /Faktura 7\/2027/ }).check();
  await expect(t4.getByTestId('braki-transzy')).toHaveAttribute(
    'data-faktury',
    String(OCZ.kompletnoscTr4PoFakturze.brakuje.faktury),
  );
  await expect(t4.getByTestId('braki-transzy')).toHaveAttribute(
    'data-komplet',
    String(OCZ.kompletnoscTr4PoFakturze.komplet),
  );

  // (g) Zmiana zakresu przyjęta: wpływ przyjęty rośnie o kwotę zmiany z-04, suma kosztorysu bez zmian.
  const z = finanse(page).locator('[data-testid="zmiana"][data-id="z-04"]');
  await z.getByRole('button', { name: 'Edytuj' }).click();
  const fz = finanse(page).getByTestId('formularz-zmiany');
  await fz.getByLabel('Status').selectOption('accepted');
  await fz.getByRole('button', { name: 'Zapisz zmianę' }).click();
  await expect(z).toHaveAttribute('data-status', 'accepted');
  await expect(finanse(page).getByTestId('wplyw-przyjete')).toHaveAttribute(
    'data-gr',
    String(OCZ.wplywPoPrzyjeciuZ04Gr),
  );
  const po = jakoProjekt(await zapiszPlik(page)) as {
    costs: { tranches: { id: string }[]; changes: { id: string; status: string }[] };
  };
  expect(po.costs.tranches).toHaveLength(WZORZEC.costs.tranches.length + 1);
  expect(po.costs.changes.find((c) => c.id === 'z-04')?.status).toBe('accepted');

  // (h) „Cofnij” po kolei do końca: plik bajt w bajt jak na starcie.
  for (let i = 0; i < 10 && (await cofnij(page).isEnabled()); i++) await cofnij(page).click();
  await expect(cofnij(page)).toBeDisabled();
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);
  expect(bledy).toEqual([]);
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 2. Protokół próby z PDF i przypomnienia okresowe
 * ============================================================================================== */

test('protokoły: 6 wpisów, PDF protokołu z wartościami; przypomnienia okresowe (okres fikcyjny i produkcyjny — pusty)', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(240_000);
  const obce = nasluchuj(page, baseURL);
  await start(page);
  await plan(page).waitFor();

  // Przypomnienia okresowe z zestawem FIKCYJNYM (okres 18 miesięcy) = oczekiwane.
  await sprawdzPrzypomnienia(page, OCZ.przypomnienia.zRegulami);

  // Protokół próby kanalizacji: wartości z pliku, PDF z podpisującym (RODO), nazwa z datą protokołu.
  await plan(page).getByRole('tab', { name: 'Listy kontrolne' }).click();
  const listy = page.getByTestId('listy-kontrolne');
  await expect(listy).toBeVisible();
  const etap = page.getByTestId('etap-listy-instalacje');
  const przycisk = etap.getByRole('button', { name: /^Instalacje/ });
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const punkt = etap.locator('[data-punkt="in-kanalizacja-odbior"]');
  await punkt.getByRole('button', { name: /^Termin, zdjęcie, notatka: / }).click();
  const s = punkt.getByTestId('szczegoly-punktu');
  const wpis = s.getByTestId('protokol');
  await expect(wpis).toHaveCount(1);
  await expect(wpis).toContainText('wynik: pozytywny');
  await expect(wpis).toContainText('Podpisujący: Jan Testowy');
  const kanalizacja = OCZ.protokoly.find((p) => p.kind === 'kanalizacja');
  expect(kanalizacja?.on).toBe('2027-05-21');
  const pdf = await pobierz(page, async () => {
    await wpis.getByRole('button', { name: /^Pobierz PDF protokołu/ }).click();
    const okno = page.getByRole('alertdialog');
    await expect(okno).toContainText('Jan Testowy');
    await okno.getByRole('button', { name: 'Pobierz PDF' }).click();
  });
  expect(pdf.nazwa).toBe('protokol-kanalizacja-2027-05-21.pdf');
  expect(pdf.bajty.subarray(0, 5).toString('latin1')).toBe('%PDF-');
  const tekst = (await tekstPdf(pdf.bajty)).replace(/\s+/g, '');
  for (const oczek of ['50', '30', 'JanTestowy']) expect(tekst).toContain(oczek);
  expect(tekst.toLowerCase()).toContain('niezastępuje');

  // Projekt bez zmian po przeglądaniu i PDF (bajt w bajt względem wzorca).
  expect(jakoProjekt(await zapiszPlik(page))).toEqual(JSON.parse(TEKST_WZORCA));
  await expect(cofnij(page)).toBeDisabled();
  expect(obce).toEqual([]);
});

test('przypomnienia okresowe z danymi produkcyjnymi (okresy puste): „sprawdź okres w umowie / u prawnika”', async ({
  page,
}) => {
  await start(page, { produkcyjne: true });
  await plan(page).waitFor();
  await sprawdzPrzypomnienia(page, OCZ.przypomnienia.bezRegul);
  expect(OCZ.przypomnienia.bezRegul.some((p) => p.termin === null)).toBe(true);
});

/* ================================================================================================
 * 3. Okno „Eksport”: DXF, wpisy, raport; warstwy rzutu
 * ============================================================================================== */

/** Punkty encji DXF na warstwie (parser grup kod/wartość; CP1250 — dla punktów wystarczy latin1). */
function punktyDxf(b: Buffer, warstwa: string): Set<string> {
  const w = b.toString('latin1').split('\n');
  const maja = new Set<string>();
  let rodzaj = '';
  let wars = '';
  let g: [number, string][] = [];
  const zamknij = () => {
    if (wars !== warstwa) return;
    const wart = (k: number) => g.find((x) => x[0] === k)?.[1];
    if (rodzaj === 'LINE') {
      maja.add(`${wart(10)},${wart(20)}`);
      maja.add(`${wart(11)},${wart(21)}`);
    } else if (rodzaj === 'VERTEX') maja.add(`${wart(10)},${wart(20)}`);
  };
  for (let i = 0; i + 1 < w.length; i += 2) {
    const kod = Number(w[i]);
    const wart = w[i + 1] as string;
    if (kod === 0) {
      zamknij();
      rodzaj = wart;
      wars = '';
      g = [];
    } else if (kod === 8) wars = wart;
    else g.push([kod, wart]);
  }
  zamknij();
  return maja;
}

test('okno „Eksport”: DXF = współrzędne projektu, wpisy dla kierownika (CSV bajt w bajt), raport „z kwotami” i „dla rodziny”', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const obce = nasluchuj(page, baseURL);
  await start(page);
  const okno = await otworzOknoEksportu(page);

  // DXF z okna = punkty z niezależnego skryptu, współrzędne całkowite.
  const dxf = await pobierz(page, () =>
    okno
      .getByTestId('eksport-dxf')
      .getByRole('button', { name: 'Pobierz DXF', exact: true })
      .click(),
  );
  expect(dxf.nazwa).toMatch(/\.dxf$/);
  expect(dxf.bajty.subarray(0, 12).toString('latin1')).toBe('  0\nSECTION\n');
  expect(dxf.bajty.toString('latin1').endsWith('0\nEOF')).toBe(true);
  for (const [warstwa, punkty] of Object.entries(OCZ.dxf)) {
    const maja = punktyDxf(dxf.bajty, warstwa);
    expect(maja.size, `warstwa ${warstwa} niepusta`).toBeGreaterThan(0);
    for (const p of punkty) expect(maja.has(p.join(',')), `${warstwa} ${p}`).toBe(true);
    for (const p of maja) expect(p, `${warstwa} całkowite`).toMatch(/^-?\d+,-?\d+$/);
  }

  // Wpisy dla kierownika budowy: RODO, CSV = oczekiwany bajt w bajt (6 protokołów), PDF z zastrzeżeniem.
  const wpisy = okno.getByTestId('eksport-wpisow');
  await wpisy.getByRole('button', { name: 'Pobierz CSV: wpisy' }).click();
  const potwierdzenie = page.getByRole('alertdialog');
  await expect(potwierdzenie).toContainText('dane osobowe');
  await potwierdzenie.getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie).toHaveCount(0);
  const csv = await pobierz(page, async () => {
    await wpisy.getByRole('button', { name: 'Pobierz CSV: wpisy' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  });
  expect(csv.nazwa).toMatch(/^wpisy-projekt-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(csv.bajty.toString('utf8')).toBe(CSV_WPISOW);
  expect((csv.bajty.toString('utf8').match(/;protokół;|;protokół/g) ?? []).length).toBeGreaterThan(
    0,
  );
  const wpisyPdf = await pobierz(page, async () => {
    await wpisy.getByRole('button', { name: 'Pobierz PDF: wpisy' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  });
  expect(wpisyPdf.bajty.subarray(0, 5).toString()).toBe('%PDF-');
  expect(await tekstPdf(wpisyPdf.bajty)).toContain('nie zastępuje dziennika budowy');

  // Raport postępu „z kwotami”: transze i braki, kwoty; „dla rodziny”: bez kwot.
  const raport = okno.getByTestId('eksport-raportu');
  await raport.scrollIntoViewIfNeeded();
  await raport.getByRole('radio', { name: /^Z kwotami/ }).check();
  await expect(raport.getByTestId('raport-ostrzezenie')).toContainText('finansowe');
  for (const pole of await raport.getByRole('checkbox', { name: /\(\d+\)$/ }).all())
    await pole.uncheck();
  const bank = await pobierz(page, async () => {
    await raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz raport' }).click();
  });
  expect(bank.nazwa).toBe(`raport-postepu-dla-banku-projekt-${OCZ.dzien}.pdf`);
  expect(bank.bajty.subarray(0, 5).toString()).toBe('%PDF-');
  expect(bank.bajty.length).toBeLessThan(3_000_000);
  const tekstBanku = await tekstPdf(bank.bajty);
  expect(tekstBanku).toContain('Transze i braki');
  for (const t of OCZ.hrf) expect(tekstBanku).toContain(`Transza ${t.id.slice(-1)}`);
  expect(tekstBanku).toContain('zł');
  expect(tekstBanku).toContain(
    `Postęp całości: ${POSTEP.zrobione} z ${POSTEP.obowiazujace} zrobione (${POSTEP.procent} %`,
  );
  expect(tekstBanku).toContain('nie jest protokołem odbioru i nie zastępuje dokumentów');
  await raport.getByRole('radio', { name: /^Dla rodziny/ }).check();
  const rodzina = await pobierz(page, () =>
    raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click(),
  );
  const tekstRodziny = await tekstPdf(rodzina.bajty);
  expect(tekstRodziny).not.toContain('zł');
  expect(tekstRodziny).not.toContain('Transza 1');
  expect(tekstRodziny).toContain(`Postęp całości: ${POSTEP.zrobione} z ${POSTEP.obowiazujace}`);

  // Eksport niczego nie zmienia w projekcie.
  await okno.getByRole('heading', { name: 'Eksport', exact: true }).click();
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  expect(jakoProjekt(await zapiszPlik(page))).toEqual(JSON.parse(TEKST_WZORCA));
  await expect(cofnij(page)).toBeDisabled();
  expect(obce).toEqual([]);
});

test('warstwy rzutu: ukrycie „Pomieszczeń” → przeładowanie → dalej ukryte, projekt bez zmian (bajt w bajt, historia pusta)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await start(page);
  const pokoje = page.getByTestId('pokoj');
  await expect(pokoje.first()).toBeVisible();
  const przed = await zapiszPlik(page);

  await page.getByRole('button', { name: /^Warstwy( \(|$)/ }).click();
  const grupa = page.getByRole('group', { name: 'Warstwy rzutu' });
  const przelacznik = grupa.getByRole('switch', { name: 'Pomieszczenia (strefy)' });
  await expect(przelacznik).toHaveAttribute('aria-checked', 'true');
  if ((page.viewportSize()?.width ?? 1000) < 640)
    expect((await przelacznik.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await przelacznik.click();
  await expect(pokoje).toHaveCount(0);
  expect(await page.evaluate((k) => localStorage.getItem(k), KLUCZ_WARSTW)).not.toBeNull();
  await expect(cofnij(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);

  // Preferencja urządzenia przeżywa przeładowanie; projekt wczytany z pliku, rzut dalej bez stref.
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, TEKST_WZORCA);
  await expect(page.getByTestId('obiekt').first()).toBeVisible();
  await expect(pokoje).toHaveCount(0);
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);
  await page.getByRole('button', { name: /^Warstwy( \(|$)/ }).click();
  await page
    .getByRole('group', { name: 'Warstwy rzutu' })
    .getByRole('switch', { name: 'Pomieszczenia (strefy)' })
    .click();
  await expect(pokoje.first()).toBeVisible();
});

/* ================================================================================================
 * 4. Wariant → „Prosty” → wyłączenie i włączenie funkcji → zapis/odczyt pliku schematu 19
 * ============================================================================================== */

const autozapis = (page: Page): Promise<unknown> =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('biezacy');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () => {
            otwarcie.result.close();
            resolve(JSON.parse((odczyt.result as { tekst: string }).tekst));
          };
        };
      }),
  );
const zapisanoPoZmianie = (page: Page) =>
  expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

test('wariant: zapisany, porównany z bieżącym, przywrócony po migawce; potem „Prosty” bez nowych funkcji i plik bajt w bajt', async ({
  page,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const obce = nasluchuj(page, baseURL);
  await start(page);
  await zapisanoPoZmianie(page);

  // Wariant = projekt bez historii.
  const karta = page.getByTestId('karta-projektu');
  if ((await karta.getAttribute('open')) === null) await karta.locator('summary').click();
  const sekcja = karta.getByTestId('sekcja-wariantow-projektu');
  await expect(sekcja).toBeVisible();
  await sekcja.getByLabel('Nazwa wariantu').fill('Z finansami');
  await sekcja.getByLabel('Co się zmieniło (notatka)').fill('Stan przed zmianą rezerwy');
  await sekcja.getByRole('button', { name: 'Zapisz jako wariant' }).click();
  const wiersz = sekcja.getByTestId('wariant').filter({ hasText: 'Z finansami' });
  await expect(wiersz).toHaveCount(1);
  await expect(sekcja.getByTestId('warianty-licznik')).toHaveText('Warianty: 1 z 10');

  // Zmiana projektu (rezerwa pogodowa 14 → 21 dni = jedna operacja), porównanie: geometria bez zmian.
  const rezerwa = page.getByTestId('rezerwa-pogodowa');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').fill('21');
  await rezerwa.getByLabel('Rezerwa pogodowa (dni)').press('Enter');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('21 dni');
  await zapisanoPoZmianie(page);
  const zmieniony = await autozapis(page);
  expect(
    (zmieniony as { construction: { weatherReserve: number } }).construction.weatherReserve,
  ).toBe(21);
  await sekcja.getByRole('button', { name: 'Porównaj z bieżącym wariant „Z finansami”' }).click();
  const tabela = sekcja.getByTestId('porownanie-wariantu');
  await expect(tabela).toBeVisible();
  for (const klucz of ['kondygnacje', 'pomieszczenia', 'powierzchnia-pomieszczen', 'zabudowa']) {
    await expect(tabela.locator(`tr[data-klucz="${klucz}"] td`).nth(2), klucz).toHaveText(
      'bez zmian',
    );
  }

  // Przywrócenie: migawka, potem projekt = wariant (bez historii, rezerwa 14); powrót z Historii wersji.
  await sekcja.getByRole('button', { name: 'Przywróć wariant „Z finansami”' }).click();
  await expect(sekcja.getByTestId('warianty-komunikat')).toContainText(
    'Przywrócono wariant „Z finansami”. Poprzedni stan jest w historii wersji.',
  );
  await zapisanoPoZmianie(page);
  const wariantProjekt = await autozapis(page);
  expect(wariantProjekt).toEqual({ ...JSON.parse(TEKST_WZORCA), history: [] });
  await klikNaglowka(page, 'Historia wersji');
  const historia = page.getByRole('region', { name: 'Historia wersji' });
  const migawka = historia
    .getByRole('listitem')
    .filter({ hasText: 'Przed przywróceniem wariantu' });
  await expect(migawka).toHaveCount(1);
  await migawka.getByRole('button', { name: 'Przywróć' }).click();
  await expect(
    page.locator('main').getByRole('status').filter({ hasText: 'Przywrócono wersję' }),
  ).toBeVisible();
  await expect.poll(() => autozapis(page)).toEqual(zmieniony);

  // Wracamy do wzorca (plik), „Prosty”: nowe funkcje znikają poza raportem; „Zapisz plik” bajt w bajt.
  await wczytajPlik(page, TEKST_WZORCA);
  const przed = await zapiszPlik(page);
  await expect(kosztorys(page).getByRole('tab', { name: 'Finanse' })).toBeVisible();
  await wybierzZestaw(page, /Prosty/);
  expect(JSON.parse((await preferencje(page)) ?? 'null')).toMatchObject({ v: 1, z: 'prosty' });
  await expect(cofnij(page)).toBeDisabled();
  await expect(kosztorys(page).getByRole('tab', { name: 'Finanse' })).toHaveCount(0);
  await expect(page.getByTestId('panel-energii')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Warstwy( \(|$)/ })).toHaveCount(0);
  await expect(page.getByTestId('rezerwa-pogodowa')).toHaveCount(0);
  await expect(page.getByTestId('przypomnienia-okresowe')).toHaveCount(0);
  await expect(karta.getByTestId('sekcja-wariantow-projektu')).toHaveCount(0);
  const okno = await otworzOknoEksportu(page);
  await expect(okno.getByTestId('eksport-dxf')).toHaveCount(0);
  await expect(okno.getByTestId('eksport-wpisow')).toHaveCount(0);
  const raport = okno.getByTestId('eksport-raportu');
  await expect(raport).toBeVisible();
  // Jedna wersja — bez wyboru wersji (radio jednopozycyjnego nie ma).
  await expect(raport.getByRole('radio')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  const wProstym = await zapiszPlik(page);
  expect(wProstym.equals(przed)).toBe(true);

  // Wyłączenie i włączenie funkcji etapu 22 nie zmienia pliku ani bajta (zestaw „Ekspert”, potem „Pełny”).
  await wybierzZestaw(page, /Ekspert/);
  await expect(page.getByTestId('panel-energii')).toBeVisible();
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);
  const ustawienia = await otworzUstawienia(page);
  for (const nazwa of [
    'Finanse budowy (transze i kredyt)',
    'Zmiany zakresu (aneksy)',
    'Przerwy technologiczne',
    'Protokoły prób i przypomnienia',
    'Ciepło ścian i okien (współczynnik U)',
  ]) {
    await ustawienia.getByRole('switch', { name: nazwa }).click();
    await expect(ustawienia.getByRole('switch', { name: nazwa })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  }
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel-energii')).toHaveCount(0);
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);
  const ustawienia2 = await otworzUstawienia(page);
  for (const nazwa of [
    'Finanse budowy (transze i kredyt)',
    'Zmiany zakresu (aneksy)',
    'Przerwy technologiczne',
    'Protokoły prób i przypomnienia',
    'Ciepło ścian i okien (współczynnik U)',
  ]) {
    await ustawienia2.getByRole('switch', { name: nazwa }).click();
    await expect(ustawienia2.getByRole('switch', { name: nazwa })).toHaveAttribute(
      'aria-checked',
      'true',
    );
  }
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('panel-energii')).toBeVisible();
  await expect(kosztorys(page).getByRole('tab', { name: 'Finanse' })).toBeVisible();
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);

  // Zapis/odczyt pliku schematu 19: po przeładowaniu i ponownym otwarciu pliku — ten sam projekt i te same bajty.
  expect(jakoProjekt(przed)['schemaVersion']).toBe(19);
  expect(jakoProjekt(przed)).toEqual(JSON.parse(TEKST_WZORCA));
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, przed);
  expect((await zapiszPlik(page)).equals(przed)).toBe(true);
  await expect(cofnij(page)).toBeDisabled();
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 5. Offline po instalacji service workera (nowe dane w precache)
 * ============================================================================================== */

test('offline po instalacji service workera: przerwy, protokoły, finanse, DXF i raport działają bez sieci', async ({
  page,
  context,
  baseURL,
}) => {
  test.setTimeout(300_000);
  const obce = nasluchuj(page, baseURL);
  await start(page, { sw: true });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await expect(page.locator('footer').getByRole('status')).toHaveText('Zapisano w przeglądarce');

  // Dane przerw, protokołów, stanów budowy i kawałki leniwe NIE były jeszcze pobrane — offline z cache.
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await plan(page).waitFor();
  const krok = await otworzKrok(page, 'stan-zero', 'sciany-fundamentowe');
  await expect(krok.getByTestId('przerwy-kroku')).toBeVisible();
  await expect(krok.getByTestId('przerwa-lawy-przed-scianami-fundamentowymi')).toContainText(
    '10 dni',
  );
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText('14 dni');
  await expect(page.getByTestId('rezerwa-podsumowanie')).toContainText(
    `Koniec planu: ${dataPl(OCZ.rezerwa.koniecPlanuZRezerwa)}`,
  );
  await wejdzWFinanse(page);
  await expect(finanse(page).getByTestId('transza')).toHaveCount(OCZ.hrf.length);
  await expect(
    finanse(page).getByRole('button', {
      name: `Z propozycji: ${OCZ.nowaTranszaZPropozycji.nazwa}`,
    }),
  ).toBeVisible();
  for (const w of OCZ.hrf)
    await expect(transza(page, w.id).getByTestId('wydatki-transzy')).toHaveAttribute(
      'data-gr',
      String(w.wydatkiDoDniaGr),
    );
  const okno = await otworzOknoEksportu(page);
  const dxf = await pobierz(page, () =>
    okno
      .getByTestId('eksport-dxf')
      .getByRole('button', { name: 'Pobierz DXF', exact: true })
      .click(),
  );
  expect(dxf.bajty.subarray(0, 12).toString('latin1')).toBe('  0\nSECTION\n');
  const raport = okno.getByTestId('eksport-raportu');
  await raport.getByRole('radio', { name: /^Dla rodziny/ }).check();
  for (const pole of await raport.getByRole('checkbox', { name: /\(\d+\)$/ }).all())
    await pole.uncheck();
  const pdf = await pobierz(page, () =>
    raport.getByRole('button', { name: 'Pobierz PDF: raport postępu' }).click(),
  );
  expect(pdf.bajty.subarray(0, 5).toString()).toBe('%PDF-');
  await context.setOffline(false);
  expect(obce).toEqual([]);
});

/* ================================================================================================
 * 6. Budżet JS startowego
 * ============================================================================================== */

test('budżet: JS startowy ≤ 487 088 B (suma z index.html), przyrost etapu ≤ 4 000 B, pomiar sieci ≤ 487 000 B', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const siec = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeGreaterThan(0);
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeLessThanOrEqual(487_000);

  // Suma plików z `dist/index.html` w buildzie PRODUKCYJNYM (bez haków testowych — jak w etapach 18–23).
  const wyjscie = mkdtempSync(
    join(tmpdir(), `planer-start-e22-${testInfo.project.name.replace(/[^\w.-]/g, '_')}-`),
  );
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  await testInfo.attach('budzet-etapu22.json', {
    body: JSON.stringify(
      {
        siecB: siec,
        indexHtmlB: suma,
        plikow: pliki.size,
        przyrostEtapuB: suma - START_PRZED_ETAPEM,
      },
      null,
      2,
    ),
    contentType: 'application/json',
  });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    487_088,
  );
  expect(
    suma - START_PRZED_ETAPEM,
    `przyrost etapu 22: ${suma - START_PRZED_ETAPEM} B`,
  ).toBeLessThanOrEqual(4_000);
});
