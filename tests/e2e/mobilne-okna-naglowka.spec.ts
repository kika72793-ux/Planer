import { expect, test, type Page } from '@playwright/test';
import { otworzMenu } from './naglowek';

/*
 * E23-01b (ADR-050 p. 3): nagłówek na telefonie i okna nagłówka.
 *  - telefon pionowo (360 i 412 px): w pasku 2D/3D, Cofnij i „Menu” w jednym rzędzie, bez poziomego
 *    przewijania; reszta w arkuszu „Menu” z widocznymi podpisami; każda pozycja działa; „Skróty” tylko w arkuszu (w oknie jest
 *    instalacja aplikacji, E20-03a);
 *  - tablet 810 px: pasek w jednym rzędzie, motyw jednym przyciskiem (cykl z podpisem stanu);
 *  - desktop: okna „Skróty”, „Eksport PDF”, „Historia wersji” — jedno naraz, Esc zamyka, fokus wraca.
 * Projekty: `desktop`, `telefon`, `tablet` (każdy ma własne testy; pozostałe są pomijane).
 */

async function start(page: Page) {
  await page.goto('/');
  await expect(page.getByTestId('panel')).toBeVisible();
}

const projekt = () => test.info().project.name;

/** Środki pionowe wszystkich widocznych przycisków paska (nagłówek). */
async function srodkiPaska(page: Page): Promise<number[]> {
  return page.locator('header').evaluate((h) =>
    [...h.querySelectorAll('button')]
      .filter((b) => b.getClientRects().length > 0)
      .map((b) => {
        const r = b.getBoundingClientRect();
        return Math.round(r.top + r.height / 2);
      }),
  );
}

async function brakPrzewijaniaPoziomego(page: Page) {
  const [szer, okno] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    window.innerWidth,
  ]);
  expect(szer).toBeLessThanOrEqual(okno ?? 0);
}

