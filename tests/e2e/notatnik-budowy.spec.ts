import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E16-04b — panel „Notatnik budowy”: wpisy (dodanie, edycja, usunięcie, cofnij/ponów, filtr), zdjęcia
 * z pliku (miniatura, tylko id w pliku projektu, zastępnik po utracie magazynu), zastrzeżenie i ostrzeżenie
 * RODO przy zapisie pliku, offline, cele dotyku na telefonie.
 */

/** Najmniejszy poprawny PNG (1 × 1 px). */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

interface Zapisany {
  construction?: {
    contractors: { id: string; name: string; contact?: string }[];
    journal: { id: string; date: string; kind: string; text: string; photos: string[] }[];
  };
}

const notatnik = (page: Page) => page.getByTestId('notatnik-budowy');
const formularz = (page: Page) => notatnik(page).getByTestId('formularz-wpisu');
const wpisy = (page: Page) => notatnik(page).getByTestId('wpis');

async function otworz(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const plan = page.getByTestId('plan-budowy');
  await plan.getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await expect(formularz(page)).toBeVisible();
}

async function plik(page: Page): Promise<{ tekst: string; dane: Zapisany }> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  // Plik z danymi osobowymi (kontakty, notatnik w historii zmian): najpierw potwierdzenie RODO.
  const okno = page.getByRole('alertdialog');
  const jest = await okno.waitFor({ state: 'visible', timeout: 1500 }).then(
    () => true,
    () => false,
  );
  if (jest) await okno.getByRole('button', { name: 'Zapisz plik' }).click();
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return { tekst, dane: JSON.parse(tekst) as Zapisany };
}

async function dodaj(page: Page, tekst: string, rodzaj?: string, data?: string) {
  const f = formularz(page);
  if (rodzaj) await f.getByLabel('Rodzaj wpisu').selectOption(rodzaj);
  if (data) await f.getByLabel('Data wpisu').fill(data);
  await f.getByLabel('Treść wpisu').fill(tekst);
  await f.getByRole('button', { name: 'Dodaj wpis' }).click();
  await expect(notatnik(page).getByText(tekst, { exact: true })).toBeVisible();
}

test('stałe zastrzeżenie: notatnik nie zastępuje dziennika budowy kierownika', async ({ page }) => {
  await otworz(page);
  await expect(notatnik(page).getByTestId('zastrzezenie-notatnika')).toContainText(
    'nie zastępuje dziennika budowy prowadzonego przez kierownika budowy',
  );
});

test('dodanie, edycja, usunięcie, cofnij i ponów — każde jedną operacją', async ({ page }) => {
  await otworz(page);
  await dodaj(page, 'Wylano ławy');
  expect((await plik(page)).dane.construction?.journal).toHaveLength(1);

  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Edytuj wpis/ })
    .click();
  await expect(notatnik(page).getByRole('form', { name: 'Edycja wpisu notatnika' })).toBeVisible();
  await formularz(page).getByLabel('Treść wpisu').fill('Wylano ławy i płytę');
  await formularz(page).getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first()).toContainText('Wylano ławy i płytę');

  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Usuń wpis/ })
    .click();
  await expect(wpisy(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(wpisy(page)).toHaveCount(1);
  await page.getByRole('button', { name: /^Ponów/ }).click();
  await expect(wpisy(page)).toHaveCount(0);
});

test('filtr wpisów: rodzaj i zakres dat; lista od najnowszych', async ({ page }) => {
  await otworz(page);
  await dodaj(page, 'Stary wpis', 'note', '2026-01-10');
  await dodaj(page, 'Problem z wodą', 'problem', '2026-02-10');
  await dodaj(page, 'Decyzja o oknach', 'decision', '2026-03-10');
  await expect(wpisy(page).first()).toContainText('Decyzja o oknach');

  const filtr = notatnik(page).getByTestId('filtr-wpisow');
  await filtr.getByLabel('Filtr: rodzaj').selectOption('problem');
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first()).toContainText('Problem z wodą');

  await filtr.getByLabel('Filtr: rodzaj').selectOption('');
  await filtr.getByLabel('Filtr: od dnia').fill('2026-02-01');
  await filtr.getByLabel('Filtr: do dnia').fill('2026-02-28');
  await expect(wpisy(page)).toHaveCount(1);
  await filtr.getByLabel('Filtr: do dnia').fill('2025-01-01');
  await expect(notatnik(page).getByTestId('brak-wpisow')).toContainText(
    'Brak wpisów dla tego filtra',
  );
});

