import { expect, test, type Locator, type Page } from '@playwright/test';
import { suwakGodziny } from './slonceUi';

/**
 * E9-03 (część c): cienie kaskadowe z oknami wokół kamery i miękkie krawędzie. Tryb cieni czytamy
 * z haka `__scena.cienie = { tryb, kaskady, aktywne }` (ze światła w scenie, nie z tabeli poziomów).
 * Poziom wybieramy przełącznikiem jakości (E9-03b): ręczny wybór znosi ograniczenie kaskad na
 * renderowaniu programowym (SwiftShader), więc tylko tak da się je uruchomić w e2e; w trybie Auto
 * programowy render dostaje pojedynczą mapę (testy wydajności i zrzuty zostają bez zmian).
 * `?efekty=0` pomija łańcuch efektów (na SwiftShader ×2,8), który Ultra i Wysoka włączają ręcznie.
 */

interface OpisCieni {
  tryb: 'kaskadowe' | 'pojedyncza' | 'brak';
  kaskady: number;
  aktywne: number;
}
interface Haki {
  cienie: OpisCieni;
  klatki: { numer: number }[];
  jakosc: { tryb: 'auto' | 0 | 1 | 2 | 3 | 4; poziom: number };
  slonce: { azymut: number; wysokosc: number };
  wydajnosc: { cienieWKlatce: boolean };
  spacer: unknown;
}
const hak = <T>(page: Page, f: (h: Haki) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
const cienie = (page: Page) => hak(page, (h) => h.cienie);
const numerKlatki = (page: Page) => hak(page, (h) => h.klatki.at(-1)?.numer ?? 0);

const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });
const przyciskJakosci = (page: Page) => page.getByRole('button', { name: /^Jakość:/ });
const lista = (page: Page) => page.getByRole('listbox', { name: 'Jakość widoku 3D' });

/** Klik myszą na komputerze, dotknięcie na telefonie. */
async function dotknij(cel: Locator, dotyk: boolean) {
  if (dotyk) await cel.tap();
  else await cel.click();
}

async function wybierz(page: Page, nazwa: string, dotyk: boolean) {
  await dotknij(przyciskJakosci(page), dotyk);
  await expect(lista(page)).toBeVisible();
  await dotknij(lista(page).getByRole('option', { name: nazwa }), dotyk);
  await expect(lista(page)).toBeHidden();
}

/** Czeka, aż scena przestanie rysować klatki (rysowanie na żądanie): numer nie rośnie przez ~1 s. */
async function sceneSpokojna(page: Page) {
  let poprzedni = -1;
  let stale = 0;
  for (let i = 0; i < 120 && stale < 4; i++) {
    await page.waitForTimeout(250);
    const numer = await numerKlatki(page);
    stale = numer === poprzedni ? stale + 1 : 0;
    poprzedni = numer;
  }
  expect(stale, 'scena nie uspokoiła się (pętla klatek?)').toBeGreaterThanOrEqual(4);
}

/** Otwiera widok 3D bez łańcucha efektów; zwraca listę błędów konsoli i strony (uzupełniana na bieżąco). */
async function otworz3D(page: Page): Promise<string[]> {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto('/?efekty=0');
  const trzyD = przycisk(page, '3D');
  await expect(trzyD).toBeVisible();
  // Zapamiętany widok (ADR-026) może już pokazywać scenę 3D.
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') await trzyD.click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as { __scena?: object }).__scena, null, {
    timeout: 20_000,
  });
  await expect(przyciskJakosci(page)).toBeVisible();
  await sceneSpokojna(page);
  return bledy;
}

/**
 * Nagrywa, w każdym `requestAnimationFrame`, numer ostatniej klatki sceny i czy klatka liczyła
 * mapę cieni (stan sprzed rysowania) — po jednym wpisie na klatkę.
 */
async function zacznijNagrywac(page: Page) {
  await page.evaluate(`(() => {
    const zapis = [];
    window.__nagranie = zapis;
    const krok = () => {
      const s = window.__scena;
      const k = s && s.klatki[s.klatki.length - 1];
      if (k && (zapis.length === 0 || zapis[zapis.length - 1].numer !== k.numer)) {
        zapis.push({ numer: k.numer, cienie: s.wydajnosc.cienieWKlatce });
      }
      requestAnimationFrame(krok);
    };
    requestAnimationFrame(krok);
  })()`);
}
const nagranie = (page: Page) =>
  page.evaluate(() =>
    (window as never as { __nagranie: { numer: number; cienie: boolean }[] }).__nagranie.slice(),
  );

test.describe.configure({ timeout: 120_000 });

