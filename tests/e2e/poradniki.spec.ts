import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka, otworzMenu, przyciskNaglowka } from './naglowek';

/*
 * E19-01f — okno „Poradniki i słownik”. Dane do asercji czytamy z `dane/poradniki` i `dane/budowa`
 * (nie wpisujemy treści na sztywno); na sztywno tylko plakietka i nazwy kontrolek.
 */

const czytaj = <T>(sciezka: string): T => JSON.parse(readFileSync(sciezka, 'utf8')) as T;

interface Zrodlo {
  id: string;
  tytul: string;
  url: string;
  dostep: string;
}
interface Poradnik {
  slug: string;
  tytul: string;
  zrodla: Zrodlo[];
  doUzupelnienia: { klucz: string; opis: string }[];
}
interface Indeks {
  zastrzezenie: string;
  poradniki: { slug: string; tytul: string; etap: string; status: string }[];
}
interface Slownik {
  hasla: { id: string; termin: string; skrot?: string; status: string }[];
}
interface Proces {
  etapy: {
    id: string;
    nazwa: string;
    poradnik?: string;
    kroki: { id: string; nazwa: string; poradnik?: string }[];
  }[];
}

const indeks = czytaj<Indeks>('dane/poradniki/indeks.json');
const slownik = czytaj<Slownik>('dane/poradniki/slownik.json');
const proces = czytaj<Proces>('dane/budowa/proces.json');
const poradnik = (slug: string) => czytaj<Poradnik>(`dane/poradniki/${slug}.json`);

const PLAKIETKA = 'wersja robocza — niesprawdzona przez specjalistę';
// Poradnik z lukami `doUzupelnienia` i hasło bez definicji — z danych, nie wpisane na sztywno.
const zLukami = indeks.poradniki.find((p) => poradnik(p.slug).doUzupelnienia.length > 0);
const hasloBezDefinicji = slownik.hasla.find((h) => h.status === 'do-uzupelnienia');
const etap = proces.etapy.find((e) => e.poradnik && e.kroki.some((k) => k.poradnik));
const krok = etap?.kroki.find((k) => k.poradnik);

const plan = (page: Page) => page.getByTestId('plan-budowy');
const okno = (page: Page) => page.getByRole('dialog', { name: 'Poradniki i słownik' });

async function otworz(page: Page) {
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await klikNaglowka(page, 'Poradniki');
  await expect(okno(page)).toBeVisible();
}

async function otworzPoradnik(page: Page, tytul: string) {
  await okno(page).getByRole('button', { name: tytul }).first().click();
  await expect(okno(page).getByTestId('poradnik')).toBeVisible();
}

test('dane testowe są kompletne', () => {
  expect(zLukami).toBeDefined();
  expect(hasloBezDefinicji).toBeDefined();
  expect(krok).toBeDefined();
});

test('otwarcie: lista poradników wg etapów; otwarcie i zamknięcie nie zmienia projektu', async ({
  page,
}) => {
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  const cofnij = page.getByRole('button', { name: /^Cofnij/ });
  await expect(cofnij).toBeDisabled();
  await klikNaglowka(page, 'Poradniki');
  await expect(okno(page)).toBeVisible();
  const widoczne = indeks.poradniki.filter((p) => p.status !== 'planowany');
  for (const p of widoczne)
    await expect(okno(page).getByRole('button', { name: p.tytul }).first()).toBeAttached();
  await expect(okno(page).getByRole('tablist')).toBeVisible();
  await okno(page).getByRole('button', { name: 'Zamknij' }).click();
  await expect(okno(page)).toHaveCount(0);
  await expect(cofnij).toBeDisabled();
});

