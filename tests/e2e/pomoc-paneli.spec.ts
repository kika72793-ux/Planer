import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E12-03c (ADR-046): pomoc w panelach i „Co dalej?”. Na wzorcu `kosztorys-dom` (dom z dwiema kondygnacjami,
 * plan budowy, kosztorys) każdy panel z `PANELE` ma przycisk pomocy, a jedno kliknięcie pokazuje `krotko`
 * i tytuł z `dane/scenariusze/pomoc-paneli.json` (porównanie `toHaveText` z danymi). Esc zamyka i oddaje
 * fokus przyciskowi, otwieranie pomocy nic nie dodaje do historii, a każda wskazówka „Co dalej?” prowadzi
 * do celu (fokus na nagłówku panelu / okno poradnika / asystent).
 */

interface Pomoc {
  panel: string;
  tytul: string;
  krotko: string;
  jak?: string[];
  poradnik?: string;
}
const POMOC = (
  JSON.parse(readFileSync('dane/scenariusze/pomoc-paneli.json', 'utf8')) as { panele: Pomoc[] }
).panele;
interface Wskazowka {
  id: string;
  tekst: string;
  priorytet: number;
  cel: { rodzaj: 'panel' | 'poradnik' | 'asystent'; panel?: string; slug?: string };
}
const WSKAZOWKI = (
  JSON.parse(readFileSync('dane/scenariusze/co-dalej.json', 'utf8')) as { wskazowki: Wskazowka[] }
).wskazowki;
const INDEKS = JSON.parse(readFileSync('dane/poradniki/indeks.json', 'utf8')) as {
  poradniki: { slug: string; tytul: string }[];
};

const DOM = 'tests/wzorcowe/kosztorys-dom.planer.json';
const DEMO = 'tests/wzorcowe/demo-20x48.planer.json';

async function otworz(page: Page, plik: string | null, wszystkieFunkcje = false) {
  // E22-14f2: „Energia” jest domyślnie wyłączona — zestaw z `f: 2` i pustą listą włącza wszystkie funkcje.
  if (wszystkieFunkcje) {
    await page.addInitScript(() =>
      localStorage.setItem(
        'planer-dzialki:funkcje',
        JSON.stringify({ v: 1, f: 2, z: 'pelny', wyl: [] }),
      ),
    );
  }
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (plik) {
    await page.getByTestId('wybor-pliku').setInputFiles(plik);
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

const przycisk = (page: Page, panel: string) => page.locator(`button[data-pomoc="${panel}"]`);
const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });

/** Doprowadza do widoczności panele, które pojawiają się dopiero po akcji użytkownika. */
async function pokazWszystkiePanele(page: Page) {
  // zaznaczenie domu → „Zaznaczony obiekt”, „Kondygnacje”, „Pomieszczenia”
  // E23-01a: w spisie sekcji jest przycisk „Dom” — wybór domu tylko z listy obiektów.
  await page
    .getByRole('region', { name: 'Obiekty' })
    .getByRole('button', { name: /^dom/i })
    .first()
    .click();
  await expect(page.getByTestId('panel-obiektu')).toBeVisible();
  // widok 3D
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('widok-3d')).toBeVisible();
  // na telefonie „2D + 3D” jest ukryte — wystarcza sam widok 3D
  const oba = page.getByRole('button', { name: '2D + 3D', exact: true });
  if (await oba.isVisible()) await oba.click();
  // E23-01b: okna „Eksport PDF” i „Historia wersji” są jedno naraz — otwierane tuż przed sprawdzeniem ich „?”.
}