test.describe('cienie kaskadowe (E9-03c)', () => {
  test('Auto na renderowaniu programowym: pojedyncza mapa; poziom z przełącznika zmienia tryb', async ({
    page,
    isMobile,
  }) => {
    const bledy = await otworz3D(page);
    // Tryb Auto + SwiftShader: bez kaskad (jak łańcuch efektów) — pozostałe testy e2e się nie zmieniają.
    expect((await hak(page, (h) => h.jakosc)).tryb).toBe('auto');
    expect(await cienie(page)).toEqual({ tryb: 'pojedyncza', kaskady: 1, aktywne: 0 });

    // Ultra (poziom 0): trzy kaskady; w orbicie daleko od celu okna bliskie jeszcze nie działają.
    await wybierz(page, 'Ultra', isMobile);
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 0 });
    await sceneSpokojna(page);

    // Wysoka (poziom 1): dwie kaskady (telefon: poziom startowy).
    await wybierz(page, 'Wysoka', isMobile);
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 2, aktywne: 0 });
    await sceneSpokojna(page);

    // Średnia i Niska: jedna mapa działki (Średnia z miękkimi krawędziami, Niska jak dotąd).
    for (const nazwa of ['Średnia', 'Niska']) {
      await wybierz(page, nazwa, isMobile);
      await expect
        .poll(() => cienie(page), nazwa)
        .toEqual({
          tryb: 'pojedyncza',
          kaskady: 1,
          aktywne: 0,
        });
      await sceneSpokojna(page);
    }

    // Oszczędna: bez cieni.
    await wybierz(page, 'Oszczędna', isMobile);
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'brak', kaskady: 0, aktywne: 0 });
    await sceneSpokojna(page);

    // Powrót na Ultra przywraca kaskady, a Auto — pojedynczą mapę (programowy render).
    await wybierz(page, 'Ultra', isMobile);
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 0 });
    await sceneSpokojna(page);
    await wybierz(page, 'Auto', isMobile);
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'pojedyncza', kaskady: 1, aktywne: 0 });
    await sceneSpokojna(page);
    expect(bledy).toEqual([]);
  });

  test('spacer na Ultra: okna bliskie działają, ale przebiegi cieni są rzadkie, a po zatrzymaniu scena stoi', async ({
    page,
    isMobile,
  }) => {
    const bledy = await otworz3D(page);
    await wybierz(page, 'Ultra', isMobile);
    await expect.poll(() => cienie(page)).toMatchObject({ tryb: 'kaskadowe', kaskady: 3 });
    await sceneSpokojna(page);

    await przycisk(page, 'Spacer').click();
    await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
    await page.waitForFunction(() =>
      Boolean((window as never as { __scena?: { spacer: unknown } }).__scena?.spacer),
    );
    // W spacerze oba okna bliskie (pośrednie i bliskie) działają wokół pieszego.
    await expect.poll(() => cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 2 });
    await sceneSpokojna(page);

    // Marsz: klatki powstają co ruch, ale okna przeliczają się dopiero po przesunięciu o ¼ połowy
    // boku (nie co klatkę), więc nie wszystkie klatki mają przebieg cieni.
    await zacznijNagrywac(page);
    const pozycjaPrzed = await hak(page, (h) => (h.spacer as { pozycja: number[] }).pozycja);
    await page.keyboard.down('KeyW');
    await page.keyboard.down('ShiftLeft');
    await expect
      .poll(async () => (await nagranie(page)).length, { timeout: 30_000 })
      .toBeGreaterThanOrEqual(12);
    await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    await sceneSpokojna(page);
    const pozycjaPo = await hak(page, (h) => (h.spacer as { pozycja: number[] }).pozycja);
    const droga = Math.hypot(
      (pozycjaPo[0] ?? 0) - (pozycjaPrzed[0] ?? 0),
      (pozycjaPo[1] ?? 0) - (pozycjaPrzed[1] ?? 0),
    );
    expect(droga, 'pieszy nie przeszedł (mm)').toBeGreaterThan(3000);
    const klatki = await nagranie(page);
    const zCieniami = klatki.filter((k) => k.cienie).length;
    expect(zCieniami, 'marsz powinien przeliczyć okna bliskie przynajmniej raz').toBeGreaterThan(0);
    expect(zCieniami, `przebieg cieni w ${zCieniami} z ${klatki.length} klatek`).toBeLessThan(
      klatki.length,
    );
    // Brak pętli klatek po zatrzymaniu — `sceneSpokojna` przeszło; okna dalej działają.
    expect((await cienie(page)).aktywne).toBe(2);
    expect(bledy).toEqual([]);
  });

  test('zmiana godziny słońca przelicza cienie bez błędów; noc gasi cienie, dzień je przywraca', async ({
    page,
    isMobile,
  }) => {
    const bledy = await otworz3D(page);
    await wybierz(page, 'Ultra', isMobile);
    await expect.poll(() => cienie(page)).toMatchObject({ tryb: 'kaskadowe', kaskady: 3 });
    await sceneSpokojna(page);
    await zacznijNagrywac(page);

    const suwak = await suwakGodziny(page);
    const azymutPrzed = (await hak(page, (h) => h.slonce)).azymut;
    const klatkiPrzed = await numerKlatki(page);
    await suwak.fill('1020'); // 17:00
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('17:00');
    await expect
      .poll(async () => (await hak(page, (h) => h.slonce)).azymut, { timeout: 20_000 })
      .not.toBe(azymutPrzed);
    await expect.poll(() => numerKlatki(page), { timeout: 20_000 }).toBeGreaterThan(klatkiPrzed);
    await sceneSpokojna(page);
    // Zmiana słońca zamówiła mapę cieni (w którejś z klatek po zmianie).
    expect(
      (await nagranie(page)).some((k) => k.numer > klatkiPrzed && k.cienie),
      'po zmianie godziny brak klatki z przebiegiem cieni',
    ).toBe(true);
    expect(await cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 0 });

    // Noc: bez ostrych cieni, kaskady wyłączone; rano wracają bez przebudowy trybu.
    await suwak.fill('0');
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('00:00');
    await expect.poll(async () => (await cienie(page)).tryb, { timeout: 20_000 }).toBe('brak');
    await sceneSpokojna(page);
    await suwak.fill('540'); // 09:00
    await expect(page.getByTestId('slonce-godzina-wartosc')).toHaveText('09:00');
    await expect.poll(async () => (await cienie(page)).tryb, { timeout: 20_000 }).toBe('kaskadowe');
    await sceneSpokojna(page);
    expect(await cienie(page)).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 0 });
    expect(bledy).toEqual([]);
  });
});