test('wyszukiwanie: wielkość liter i polskie znaki nie mają znaczenia', async ({ page }) => {
  await otworz(page);
  const pole = okno(page).getByRole('searchbox');
  const pierwszy = async (q: string) => {
    await pole.focus();
    await pole.fill(q);
    const wyniki = okno(page).getByTestId('wyniki').getByRole('button');
    await expect(wyniki.first()).toBeVisible();
    return (await wyniki.first().innerText()).trim();
  };
  const sso = await pierwszy('sso');
  expect(await pierwszy('SSO')).toBe(sso);
  const haslo = slownik.hasla.find((h) => h.skrot === 'SSO');
  expect(sso).toContain(haslo?.termin ?? '?');
  const z = await pierwszy('stan surowy');
  expect(z).toContain('Stan surowy');
  const p = indeks.poradniki.find((x) => /[ąćęłńóśźż]/i.test(x.tytul));
  expect(p).toBeDefined();
  const bez = (p?.tytul ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L');
  expect(await pierwszy(bez)).toBe(await pierwszy(p?.tytul ?? ''));
  await pole.fill('zzzqqq');
  await expect(okno(page).getByText('Nic nie znaleziono.')).toBeVisible();
});

test('poradnik: plakietka, pełne zastrzeżenie, źródła jako linki, luki do uzupełnienia', async ({
  page,
}) => {
  const wpis = zLukami;
  if (!wpis) throw new Error('brak poradnika z lukami');
  const dane = poradnik(wpis.slug);
  await otworz(page);
  await otworzPoradnik(page, wpis.tytul);
  const o = okno(page);
  await expect(o.getByTestId('plakietka')).toHaveText(PLAKIETKA);
  await expect(o.getByTestId('zastrzezenie')).toHaveText(indeks.zastrzezenie);
  for (const z of dane.zrodla) {
    const link = o.getByTestId('zrodla').locator(`a[href="${z.url}"]`);
    await expect(link).toHaveText(z.tytul);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(link).toHaveAttribute('rel', /noreferrer/);
    await expect(o.getByTestId('zrodla')).toContainText(z.dostep);
  }
  const luki = o.getByTestId('luki');
  for (const l of dane.doUzupelnienia) await expect(luki).toContainText(l.opis);
  await expect(luki).toContainText('do uzupełnienia — brak sprawdzonego źródła');
  // Treść jest tekstem: w oknie nie ma elementów spoza zestawu semantycznego (np. <script>).
  expect(await o.locator('script, iframe').count()).toBe(0);
});

test('słownik: hasło „do uzupełnienia” uczciwie bez definicji', async ({ page }) => {
  const h = hasloBezDefinicji;
  if (!h) throw new Error('brak hasła');
  await otworz(page);
  await okno(page).getByRole('tab', { name: 'Słownik' }).click();
  await expect(okno(page).getByTestId('zastrzezenie')).toHaveText(indeks.zastrzezenie);
  await okno(page).getByTestId('lista-hasel').getByRole('button', { name: h.termin }).click();
  const haslo = okno(page).getByTestId('haslo');
  await expect(haslo).toBeVisible();
  await expect(haslo.getByTestId('definicja-brak')).toHaveText(
    'do uzupełnienia — brak sprawdzonego źródła',
  );
  const z = slownik.hasla.find((x) => x.status !== 'do-uzupelnienia');
  await okno(page)
    .getByRole('button', { name: /Wróć do słownika/ })
    .click();
  await okno(page)
    .getByTestId('lista-hasel')
    .getByRole('button', { name: z?.termin ?? '?' })
    .first()
    .click();
  await expect(okno(page).getByTestId('definicja')).toBeVisible();
  const link = okno(page).getByTestId('haslo').locator('a[target="_blank"]').first();
  await expect(link).toHaveAttribute('rel', /noopener noreferrer/);
  await expect(link).toHaveAttribute('href', /^https:\/\//);
});

test('plan budowy: odnośnik „Poradnik” przy etapie i kroku otwiera właściwy poradnik', async ({
  page,
}) => {
  if (!etap || !krok?.poradnik || !etap.poradnik) throw new Error('brak danych');
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const e = plan(page).getByTestId(`etap-${etap.id}`);
  await e.getByRole('button').first().click();
  const wpisEtapu = indeks.poradniki.find((p) => p.slug === etap.poradnik);
  await e.getByRole('button', { name: `Poradnik: ${etap.nazwa}` }).click();
  await expect(okno(page).getByTestId('poradnik')).toBeVisible();
  await expect(okno(page).getByRole('heading', { name: wpisEtapu?.tytul ?? '?' })).toBeVisible();
  await okno(page).getByRole('button', { name: 'Zamknij' }).click();
  await expect(e.getByRole('button', { name: `Poradnik: ${etap.nazwa}` })).toBeFocused();

  const k = plan(page).getByTestId(`krok-${krok.id}`);
  await k.getByRole('button').first().click();
  await k.getByRole('button', { name: `Poradnik: ${krok.nazwa}` }).click();
  const wpisKroku = indeks.poradniki.find((p) => p.slug === krok.poradnik);
  await expect(okno(page).getByRole('heading', { name: wpisKroku?.tytul ?? '?' })).toBeVisible();
});

test('klawiatura: Tab nie wychodzi z okna, Esc zamyka, fokus wraca na przycisk', async ({
  page,
}) => {
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  const wejscie = await przyciskNaglowka(page, 'Poradniki');
  await wejscie.focus();
  await page.keyboard.press('Enter');
  await expect(okno(page)).toBeVisible();
  const wOknie = () => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    expect(await wOknie()).toBe(true);
  }
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Shift+Tab');
    expect(await wOknie()).toBe(true);
  }
  await page.keyboard.press('Escape');
  await expect(okno(page)).toHaveCount(0);
  // Na telefonie przycisk jest w arkuszu „Menu” (E23-01b) — fokus wraca do „Menu”, które go otworzyło.
  await expect(wejscie.or(page.getByRole('button', { name: 'Menu', exact: true }))).toBeFocused();
});

