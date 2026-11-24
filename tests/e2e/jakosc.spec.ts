import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * E9-03b: przełącznik jakości w scenie 3D — Auto (adaptacja, ADR-025) albo stały poziom 0–4
 * (Ultra, Wysoka, Średnia, Niska, Oszczędna), zapamiętany w `localStorage`
 * (`planer-dzialki-jakosc-3d`), nie w pliku projektu. Hak: `__scena.jakosc = { tryb, poziom }`.
 */

const KLUCZ = 'planer-dzialki-jakosc-3d';
const NAZWY = ['Auto', 'Ultra', 'Wysoka', 'Średnia', 'Niska', 'Oszczędna'];

interface HakJakosci {
  jakosc: { tryb: 'auto' | 0 | 1 | 2 | 3 | 4; poziom: number };
  wydajnosc: { poziom: number; poziomStartowy: number; probki: number; p95: number | null };
  klatki: unknown[];
}
const hak = <T>(page: Page, f: (h: HakJakosci) => T): Promise<T> =>
  page.evaluate(`(${f.toString()})(window.__scena)`) as Promise<T>;
const jakosc = (page: Page) => hak(page, (h) => h.jakosc);
const poziomStartowy = (page: Page) => hak(page, (h) => h.wydajnosc.poziomStartowy);
const zapisane = (page: Page) => page.evaluate((k) => localStorage.getItem(k), KLUCZ);

const przyciskJakosci = (page: Page) => page.getByRole('button', { name: /^Jakość:/ });
const lista = (page: Page) => page.getByRole('listbox', { name: 'Jakość widoku 3D' });
const opcja = (page: Page, nazwa: string) => lista(page).getByRole('option', { name: nazwa });
const przycisk = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: nazwa, exact: true });

async function otworz3D(page: Page, adres = '/') {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') bledy.push(m.text());
  });
  await page.goto(adres);
  const trzyD = przycisk(page, '3D');
  await expect(trzyD).toBeVisible();
  // Zapamiętany widok (ADR-026) może już pokazywać scenę 3D.
  if ((await trzyD.getAttribute('aria-pressed')) !== 'true') await trzyD.click();
  await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => (window as never as { __scena?: object }).__scena, null, {
    timeout: 20_000,
  });
  await expect(przyciskJakosci(page)).toBeVisible();
  return bledy;
}

/** Klik myszą na komputerze, dotknięcie na telefonie. */
async function dotknij(cel: Locator, dotyk: boolean) {
  if (dotyk) await cel.tap();
  else await cel.click();
}

async function wybierz(page: Page, nazwa: string, dotyk = false) {
  await dotknij(przyciskJakosci(page), dotyk);
  await expect(lista(page)).toBeVisible();
  await dotknij(opcja(page, nazwa), dotyk);
  await expect(lista(page)).toBeHidden();
}

type Prostokat = { x: number; y: number; width: number; height: number };
const prostokat = async (cel: Locator): Promise<Prostokat> => {
  const b = await cel.boundingBox();
  if (!b) throw new Error('brak prostokąta elementu');
  return b;
};
const rozlaczne = (a: Prostokat, b: Prostokat) =>
  a.x + a.width <= b.x + 0.5 ||
  b.x + b.width <= a.x + 0.5 ||
  a.y + a.height <= b.y + 0.5 ||
  b.y + b.height <= a.y + 0.5;

test.describe.configure({ timeout: 90_000 });