test('każdy panel z PANELE ma przycisk pomocy, a kliknięcie pokazuje tytuł i krótki opis z danych', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await otworz(page, DOM, true);
  await pokazWszystkiePanele(page);
  await expect(cofnij(page)).toBeDisabled();

  for (const p of POMOC) {
    if (p.panel === 'eksport-pdf') await klikNaglowka(page, 'Eksport PDF');
    if (p.panel === 'historia-wersji') await klikNaglowka(page, 'Historia wersji');
    // E21-05d: listy są drugą zakładką „Planu budowy”, a „Funkcje” — oknem „Ustawienia”.
    if (p.panel === 'listy') {
      await page.getByRole('tab', { name: 'Listy kontrolne', exact: true }).click();
      await expect(page.getByTestId('listy-kontrolne')).toBeVisible();
    }
    if (p.panel === 'ustawienia') await klikNaglowka(page, 'Ustawienia');
    // E22-14f2: okno „Eksport” i zakładka „Finanse” (kosztorys), karta „Projekt” (warianty), punkt listy
    // z protokołami (próba instalacji wody) i harmonogram (przerwy, rezerwa pogodowa) — otwierane przed „?”.
    if (p.panel === 'eksport') await klikNaglowka(page, 'Eksport');
    if (p.panel === 'finanse') {
      await page.getByTestId('kosztorys').getByRole('tab', { name: 'Finanse' }).click();
      await expect(page.getByTestId('finanse-budowy')).toBeVisible();
    }
    if (p.panel === 'warianty') {
      const karta = page.getByTestId('karta-projektu');
      if ((await karta.getAttribute('open')) === null) await karta.locator('summary').click();
      await expect(page.getByTestId('sekcja-wariantow-projektu')).toBeVisible();
    }
    if (p.panel === 'protokoly') {
      const etap = page.getByTestId('etap-listy-instalacje');
      const naglowek = etap.getByRole('button').first();
      if ((await naglowek.getAttribute('aria-expanded')) !== 'true') await naglowek.click();
      await etap
        .locator('[data-punkt="in-woda-proba"]')
        .getByRole('button', { name: /^Termin, zdjęcie, notatka: / })
        .click();
      await expect(page.getByTestId('protokoly')).toBeVisible();
    }
    if (p.panel === 'przerwy') {
      await page.getByRole('tab', { name: 'Harmonogram', exact: true }).click();
      await expect(page.getByTestId('rezerwa-pogodowa')).toBeVisible();
    }
    const b = przycisk(page, p.panel);
    await expect(b, `przycisk pomocy: ${p.panel}`).toHaveCount(1);
    await b.scrollIntoViewIfNeeded();
    await expect(b).toHaveAttribute('aria-label', `Pomoc: ${p.tytul}`);
    await expect(b).toHaveAttribute('aria-expanded', 'false');
    await b.click();
    await expect(b).toHaveAttribute('aria-expanded', 'true');
    const region = page.getByRole('region', { name: `Pomoc: ${p.tytul}`, exact: true });
    await expect(region).toBeVisible();
    await expect(region.getByTestId('pomoc-tytul')).toHaveText(p.tytul);
    await expect(region.getByTestId('pomoc-krotko')).toHaveText(p.krotko);
    for (const krok of p.jak ?? []) await expect(region).toContainText(krok);
    // Esc zamyka, fokus zostaje na przycisku
    await page.keyboard.press('Escape');
    await expect(region).toHaveCount(0);
    await expect(b).toBeFocused();
    await expect(b).toHaveAttribute('aria-expanded', 'false');
    if (p.panel === 'ustawienia') {
      await page
        .getByRole('dialog', { name: 'Ustawienia — funkcje' })
        .getByRole('button', { name: 'Zamknij', exact: true })
        .click();
    }
  }
  // otwieranie pomocy nie dodało operacji do historii
  await expect(cofnij(page)).toBeDisabled();
});

test('drugie kliknięcie zamyka pomoc; „Więcej w poradniku” otwiera okno poradnika z tytułem z indeksu', async ({
  page,
}) => {
  await otworz(page, DOM);
  const b = przycisk(page, 'dzialka');
  await b.click();
  const region = page.getByRole('region', { name: 'Pomoc: Działka' });
  await expect(region).toBeVisible();
  await b.click();
  await expect(region).toHaveCount(0);
  await b.click();
  const slug = POMOC.find((p) => p.panel === 'dzialka')?.poradnik ?? '';
  const tytul = INDEKS.poradniki.find((p) => p.slug === slug)?.tytul ?? '';
  await region.getByRole('button', { name: 'Więcej w poradniku' }).click();
  const okno = page.getByRole('dialog');
  await expect(okno).toBeVisible();
  await expect(okno).toContainText(tytul);
  await page.keyboard.press('Escape');
  await expect(okno).toHaveCount(0);
});