test('zdjęcie z pliku: miniatura, w pliku tylko id, przeładowanie, usuń + cofnij, zastępnik', async ({
  page,
}) => {
  await otworz(page);
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'ława.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await dodaj(page, 'Ławy ze zdjęciem');
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('1 zdjęcie');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Anuluj' }).click();
  const { tekst, dane } = await plik(page);
  const zdjecia = dane.construction?.journal[0]?.photos ?? [];
  expect(zdjecia).toHaveLength(1);
  expect(zdjecia[0]).toMatch(/^zdj-/);
  expect(tekst).not.toContain('data:');

  // Przeładowanie: autozapis i IndexedDB — wpis i miniatura są.
  await expect(page.getByText('Zapisano w przeglądarce')).toBeVisible();
  await page.reload();
  await expect(wpisy(page).first()).toContainText('Ławy ze zdjęciem');
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  // Usunięcie wpisu nie kasuje zdjęcia: po cofnięciu miniatura wraca.
  await wpisy(page)
    .first()
    .getByRole('button', { name: /^Usuń wpis/ })
    .click();
  await expect(wpisy(page)).toHaveCount(0);
  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();

  // Podgląd w pełnym rozmiarze.
  await wpisy(page).first().getByRole('button', { name: 'Powiększ zdjęcie' }).click();
  await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Podgląd zdjęcia' })).toHaveCount(0);

  // Zdjęcie na innym urządzeniu: magazyn zdjęć pusty → zastępczy podpis.
  await page.evaluate(
    () =>
      new Promise<void>((ok) => {
        const r = indexedDB.deleteDatabase('planer-dzialki-zdjecia');
        r.onsuccess = r.onerror = r.onblocked = () => ok();
      }),
  );
  await page.reload();
  await expect(wpisy(page).first().getByTestId('zdjecie-brak')).toContainText(
    'Zdjęcie jest na innym urządzeniu',
  );
});

test('RODO: zapis pliku z kontaktem pokazuje ostrzeżenie PRZED pobraniem; Anuluj nie zapisuje', async ({
  page,
}) => {
  await otworz(page);
  const plan = page.getByTestId('plan-budowy');
  await plan.getByLabel('Nazwa wykonawcy').fill('Ekipa Test');
  await plan.getByLabel('Kontakt (opcjonalnie)').fill('tel. 600 000 000');
  await plan.getByRole('button', { name: 'Dodaj wykonawcę' }).click();

  let pobrano = 0;
  page.on('download', () => pobrano++);
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('RODO');
  await page.waitForTimeout(300);
  expect(pobrano).toBe(0); // ostrzeżenie jest przed pobraniem
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await page.waitForTimeout(300);
  expect(pobrano).toBe(0);

  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Zapisz plik' }).click();
  await pobieranie;
});

test('RODO: kontakt usunięty z planu zostaje w historii zmian — ostrzeżenie nadal się pojawia', async ({
  page,
}) => {
  await otworz(page);
  const plan = page.getByTestId('plan-budowy');
  await plan.getByLabel('Nazwa wykonawcy').fill('Ekipa Historia');
  await plan.getByLabel('Kontakt (opcjonalnie)').fill('tel. 500 000 000');
  await plan.getByRole('button', { name: 'Dodaj wykonawcę' }).click();
  await plan.getByRole('button', { name: /^Usuń wykonawcę/ }).click();
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('historii zmian');
});

test('offline: wpis dodaje się bez sieci', async ({ page, context }) => {
  await otworz(page);
  await context.setOffline(true);
  await dodaj(page, 'Wpis bez sieci');
  await expect(wpisy(page)).toHaveCount(1);
  await context.setOffline(false);
});