test.describe('przełącznik jakości 3D (E9-03b)', () => {
  test('domyślnie Auto; lista z sześcioma opcjami, opisami i atrybutami ARIA', async ({ page }) => {
    const bledy = await otworz3D(page);
    const przycisk = przyciskJakosci(page);
    await expect(przycisk).toHaveText('Jakość: Auto');
    await expect(przycisk).toHaveAttribute('aria-haspopup', 'listbox');
    await expect(przycisk).toHaveAttribute('aria-expanded', 'false');
    expect(await jakosc(page)).toEqual({ tryb: 'auto', poziom: await poziomStartowy(page) });
    // Samo otwarcie niczego nie zapisuje.
    expect(await zapisane(page)).toBeNull();

    await przycisk.click();
    await expect(przycisk).toHaveAttribute('aria-expanded', 'true');
    await expect(lista(page)).toBeVisible();
    const opcje = lista(page).getByRole('option');
    await expect(opcje).toHaveCount(NAZWY.length);
    for (const [i, nazwa] of NAZWY.entries()) {
      const o = opcje.nth(i);
      await expect(o, nazwa).toHaveAccessibleName(nazwa);
      await expect(o, nazwa).toHaveAccessibleDescription(/\S/);
      await expect(o, nazwa).toHaveAttribute('aria-selected', i === 0 ? 'true' : 'false');
      await expect(o, nazwa).toContainText(/\S+ \S+/);
    }
    await expect(przycisk).toHaveAttribute(
      'aria-controls',
      (await lista(page).getAttribute('id')) ?? '',
    );
    // Nakładka nie dokłada komunikatu `status` (testy szukają jednego w `main`).
    await expect(page.getByTestId('jakosc-przelacznik').getByRole('status')).toHaveCount(0);
    await expect(page.locator('main').getByRole('status')).toHaveCount(0);
    expect(bledy).toEqual([]);
  });

  test('„Niska” ustawia poziom 3 i przeżywa przeładowanie; „Auto” przywraca adaptację', async ({
    page,
    isMobile,
  }) => {
    const bledy = await otworz3D(page);
    const start = await poziomStartowy(page);

    await wybierz(page, 'Niska', isMobile);
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Niska');
    await expect(przyciskJakosci(page)).toBeFocused();
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 3, poziom: 3 });
    expect(await zapisane(page)).toBe('3');
    // Wybór nie jest częścią projektu: nic w pliku (zmiany w historii nie przybyły).
    await expect(page.locator('main').getByText(/zmian w historii: 0/)).toBeVisible();

    await page.reload();
    await expect(przycisk(page, '3D')).toBeVisible();
    if ((await przycisk(page, '3D').getAttribute('aria-pressed')) !== 'true') {
      await przycisk(page, '3D').click();
    }
    await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Niska');
    await page.waitForFunction(() => (window as never as { __scena?: object }).__scena);
    expect(await jakosc(page)).toEqual({ tryb: 3, poziom: 3 });
    await przyciskJakosci(page).click();
    await expect(opcja(page, 'Niska')).toHaveAttribute('aria-selected', 'true');
    await expect(opcja(page, 'Auto')).toHaveAttribute('aria-selected', 'false');

    await dotknij(opcja(page, 'Auto'), isMobile);
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Auto');
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 'auto', poziom: start });
    expect(await zapisane(page)).toBe('auto');
    expect(bledy).toEqual([]);
  });

  test('wybór ręczny wyłącza adaptację (CPU ×6, marsz), „Auto” ją przywraca', async ({ page }) => {
    test.setTimeout(180_000);
    await otworz3D(page);
    const start = await poziomStartowy(page);
    const cdp = await page.context().newCDPSession(page);

    /** Marsz w spacerze z dławieniem CPU, aż przybędzie dość próbek; zwraca pomiar i liczbę nowych próbek. */
    async function marsz() {
      const przed = await hak(page, (h) => h.wydajnosc.probki);
      await przycisk(page, 'Spacer').click();
      await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
      await page.waitForFunction(() =>
        Boolean((window as never as { __scena?: { spacer: unknown } }).__scena?.spacer),
      );
      // Spacer nie ma nakładki jakości (jak panel słońca).
      await expect(przyciskJakosci(page)).toHaveCount(0);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
      try {
        const koniec = Date.now() + 30_000;
        while (Date.now() < koniec) {
          await page.keyboard.down('KeyW');
          await page.waitForTimeout(3000);
          await page.keyboard.up('KeyW');
          await page.keyboard.down('ArrowLeft');
          await page.waitForTimeout(2000);
          await page.keyboard.up('ArrowLeft');
          if ((await hak(page, (h) => h.wydajnosc.probki)) - przed >= 60) break;
        }
      } finally {
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
      }
      const w = await hak(page, (h) => h.wydajnosc);
      await przycisk(page, 'Zakończ spacer').click();
      await expect(przyciskJakosci(page)).toBeVisible();
      return { ...w, nowe: w.probki - przed };
    }

    // Średnia (poziom 2) nie ma łańcucha efektów: na SwiftShader marsz jest wykonalny.
    await wybierz(page, 'Średnia');
    const reczny = await marsz();
    expect(reczny.nowe).toBeGreaterThanOrEqual(30);
    expect(reczny.poziom, 'adaptacja nie może zmieniać ręcznie wybranego poziomu').toBe(2);
    expect(await jakosc(page)).toEqual({ tryb: 2, poziom: 2 });

    await wybierz(page, 'Auto');
    expect(await jakosc(page)).toEqual({ tryb: 'auto', poziom: start });
    const auto = await marsz();
    expect(auto.nowe).toBeGreaterThanOrEqual(30);
    // Adaptacja działa: albo zeszła z poziomu startowego, albo klatki mieszczą się w progu 30 kl./s.
    expect(
      auto.poziom > start || (auto.p95 ?? Infinity) <= 1000 / 30,
      `p95 ${auto.p95} ms na poziomie ${auto.poziom} (start ${start}) — adaptacja nie zareagowała`,
    ).toBe(true);
    expect((await jakosc(page)).tryb).toBe('auto');
  });

  test('klawiatura: strzałki, Home/End, Enter zatwierdza, Esc zamyka bez zmiany, Tab zamyka', async ({
    page,
  }) => {
    const bledy = await otworz3D(page);
    const przyciskJ = przyciskJakosci(page);
    const aktywna = async () => {
      const id = await lista(page).getAttribute('aria-activedescendant');
      return page
        .locator(`[id="${id}"]`)
        .getAttribute('aria-labelledby')
        .then(async (n) => {
          return page.locator(`[id="${n}"]`).textContent();
        });
    };

    // ↓ na przycisku otwiera listę, fokus przechodzi na listę, aktywna jest wybrana opcja (Auto).
    await przyciskJ.focus();
    await page.keyboard.press('ArrowDown');
    await expect(lista(page)).toBeVisible();
    await expect(lista(page)).toBeFocused();
    await expect(przyciskJ).toHaveAttribute('aria-expanded', 'true');
    expect(await aktywna()).toBe('Auto');

    await page.keyboard.press('ArrowUp'); // początek listy: bez zawijania
    expect(await aktywna()).toBe('Auto');
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    expect(await aktywna()).toBe('Niska');
    await page.keyboard.press('End');
    expect(await aktywna()).toBe('Oszczędna');
    await page.keyboard.press('ArrowDown'); // koniec listy: bez zawijania
    expect(await aktywna()).toBe('Oszczędna');
    await page.keyboard.press('Home');
    expect(await aktywna()).toBe('Auto');
    // Samo poruszanie się po liście niczego nie zmienia.
    expect((await jakosc(page)).tryb).toBe('auto');
    expect(await zapisane(page)).toBeNull();

    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJ).toBeFocused();
    await expect(przyciskJ).toHaveText('Jakość: Niska');
    await expect(przyciskJ).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 3, poziom: 3 });

    // Enter na przycisku otwiera listę (aktywna: wybrana „Niska”); Esc zamyka bez zmiany.
    await page.keyboard.press('Enter');
    await expect(lista(page)).toBeVisible();
    expect(await aktywna()).toBe('Niska');
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Escape');
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJ).toBeFocused();
    await expect(przyciskJ).toHaveText('Jakość: Niska');
    expect((await jakosc(page)).tryb).toBe(3);

    // Spacja zatwierdza; strzałka w górę otwiera listę z przycisku.
    await page.keyboard.press('ArrowUp');
    await expect(lista(page)).toBeVisible();
    await page.keyboard.press('Home');
    await page.keyboard.press('Space');
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJ).toHaveText('Jakość: Auto');
    expect((await jakosc(page)).tryb).toBe('auto');

    // Tab zamyka listę (fokus zostaje na przycisku, potem idzie dalej).
    await page.keyboard.press('Enter');
    await expect(lista(page)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJ).toHaveAttribute('aria-expanded', 'false');
    expect((await jakosc(page)).tryb).toBe('auto');
    expect(bledy).toEqual([]);
  });

  test('Esc i strzałki na liście nie docierają do skrótów edytora (zaznaczenie obiektu zostaje)', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(przycisk(page, '3D')).toBeVisible();
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'wydajnosc-spacer.planer.json',
      mimeType: 'application/json',
      buffer: readFileSync(new URL('../wzorcowe/wydajnosc-spacer.planer.json', import.meta.url)),
    });
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
    await przycisk(page, '3D').click();
    await expect(page.getByTestId('scena-3d')).toBeVisible({ timeout: 20_000 });
    await expect(przyciskJakosci(page)).toBeVisible();
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="drzewo-1"]').click();
    const panelObiektu = page.getByTestId('panel-obiektu');
    await expect(panelObiektu).toHaveAttribute('data-obiekt-id', 'drzewo-1');

    await przyciskJakosci(page).focus();
    await page.keyboard.press('Enter');
    await expect(lista(page)).toBeVisible();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJakosci(page)).toBeFocused();
    // Esc w edytorze odznacza obiekt — tu został zamknięty tylko popup.
    await expect(panelObiektu).toHaveAttribute('data-obiekt-id', 'drzewo-1');
    // Kontrola: ten sam Esc poza listą odznacza obiekt.
    await page.keyboard.press('Escape');
    await expect(panelObiektu).toBeHidden();
  });

  test('kliknięcie poza listą zamyka ją bez zmiany wyboru', async ({ page }) => {
    await otworz3D(page);
    await przyciskJakosci(page).click();
    await expect(lista(page)).toBeVisible();
    // Lewa krawędź sceny: poza listą także na telefonie (lista zaczyna się przy przycisku).
    const scena = await prostokat(page.getByTestId('scena-3d'));
    await page.mouse.click(scena.x + 3, scena.y + scena.height / 2);
    await expect(lista(page)).toBeHidden();
    await expect(przyciskJakosci(page)).toHaveAttribute('aria-expanded', 'false');
    expect((await jakosc(page)).tryb).toBe('auto');
    // Przycisk działa jak przełącznik: drugie kliknięcie zamyka.
    await przyciskJakosci(page).click();
    await expect(lista(page)).toBeVisible();
    await przyciskJakosci(page).click();
    await expect(lista(page)).toBeHidden();
  });

  test('odczyt i zapis w localStorage rzucają wyjątek → Auto, bez błędu; wybór działa w sesji', async ({
    page,
  }) => {
    await page.addInitScript((klucz) => {
      const odczyt = Storage.prototype.getItem;
      const zapis = Storage.prototype.setItem;
      Storage.prototype.getItem = function (k: string) {
        if (k === klucz) throw new DOMException('zablokowane', 'SecurityError');
        return odczyt.call(this, k);
      };
      Storage.prototype.setItem = function (k: string, v: string) {
        if (k === klucz) throw new DOMException('pełne', 'QuotaExceededError');
        zapis.call(this, k, v);
      };
    }, KLUCZ);
    const bledy = await otworz3D(page);
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Auto');
    await wybierz(page, 'Oszczędna');
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Oszczędna');
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 4, poziom: 4 });
    expect(bledy).toEqual([]);
  });

  for (const [zapis, tryb, poziom] of [
    ['ultra', 'auto', null],
    ['7', 'auto', null],
    ['2', 2, 2],
  ] as const) {
    test(`zapamiętana wartość „${zapis}” → ${tryb === 'auto' ? 'Auto' : `poziom ${poziom}`}`, async ({
      page,
    }) => {
      await page.addInitScript(
        ([k, v]) => localStorage.setItem(k as string, v as string),
        [KLUCZ, zapis],
      );
      await otworz3D(page);
      const j = await jakosc(page);
      expect(j.tryb).toBe(tryb);
      expect(j.poziom).toBe(poziom ?? (await poziomStartowy(page)));
      await expect(przyciskJakosci(page)).toHaveText(
        `Jakość: ${tryb === 'auto' ? 'Auto' : 'Średnia'}`,
      );
    });
  }

  test('układ 360×640: przycisk w scenie, bez nakładania z innymi, lista w scenie; w spacerze ukryty', async ({
    page,
    isMobile,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await otworz3D(page);
    const scena = await prostokat(page.getByTestId('scena-3d'));
    const wScenie = (b: Prostokat, opis: string) => {
      expect(b.x, `${opis}: lewa krawędź`).toBeGreaterThanOrEqual(scena.x - 0.5);
      expect(b.y, `${opis}: górna krawędź`).toBeGreaterThanOrEqual(scena.y - 0.5);
      expect(b.x + b.width, `${opis}: prawa krawędź`).toBeLessThanOrEqual(
        scena.x + scena.width + 0.5,
      );
      expect(b.y + b.height, `${opis}: dolna krawędź`).toBeLessThanOrEqual(
        scena.y + scena.height + 0.5,
      );
    };

    // Najdłuższa etykieta ustawia najszerszy przycisk: sprawdzamy ją, nie tylko „Auto”.
    for (const nazwa of ['Auto', 'Oszczędna']) {
      await wybierz(page, nazwa, isMobile);
      await expect(przyciskJakosci(page)).toHaveText(`Jakość: ${nazwa}`);
      const j = await prostokat(przyciskJakosci(page));
      wScenie(j, `przycisk „${nazwa}”`);
      for (const [opis, cel] of [
        ['Dopasuj widok', przycisk(page, 'Dopasuj widok')],
        ['Spacer', przycisk(page, 'Spacer')],
        ['panel słońca', page.getByTestId('slonce-panel')],
      ] as const) {
        expect(rozlaczne(j, await prostokat(cel)), `„${nazwa}” zachodzi na: ${opis}`).toBe(true);
      }
    }

    // Otwarta lista mieści się w scenie (przewija się, gdy scena jest niska).
    await przyciskJakosci(page).click();
    await expect(lista(page)).toBeVisible();
    wScenie(await prostokat(lista(page)), 'lista');
    for (const nazwa of NAZWY) await expect(opcja(page, nazwa)).toBeVisible();
    // Opcje mają wysokość celu dotykowego (≥ 40 px).
    expect((await prostokat(opcja(page, 'Niska'))).height).toBeGreaterThanOrEqual(40);
    await page.keyboard.press('Escape');
    await expect(lista(page)).toBeHidden();

    // Spacer: nakładka znika (tak jak panel słońca), joystick (telefon) nie ma na czym się nakładać.
    await przycisk(page, 'Spacer').click();
    await expect(przycisk(page, 'Zakończ spacer')).toBeVisible();
    await expect(przyciskJakosci(page)).toHaveCount(0);
    await expect(page.getByTestId('slonce-panel')).toBeHidden();
    if (isMobile) await expect(page.getByTestId('joystick')).toBeVisible();
    await przycisk(page, 'Zakończ spacer').click();
    await expect(przyciskJakosci(page)).toBeVisible();
  });

  test('układ 360×640 z panelem diagnostycznym: przycisk nie zachodzi na panel', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await otworz3D(page, '/?diagnostyka=1');
    for (const nazwa of ['Auto', 'Oszczędna']) {
      await wybierz(page, nazwa);
      const j = await prostokat(przyciskJakosci(page));
      const diag = await prostokat(page.getByTestId('diagnostyka-3d'));
      expect(rozlaczne(j, diag), `„${nazwa}” zachodzi na panel diagnostyczny`).toBe(true);
    }
  });

  test('panel diagnostyczny dzieli stan z przełącznikiem: ręczny wybór wyłącza adaptację, jej włączenie to „Auto”', async ({
    page,
  }) => {
    await otworz3D(page, '/?diagnostyka=1');
    const start = await poziomStartowy(page);
    const panel = page.getByTestId('diagnostyka-3d');
    await panel.getByRole('button', { name: 'Szczegóły', exact: true }).click();
    const adaptacja = panel.getByRole('checkbox', { name: 'Adaptacja jakości' });
    await expect(adaptacja).toBeChecked();

    await wybierz(page, 'Średnia');
    await expect(adaptacja).not.toBeChecked();
    expect(await zapisane(page)).toBe('2');
    await adaptacja.check();
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Auto');
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 'auto', poziom: start });
    expect(await zapisane(page)).toBe('auto');

    // Wyłączenie adaptacji w panelu jest tymczasowe: nie zmienia wyboru ani zapisu.
    await adaptacja.uncheck();
    await expect(adaptacja).not.toBeChecked();
    await expect(przyciskJakosci(page)).toHaveText('Jakość: Auto');
    expect((await jakosc(page)).tryb).toBe('auto');
    expect(await zapisane(page)).toBe('auto');
  });

  // Łańcuch efektów (GTAO, bloom, SMAA) na renderze programowym i telefonie jest wyłączony w trybie
  // Auto; wybór ręczny (Ultra/Wysoka) to świadoma decyzja, a `?efekty=` ma zawsze pierwszeństwo.
  const wczytanoLancuch = (page: Page) =>
    page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .some((e) => /\/lancuch-[^/]*\.js(\?|$)/.test(e.name)),
    );
  const numerKlatki = (page: Page) => hak(page, (h) => h.klatki.length);

  test('Wysoka wybrana ręcznie włącza łańcuch efektów także na renderze programowym / telefonie', async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const bledy = await otworz3D(page);
    await page.waitForTimeout(500);
    expect(await wczytanoLancuch(page), 'w trybie Auto łańcucha nie ma').toBe(false);
    await wybierz(page, 'Wysoka');
    await expect.poll(() => wczytanoLancuch(page), { timeout: 60_000 }).toBe(true);
    const przed = await numerKlatki(page);
    await przycisk(page, 'Dopasuj widok').click();
    await expect.poll(() => numerKlatki(page), { timeout: 60_000 }).toBeGreaterThan(przed);
    expect((await jakosc(page)).tryb).toBe(1);
    expect(bledy).toEqual([]);
  });

  test('?efekty=0 ma pierwszeństwo przed ręcznym wyborem Ultra', async ({ page }) => {
    const bledy = await otworz3D(page, '/?efekty=0');
    const przed = await numerKlatki(page);
    await wybierz(page, 'Ultra');
    await expect.poll(() => jakosc(page)).toEqual({ tryb: 0, poziom: 0 });
    await expect.poll(() => numerKlatki(page), { timeout: 30_000 }).toBeGreaterThan(przed);
    expect(await wczytanoLancuch(page)).toBe(false);
    expect(bledy).toEqual([]);
  });
});
