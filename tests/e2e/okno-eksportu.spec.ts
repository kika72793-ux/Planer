import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka, przyciskNaglowka } from './naglowek';
import { tekstPdf } from './tekstPdf';

/*
 * E22-09b — okno „Eksport”: PDF rzutu, DXF (kondygnacje, warstwy), wpisy dla kierownika budowy
 * (PDF i CSV) i plik projektu. Wzorce: `dom-pietrowy-pokoje-schody` (DXF, wymiary wewnętrzne) i
 * `protokoly-dom` (wpisy; CSV = `wpisy-dom.oczekiwane.csv`).
 */

const WZORCE = new URL('../wzorcowe/', import.meta.url);
const tekst = (nazwa: string) => readFileSync(new URL(nazwa, WZORCE), 'utf8');
const PIETROWY = tekst('dom-pietrowy-pokoje-schody.planer.json');

async function wczytaj(page: Page, plik: string, pref?: unknown) {
  if (pref !== undefined) {
    await page.addInitScript((p) => {
      if (localStorage.getItem('planer-dzialki:funkcje') === null)
        localStorage.setItem('planer-dzialki:funkcje', JSON.stringify(p));
    }, pref);
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'projekt.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(plik),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function otworzOkno(page: Page) {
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

/** DXF, który ma pobrać okno — pliki wzorcowe zweryfikowane testem jednostkowym `oknoEksportuDxf`. */
const wzorzecDxf = (nazwa: string) => readFileSync(new URL(`okno-eksportu/${nazwa}.dxf`, WZORCE));

test('okno „Eksport”: PDF, DXF (bajt w bajt), plik projektu; Esc zamyka i oddaje fokus', async ({
  page,
}) => {
  await wczytaj(page, PIETROWY);
  const okno = await otworzOkno(page);
  await expect(okno.getByRole('heading', { name: 'Eksport', exact: true })).toBeVisible();

  const pdf = await pobierz(page, () =>
    okno.getByRole('button', { name: 'Pobierz PDF', exact: true }).click(),
  );
  expect(pdf.nazwa).toMatch(/^dzialka-.+-1-\d+\.pdf$/);
  expect(pdf.bajty.subarray(0, 5).toString()).toBe('%PDF-');

  const dxf = await pobierz(page, () =>
    okno.getByRole('button', { name: 'Pobierz DXF', exact: true }).click(),
  );
  expect(dxf.nazwa).toMatch(/^dzialka-.+\.dxf$/);
  expect(dxf.bajty.subarray(0, 12).toString('latin1')).toBe('  0\nSECTION\n');
  expect(Buffer.compare(dxf.bajty, wzorzecDxf('domyslne-pro'))).toBe(0);

  const plik = await pobierz(page, () =>
    okno.getByRole('button', { name: 'Zapisz plik projektu' }).click(),
  );
  expect(plik.nazwa).toMatch(/\.json$/);
  expect(plik.bajty.toString('utf8')).toMatch(/"schemaVersion":\s*19/);

  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
  // Na telefonie arkusz „Menu” zamknął się po kliknięciu — fokus wraca na „Menu”.
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if (await menu.isVisible()) await expect(menu).toBeFocused();
  else await expect(await przyciskNaglowka(page, 'Eksport')).toBeFocused();
});

test('DXF: wybór kondygnacji i warstw zmienia plik; jest równy wzorcowi', async ({ page }) => {
  await wczytaj(page, PIETROWY);
  const okno = await otworzOkno(page);
  const sekcja = okno.getByTestId('eksport-dxf');
  const kondygnacje = sekcja.getByRole('group', { name: 'Kondygnacje w DXF' });
  await expect(kondygnacje.getByRole('checkbox')).toHaveCount(2);
  const ostatnia = kondygnacje.getByRole('checkbox').last();
  await ostatnia.uncheck();
  await okno.getByRole('checkbox', { name: 'Wymiary wewnętrzne' }).check();
  await okno.getByRole('checkbox', { name: 'Kreskowanie ścian z legendą' }).check();
  await okno.getByRole('checkbox', { name: 'Opisy', exact: true }).uncheck();

  const dxf = await pobierz(page, () =>
    sekcja.getByRole('button', { name: 'Pobierz DXF', exact: true }).click(),
  );
  expect(Buffer.compare(dxf.bajty, wzorzecDxf('parter-wymiary-wew-kreskowanie'))).toBe(0);
  const tekstDxf = dxf.bajty.toString('latin1');
  expect(tekstDxf).toContain('WYMIARY_WEW_K0');
  expect(tekstDxf).not.toContain('SCIANY_K1');
  // Bez kondygnacji DXF nie powstaje.
  await kondygnacje.getByRole('checkbox').first().uncheck();
  await expect(sekcja.getByRole('button', { name: 'Pobierz DXF', exact: true })).toBeDisabled();
});

test('PDF z wymiarami wewnętrznymi zawiera wymiar pomieszczenia z oczekiwanego', async ({
  page,
}) => {
  await wczytaj(page, PIETROWY);
  const okno = await otworzOkno(page);
  const pobierzPdf = () =>
    pobierz(page, () => okno.getByRole('button', { name: 'Pobierz PDF', exact: true }).click());
  // Bok pokoju LB (parter) = jeden odcinek 3950 mm (ręczne `wymiary-wewnetrzne.oczekiwane.json`).
  const policz = async () =>
    ((await tekstPdf((await pobierzPdf()).bajty)).match(/3,95 m/g) ?? []).length;
  const bez = await policz();
  await okno.getByRole('checkbox', { name: 'Wymiary wewnętrzne' }).check();
  expect(await policz()).toBeGreaterThan(bez);
});

test('wyłączone „Eksport do CAD” i „Rysunek dla profesjonalisty”: bez DXF, bez wyboru warstw', async ({
  page,
}) => {
  await wczytaj(page, PIETROWY, { v: 1, wyl: ['eksport-cad', 'rysunek-pro'] });
  const okno = await otworzOkno(page);
  await expect(okno.getByRole('button', { name: 'Pobierz DXF', exact: true })).toHaveCount(0);
  await expect(okno.getByTestId('warstwy-eksportu')).toHaveCount(0);
  await expect(okno.getByRole('button', { name: 'Pobierz PDF', exact: true })).toBeVisible();
  await expect(okno.getByRole('button', { name: 'Zapisz plik projektu' })).toBeVisible();
});

test('DXF przy wyłączonym „Rysunku dla profesjonalisty” = zbudujDxf bez opcji', async ({
  page,
}) => {
  await wczytaj(page, PIETROWY, { v: 1, wyl: ['rysunek-pro'] });
  const okno = await otworzOkno(page);
  const dxf = await pobierz(page, () =>
    okno.getByRole('button', { name: 'Pobierz DXF', exact: true }).click(),
  );
  expect(Buffer.compare(dxf.bajty, wzorzecDxf('bez-rysunku-pro'))).toBe(0);
});

test('wpisy dla kierownika: CSV = oczekiwane bajt w bajt, PDF, zakres dat; RODO przed pobraniem', async ({
  page,
}) => {
  await wczytaj(page, tekst('protokoly-dom.planer.json'));
  const okno = await otworzOkno(page);
  const sekcja = okno.getByTestId('eksport-wpisow');
  await sekcja.getByRole('button', { name: 'Pobierz CSV: wpisy' }).click();
  const potwierdzenie = page.getByRole('alertdialog');
  await expect(potwierdzenie).toContainText('dane osobowe');
  // Anulowanie nie pobiera pliku.
  await potwierdzenie.getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie).toHaveCount(0);

  const csv = await pobierz(page, async () => {
    await sekcja.getByRole('button', { name: 'Pobierz CSV: wpisy' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  });
  expect(csv.nazwa).toMatch(/^wpisy-projekt-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(csv.bajty.toString('utf8')).toBe(tekst('wpisy-dom.oczekiwane.csv'));

  const pdf = await pobierz(page, async () => {
    await sekcja.getByRole('button', { name: 'Pobierz PDF: wpisy' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Pobierz plik' }).click();
  });
  expect(pdf.nazwa).toMatch(/^wpisy-projekt-.*\.pdf$/);
  expect(pdf.bajty.subarray(0, 5).toString()).toBe('%PDF-');
  expect(await tekstPdf(pdf.bajty)).toContain('nie zastępuje dziennika budowy');

  // Odwrócony zakres dat blokuje pobranie.
  await sekcja.getByLabel('Od dnia').fill('2030-01-02');
  await sekcja.getByLabel('Do dnia').fill('2030-01-01');
  await expect(sekcja.getByRole('alert')).toContainText('późniejsza');
  await expect(sekcja.getByRole('button', { name: 'Pobierz CSV: wpisy' })).toBeDisabled();
});

test('wyłączone „Wpisy dla kierownika budowy”: brak sekcji wpisów', async ({ page }) => {
  await wczytaj(page, PIETROWY, { v: 1, wyl: ['wpisy-kierownika'] });
  const okno = await otworzOkno(page);
  await expect(okno.getByTestId('eksport-wpisow')).toHaveCount(0);
  await expect(okno.getByTestId('eksport-dxf')).toBeVisible();
});

test('istniejące skróty „Eksport PDF” i „Zapisz plik” działają jak dotąd', async ({ page }) => {
  await wczytaj(page, PIETROWY);
  await klikNaglowka(page, 'Eksport PDF');
  const panel = page.getByTestId('panel-eksportu-pdf');
  await expect(panel).toBeVisible();
  await expect(panel.getByTestId('eksport-dxf')).toHaveCount(0);
  await expect(page.getByTestId('okno-eksportu')).toHaveCount(0);
});

test('okno „Eksport”: sekcja „Model 3D (.glb)” prowadzi do widoku 3D', async ({ page }) => {
  await wczytaj(page, PIETROWY);
  const okno = await otworzOkno(page);
  const sekcja = okno.getByTestId('eksport-modelu-3d');
  await expect(sekcja).toContainText('pobierzesz w widoku 3D → Zdjęcie');
  await sekcja.getByRole('button', { name: 'Przejdź do widoku 3D' }).click();
  await expect(page.getByTestId('okno-eksportu')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '3D', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});
