import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/*
 * E16-02b — panel „Plan budowy” (proces `dom-jednorodzinny`, dni kalendarzowe). Dzień „dziś” ustawiamy
 * na stałe, żeby przypomnienia były powtarzalne.
 */

interface KrokPliku {
  status: string;
  planStart?: string;
  planEnd?: string;
  documents?: string[];
}
interface Zapisany {
  construction?: { processId: string; start?: string; steps: Record<string, KrokPliku> };
  checklist?: string[];
  history?: unknown[];
}

async function otworz(page: Page) {
  await page.clock.setFixedTime(new Date('2026-12-01T10:00:00'));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(plan(page)).toBeVisible();
}

const plan = (page: Page) => page.getByTestId('plan-budowy');
const lista = (page: Page) => page.getByTestId('lista-kontrolna');
const cofnij = (page: Page) => page.getByRole('button', { name: /^Cofnij/ }).click();

async function plik(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as Zapisany;
}

/** Rozwija etap, a w nim krok (przyciski z `aria-expanded`). */
async function otworzKrok(page: Page, etap: string, krok: string) {
  const e = plan(page).getByTestId(`etap-${etap}`);
  const przycisk = e.getByRole('button').first();
  if ((await przycisk.getAttribute('aria-expanded')) !== 'true') await przycisk.click();
  const k = plan(page).getByTestId(`krok-${krok}`);
  const naglowek = k.getByRole('button').first();
  if ((await naglowek.getAttribute('aria-expanded')) !== 'true') await naglowek.click();
  return k;
}

const ETAP = 'dzialka-formalnosci';

test('utwórz plan → zaplanuj od daty (jedno „Cofnij” cofa całość)', async ({ page }) => {
  await otworz(page);
  await expect(plan(page).getByTestId('szacunek-czasu')).toContainText('typowo — szacunek');
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  expect((await plik(page)).construction).toMatchObject({
    processId: 'dom-jednorodzinny',
    steps: {},
  });
  await expect(plan(page).getByRole('list', { name: 'Etapy budowy' })).toBeVisible();

  await plan(page).getByLabel('Początek budowy').fill('2027-03-01');
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  const po = (await plik(page)).construction;
  expect(po?.start).toBe('2027-03-01');
  expect(po?.steps['ocena-dzialki']?.planStart).toBe('2027-03-01');
  expect(Object.keys(po?.steps ?? {}).length).toBeGreaterThan(30);

  await otworzKrok(page, ETAP, 'ocena-dzialki');
  await expect(
    plan(page).getByTestId('krok-ocena-dzialki').getByTestId('plan-kroku'),
  ).toContainText('2027-03-01');
  await expect(plan(page).getByTestId('krok-ocena-dzialki')).toContainText('typowo — szacunek');

  await cofnij(page); // jedno „Cofnij” cofa całe planowanie, plan (pusty) zostaje
  const wrocilo = (await plik(page)).construction;
  expect(wrocilo?.start).toBeUndefined();
  expect(wrocilo?.steps).toEqual({});
});

test('krok listy kontrolnej: plan ↔ lista kontrolna w obie strony', async ({ page }) => {
  await otworz(page);
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const krok = await otworzKrok(page, ETAP, 'mapa-do-celow-projektowych');

  await krok.getByLabel('Status: Mapa do celów projektowych').selectOption('done');
  await expect(krok).toHaveAttribute('data-status', 'done');
  await expect(lista(page).getByLabel('Mapa do celów projektowych')).toBeChecked();
  expect((await plik(page)).checklist).toContain('mapa-do-celow-projektowych');

  // Odwrotnie: odhaczenie na liście kontrolnej oznacza krok planu jako zrobiony.
  await lista(page).getByLabel('Warunki przyłączenia mediów').check();
  const drugi = await otworzKrok(page, ETAP, 'warunki-przylaczenia');
  await expect(drugi).toHaveAttribute('data-status', 'done');
  await expect(drugi.getByTestId('status-kroku')).toContainText('zrobione');
});