test('cele dotyku ≥ 44 px (telefon)', async ({ page }, info) => {
  test.skip(info.project.name !== 'telefon', 'tylko telefon');
  const wpis = zLukami;
  if (!wpis) throw new Error('brak poradnika');
  await otworz(page);
  const sprawdz = async () => {
    const elementy = await okno(page).locator('button, a[href], [role="searchbox"]').all();
    for (const el of elementy) {
      if (!(await el.isVisible())) continue;
      const b = await el.boundingBox();
      const nazwa = (await el.innerText()).slice(0, 30);
      expect(b?.height ?? 0, `wysokość: ${nazwa}`).toBeGreaterThanOrEqual(43.5);
      if (!(await el.evaluate((n) => n.getAttribute('role') === 'searchbox')))
        expect(b?.width ?? 0, `szerokość: ${nazwa}`).toBeGreaterThanOrEqual(43.5);
    }
  };
  await sprawdz();
  await otworzPoradnik(page, wpis.tytul);
  await sprawdz();
});

test('offline: po instalacji SW poradnik i słownik otwierają się bez sieci', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(plan(page)).toBeVisible();
  await klikNaglowka(page, 'Poradniki');
  const wpis = zLukami;
  if (!wpis) throw new Error('brak poradnika');
  await otworzPoradnik(page, wpis.tytul);
  await expect(okno(page).getByTestId('zastrzezenie')).toHaveText(indeks.zastrzezenie);
  await okno(page).getByRole('tab', { name: 'Słownik' }).click();
  await expect(okno(page).getByTestId('lista-hasel')).toBeVisible();
  await context.setOffline(false);
});

test('wyłącznik: bez poradników nie ma wejścia', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__PLANER_PORADNIKI_WLACZONE__ = false;
  });
  await page.goto('/');
  await expect(plan(page)).toBeVisible();
  await otworzMenu(page);
  await expect(
    page.locator('header').getByRole('button', { name: 'Poradniki', exact: true }),
  ).toHaveCount(0);
});

interface Regula {
  doUzupelnienia: { klucz: string; opis?: string }[];
}
interface Warianty {
  grupy: { id: string; nazwa: string; warianty: { nazwa: string; plusy: { tekst: string }[] }[] }[];
}