test('„Co dalej?” w pomocy „Na start” na projekcie przykładowym: wskazówki z danych, każda prowadzi do celu', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await otworz(page, DEMO);
  const lista = async () => {
    if ((await przycisk(page, 'na-start').getAttribute('aria-expanded')) === 'false') {
      await przycisk(page, 'na-start').click();
    }
    const co = page.getByRole('region', { name: 'Pomoc: Na start' }).getByTestId('co-dalej');
    await expect(co).toBeVisible();
    return co;
  };
  const co = await lista();
  const ids = await co
    .locator('[data-wskazowka]')
    .evaluateAll((el) => el.map((e) => e.getAttribute('data-wskazowka') ?? ''));
  expect(ids.length).toBeGreaterThanOrEqual(1);
  expect(ids.length).toBeLessThanOrEqual(3);
  const dane = ids.map((id) => WSKAZOWKI.find((w) => w.id === id));
  expect(dane.every((w) => w !== undefined)).toBe(true);
  // kolejność wg priorytetu rosnąco, na przykładzie pierwsze to asystent, potem działka
  const priorytety = dane.map((w) => w?.priorytet ?? 0);
  expect(priorytety).toEqual([...priorytety].sort((a, b) => a - b));
  expect(ids.slice(0, 2)).toEqual(['zacznij-asystentem', 'wskaz-dzialke']);
  await expect(cofnij(page)).toBeDisabled();

  // asystent
  await co.locator('[data-wskazowka="zacznij-asystentem"]').click();
  await expect(page.getByTestId('asystent')).toBeVisible();
  await expect(page.getByTestId('asystent-naglowek')).toBeFocused();
  await page.getByTestId('asystent').getByRole('button', { name: 'Zamknij', exact: true }).click();

  // panel: fokus na nagłówku panelu „Działka”
  const co2 = await lista();
  await co2.locator('[data-wskazowka="wskaz-dzialke"]').click();
  const aktywny = page.locator(':focus');
  await expect(aktywny).toHaveText(/Działka/);
  expect(
    await page.evaluate(
      () => document.activeElement?.closest('section')?.getAttribute('aria-label') ?? '',
    ),
  ).toBe('Działka');
});

test('„Co dalej?” na projekcie z domem prowadzi do poradnika i do panelu zgodności', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await otworz(page, DOM);
  await przycisk(page, 'zgodnosc').click();
  const region = page.getByRole('region', { name: 'Pomoc: Zgodność z przepisami' });
  const co = region.getByTestId('co-dalej');
  await expect(co).toBeVisible();
  const przyciski = co.locator('[data-wskazowka]');
  const liczba = await przyciski.count();
  expect(liczba).toBeGreaterThanOrEqual(1);
  expect(liczba).toBeLessThanOrEqual(3);
  for (let i = 0; i < liczba; i++) {
    const w = przyciski.nth(i);
    const id = (await w.getAttribute('data-wskazowka')) ?? '';
    const dane = WSKAZOWKI.find((x) => x.id === id);
    expect(dane, id).toBeDefined();
    await expect(w).toHaveText(dane?.tekst ?? '');
    await w.click();
    if (dane?.cel.rodzaj === 'poradnik') {
      const tytul = INDEKS.poradniki.find((p) => p.slug === dane.cel.slug)?.tytul ?? '';
      await expect(page.getByRole('dialog')).toContainText(tytul);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    } else if (dane?.cel.rodzaj === 'panel') {
      const sekcja = await page.evaluate(
        () =>
          document.activeElement?.closest('section, [data-testid]')?.getAttribute('data-testid') ??
          '',
      );
      expect(sekcja.length, id).toBeGreaterThan(0);
    } else {
      await expect(page.getByTestId('asystent')).toBeVisible();
      await page
        .getByTestId('asystent')
        .getByRole('button', { name: 'Zamknij', exact: true })
        .click();
    }
  }
  await expect(cofnij(page)).toBeDisabled();
});

