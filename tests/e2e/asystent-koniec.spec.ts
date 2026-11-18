import { expect, test, type Page } from '@playwright/test';
import {
  KREATOR,
  kreatorPierwszeOpcje,
  naglowek,
  otworz,
  otworzAsystenta,
  panel,
  podlacz,
  przycisk,
  tresc,
  wymiary,
  zapiszTekst,
  rowneProjektowi,
} from './asystentPomocnicze';

/*
 * E23-02b: koniec asystenta — rzut dopasowany do domu, „Obejrzyj w 3D” z kadru od strony drogi, komunikat
 * z „Cofnij wstawienie” znikający po 8 s, jedna kolejność przycisków (Wstecz po lewej, główny po prawej),
 * podświetlenie boku działki w kroku o drodze. Dane z prawdziwych scenariuszy, żadnych żądań poza lokalnymi.
 */

const komunikat = (page: Page) => page.getByTestId('komunikat-tresc');
const guzik = (page: Page, nazwa: string) =>
  panel(page).getByRole('button', { name: nazwa, exact: true });

/** Kolejność: „Wstecz” leży na lewo od przycisku głównego i występuje w DOM przed nim. */
async function sprawdzKolejnosc(page: Page, glowny: string) {
  const wstecz = guzik(page, 'Wstecz');
  const g = guzik(page, glowny);
  await expect(wstecz).toBeVisible();
  await expect(g).toBeVisible();
  const nazwy = await panel(page).getByRole('button').allInnerTexts();
  expect(nazwy.indexOf('Wstecz')).toBeGreaterThanOrEqual(0);
  expect(nazwy.indexOf('Wstecz')).toBeLessThan(nazwy.indexOf(glowny));
  const [a, b] = [await wstecz.boundingBox(), await g.boundingBox()];
  expect((a?.x ?? 0) + (a?.y ?? 0) * 10_000).toBeLessThan((b?.x ?? 0) + (b?.y ?? 0) * 10_000);
}

/** Od zera do ekranu „Ustaw na działce” z jedną dodatkową kontrolą kolejności przycisków w każdym kroku. */
async function doUstawienia(page: Page, kolejnosc = false) {
  await otworz(page);
  await otworzAsystenta(page);
  await wymiary(page, '20', '30');
  await expect(naglowek(page)).toHaveText(tresc('droga'));

  // Podświetlenie boku: wybór opcji i najechanie; numery wierzchołków widoczne w tym kroku.
  await expect(page.getByTestId('numer-wierzcholka')).toHaveCount(4);
  const bok1 = panel(page).getByLabel(/^Bok 1–2/);
  await bok1.check();
  await expect(page.getByTestId('bok-podswietlony')).toHaveAttribute('data-bok', '0');
  if (kolejnosc) await sprawdzKolejnosc(page, 'Ustaw drogę i dalej');
  await przycisk(page, 'Ustaw drogę i dalej').click();
  await expect(page.getByTestId('bok-podswietlony')).toHaveCount(0);

  await expect(naglowek(page)).toHaveText(tresc('plan'));
  await panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true }).check();
  if (kolejnosc) {
    const nazwy = await panel(page).getByRole('button').allInnerTexts();
    expect(nazwy.indexOf('Wstecz')).toBeLessThan(nazwy.indexOf('Dalej'));
    await sprawdzKolejnosc(page, 'Dalej');
  }
  await przycisk(page, 'Dalej').click();

  await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
  if (kolejnosc) {
    await sprawdzKolejnosc(page, 'Dalej');
    const wPasku = await page.getByTestId('asystent-przyciski').getByRole('button').allInnerTexts();
    expect(wPasku).toEqual(['Wstecz', 'Pomiń', 'Dalej']);
  }
  await kreatorPierwszeOpcje(page, async () => {});
  expect(KREATOR.pytania.length).toBeGreaterThan(0);

  const karta = panel(page)
    .getByRole('button', { name: /^Ustaw na działce — / })
    .first();
  await expect(karta).toBeVisible();
  if (kolejnosc) await expect(guzik(page, 'Wstecz')).toBeVisible();
  await karta.click();
  await expect(panel(page).getByRole('button', { name: 'Wstaw', exact: true })).toBeVisible();
  if (kolejnosc) await sprawdzKolejnosc(page, 'Wstaw');
}

test('kolejność przycisków: Wstecz po lewej, główny po prawej w każdym kroku', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page, true);
});

test('po „Wstaw”: rzut dopasowany do domu, komunikat z „Cofnij wstawienie” i „Obejrzyj w 3D”', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();

  // Komunikat: bez „OK”, role status, przycisk „Cofnij wstawienie”.
  const pasek = page
    .locator('main')
    .getByRole('status')
    .filter({ has: komunikat(page) });
  await expect(komunikat(page)).toContainText('Wstawiono układ');
  await expect(pasek.getByRole('button', { name: 'OK' })).toHaveCount(0);
  await expect(pasek.getByRole('button', { name: 'Cofnij wstawienie' })).toBeVisible();

  // Dom zajmuje co najmniej 40 % szerokości albo wysokości widoku rzutu.
  await expect
    .poll(async () => {
      const rzut = await page.getByTestId('rzut').boundingBox();
      const dom = await page.getByTestId('rzut').getByTestId('obiekt').first().boundingBox();
      if (!rzut || !dom) return 0;
      return Math.max(dom.width / rzut.width, dom.height / rzut.height);
    })
    .toBeGreaterThanOrEqual(0.4);

  // „Obejrzyj w 3D”: kamera na 1600 mm ± 200 mm, po stronie boku drogi (bok 1–2 = południe, z > cel).
  await przycisk(page, 'Obejrzyj w 3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  type Kam = { pozycja: number[]; cel: number[] };
  const kamera = () =>
    page.evaluate(() => (window as never as { __scena: { kamera: Kam } }).__scena.kamera);
  await expect.poll(async () => (await kamera()).pozycja[1]).toBeGreaterThanOrEqual(1.4);
  const k = await kamera();
  expect(k.pozycja[1]).toBeLessThanOrEqual(1.8);
  expect(k.pozycja[2]).toBeGreaterThan(k.cel[2] as number);
  // bok drogi (y = 0) leży na południe od środka działki: kamera na z > 0 (środek sceny w 0)
  expect(k.pozycja[2]).toBeGreaterThan(0);
});

test('„Cofnij wstawienie” w komunikacie cofa całe wstawienie jedną operacją', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  const przedWstawieniem = await zapiszTekst(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  await page.getByRole('button', { name: 'Cofnij wstawienie' }).click();
  await rowneProjektowi(page, przedWstawieniem);
  await expect(komunikat(page)).toBeHidden();
});

test('komunikat „Wstawiono układ” znika sam po 8 s', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(komunikat(page)).toContainText('Wstawiono układ');
  await expect(komunikat(page)).toBeHidden({ timeout: 15_000 });
});