test('bloker zależności: przycisk prowadzi do przyczyny, po oznaczeniu zależności bloker znika', async ({
  page,
}) => {
  await otworz(page);
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  const wypis = await otworzKrok(page, ETAP, 'wypis-mpzp-wz');
  const blokery = wypis.getByTestId('blokery');
  await expect(blokery).toContainText('Czeka na krok: Sprawdzenie księgi wieczystej');

  await blokery.getByRole('button', { name: 'Pokaż krok' }).click();
  const ksiega = plan(page).getByTestId('krok-ksiega-wieczysta');
  await expect(ksiega.getByRole('button').first()).toBeFocused();
  await expect(ksiega.getByRole('button').first()).toHaveAttribute('aria-expanded', 'true');

  // Zależność ma własną zależność: po kolei ocena działki → księga wieczysta (z dokumentem).
  const ocena = await otworzKrok(page, ETAP, 'ocena-dzialki');
  await ocena.getByLabel('Status: Ocena działki').selectOption('done');
  await ksiega.getByLabel('Status: Sprawdzenie księgi wieczystej').selectOption('done');
  await expect(wypis.getByTestId('blokery')).not.toContainText('Czeka na krok');
  // Dokument z zależności jest wymagany, dopóki nie zostanie zebrany.
  await expect(wypis.getByTestId('blokery')).toContainText('Brakuje dokumentu');
  await ksiega.getByLabel(/Odpis/).check();
  await expect(wypis.getByTestId('blokery')).toHaveCount(0);
});

test('„Na dziś”, wykonawca i notatka; panel osiągalny klawiaturą (role i etykiety)', async ({
  page,
}) => {
  await otworz(page);
  await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
  await plan(page).getByLabel('Początek budowy').fill('2026-12-03');
  await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
  // Start planu za 2 dni — w horyzoncie przypomnień.
  await expect(plan(page).getByTestId('na-dzis')).toContainText('start za 2 dni');

  await plan(page).getByLabel('Nazwa wykonawcy').fill('Ekipa Test');
  await plan(page).getByRole('button', { name: 'Dodaj wykonawcę' }).click();
  await expect(plan(page).getByTestId('wykonawcy')).toContainText('Ekipa Test');

  const krok = await otworzKrok(page, ETAP, 'ocena-dzialki');
  await krok.getByLabel('Wykonawca: Ocena działki').selectOption({ label: 'Ekipa Test' });
  const notatka = krok.getByLabel('Notatki: Ocena działki');
  await notatka.fill('Umówić geodetę');
  await notatka.blur();
  const dane = (await plik(page)).construction?.steps['ocena-dzialki'] as unknown as {
    contractorId?: string;
    notes?: string;
  };
  expect(dane.contractorId).toMatch(/^wykonawca-[a-z0-9]{8}$/);
  expect(dane.notes).toBe('Umówić geodetę');

  // Klawiatura: nagłówek etapu to przycisk z aria-expanded, status to lista z etykietą.
  const etap2 = plan(page).getByTestId('etap-projekt').getByRole('button').first();
  await etap2.focus();
  await expect(etap2).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(etap2).toHaveAttribute('aria-expanded', 'true');
  const status = krok.getByRole('combobox', { name: 'Status: Ocena działki' });
  await status.focus();
  await expect(status).toBeFocused();
});

test.describe('pole „Przypomnij” (daty z klawiatury)', () => {
  test.use({ locale: 'en-US' });
  test('wpisanie daty z klawiatury daje dokładnie jedną operację', async ({ page }) => {
    await otworz(page);
    await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
    const krok = await otworzKrok(page, ETAP, 'ocena-dzialki');
    const przed = (await plik(page)).history?.length ?? 0;
    const pole = krok.getByLabel('Przypomnij: Ocena działki');
    await pole.focus();
    // en-US: mm/dd/rrrr — po drodze rok przechodzi przez poprawne daty (0002, 0020, 0202…).
    await page.keyboard.type('12202026');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await plik(page)).history?.length ?? 0).toBe(przed + 1);
    const zapis = (await plik(page)).construction?.steps['ocena-dzialki'] as unknown as {
      remindOn?: string;
    };
    expect(zapis.remindOn).toBe('2026-12-20');
    await expect(pole).toHaveValue('2026-12-20');
    // Jedno „Cofnij” zdejmuje przypomnienie, pole się odświeża.
    await cofnij(page);
    await expect(pole).toHaveValue('');
  });
});

