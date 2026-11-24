import type { Locator, Page } from '@playwright/test';

/**
 * Pomocnik nagłówka (E23-01b): na telefonie pionowo (< 640 px) przyciski pliku, PDF, historii, motywu,
 * Poradników i „Ponów” są w arkuszu pod przyciskiem „Menu”. `otworzMenu` otwiera arkusz, gdy jest
 * potrzebny i zamknięty; na szerszych ekranach nic nie robi. Arkusz zamyka się po kliknięciu pozycji.
 */
export async function otworzMenu(page: Page): Promise<void> {
  const menu = page.getByRole('button', { name: 'Menu', exact: true });
  if ((await menu.isVisible()) && (await menu.getAttribute('aria-expanded')) !== 'true') {
    await menu.click();
  }
}

/** Przycisk nagłówka po nazwie (dokładnej); na telefonie najpierw otwiera „Menu”; „Skróty” na dotyku w telefonie = „Pomoc i dane”. */
export async function przyciskNaglowka(page: Page, nazwa: string | RegExp): Promise<Locator> {
  await otworzMenu(page);
  const naglowek = page.locator('header');
  // E23-17: na dotyku w telefonie „Skróty” są ukryte — pomoc otwiera „Pomoc i dane” z „Menu”
  // (dokładanego leniwie, więc lokator czeka na przycisk).
  if (nazwa === 'Skróty') {
    const skroty = naglowek.getByRole('button', { name: 'Skróty', exact: true });
    if (!(await skroty.isVisible())) {
      return naglowek.getByRole('button', { name: 'Pomoc i dane', exact: true });
    }
  }
  return naglowek.getByRole('button', { name: nazwa, exact: typeof nazwa === 'string' });
}

/** Kliknięcie przycisku nagłówka (z otwarciem „Menu” na telefonie). */
export async function klikNaglowka(page: Page, nazwa: string | RegExp): Promise<void> {
  await (await przyciskNaglowka(page, nazwa)).click();
}

type NazwaMotywu = 'Jasny' | 'Ciemny' | 'Systemowy';
const KOLEJNOSC: NazwaMotywu[] = ['Jasny', 'Ciemny', 'Systemowy'];

/**
 * Wybór motywu z nagłówka: od `lg` kliknięcie segmentu; poniżej — przycisk „Motyw: …” przełącza
 * cyklicznie (jasny → ciemny → systemowy), więc klikamy do skutku (na telefonie z otwarciem „Menu”).
 */
export async function wybierzMotyw(page: Page, nazwa: NazwaMotywu): Promise<void> {
  const grupa = page.getByRole('group', { name: 'Motyw' });
  if (await grupa.isVisible()) {
    await grupa.getByRole('button', { name: nazwa, exact: true }).click();
    return;
  }
  for (let i = 0; i < KOLEJNOSC.length; i++) {
    await otworzMenu(page);
    const cel = page
      .locator('header')
      .getByRole('button', { name: `Motyw: ${nazwa.toLowerCase()}`, exact: true });
    if (await cel.isVisible()) {
      await page.keyboard.press('Escape');
      return;
    }
    await page
      .locator('header')
      .getByRole('button', { name: /^Motyw: / })
      .click();
  }
  throw new Error(`Nie ustawiono motywu ${nazwa}`);
}

/** Czy wybrany jest dany motyw (segment `aria-pressed` albo podpis przycisku cyklu). */
export async function motywWybrany(page: Page, nazwa: NazwaMotywu): Promise<boolean> {
  const grupa = page.getByRole('group', { name: 'Motyw' });
  if (await grupa.isVisible()) {
    const p = await grupa
      .getByRole('button', { name: nazwa, exact: true })
      .getAttribute('aria-pressed');
    return p === 'true';
  }
  await otworzMenu(page);
  const jest = await page
    .locator('header')
    .getByRole('button', { name: `Motyw: ${nazwa.toLowerCase()}`, exact: true })
    .isVisible();
  await page.keyboard.press('Escape');
  return jest;
}
