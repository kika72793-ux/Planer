import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { tekstPdf } from './tekstPdf';

/*
 * E18-02c — sekcja „Lista zakupów” w panelu „Kosztorys” na wzorcu `ceny-dom` z cennikiem i
 * materiałami FIKCYJNYMI (wstrzykniętymi przez `window.__PLANER_KOSZTORYS__`, tylko w trybie e2e).
 * Sumy koszyków = `ceny-dom.zakupy-oczekiwane.json` (przedmiar wzorca podstawiony przez
 * `window.__PLANER_ZAKUPY__`), „Kupione” i „Cofnij”, wpisanie zużycia i ilości, dodanie okna w 2D,
 * link „Sprawdź w sklepie” (atrybuty, żadnych danych projektu w żądaniu), telefon i klawiatura.
 * Data podstawiona zegarem na dzień scenariusza „swieze” (2026-06-01).
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY: unknown = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json'));
const MATERIALY: unknown = JSON.parse(wzor('ceny-dom.materialy-fikcyjne.json'));
const WEJSCIE = JSON.parse(wzor('ceny-dom.zakupy-wejscie.json')) as {
  pozycje: unknown[];
  purchases: Record<string, unknown>;
};
interface Koszyk {
  sklepId: string;
  suma: string | null;
  pozycje: string[];
}
interface Tryb {
  koszyki: Koszyk[];
  sumaDoKupienia: string | null;
}
const SCENARIUSZE = (
  JSON.parse(wzor('ceny-dom.zakupy-oczekiwane.json')) as {
    scenariusze: { nazwa: string; koszyki: Record<string, Tryb> }[];
  }
).scenariusze;
const oczek = (tryb: string): Tryb => {
  const t = SCENARIUSZE.find((s) => s.nazwa === 'swieze')?.koszyki[tryb];
  if (!t) throw new Error(`Brak trybu ${tryb} we wzorcu`);
  return t;
};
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
const SZABLON = 'https://sklep.example/szukaj?q={q}';

const panel = (page: Page) => page.getByTestId('kosztorys');
const lista = (page: Page) => page.getByTestId('lista-zakupow');
const pozycja = (page: Page, id: string) =>
  lista(page).locator(`[data-testid="pozycja-zakupu"][data-material="${id}"]`);
const koszyk = (page: Page, sklep: string) =>
  lista(page).locator(`[data-testid="koszyk"][data-sklep="${sklep}"]`);
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ });
const dataGr = async (l: Locator) => await l.getAttribute('data-gr');

interface Opcje {
  /** Podstawia przedmiar i decyzje zakupowe wzorca (inaczej: prawdziwy model, bez decyzji). */
  wzorzec: boolean;
}