test('telefon: cele dotyku panelu planu budowy ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await otworz(page);
  const utworz = plan(page).getByRole('button', { name: 'Utwórz plan budowy' });
  await utworz.scrollIntoViewIfNeeded();
  expect((await utworz.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  await utworz.click();
  const planuj = plan(page).getByRole('button', { name: 'Zaplanuj od daty' });
  expect((await planuj.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  const krok = await otworzKrok(page, ETAP, 'ocena-dzialki');
  const elementy: Locator[] = [
    plan(page).getByTestId(`etap-${ETAP}`).getByRole('button').first(),
    krok.getByRole('button').first(),
    krok.getByLabel('Status: Ocena działki'),
    krok.getByLabel('Wykonawca: Ocena działki'),
    plan(page).getByRole('button', { name: 'Dodaj wykonawcę' }),
    plan(page).getByRole('button', { name: 'Pokaż oś czasu' }),
  ];
  for (const e of elementy) {
    expect((await e.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test('wyłącznik BUDOWA_WLACZONA = false: plik ze stanem budowy wczytuje się bez panelu, suwaka i błędu', async ({
  page,
}) => {
  const bledy: string[] = [];
  page.on('pageerror', (e) => bledy.push(e.message));
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_BUDOWA_WLACZONA__: boolean }).__PLANER_BUDOWA_WLACZONA__ =
      false;
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'budowa-plan.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      readFileSync(new URL('../wzorcowe/budowa-plan.planer.json', import.meta.url), 'utf8'),
    ),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  // Panele doczytują się po pierwszej interakcji — dajemy im czas, a potem sprawdzamy brak planu.
  await page.waitForTimeout(2500);
  await expect(plan(page)).toHaveCount(0);
  await expect(lista(page)).toBeVisible(); // reszta panelu działa
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await expect(page.getByTestId('suwak-budowy')).toHaveCount(0);
  expect(bledy).toEqual([]);
});

type Rgb = readonly [number, number, number];
async function kolory(e: Locator): Promise<{ tekst: Rgb; tlo: Rgb }> {
  return e.evaluate((el) => {
    const kanwa = document.createElement('canvas');
    kanwa.width = kanwa.height = 1;
    const k = kanwa.getContext('2d', { willReadFrequently: true });
    if (!k) throw new Error('Brak kanwy');
    const piksel = (css: string) => {
      k.clearRect(0, 0, 1, 1);
      k.fillStyle = css;
      k.fillRect(0, 0, 1, 1);
      const d = k.getImageData(0, 0, 1, 1).data;
      return [d[0] ?? 0, d[1] ?? 0, d[2] ?? 0, d[3] ?? 0] as const;
    };
    let tlo: Rgb = [255, 255, 255];
    for (let n: Element | null = el; n; n = n.parentElement) {
      const p = piksel(getComputedStyle(n).backgroundColor);
      if (p[3] === 255) {
        tlo = [p[0], p[1], p[2]];
        break;
      }
    }
    const t = piksel(getComputedStyle(el).color);
    return { tekst: [t[0], t[1], t[2]] as const, tlo };
  });
}
const jasnosc = (c: Rgb) => {
  const [r, g, b] = c.map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: Rgb, b: Rgb) => {
  const [x, y] = [jasnosc(a), jasnosc(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};

for (const schemat of ['light', 'dark'] as const) {
  test.describe(`motyw ${schemat}`, () => {
    test.use({ colorScheme: schemat });
    test('kontrast AA: status, zablokowany, szacunek i postęp etapu', async ({ page }) => {
      await otworz(page);
      await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
      const krok = await otworzKrok(page, ETAP, 'wypis-mpzp-wz');
      await krok
        .getByLabel('Status: Wypis i wyrys z MPZP albo decyzja o warunkach zabudowy')
        .selectOption('done');
      const elementy = [
        plan(page).getByTestId('szacunek-czasu'),
        plan(page).getByTestId('etap-dzialka-formalnosci').getByTestId('postep-etapu'),
        krok.getByTestId('status-kroku'),
        krok.locator('button').first().locator('span.text-ostrzezenie, span.text-sukces').first(),
        krok.getByTestId('blokery').locator('span.text-ostrzezenie').first(),
      ];
      let sprawdzone = 0;
      for (const e of elementy) {
        if ((await e.count()) === 0) continue;
        const { tekst, tlo } = await kolory(e);
        expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
        sprawdzone++;
      }
      expect(sprawdzone).toBeGreaterThanOrEqual(3);
    });

    test('kontrast AA: opóźnienie kroku (text-blad)', async ({ page }) => {
      await otworz(page); // „dziś” 2026-12-01
      await plan(page).getByRole('button', { name: 'Utwórz plan budowy' }).click();
      await plan(page).getByLabel('Początek budowy').fill('2026-01-01');
      await plan(page).getByRole('button', { name: 'Zaplanuj od daty' }).click();
      const krok = await otworzKrok(page, ETAP, 'ocena-dzialki');
      const opoznienie = krok.locator('span.text-blad', { hasText: 'opóźnienie' }).first();
      await expect(opoznienie).toBeVisible();
      const { tekst, tlo } = await kolory(opoznienie);
      expect(kontrast(tekst, tlo)).toBeGreaterThanOrEqual(4.5);
    });
  });
}
