import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E4-07 (ADR-032) — strefy i komunikaty w edytorze. Fikcyjny zestaw testowy (progi zmyślone,
 * nie prawo) podstawiany tylko w trybie e2e przez window.__PLANER_ZESTAW__.
 */
const FIKCYJNY: unknown = JSON.parse(
  readFileSync(new URL('../fikstury/reguly/zestaw-fikcyjny.json', import.meta.url), 'utf8'),
);

async function otworz(page: Page, zestaw: unknown) {
  if (zestaw !== undefined) {
    await page.addInitScript((z) => {
      (window as unknown as { __PLANER_ZESTAW__: unknown }).__PLANER_ZESTAW__ = z;
    }, zestaw);
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
}

test('zastrzeżenie, wersja zestawu i lista z podstawą są widoczne (fikcyjny zestaw)', async ({
  page,
}) => {
  await otworz(page, FIKCYJNY);
  const panel = page.getByTestId('panel-zgodnosci');
  await expect(panel.getByTestId('zastrzezenie')).toHaveText(
    'Pomoc w planowaniu, nie opinia projektanta ani interpretacja przepisów.',
  );
  await expect(panel.getByTestId('wersja-zestawu')).toContainText('wersja 9.9.9');
  await expect(panel.getByTestId('wersja-zestawu')).toContainText('stan prawny na 2026-01-01');
  await expect(page.getByTestId('strefy-zakazu')).toBeAttached();
  await expect(panel.getByTestId('podsumowanie-zgodnosci')).toBeVisible();
});

test('pusty zestaw (WT-2024): neutralny komunikat „w przygotowaniu”, bez pasów i bez udawania zgodności', async ({
  page,
}) => {
  await otworz(page, undefined);
  const panel = page.getByTestId('panel-zgodnosci');
  const komunikat = panel.getByTestId('zgodnosc-w-przygotowaniu');
  await expect(komunikat).toContainText('Sprawdzanie przepisów jest w przygotowaniu');
  await expect(komunikat).toContainText('nie potwierdza zgodności');
  // Neutralnie: bez alarmu i bez klas błędu/ostrzeżenia (bez `role="status"` — to stały tekst,
  // a rola status w `main` zakłóciłaby lokatory komunikatów aplikacji).
  await expect(panel.getByRole('alert')).toHaveCount(0);
  await expect(panel.locator('.text-blad, .text-ostrzezenie')).toHaveCount(0);
  await expect(panel.getByTestId('lista-zgodnosci')).toHaveCount(0);
  await expect(panel).not.toContainText('Nie znaleziono naruszeń');
  await expect(page.getByTestId('strefy-zakazu').locator('polygon')).toHaveCount(0);
  await expect(panel.getByTestId('zastrzezenie')).toBeVisible();
});

test('komunikat o naruszeniu pojawia się w trakcie przeciągania domu (desktop)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'przeciąganie myszą tylko na komputerze');
  await otworz(page, FIKCYJNY);
  const dom = page.locator('[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]');
  const box = await dom.boundingBox();
  if (!box) throw new Error('brak domu');
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const lista = page.getByTestId('lista-zgodnosci');
  const naruszenia = lista.locator('[data-status="nie-spelnia"]');
  const przed = await naruszenia.count();

  await page.mouse.move(x, y);
  await page.mouse.down();
  // Dom na tyle blisko granicy zachodniej, by przekroczyć progi fikcyjnego zestawu.
  await page.mouse.move(x - box.width * 0.3, y, { steps: 20 });
  // Mysz wciąż wciśnięta — ocena z podglądu, nie z zatwierdzonego projektu.
  await expect(page.getByText('zmian w historii: 0')).toBeVisible();
  await expect(naruszenia.first()).toContainText('wymagane');
  await expect(naruszenia.first()).toContainText('Ściana 4 (dom)');
  await expect(naruszenia.first()).toContainText('(§ 1 ust. 1 (Dz.U. 2000 poz. 9999))');
  expect(await naruszenia.count()).toBeGreaterThan(przed);
  await expect(page.getByTestId('krawedz-naruszenia').first()).toBeAttached();
  await expect(page.getByTestId('etykieta-zgodnosci').first()).toContainText('m');
  // Minimum z kilku klatek (odporność na szum); luźny próg — budżet właściwy w teście jednostkowym.
  const czasy: number[] = [];
  for (let i = 0; i < 5; i++) {
    await page.mouse.move(x - box.width * (0.3 + i * 0.01), y);
    czasy.push(Number(await page.getByTestId('zgodnosc').getAttribute('data-czas-oceny-ms')));
  }
  expect(Math.min(...czasy)).toBeLessThan(50);
  // Podsumowanie (role=status) pochodzi ze stanu zatwierdzonego — nie zmienia się w trakcie gestu.
  await expect(page.getByTestId('podsumowanie-zgodnosci')).toHaveAttribute('role', 'status');
  await expect(lista).not.toHaveAttribute('role', /./);
  await page.mouse.up();
  await expect(page.getByText('zmian w historii: 1')).toBeVisible();
  await expect(naruszenia.first()).toBeVisible();
});
