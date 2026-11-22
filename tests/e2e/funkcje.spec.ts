import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka, przyciskNaglowka } from './naglowek';

/*
 * E21-01a (ADR-049 p. 1–4): preferencja `planer-dzialki:funkcje` (podstawiona w `addInitScript`, bez haków
 * na `window`) chowa interfejs funkcji, ale nie zmienia pliku projektu: „Zapisz plik” daje ten sam plik
 * bajt w bajt co bez preferencji, a po usunięciu preferencji i przeładowaniu dane są widoczne.
 * Bez preferencji (zestaw „Pełny”) wszystko jest widoczne — to dzisiejsza aplikacja.
 */

const KLUCZ = 'planer-dzialki:funkcje';
const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const BUDOWA = wzor('budowa-dom-pietrowy.planer.json');
const KOSZTORYS = wzor('kosztorys-dom-pietrowy.planer.json');
const CENY = wzor('ceny-dom.planer.json');
const MEBLE = wzor('meble-3d.planer.json');
const POKOJE = wzor('pomieszczenia-prostokat-3-pokoje.planer.json');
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

type Id =
  | 'plan-budowy'
  | 'kosztorys'
  | 'ceny'
  | 'poradniki'
  | 'asystent'
  | 'podpowiedzi'
  | 'gotowce'
  | 'meble'
  | 'geoportal';

/** Lokator interfejsu funkcji (lista lokatorów: co ma zniknąć po wyłączeniu). */
type Lokator = (page: Page) => Promise<Locator[]> | Locator[];

interface Przypadek {
  id: Id;
  projekt: string;
  /** Przygotowanie strony po wczytaniu projektu (np. zaznaczenie pokoju). */
  przygotuj?: (page: Page) => Promise<void>;
  lokatory: Lokator;
}

const PRZYPADKI: Przypadek[] = [
  {
    id: 'plan-budowy',
    projekt: BUDOWA,
    lokatory: (p) => [p.getByTestId('plan-budowy')],
  },
  {
    id: 'kosztorys',
    projekt: KOSZTORYS,
    lokatory: (p) => [p.getByTestId('kosztorys')],
  },
  {
    id: 'ceny',
    projekt: CENY,
    lokatory: (p) => [p.getByTestId('ceny-sklepy')],
  },
  {
    id: 'poradniki',
    projekt: BUDOWA,
    lokatory: async (p) => [await przyciskNaglowka(p, 'Poradniki')],
  },
  {
    id: 'asystent',
    projekt: BUDOWA,
    lokatory: (p) => [p.getByRole('button', { name: 'Asystent — krok po kroku' })],
  },
  {
    id: 'gotowce',
    projekt: BUDOWA,
    lokatory: (p) => [p.getByRole('button', { name: 'Gotowe układy' })],
  },
  {
    id: 'podpowiedzi',
    projekt: BUDOWA,
    lokatory: (p) => [
      p.getByTestId('karta-co-dalej'),
      p.getByRole('button', { name: 'Pomoc: Na start' }),
    ],
  },
  {
    id: 'meble',
    projekt: POKOJE,
    przygotuj: async (p) => {
      await expect(p.getByTestId('pokoj')).toHaveCount(3);
      await p.getByTestId('pokoj').first().click();
      await expect(p.getByTestId('panel-pomieszczen')).toBeVisible();
    },
    lokatory: (p) => [p.getByTestId('sekcja-mebli'), p.getByTestId('karta-stylow')],
  },
  {
    id: 'geoportal',
    projekt: BUDOWA,
    lokatory: (p) => [p.getByRole('region', { name: 'Zdjęcie i teren z geoportalu' })],
  },
];

/**
 * Preferencja podstawiana przed startem aplikacji (przy każdym wczytaniu strony): lista wyłączonych
 * jest w `sessionStorage` karty (`wyl-testu`); brak listy → klucz preferencji usunięty.
 */
async function przygotujStrone(page: Page) {
  await page.addInitScript(
    ([klucz, cennik]) => {
      const w = window as unknown as Record<string, unknown>;
      w.__PLANER_KOSZTORYS__ = cennik;
      const wyl = sessionStorage.getItem('wyl-testu');
      if (wyl)
        localStorage.setItem(
          klucz as string,
          JSON.stringify({ v: 1, z: 'wlasny', wyl: JSON.parse(wyl) }),
        );
      else localStorage.removeItem(klucz as string);
    },
    [KLUCZ, { cennik: CENNIK, zalozenia: ZALOZENIA, warianty: WARIANTY }] as const,
  );
}