async function otworz(page: Page, { wzorzec }: Opcje) {
  const projekt = JSON.parse(wzor('ceny-dom.planer.json')) as {
    costs: { purchases?: unknown; shops: { id: string; searchUrl?: string }[] };
  };
  if (wzorzec) projekt.costs.purchases = WEJSCIE.purchases;
  const sklepA = projekt.costs.shops.find((s) => s.id === 'sklep-a');
  if (sklepA) sklepA.searchUrl = SZABLON;
  await page.clock.setFixedTime(new Date('2026-06-01T12:00:00'));
  await page.addInitScript(
    (d) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = d.podmiana;
      if (d.przedmiar) w.__PLANER_ZAKUPY__ = { przedmiar: d.przedmiar };
    },
    {
      podmiana: {
        cennik: CENNIK,
        zalozenia: ZALOZENIA,
        warianty: WARIANTY,
        materialy: MATERIALY,
      },
      przedmiar: wzorzec
        ? WEJSCIE.pozycje.map((p, i) => {
            const poz = p as { element: string; miary: Record<string, number> };
            return {
              klucz: `wzorzec/${poz.element}/${i}`,
              element: poz.element,
              obiektId: 'wzorzec',
              dopasowanie: {},
              miary: poz.miary,
              opis: 'wzorzec',
              ostrzezenia: [],
            };
          })
        : null,
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'ceny-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  await expect(lista(page).getByRole('heading', { name: 'Lista zakupów' })).toBeVisible();
}

async function tryb(page: Page, nazwa: RegExp) {
  await lista(page).getByRole('radio', { name: nazwa }).check();
}

async function sprawdzKoszyki(page: Page, oczekiwane: Tryb) {
  await expect(lista(page).getByTestId('koszyk')).toHaveCount(oczekiwane.koszyki.length);
  for (const k of oczekiwane.koszyki) {
    await expect(koszyk(page, k.sklepId).getByTestId('suma-koszyka')).toHaveAttribute(
      'data-gr',
      k.suma ?? '',
    );
  }
}

test('sumy koszyków we wszystkich trzech trybach = ręczny rachunek wzorca', async ({ page }) => {
  await otworz(page, { wzorzec: true });
  await tryb(page, /Wszystko w jednym sklepie/);
  await sprawdzKoszyki(page, oczek('jeden-sklep'));
  await tryb(page, /Najtaniej/);
  await sprawdzKoszyki(page, oczek('najtaniej'));
  await expect(lista(page).getByTestId('suma-do-kupienia').locator('[data-gr]')).toHaveAttribute(
    'data-gr',
    oczek('najtaniej').sumaDoKupienia ?? '',
  );
  await tryb(page, /Ręczny wybór/);
  await sprawdzKoszyki(page, oczek('reczny'));
  await expect(lista(page).getByTestId('suma-do-kupienia').locator('[data-gr]')).toHaveAttribute(
    'data-gr',
    oczek('reczny').sumaDoKupienia ?? '',
  );
  // Najtańszy sklep jest oznaczony tekstem, nie tylko kolorem.
  await expect(pozycja(page, 'beton-fundamentowy').locator('[data-najtanszy="tak"]')).toContainText(
    'najtańszy',
  );
  await expect(pozycja(page, 'beton-fundamentowy').getByTestId('plakietka-najtanszy')).toHaveCount(
    1,
  );
});

test('PDF listy zakupów: nazwa pliku, sumy koszyków i zastrzeżenie w tekście', async ({ page }) => {
  await otworz(page, { wzorzec: true });
  await tryb(page, /Najtaniej/);
  const pobieranie = page.waitForEvent('download');
  await lista(page).getByRole('button', { name: 'Pobierz PDF: lista zakupów' }).click();
  const d = await pobieranie;
  expect(d.suggestedFilename()).toMatch(/^lista-zakupow-[\w.-]+-2026-06-01\.pdf$/);
  await expect(lista(page).getByTestId('stan-eksportu-zakupow')).toContainText('Zapisano lista-');
  const t = (await tekstPdf(readFileSync((await d.path()) ?? ''))).replace(/\u00a0/g, ' ');
  const zl = (gr: string) => {
    const w = BigInt(gr);
    const zlote = (w / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${zlote},${(w % 100n).toString().padStart(2, '0')} zł`;
  };
  for (const k of oczek('najtaniej').koszyki) expect(t).toContain(zl(k.suma ?? '0'));
  expect(t).toContain('sprawdź w sklepie przed zakupem');
});

test('„Kupione” zmniejsza sumę „do kupienia” o kwotę pozycji, jedno „Cofnij” przywraca', async ({
  page,
}) => {
  await otworz(page, { wzorzec: true });
  await tryb(page, /Ręczny wybór/);
  const suma = lista(page).getByTestId('suma-do-kupienia').locator('[data-gr]');
  const przed = BigInt((await dataGr(suma)) ?? '0');
  // Cegła ścienna w ręcznym trybie idzie sama do „sklep-d” (dostawa 0): różnica = wartość pozycji.
  const wartosc = BigInt(
    (await dataGr(koszyk(page, 'sklep-d').getByTestId('pozycje-koszyka'))) ?? '0',
  );
  await lista(page).getByLabel('Kupione: Cegła ścienna').check();
  await expect(pozycja(page, 'cegla-scienna')).toHaveAttribute('data-kupione', 'tak');
  await expect(suma).toHaveAttribute('data-gr', String(przed - wartosc));
  await expect(lista(page).getByTestId('kupione-poza-koszykami')).toContainText('Cegła ścienna');
  await cofnij(page).click();
  await expect(suma).toHaveAttribute('data-gr', String(przed));
  await expect(pozycja(page, 'cegla-scienna')).toHaveAttribute('data-kupione', 'nie');
});

test('wpisanie zużycia zmienia ilość i koszyki; wpisana ilość ma własne źródło', async ({
  page,
}) => {
  await otworz(page, { wzorzec: true });
  await tryb(page, /Najtaniej/);
  const stal = pozycja(page, 'stal-zbrojeniowa');
  await expect(stal.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', '1250');
  const hurtownia = koszyk(page, 'hurtownia-b').getByTestId('pozycje-koszyka');
  expect(await dataGr(hurtownia)).toBe('58230000');

  await stal.getByText('Zużycie i ilość: Stal zbrojeniowa').click();
  const zuzycie = stal.getByLabel(/^Zużycie \(/);
  await zuzycie.focus();
  await zuzycie.fill('200');
  await stal.getByRole('button', { name: 'Zapisz zużycie: Stal zbrojeniowa' }).click();
  await expect(stal.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', '2500');
  await expect(hurtownia).toHaveAttribute('data-gr', '116460000');
  await expect(stal.getByTestId('ilosc-zakupu')).toContainText('wpisana przez Ciebie (zużycie)');

  const ilosc = stal.getByLabel(/^Ilość do kupienia/);
  await ilosc.focus();
  await ilosc.fill('10');
  await stal.getByRole('button', { name: 'Zapisz ilość: Stal zbrojeniowa' }).click();
  await expect(stal.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', '10');
  await expect(stal.getByTestId('ilosc-zakupu')).toContainText('wpisana przez Ciebie (ilość)');
  await stal.getByRole('button', { name: 'Wróć do obliczonej ilości: Stal zbrojeniowa' }).click();
  await expect(stal.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', '2500');
});

test('pozycja bez normy jest „do uzupełnienia”; ilość wpisana; dodanie okna w 2D zwiększa listę o 1', async ({
  page,
}) => {
  await otworz(page, { wzorzec: false });
  const okna = pozycja(page, 'okno-pcv');
  await expect(okna.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', /^\d+$/);
  const zOknami = Number(await okna.getByTestId('ilosc-zakupu').getAttribute('data-ilosc'));
  expect(zOknami).toBeGreaterThan(0);

  // Membrana dachowa nie ma normy zużycia: ilości nie zgadujemy.
  const membrana = pozycja(page, 'membrana-dachowa');
  await expect(membrana.getByTestId('do-uzupelnienia')).toBeVisible();
  await expect(membrana.getByTestId('ilosc-zakupu')).toContainText('brak normy — wpisz');
  const ilosc = membrana.getByLabel(/^Ilość do kupienia/);
  await ilosc.focus();
  await ilosc.fill('3');
  await membrana.getByRole('button', { name: 'Zapisz ilość: Membrana dachowa' }).click();
  await expect(membrana.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', '3');
  await expect(membrana.getByTestId('do-uzupelnienia')).toHaveCount(0);

  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const dodaj = page.getByTestId('panel-obiektu').getByRole('button', { name: /^Dodaj okno — / });
  await expect(dodaj.first()).toBeVisible();
  const n = await dodaj.count();
  expect(n).toBeGreaterThan(0);
  for (let i = 0; i < n; i++) {
    await dodaj.nth(i).click();
    if ((await okna.getByTestId('ilosc-zakupu').getAttribute('data-ilosc')) === String(zOknami + 1))
      break;
  }
  await expect(okna.getByTestId('ilosc-zakupu')).toHaveAttribute('data-ilosc', String(zOknami + 1));
});

test('„Sprawdź w sklepie”: href z zakodowaną frazą, atrybuty bezpieczeństwa, żądanie bez danych projektu', async ({
  page,
  context,
}) => {
  const zadania: { url: string; referer: string | undefined; dane: string | null }[] = [];
  await context.route('https://sklep.example/**', (r) => {
    const z = r.request();
    zadania.push({ url: z.url(), referer: z.headers()['referer'], dane: z.postData() });
    return r.fulfill({ contentType: 'text/html', body: '<p>sklep</p>' });
  });
  await otworz(page, { wzorzec: true });
  const link = pozycja(page, 'beton-fundamentowy').getByRole('link', {
    name: /^Sprawdź w sklepie/,
  });
  await expect(link).toHaveAttribute('href', 'https://sklep.example/szukaj?q=beton%20fundamentowy');
  await expect(link).toHaveAttribute('target', '_blank');
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveAttribute('referrerpolicy', 'no-referrer');
  // Sklepy bez szablonu nie mają linku.
  await expect(pozycja(page, 'beton-fundamentowy').getByRole('link')).toHaveCount(1);

  const [nowa] = await Promise.all([context.waitForEvent('page'), link.click()]);
  await nowa.waitForLoadState();
  expect(zadania).toHaveLength(1);
  expect(zadania[0]?.url).toBe('https://sklep.example/szukaj?q=beton%20fundamentowy');
  expect(zadania[0]?.dane).toBeNull();
  expect(zadania[0]?.referer ?? '').toBe('');
});

test('klawiatura i role; cele dotyku ≥ 44 px na telefonie; brak przewijania poziomego', async ({
  page,
  isMobile,
}) => {
  await otworz(page, { wzorzec: true });
  await expect(lista(page).getByRole('list', { name: 'Materiały do kupienia' })).toBeVisible();
  await expect(lista(page).getByRole('group', { name: 'Tryb koszyka' })).toBeVisible();
  // Klawiatura: zaznaczenie „Kupione” spacją.
  const kupione = lista(page).getByLabel('Kupione: Beton fundamentowy');
  await kupione.focus();
  await page.keyboard.press('Space');
  await expect(pozycja(page, 'beton-fundamentowy')).toHaveAttribute('data-kupione', 'tak');
  await page.keyboard.press('Space');
  await expect(pozycja(page, 'beton-fundamentowy')).toHaveAttribute('data-kupione', 'nie');
  if (!isMobile) return;
  const beton = pozycja(page, 'beton-fundamentowy');
  await tryb(page, /Ręczny wybór/);
  for (const e of [
    beton.locator('label', { hasText: 'Kupione' }),
    beton.getByLabel(/^Sklep: /),
    beton.getByRole('link', { name: /^Sprawdź w sklepie/ }),
    beton.getByText('Zużycie i ilość: Beton fundamentowy'),
    lista(page).locator('label', { hasText: 'Najtaniej' }),
  ]) {
    await e.scrollIntoViewIfNeeded();
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  await beton.getByText('Zużycie i ilość: Beton fundamentowy').click();
  for (const e of [
    beton.getByLabel(/^Zużycie \(/),
    beton.getByRole('button', { name: /^Zapisz zużycie/ }),
    beton.getByRole('button', { name: /^Zapisz ilość/ }),
  ]) {
    await e.scrollIntoViewIfNeeded();
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  const przewija = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(przewija).toBe(false);
  await expect(panel(page)).toBeVisible();
});