test('POMOC_WLACZONA = false: brak przycisków pomocy', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_POMOC_WLACZONA__: boolean }).__PLANER_POMOC_WLACZONA__ = false;
  });
  await otworz(page, DOM);
  await expect(page.getByRole('region', { name: 'Na start' })).toBeVisible();
  await expect(page.locator('button[data-pomoc]')).toHaveCount(0);
});

test('telefon: przyciski pomocy mają ≥ 44 px, nagłówek bez zawijania na 1280 px', async ({
  page,
  isMobile,
}) => {
  await otworz(page, DOM);
  if (isMobile) {
    await expect.poll(() => page.locator('button[data-pomoc]').count()).toBeGreaterThan(5);
    const przyciski = await page.locator('button[data-pomoc]').all();
    for (const b of przyciski) {
      if (!(await b.isVisible())) continue;
      await b.scrollIntoViewIfNeeded();
      const r = await b.boundingBox();
      expect(r?.height ?? 0).toBeGreaterThanOrEqual(44);
      expect(r?.width ?? 0).toBeGreaterThanOrEqual(44);
    }
  } else {
    await page.setViewportSize({ width: 1280, height: 800 });
    const wys = (await page.getByRole('banner').boundingBox())?.height ?? 0;
    expect(wys).toBeLessThan(70);
  }
});

test('offline po instalacji service workera: pomoc działa z pamięci', async ({ page, context }) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await otworz(page, null);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // pierwsze otwarcie z siecią doczytuje kawałek pomocy i dane do pamięci
  await przycisk(page, 'dzialka').click();
  await expect(page.getByTestId('pomoc-krotko')).toBeVisible();
  await page.keyboard.press('Escape');
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await przycisk(page, 'paleta').click();
  const p = POMOC.find((x) => x.panel === 'paleta');
  await expect(page.getByTestId('pomoc-krotko')).toHaveText(p?.krotko ?? '');
  await context.setOffline(false);
});

test('przycisk pomocy widoku 3D leży poza sceną: nie zasłania kontrolek sceny ani suwaka budowy', async ({
  page,
}) => {
  await otworz(page, DOM);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  const widok = page.getByTestId('widok-3d');
  await expect(widok).toBeVisible();
  await expect(przycisk(page, 'widok-3d')).toBeVisible();
  // suwak budowy (plan budowy we wzorcu) i kontrolki sceny są na ekranie
  await expect(page.getByRole('button', { name: 'Następny etap' })).toBeVisible();
  const wynik = await page.evaluate(() => {
    const p = document.querySelector('button[data-pomoc="widok-3d"]');
    const w = document.querySelector('[data-testid="widok-3d"]');
    if (!p || !w) return { blad: 'brak elementów' };
    const r = p.getBoundingClientRect();
    const kolizje: string[] = [];
    let liczba = 0;
    // wszystkie kontrolki widoku 3D (scena i suwak pod nią) oraz sama scena
    for (const el of [
      w,
      ...w.querySelectorAll('button, input, select, [role="group"], [role="slider"]'),
    ]) {
      const b = el.getBoundingClientRect();
      if (b.width === 0 || b.height === 0) continue;
      liczba++;
      if (r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top) {
        kolizje.push(
          el.getAttribute('aria-label') ?? (el.textContent?.trim().slice(0, 30) || el.tagName),
        );
      }
    }
    return { kolizje, liczba };
  });
  expect(wynik).toMatchObject({ kolizje: [] });
  expect((wynik as { liczba: number }).liczba).toBeGreaterThan(5);
  // pomoc się otwiera i jest czytelna na tym ekranie
  await przycisk(page, 'widok-3d').click();
  await expect(
    page.getByRole('region', { name: 'Pomoc: Widok 3D' }).getByTestId('pomoc-krotko'),
  ).toBeVisible();
});