test('dodanie wpisu samą klawiaturą (Tab / Enter)', async ({ page }) => {
  await otworz(page);
  const f = formularz(page);
  await f.getByLabel('Treść wpisu').focus();
  await page.keyboard.type('Wpis z klawiatury');
  // Treść → „Zrób zdjęcie” → „Dodaj zdjęcie z pliku” → „Dodaj wpis”.
  for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
  await expect(f.getByRole('button', { name: 'Dodaj wpis' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(wpisy(page)).toHaveCount(1);
  await expect(wpisy(page).first()).toContainText('Wpis z klawiatury');
});

test('telefon: dodanie wpisu w ≤ 3 dotknięciach od pierwszego dotknięcia sekcji, cele ≥ 44 px', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  const f = formularz(page);
  const przyciski = [
    f.getByRole('button', { name: 'Dodaj wpis' }),
    f.getByRole('button', { name: 'Zrób zdjęcie' }),
  ];
  for (const p of przyciski) {
    const b = await p.boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
  // Dotknięcia liczymy od pierwszego dotknięcia sekcji: pole treści, „Dodaj wpis”
  // (domyślnie: dziś, bieżący etap, notatka).
  let dotkniec = 0;
  const dotknij = async (l: Locator) => {
    dotkniec++;
    if (isMobile) await l.tap();
    else await l.click();
  };
  await dotknij(f.getByLabel('Treść wpisu'));
  await page.keyboard.type('Dotknięciowy wpis');
  await dotknij(f.getByRole('button', { name: 'Dodaj wpis' }));
  await expect(wpisy(page)).toHaveCount(1);
  expect(dotkniec).toBeLessThanOrEqual(3);
  if (isMobile) {
    const b = await wpisy(page)
      .first()
      .getByRole('button', { name: /^Edytuj wpis/ })
      .boundingBox();
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test('więcej niż 12 zdjęć we wpisie: komunikat i nadmiar nie jest zapisywany', async ({ page }) => {
  await otworz(page);
  const pliki = Array.from({ length: 13 }, (_, i) => ({
    name: `z${i}.png`,
    mimeType: 'image/png',
    buffer: PNG,
  }));
  await formularz(page).getByTestId('zdjecie-plik').setInputFiles(pliki);
  await expect(formularz(page).getByRole('alert')).toContainText('najwyżej 12');
  await expect(formularz(page).getByTestId('miniatura')).toHaveCount(12);
});

test('lista wpisów: po 20, „Pokaż starsze” dokłada kolejne', async ({ page }) => {
  const projekt = JSON.parse(
    readFileSync(new URL('../wzorcowe/budowa-plan.planer.json', import.meta.url), 'utf8'),
  ) as { construction: { journal: unknown[] } };
  projekt.construction.journal = Array.from({ length: 25 }, (_, i) => ({
    id: `wpis-${i + 1}`,
    date: `2026-01-${String((i % 28) + 1).padStart(2, '0')}`,
    stageId: 'dzialka-formalnosci',
    kind: 'note',
    text: `Wpis numer ${i + 1}`,
    photos: [],
  }));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wpisy.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(wpisy(page)).toHaveCount(20);
  await notatnik(page)
    .getByRole('button', { name: /^Pokaż starsze \(5\)/ })
    .click();
  await expect(wpisy(page)).toHaveCount(25);
  await expect(notatnik(page).getByRole('button', { name: /Pokaż starsze/ })).toHaveCount(0);
});

test('„Sprzątanie zdjęć”: zajętość, potwierdzenie, zdjęcie z projektu zostaje', async ({
  page,
}) => {
  await otworz(page);
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await dodaj(page, 'Wpis ze zdjęciem do sprzątania');

  const sekcja = notatnik(page).getByTestId('sprzatanie-zdjec');
  await expect(sekcja.getByTestId('zajetosc-zdjec')).toBeVisible();
  await sekcja.getByRole('button', { name: 'Sprzątanie zdjęć' }).click();
  const okno = page.getByRole('alertdialog');
  await expect(okno).toContainText('Tego nie da się cofnąć');
  await okno.getByRole('button', { name: 'Anuluj' }).click();
  await expect(sekcja.getByTestId('wynik-sprzatania')).toHaveCount(0);

  await sekcja.getByRole('button', { name: 'Sprzątanie zdjęć' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Usuń nieużywane zdjęcia' })
    .click();
  await expect(sekcja.getByTestId('wynik-sprzatania')).toContainText('Usunięto 0');
  await expect(wpisy(page).first().getByTestId('miniatura')).toBeVisible();
});

test('podgląd zdjęcia: Tab zostaje w oknie, kliknięcie tła zamyka, fokus wraca na miniaturę', async ({
  page,
}) => {
  await otworz(page);
  await formularz(page)
    .getByTestId('zdjecie-plik')
    .setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: PNG });
  await expect(formularz(page).getByTestId('miniatura')).toBeVisible();
  await dodaj(page, 'Wpis do podglądu');
  const otwieracz = wpisy(page).first().getByRole('button', { name: 'Powiększ zdjęcie' });
  await otwieracz.click();
  const okno = page.getByRole('dialog', { name: 'Podgląd zdjęcia' });
  await expect(okno).toBeVisible();
  const zamknij = okno.getByRole('button', { name: 'Zamknij' });
  await expect(zamknij).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(zamknij).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(zamknij).toBeFocused();

  await page.mouse.click(4, 4); // tło okna
  await expect(okno).toHaveCount(0);
  await expect(otwieracz).toBeFocused();
});