/** Ustawia (albo usuwa) preferencję i przeładowuje stronę; potem wczytuje projekt. */
async function przeladuj(page: Page, wyl: Id[] | null, projekt: string) {
  await page.goto('/');
  await page.evaluate((l) => {
    if (l) sessionStorage.setItem('wyl-testu', JSON.stringify(l));
    else sessionStorage.removeItem('wyl-testu');
  }, wyl);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'funkcje.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(projekt),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapiszBajty(page: Page): Promise<Buffer> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  // Pliki z danymi osobowymi (wykonawcy, notatnik) najpierw proszą o potwierdzenie (RODO).
  const rodo = page.getByRole('alertdialog', { name: /danymi osobowymi/ });
  const pierwsze = await Promise.race([
    pobieranie.then(() => 'plik'),
    rodo.waitFor().then(() => 'rodo'),
  ]);
  if (pierwsze === 'rodo') await rodo.getByRole('button', { name: 'Zapisz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '');
}

const widoczne = async (page: Page, p: Przypadek, ma: boolean) => {
  for (const l of await p.lokatory(page)) {
    if (ma) await expect(l.first()).toBeVisible();
    else await expect(l).toHaveCount(0);
  }
};

test.beforeEach(async ({ page }) => {
  await przygotujStrone(page);
});

for (const przypadek of PRZYPADKI) {
  test(`funkcja „${przypadek.id}”: wyłączona chowa interfejs, plik bez zmian, po usunięciu preferencji wraca`, async ({
    page,
  }) => {
    // Bez preferencji (zestaw „Pełny”): interfejs jest; wzorzec zapisu.
    await przeladuj(page, null, przypadek.projekt);
    await przypadek.przygotuj?.(page);
    await widoczne(page, przypadek, true);
    const wzorzec = await zapiszBajty(page);

    // Preferencja wyłącza funkcję: interfejs znika, plik identyczny bajt w bajt.
    await przeladuj(page, [przypadek.id], przypadek.projekt);
    await przypadek.przygotuj?.(page);
    await widoczne(page, przypadek, false);
    expect((await zapiszBajty(page)).equals(wzorzec)).toBe(true);

    // Po usunięciu preferencji i przeładowaniu dane i interfejs wracają.
    await przeladuj(page, null, przypadek.projekt);
    await przypadek.przygotuj?.(page);
    await widoczne(page, przypadek, true);
    expect((await zapiszBajty(page)).equals(wzorzec)).toBe(true);
  });
}

test('wyłączenie „kosztorys” wyłącza też „ceny” (ceny wymagają kosztorysu)', async ({ page }) => {
  const ceny = PRZYPADKI.find((p) => p.id === 'ceny') as Przypadek;
  await przeladuj(page, ['kosztorys'], CENY);
  await expect(page.getByTestId('kosztorys')).toHaveCount(0);
  await widoczne(page, ceny, false);
});

test('wyłączone „ceny” zostawiają kosztorys', async ({ page }) => {
  await przeladuj(page, ['ceny'], CENY);
  await expect(page.getByTestId('kosztorys')).toBeVisible();
  await expect(page.getByTestId('ceny-sklepy')).toHaveCount(0);
});

for (const tresc of [
  '{nie json',
  '{"v":2,"wyl":["meble","asystent"]}',
  '{"v":1,"wyl":["nie-ma"]}',
]) {
  test(`preferencja ${tresc}: wszystko włączone`, async ({ page }) => {
    await page.addInitScript((t) => {
      localStorage.setItem('planer-dzialki:funkcje', t);
    }, tresc);
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Asystent — krok po kroku' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Gotowe układy' })).toBeVisible();
  });
}

test('meble wyłączone w interfejsie są nadal rysowane w rzucie i w 3D', async ({ page }) => {
  await przeladuj(page, ['meble'], MEBLE);
  await expect(page.getByTestId('sekcja-mebli')).toHaveCount(0);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () =>
      Object.keys((window as unknown as { __scena?: { meble: object } }).__scena?.meble ?? {})
        .length > 0,
  );
  const liczba = await page.evaluate(
    () =>
      (window as unknown as { __scena: { meble: Record<string, { liczba: number }> } }).__scena
        .meble['dom-1']?.liczba ?? 0,
  );
  expect(liczba).toBeGreaterThan(0);
});