test('przepisy: odwołania do reguł z podstawą albo „do uzupełnienia — sprawdź w urzędzie”', async ({
  page,
}) => {
  const slug = 'zgloszenie-i-pozwolenie';
  const dane = czytaj<{ odwolania: { zestaw: string; klucz: string }[] }>(
    `dane/poradniki/${slug}.json`,
  );
  const zestaw = czytaj<Regula & { reguly: { klucz: string }[] }>('reguly/PB-procedury.json');
  const wpis = indeks.poradniki.find((p) => p.slug === slug);
  await otworz(page);
  await otworzPoradnik(page, wpis?.tytul ?? '?');
  const wiersze = okno(page).getByTestId('przepisy').getByTestId('odwolanie');
  await expect(wiersze).toHaveCount(dane.odwolania.length);
  for (const o of dane.odwolania) {
    const wiersz = okno(page).locator(`[data-klucz="${o.zestaw}/${o.klucz}"]`);
    if (zestaw.doUzupelnienia.some((d) => d.klucz === o.klucz)) {
      await expect(wiersz).toContainText('do uzupełnienia — sprawdź w urzędzie');
      // Surowy klucz nie jest treścią (najwyżej w title).
      await expect(wiersz).not.toContainText(o.klucz);
      // Czytelna nazwa: początek opisu wpisu „do uzupełnienia” z zestawu reguł (recenzja etapu 19).
      const opis = zestaw.doUzupelnienia.find((d) => d.klucz === o.klucz)?.opis ?? '';
      const nazwa = opis.split(/:| — /)[0]?.trim() ?? '';
      if (nazwa && nazwa.length <= 80) await expect(wiersz).toContainText(nazwa);
    } else await expect(wiersz).toContainText('Podstawa:');
  }
});

test('warianty w poradniku: tezy tylko z warianty.json, bez tez — „brak opisu — do uzupełnienia”', async ({
  page,
}) => {
  const wpis = indeks.poradniki.find((p) => poradnik(p.slug).slug === 'dach');
  const dane = czytaj<Warianty>('dane/ceny/warianty.json');
  const grupa = dane.grupy.find((g) => g.id === 'pokrycie-dachu');
  if (!wpis || !grupa) throw new Error('brak danych');
  await otworz(page);
  await otworzPoradnik(page, wpis.tytul);
  const sekcja = okno(page).locator('[data-grupa="pokrycie-dachu"]');
  await expect(sekcja).toBeVisible();
  for (const w of grupa.warianty) {
    await expect(sekcja).toContainText(w.nazwa);
    if (w.plusy.length === 0)
      await expect(sekcja.getByTestId('brak-opisu-wariantu').first()).toHaveText(
        'brak opisu — do uzupełnienia',
      );
    else for (const t of w.plusy) await expect(sekcja).toContainText(t.tekst);
  }
});

