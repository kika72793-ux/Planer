import { readFileSync } from 'node:fs';
import { klikNaglowka } from './naglowek';
import { expect, test, type Locator, type Page } from '@playwright/test';

/*
 * E17-04b — porównanie wariantów w panelu „Kosztorys” na wzorcu `kosztorys-dom` z wariantami fikcyjnymi
 * wstrzykniętymi w teście: różnica 4 598 250 gr (`kosztorys-dom.warianty.json`), wybór zmienia sumę
 * kosztorysu o tę różnicę, jedno „Cofnij” przywraca; źródła w nowej karcie; „brak danych” zamiast pustych
 * komórek; klawiatura i cele dotyku.
 */

const wzor = (n: string) => readFileSync(new URL(`../wzorcowe/${n}`, import.meta.url), 'utf8');
const PROJEKT = wzor('kosztorys-dom.planer.json');
const CENNIK: unknown = JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json'));
const WARIANTY = JSON.parse(wzor('kosztorys-dom.warianty-fikcyjne.json')) as {
  grupy: { warianty: Record<string, unknown>[] }[];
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
const OCZEKIWANE = JSON.parse(wzor('kosztorys-dom.warianty.json')) as {
  warianty: { wariantId: string; bruttoGr: number; roznicaDoWybranegoGr: number }[];
};
const KOSZTORYS = JSON.parse(wzor('kosztorys-dom.kosztorys.json')) as {
  razem: { bruttoGr: number };
};
const ROZNICA = 4_598_250;

async function otworz(page: Page, opcje: { warianty?: unknown; wzorzec?: boolean } = {}) {
  const { warianty = WARIANTY, wzorzec = true } = opcje;
  if (wzorzec) {
    await page.addInitScript(
      (d) => {
        (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
      },
      { cennik: CENNIK, zalozenia: ZALOZENIA, warianty },
    );
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (wzorzec) {
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'kosztorys-dom.planer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(PROJEKT),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

const panel = (page: Page) => page.getByTestId('kosztorys');
const warianty = (page: Page) => panel(page).getByTestId('warianty');
const karta = (page: Page, id: string) =>
  warianty(page).locator(`[data-testid="wariant"][data-wariant="${id}"]`);
const gr = async (l: Locator) => Number(await l.getAttribute('data-gr'));

test('koszt i różnica wariantów zgodne z ręcznym wynikiem; puste pola opisu ukryte, jedna uwaga zamiast „brak opisu”', async ({
  page,
}) => {
  await otworz(page);
  for (const o of OCZEKIWANE.warianty) {
    const k = karta(page, o.wariantId);
    await expect(k).toBeVisible();
    expect(await gr(k.getByTestId('koszt-wariantu')), o.wariantId).toBe(o.bruttoGr);
    expect(await gr(k.getByTestId('roznica-wariantu')), o.wariantId).toBe(o.roznicaDoWybranegoGr);
    // Puste pola opisu są ukryte (E23-03b); zamiast nich jedna uwaga na karcie.
    await expect(k.getByTestId('czas-wariantu')).toHaveCount(0);
    await expect(k.getByTestId('trwalosc-wariantu')).toHaveCount(0);
    await expect(k.getByTestId('brak-opisu')).toHaveCount(1);
    await expect(k.getByTestId('brak-opisu')).toContainText('pojawi się, gdy będą źródła');
  }
  await expect(karta(page, 'w-robocizna')).toHaveAttribute('data-wybrany', 'true');
  await expect(karta(page, 'w-robocizna').getByTestId('roznica-wariantu')).toHaveText('wybrany');
  expect(ROZNICA).toBe(
    OCZEKIWANE.warianty.find((w) => w.wariantId === 'w-material-i-robocizna')
      ?.roznicaDoWybranegoGr ?? 0,
  );
});

test('wybór wariantu zmienia sumę kosztorysu o różnicę z tabeli, jedno „Cofnij” przywraca', async ({
  page,
}) => {
  await otworz(page);
  const suma = panel(page).getByTestId('suma-brutto');
  await expect(suma).toBeVisible();
  expect(await gr(suma)).toBe(KOSZTORYS.razem.bruttoGr);

  await karta(page, 'w-material-i-robocizna')
    .getByRole('button', { name: /^Wybierz wariant: Materiał i robocizna/ })
    .click();
  await expect(karta(page, 'w-material-i-robocizna')).toHaveAttribute('data-wybrany', 'true');
  expect(await gr(suma)).toBe(KOSZTORYS.razem.bruttoGr + ROZNICA);
  // Różnica jest teraz liczona do nowo wybranego wariantu.
  expect(await gr(karta(page, 'w-robocizna').getByTestId('roznica-wariantu'))).toBe(-ROZNICA);

  await page.getByRole('button', { name: /^Cofnij/ }).click();
  await expect(karta(page, 'w-robocizna')).toHaveAttribute('data-wybrany', 'true');
  expect(await gr(suma)).toBe(KOSZTORYS.razem.bruttoGr);
  await klikNaglowka(page, /^Ponów/);
  expect(await gr(suma)).toBe(KOSZTORYS.razem.bruttoGr + ROZNICA);
});

test('źródła tez, czasu i trwałości otwierają się w nowej karcie (noopener noreferrer)', async ({
  page,
}) => {
  const dane = structuredClone(WARIANTY);
  const w = dane.grupy[0]?.warianty[0];
  if (!w) throw new Error('Brak wariantu');
  const zrodlo = (n: string) => ({
    opis: `Źródło ${n} (test)`,
    url: `https://example.com/${n}`,
    dostep: '2026-11-01',
  });
  w['plusy'] = [{ tekst: 'Szybki montaż (teza testowa)', zrodlo: zrodlo('plus') }];
  w['minusy'] = [{ tekst: 'Wymaga tynku (teza testowa)', zrodlo: zrodlo('minus') }];
  w['czasDni'] = { min: 10, max: 20, zrodlo: zrodlo('czas') };
  w['trwalosc'] = { opis: 'Długa (opis testowy)', zrodlo: zrodlo('trwalosc') };
  await otworz(page, { warianty: dane });
  const k = karta(page, String(w['id']));
  await expect(k.getByTestId('czas-wariantu')).toContainText('10–20 dni');
  const linki = k.getByTestId('zrodlo-wariantu');
  await expect(linki).toHaveCount(4);
  for (const l of await linki.all()) {
    await expect(l).toHaveAttribute('target', '_blank');
    await expect(l).toHaveAttribute('rel', /noopener/);
    await expect(l).toHaveAttribute('rel', /noreferrer/);
    await expect(l).toHaveAttribute('href', /^https:\/\/example\.com\//);
  }
  // Drugi wariant dalej bez tez.
  await expect(karta(page, 'w-robocizna').getByTestId('brak-opisu')).toHaveCount(1);
});

test('klawiatura: „Wybierz” jako przycisk z etykietą, Enter wybiera', async ({ page }) => {
  await otworz(page);
  const przycisk = karta(page, 'w-material-i-robocizna').getByRole('button', {
    name: /^Wybierz wariant:/,
  });
  await przycisk.focus();
  await expect(przycisk).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(karta(page, 'w-material-i-robocizna')).toHaveAttribute('data-wybrany', 'true');
  // Po wyborze przycisk mówi „Wybrany wariant: …” (zgodnie z widocznym tekstem, E23-11).
  await expect(
    karta(page, 'w-material-i-robocizna').getByRole('button', { name: /^Wybrany wariant:/ }),
  ).toBeDisabled();
  await expect(warianty(page).getByRole('region', { name: /^Warianty:/ })).toBeVisible();
});

test('telefon: karty jedna pod drugą, cele dotyku ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'układ i cele dotyku sprawdzamy na telefonie');
  await otworz(page);
  const a = await karta(page, 'w-material-i-robocizna').boundingBox();
  const b = await karta(page, 'w-robocizna').boundingBox();
  expect(a && b && b.y >= a.y + a.height - 1).toBe(true); // jedna pod drugą
  const przycisk = karta(page, 'w-material-i-robocizna').getByRole('button', {
    name: /^Wybierz wariant:/,
  });
  await przycisk.scrollIntoViewIfNeeded();
  expect((await przycisk.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test('wariant bez ceny: „brak ceny”, nie 0 (cennik z danych — bez cen)', async ({ page }) => {
  await otworz(page, { wzorzec: false });
  await panel(page).getByRole('button', { name: 'Utwórz kosztorys' }).click();
  await expect(warianty(page)).toBeVisible();
  const bezCeny = warianty(page).locator('[data-testid="koszt-wariantu"][data-brak-ceny="true"]');
  expect(await bezCeny.count()).toBeGreaterThan(0);
  await expect(bezCeny.first()).toContainText(/brak ceny|brak danych/);
  await expect(warianty(page).getByText('0,00 zł')).toHaveCount(0);
});