test.describe('telefon pionowo', () => {
  test.skip(() => projekt() !== 'telefon', 'tylko projekt telefon');

  for (const [szer, wys] of [
    [360, 780],
    [412, 839],
  ] as const) {
    test(`${szer} px: pasek w jednym rzędzie, bez przewijania, w pasku tylko 2D/3D, Cofnij, Menu`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: szer, height: wys });
      await start(page);
      const naglowek = page.locator('header');
      const widoczne = await naglowek.evaluate((h) =>
        [...h.querySelectorAll('button')]
          .filter((b) => b.getClientRects().length > 0)
          .map((b) => (b.textContent ?? '').trim()),
      );
      expect(widoczne).toEqual(['2D', '3D', 'Cofnij', 'Menu']);
      const srodki = await srodkiPaska(page);
      expect(Math.max(...srodki) - Math.min(...srodki)).toBeLessThanOrEqual(4);
      await brakPrzewijaniaPoziomego(page);
      // Podpis „Cofnij” jest widoczny (nie tylko ikona).
      await expect(naglowek.getByRole('button', { name: 'Cofnij' })).toContainText('Cofnij');
      // Cele ≥ 44 px.
      for (const b of await naglowek.getByRole('button').all()) {
        if (!(await b.isVisible())) continue;
        const r = await b.boundingBox();
        expect(r?.height ?? 0).toBeGreaterThanOrEqual(43.5);
        expect(r?.width ?? 0).toBeGreaterThanOrEqual(43.5);
      }
    });

    test(`${szer} px: arkusz „Menu” — każda pozycja ma widoczny podpis i mieści się w ekranie`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: szer, height: wys });
      await start(page);
      const menu = page.getByRole('button', { name: 'Menu', exact: true });
      await expect(menu).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('.menu-naglowka')).toBeHidden();
      await menu.click();
      await expect(menu).toHaveAttribute('aria-expanded', 'true');
      const arkusz = page.locator('.menu-naglowka');
      await expect(arkusz).toBeVisible();
      const pozycje: [string, RegExp][] = [
        ['Ponów', /Ponów/],
        ['Otwórz plik', /Otwórz plik/],
        ['Zapisz plik', /Zapisz plik/],
        ['Eksport PDF', /Eksport PDF/],
        ['Historia wersji', /Historia/],
        ['Poradniki', /Poradniki/],
        ['Pomoc i dane', /Pomoc i dane/],
        ['Motyw: systemowy', /Motyw: systemowy/],
      ];
      for (const [nazwa, podpis] of pozycje) {
        const p = arkusz.getByRole('button', { name: nazwa, exact: true });
        await expect(p).toBeVisible();
        await expect(p).toContainText(podpis);
        const r = await p.boundingBox();
        expect(r?.height ?? 0).toBeGreaterThanOrEqual(43.5);
        expect((r?.x ?? -1) + (r?.width ?? 0)).toBeLessThanOrEqual(szer);
      }
      // E23-17: „Skróty” (klawiatura) są ukryte na dotyku; pomoc otwiera „Pomoc i dane” z arkusza.
      await expect(arkusz.getByRole('button', { name: 'Skróty', exact: true })).toBeHidden();
      await brakPrzewijaniaPoziomego(page);
      // Esc zamyka arkusz, fokus na „Menu”.
      await page.keyboard.press('Escape');
      await expect(arkusz).toBeHidden();
      await expect(menu).toBeFocused();
    });
  }

  test('pozycje „Menu” działają: Otwórz plik, Zapisz plik, Eksport PDF, Historia, Poradniki, Motyw', async ({
    page,
  }) => {
    await start(page);
    const arkusz = page.locator('.menu-naglowka');
    const pozycja = (nazwa: string) => arkusz.getByRole('button', { name: nazwa, exact: true });

    // Otwórz plik → okno wyboru pliku.
    await otworzMenu(page);
    const [wybor] = await Promise.all([
      page.waitForEvent('filechooser'),
      pozycja('Otwórz plik').click(),
    ]);
    expect(wybor.isMultiple()).toBe(false);
    await expect(arkusz).toBeHidden();

    // Zapisz plik → pobranie.
    await otworzMenu(page);
    const [pobrany] = await Promise.all([
      page.waitForEvent('download'),
      pozycja('Zapisz plik').click(),
    ]);
    expect(pobrany.suggestedFilename()).toMatch(/\.json$/);

    // Eksport PDF i Historia: jedno okno naraz, fokus po Esc na „Menu”.
    await otworzMenu(page);
    await pozycja('Eksport PDF').click();
    await expect(page.getByRole('region', { name: 'Eksport PDF' })).toBeVisible();
    await otworzMenu(page);
    await pozycja('Historia wersji').click();
    await expect(page.getByRole('region', { name: 'Historia wersji' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Eksport PDF' })).toHaveCount(0);
    await page
      .getByRole('region', { name: 'Historia wersji' })
      .getByRole('button', { name: 'Zamknij' })
      .click();
    await expect(page.getByRole('region', { name: 'Historia wersji' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();

    // Poradniki → okno, Esc, fokus na „Menu”.
    await otworzMenu(page);
    await pozycja('Poradniki').click();
    await expect(page.getByRole('dialog', { name: 'Poradniki i słownik' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Poradniki i słownik' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Menu', exact: true })).toBeFocused();

    // Motyw: cykl jasny → ciemny → systemowy → jasny; podpis stanu zmienia się.
    // Domyślnie motyw systemowy; cykl: systemowy → jasny → ciemny → systemowy.
    for (const [z, na] of [
      ['systemowy', 'jasny'],
      ['jasny', 'ciemny'],
      ['ciemny', 'systemowy'],
    ] as const) {
      await otworzMenu(page);
      await pozycja(`Motyw: ${z}`).click();
      await otworzMenu(page);
      await expect(pozycja(`Motyw: ${na}`)).toBeVisible();
      await page.keyboard.press('Escape');
    }
  });

  test('Ponów w arkuszu działa po zmianie i cofnięciu', async ({ page }) => {
    await start(page);
    await page.getByRole('button', { name: 'Dodaj: garaż' }).click();
    await page.locator('header').getByRole('button', { name: 'Cofnij' }).click();
    await otworzMenu(page);
    const ponow = page
      .locator('.menu-naglowka')
      .getByRole('button', { name: 'Ponów', exact: true });
    await expect(ponow).toBeEnabled();
    await ponow.click();
    await otworzMenu(page);
    await expect(ponow).toBeDisabled();
  });

  test('dotknięcie poza arkuszem zamyka go', async ({ page }) => {
    await start(page);
    await otworzMenu(page);
    await expect(page.locator('.menu-naglowka')).toBeVisible();
    await page.getByRole('heading', { name: 'Dodaj obiekt' }).click();
    await expect(page.locator('.menu-naglowka')).toBeHidden();
  });
});

test.describe('tablet 810 px', () => {
  test.skip(() => projekt() !== 'tablet', 'tylko projekt tablet');

  test('pasek w jednym rzędzie, motyw jednym przyciskiem z podpisem stanu', async ({ page }) => {
    await page.setViewportSize({ width: 810, height: 1080 });
    await start(page);
    const srodki = await srodkiPaska(page);
    expect(srodki.length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...srodki) - Math.min(...srodki)).toBeLessThanOrEqual(4);
    await brakPrzewijaniaPoziomego(page);
    const naglowek = page.locator('header');
    await expect(naglowek.getByRole('group', { name: 'Motyw' })).toBeHidden();
    await expect(naglowek.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
    const motyw = naglowek.getByRole('button', { name: /^Motyw: / });
    await expect(motyw).toHaveCount(1);
    await expect(motyw).toHaveAccessibleName('Motyw: systemowy');
    await motyw.click();
    await expect(motyw).toHaveAccessibleName('Motyw: jasny');
    await motyw.click();
    await expect(motyw).toHaveAccessibleName('Motyw: ciemny');
    await expect(page.locator('html')).toHaveAttribute('data-motyw', 'ciemny');
    await motyw.click();
    await expect(motyw).toHaveAccessibleName('Motyw: systemowy');
  });
});

test.describe('telefon poziomo i pomoc na dotyku (E23-17, E23-24)', () => {
  test.skip(() => projekt() !== 'telefon', 'tylko projekt telefon');

  test('844×390: w pasku 2D/3D, Cofnij, Menu w jednym rzędzie; arkusz „Menu” z podpisami', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await start(page);
    const naglowek = page.locator('header');
    const widoczne = await naglowek.evaluate((h) =>
      [...h.querySelectorAll('button')]
        .filter((b) => b.getClientRects().length > 0)
        .map((b) => (b.textContent ?? '').trim()),
    );
    expect(widoczne).toEqual(['2D', '3D', 'Cofnij', 'Menu']);
    const srodki = await srodkiPaska(page);
    expect(Math.max(...srodki) - Math.min(...srodki)).toBeLessThanOrEqual(4);
    await brakPrzewijaniaPoziomego(page);
    await otworzMenu(page);
    const arkusz = page.locator('.menu-naglowka');
    await expect(arkusz).toBeVisible();
    for (const nazwa of ['Ponów', 'Otwórz plik', 'Zapisz plik', 'Eksport PDF', 'Historia wersji']) {
      const p = arkusz.getByRole('button', { name: nazwa, exact: true });
      await expect(p).toBeVisible();
      await expect(p).toContainText(nazwa.split(' ')[0] ?? '');
    }
    // Arkusz mieści się w ekranie (przewija się w środku, nie wychodzi poza dół).
    const r = await arkusz.boundingBox();
    expect((r?.y ?? 0) + (r?.height ?? 0)).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');
    await expect(arkusz).toBeHidden();
  });

  test('„Pomoc i dane” z „Menu” otwiera pomoc; „Skróty” ukryte na dotyku', async ({ page }) => {
    await start(page);
    await expect(
      page.locator('header').getByRole('button', { name: 'Skróty', exact: true }),
    ).toBeHidden();
    await otworzMenu(page);
    await page
      .locator('.menu-naglowka')
      .getByRole('button', { name: 'Pomoc i dane', exact: true })
      .click();
    await expect(page.getByRole('region', { name: 'Skróty klawiaturowe' })).toBeVisible();
    await expect(page.locator('.menu-naglowka')).toBeHidden();
  });
});

test.describe('okna nagłówka na desktopie', () => {
  test.skip(() => projekt() !== 'desktop', 'tylko projekt desktop');

  const okna = [
    { przycisk: 'Skróty', region: 'Skróty klawiaturowe' },
    { przycisk: 'Eksport PDF', region: 'Eksport PDF' },
    { przycisk: 'Historia wersji', region: 'Historia wersji' },
  ] as const;

  test('otwarcie Skrótów, PDF i Historii po kolei: widoczne tylko ostatnie', async ({ page }) => {
    await start(page);
    const naglowek = page.locator('header');
    for (let i = 0; i < okna.length; i++) {
      const o = okna[i] ?? okna[0];
      await naglowek.getByRole('button', { name: o.przycisk }).click();
      await expect(page.getByRole('region', { name: o.region })).toBeVisible();
      for (const inne of okna) {
        if (inne !== o)
          await expect(page.getByRole('region', { name: inne.region })).toHaveCount(0);
      }
      // „Historia wersji” (jak dotąd) nie ma `aria-expanded`.
      if (o.przycisk !== 'Historia wersji') {
        await expect(naglowek.getByRole('button', { name: o.przycisk })).toHaveAttribute(
          'aria-expanded',
          'true',
        );
      }
    }
  });

  for (const o of okna) {
    test(`${o.przycisk}: Esc zamyka, fokus wraca do przycisku`, async ({ page }) => {
      await start(page);
      const przycisk = page.locator('header').getByRole('button', { name: o.przycisk });
      await przycisk.click();
      await expect(page.getByRole('region', { name: o.region })).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('region', { name: o.region })).toHaveCount(0);
      await expect(przycisk).toBeFocused();
      if (o.przycisk !== 'Historia wersji') {
        await expect(przycisk).toHaveAttribute('aria-expanded', 'false');
      }
    });

    test(`${o.przycisk}: Esc z wnętrza okna zamyka, „Zamknij” oddaje fokus`, async ({ page }) => {
      await start(page);
      const przycisk = page.locator('header').getByRole('button', { name: o.przycisk });
      await przycisk.click();
      const region = page.getByRole('region', { name: o.region });
      await expect(region).toBeVisible();
      await region.getByRole('button', { name: 'Zamknij' }).focus();
      await page.keyboard.press('Escape');
      await expect(region).toHaveCount(0);
      await expect(przycisk).toBeFocused();
      await przycisk.click();
      await expect(region).toBeVisible();
      await region.getByRole('button', { name: 'Zamknij' }).click();
      await expect(region).toHaveCount(0);
      await expect(przycisk).toBeFocused();
    });
  }

  test('desktop: przyciski nagłówka mają podpisy, a motyw to trzy segmenty', async ({ page }) => {
    await start(page);
    const naglowek = page.locator('header');
    await expect(naglowek.getByRole('button', { name: 'Menu', exact: true })).toBeHidden();
    await expect(naglowek.getByRole('group', { name: 'Motyw' })).toBeVisible();
    await expect(naglowek.getByRole('button', { name: /^Motyw: / })).toBeHidden();
    await expect(naglowek.getByRole('button', { name: 'Zapisz plik' })).toContainText(
      'Zapisz plik',
    );
  });
});