test('porównanie wariantów: odnośnik „Poradnik” przy grupie otwiera poradnik tej grupy', async ({
  page,
}) => {
  const wzor = (n: string) => readFileSync(`tests/wzorcowe/${n}`, 'utf8');
  // Grupa fikcyjna dostaje id grupy z prawdziwego poradnika (też w projekcie wzorcowym).
  const zamien = (t: string) => t.replaceAll('g-sciany', 'sciany-zewnetrzne');
  const fikcyjne = JSON.parse(zamien(wzor('kosztorys-dom.warianty-fikcyjne.json'))) as unknown;
  // Indeks z danych nie ma jeszcze pola `warianty` (do wpisania przez redaktora) — dopisujemy je w teście.
  const slugGrupy = 'stan-surowy-otwarty';
  await page.addInitScript(
    (i) => {
      (
        window as unknown as { __PLANER_INDEKS_PORADNIKOW__: unknown }
      ).__PLANER_INDEKS_PORADNIKOW__ = i;
    },
    {
      ...indeks,
      poradniki: indeks.poradniki.map((p) =>
        p.slug === slugGrupy ? { ...p, warianty: ['sciany-zewnetrzne'] } : p,
      ),
    },
  );
  await page.addInitScript(
    (d) => {
      (window as unknown as { __PLANER_KOSZTORYS__: unknown }).__PLANER_KOSZTORYS__ = d;
    },
    {
      cennik: JSON.parse(wzor('kosztorys-dom.ceny-fikcyjne.json')),
      zalozenia: {
        id: 'zalozenia-testowe',
        wersja: '0.1.0',
        zweryfikowane: false,
        uwaga: 'Założenia testowe.',
        lawaSzerokoscMm: 500,
        lawaWysokoscMm: 300,
        scianaFundamentowaGruboscMm: 250,
        scianaFundamentowaWysokoscMm: 600,
        gruboscScianBudynkowMm: 250,
      },
      warianty: fikcyjne,
    },
  );
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'kosztorys-dom.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(zamien(wzor('kosztorys-dom.planer.json'))),
  });
  const grupa = page.getByTestId('kosztorys').locator('[data-grupa="sciany-zewnetrzne"]');
  const powiazane = indeks.poradniki.filter((p) => p.slug === slugGrupy);
  expect(powiazane.length).toBe(1);
  const przycisk = grupa.getByRole('button', {
    name: new RegExp(`^Poradnik: ${powiazane[0]?.tytul}`),
  });
  await przycisk.click();
  await expect(okno(page).getByRole('heading', { name: powiazane[0]?.tytul ?? '?' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(przycisk).toBeFocused();
});

test('wejście z nagłówka działa przy wyłączonym planie budowy; cel dotyku ≥ 44 px', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).__PLANER_BUDOWA_WLACZONA__ = false;
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(plan(page)).toHaveCount(0);
  const wejscie = await przyciskNaglowka(page, 'Poradniki');
  const b = await wejscie.boundingBox();
  if (test.info().project.name === 'telefon') {
    expect(b?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    expect(b?.width ?? 0).toBeGreaterThanOrEqual(43.5);
  }
  await wejscie.click();
  await expect(okno(page)).toBeVisible();
  await expect(okno(page).getByTestId('plakietka')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(okno(page)).toHaveCount(0);
  // Na telefonie przycisk jest w arkuszu „Menu” (E23-01b) — fokus wraca do „Menu”, które go otworzyło.
  await expect(wejscie.or(page.getByRole('button', { name: 'Menu', exact: true }))).toBeFocused();
});

test('lista: skrócona plakietka ostrzeżenia tylko dla „do recenzji”, nie dla „gotowy”', async ({
  page,
}) => {
  const [pierwszy] = indeks.poradniki.filter((p) => p.status !== 'planowany');
  if (!pierwszy) throw new Error('brak poradnika');
  await page.addInitScript(
    (i) => {
      (
        window as unknown as { __PLANER_INDEKS_PORADNIKOW__: unknown }
      ).__PLANER_INDEKS_PORADNIKOW__ = i;
    },
    {
      ...indeks,
      poradniki: indeks.poradniki.map((p) =>
        p.slug === pierwszy.slug ? { ...p, status: 'gotowy' } : p,
      ),
    },
  );
  await otworz(page);
  const gotowy = okno(page).getByRole('button', { name: pierwszy.tytul }).first();
  await expect(gotowy.getByTestId('status-pozycji')).toHaveText('sprawdzony przez specjalistę');
  await expect(gotowy.getByTestId('status-pozycji')).not.toHaveClass(/text-ostrzezenie/);
  const inny = indeks.poradniki.find((p) => p.status === 'do-recenzji' && p.slug !== pierwszy.slug);
  const roboczy = okno(page)
    .getByRole('button', { name: inny?.tytul ?? '?' })
    .first();
  await expect(roboczy.getByTestId('status-pozycji')).toHaveText('wersja robocza');
  await expect(roboczy.getByTestId('status-pozycji')).toHaveClass(/text-ostrzezenie/);
});
