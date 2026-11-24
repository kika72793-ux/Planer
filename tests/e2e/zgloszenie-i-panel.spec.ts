import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

/* E5-05 (ADR-037): odpowiedzi /api/* podstawione przez page.route — bez serwera i GitHuba. */
const FIKCYJNY: unknown = JSON.parse(
  readFileSync(new URL('../fikstury/reguly/zestaw-fikcyjny.json', import.meta.url), 'utf8'),
);

test.beforeEach(async ({ page }) => {
  await page.addInitScript((z) => {
    (window as unknown as { __PLANER_ZESTAW__: unknown }).__PLANER_ZESTAW__ = z;
  }, FIKCYJNY);
});

test('formularz zgłoszenia: walidacja, wysyłka bez projektu, komunikat', async ({ page }) => {
  const ciala: Array<Record<string, unknown>> = [];
  await page.route('**/api/zgloszenie', (r) => {
    ciala.push(r.request().postDataJSON() as Record<string, unknown>);
    return r.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.goto('/');
  const panel = page.getByTestId('panel-zgodnosci');
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: 'Zgłoś błąd w przepisie', exact: true }).click();
  const formularz = page.getByTestId('formularz-zgloszenia');
  await expect(formularz.getByLabel('Opis błędu')).toBeFocused();

  await formularz.getByRole('button', { name: 'Wyślij zgłoszenie' }).click();
  await expect(formularz.getByRole('alert')).toContainText('od 10 do 2000');
  expect(ciala).toHaveLength(0);

  await formularz.getByLabel('Opis błędu').fill('Próg odległości różni się od przepisu.');
  await formularz.getByRole('button', { name: 'Wyślij zgłoszenie' }).click();
  await expect(formularz.getByRole('status')).toContainText('Dziękujemy');
  expect(ciala).toHaveLength(1);
  const wyslane = ciala[0] ?? {};
  expect(Object.keys(wyslane).sort()).toEqual(['aplikacja', 'opis', 'www', 'zestaw']);
  // E23-15: zgłoszenie niesie wersję aplikacji (niepusty tekst).
  expect(typeof wyslane['aplikacja']).toBe('string');
  expect(String(wyslane['aplikacja']).length).toBeGreaterThan(0);
  expect(wyslane['www']).toBe('');
});

test('błąd serwera pokazuje ogólny komunikat', async ({ page }) => {
  await page.route('**/api/zgloszenie', (r) =>
    r.fulfill({ status: 502, contentType: 'application/json', body: '{"ok":false}' }),
  );
  await page.goto('/');
  const panel = page.getByTestId('panel-zgodnosci');
  await panel.getByRole('button', { name: 'Zgłoś błąd w przepisie', exact: true }).click();
  const formularz = page.getByTestId('formularz-zgloszenia');
  await formularz.getByLabel('Opis błędu').fill('Opis wystarczająco długi.');
  await formularz.getByRole('button', { name: 'Wyślij zgłoszenie' }).click();
  await expect(formularz.getByRole('alert')).toContainText('Nie udało się wysłać');
});

test('zgłoszenie przy wyniku reguły niesie jej identyfikator', async ({ page }) => {
  let cialo: Record<string, unknown> = {};
  await page.route('**/api/zgloszenie', (r) => {
    cialo = r.request().postDataJSON() as Record<string, unknown>;
    return r.fulfill({ status: 201, contentType: 'application/json', body: '{"ok":true}' });
  });
  await page.goto('/');
  const przycisk = page.getByTestId('lista-zgodnosci').getByRole('button').first();
  await przycisk.click();
  await page.getByLabel('Opis błędu').fill('Opis wystarczająco długi.');
  await page.getByRole('button', { name: 'Wyślij zgłoszenie' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Dziękujemy' })).toBeVisible();
  expect(typeof cialo['regulaId']).toBe('string');
});

test('analityka jest domyślnie wyłączona w e2e, a po włączeniu wysyła tylko rodzaj', async ({
  page,
}) => {
  const zadania: string[] = [];
  await page.route('**/api/zdarzenie', (r) => {
    zadania.push(r.request().postData() ?? '');
    return r.fulfill({ status: 202, body: '{"ok":true}' });
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  expect(zadania).toHaveLength(0);

  // Z włączoną analityką czysty start (bez autozapisu) liczy się jako nowy projekt.
  const inny = await page.context().newPage();
  await inny.addInitScript(() => {
    (window as unknown as { __PLANER_ANALITYKA__: boolean }).__PLANER_ANALITYKA__ = true;
  });
  await inny.route('**/api/zdarzenie', (r) => {
    zadania.push(r.request().postData() ?? '');
    return r.fulfill({ status: 202, body: '{"ok":true}' });
  });
  await inny.goto('/');
  await expect(inny.getByTestId('dzialka')).toBeVisible();
  await expect.poll(() => zadania.length).toBeGreaterThan(0);
  expect(zadania[0]).toBe('{"rodzaj":"projekt-nowy"}');
});

test('panel statystyk: liczby z 30 dni po podaniu tokenu, błędny token', async ({ page }) => {
  const dane = {
    ok: true,
    dni: 30,
    sumy: { 'projekt-nowy': 12, 'import-uldk': 7, 'eksport-pdf': 3 },
    szereg: [{ dzien: '2026-06-15', 'projekt-nowy': 12, 'import-uldk': 7, 'eksport-pdf': 3 }],
  };
  await page.route('**/api/statystyki', (r) => {
    const ok = r.request().headers()['authorization'] === 'Bearer dobry';
    return r.fulfill({
      status: ok ? 200 : 401,
      contentType: 'application/json',
      body: JSON.stringify(ok ? dane : { ok: false }),
    });
  });
  await page.goto('/panel/');
  await page.getByLabel('Token panelu').fill('zly');
  await page.getByRole('button', { name: 'Pokaż' }).click();
  await expect(page.getByRole('status')).toHaveText('Niepoprawny token.');

  await page.getByLabel('Token panelu').fill('dobry');
  await page.getByRole('button', { name: 'Pokaż' }).click();
  const sumy = page.getByRole('table', { name: 'Sumy z 30 dni' });
  await expect(sumy.getByRole('row', { name: 'Nowe projekty 12' })).toBeVisible();
  await expect(sumy.getByRole('row', { name: 'Importy ULDK 7' })).toBeVisible();
  await expect(sumy.getByRole('row', { name: 'Eksporty PDF 3' })).toBeVisible();
  await expect(page.getByRole('row', { name: /2026-06-15/ })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('30 dni');
});
