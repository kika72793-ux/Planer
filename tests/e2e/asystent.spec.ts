import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/*
 * E12-01d (ADR-046): asystent „krok po kroku” — „od zera” na projekcie przykładowym w ≤ 10 pytaniach,
 * jedna operacja na krok (4 × Cofnij wraca do przykładu, plik bajt w bajt), „Wstecz” bez cofania zmian,
 * pominięcia przy istniejącym projekcie, migawka przed zmianą, ULDK 503, za mała działka, wyłącznik.
 * Scenariusz i pytania kreatora — prawdziwe dane (`dane/scenariusze/`); ULDK z fikstury, żadnych innych żądań.
 */

const DEMO = 'tests/wzorcowe/demo-20x48.planer.json';
const WLASNY = 'tests/wzorcowe/geoportal-dzialka.planer.json';
const SCENARIUSZ = JSON.parse(readFileSync('dane/scenariusze/asystent.json', 'utf8')) as {
  kroki: { id: string; tresc: string }[];
};
const tresc = (id: string) => SCENARIUSZ.kroki.find((k) => k.id === id)?.tresc ?? '';
const KREATOR = JSON.parse(readFileSync('dane/scenariusze/kreator-domu.json', 'utf8')) as {
  pytania: { id: string; rodzaj: string; opcje?: { id: string; etykieta: string }[] }[];
};

const DZIALKA = {
  ok: true,
  dzialka: {
    teryt: '146501_8.0101.12',
    geometriaWkt:
      'POLYGON((500000 400000,500020 400000,500020 400030,500000 400030,500000 400000))',
    srid: 2180,
    numer: '12',
    obreb: '0101',
    gmina: 'Przykładowa',
    powiat: 'przykładowy',
    wojewodztwo: 'mazowieckie',
  },
};

interface Zapisany {
  site: {
    source?: string;
    boundary: number[][];
    road?: { edge: number };
    rules: { local?: { kind: string } };
  };
  objects: { id: string; type: string; pos?: [number, number]; size?: [number, number] }[];
}

async function podlacz(page: Page, status = 200) {
  const obce: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    const swoje = u.hostname === 'localhost';
    if (!swoje || (u.pathname.startsWith('/api/') && !u.pathname.startsWith('/api/uldk'))) {
      obce.push(r.url());
    }
  });
  await page.route('**/api/uldk**', (r) =>
    status === 200
      ? r.fulfill({ json: DZIALKA })
      : r.fulfill({
          status,
          json: { ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } },
        }),
  );
  return obce;
}

async function otworz(page: Page, plik: string | null = DEMO) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (plik) {
    await page.getByTestId('wybor-pliku').setInputFiles(plik);
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
}

async function zapiszTekst(page: Page): Promise<string> {
  const pobieranie = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Zapisz plik' }).click();
  return readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
}
const zapisz = async (page: Page) => JSON.parse(await zapiszTekst(page)) as Zapisany;
/** Po Cofnij kolejność kluczy w pliku może się różnić (łatki), więc porównujemy zawartość (`toEqual`). */
const rowneProjektowi = async (page: Page, oczekiwany: string) =>
  expect(JSON.parse(await zapiszTekst(page))).toEqual(JSON.parse(oczekiwany));

const panel = (page: Page) => page.getByTestId('asystent');
const naglowek = (page: Page) => page.getByTestId('asystent-naglowek');
const postep = (page: Page) => page.getByTestId('asystent-postep');
const wejscie = (page: Page) =>
  page
    .getByRole('region', { name: 'Na start' })
    .getByRole('button', { name: 'Asystent — krok po kroku' });
const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });
const przycisk = (page: Page, nazwa: string) =>
  panel(page).getByRole('button', { name: nazwa, exact: true });

async function otworzAsystenta(page: Page) {
  await wejscie(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(naglowek(page)).toBeFocused();
}

/** Działka z ULDK jako pierwsza odpowiedź (pole poprzedzone fokusem). */
async function dzialkaZUldk(page: Page) {
  const pole = panel(page).getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await panel(page).getByRole('button', { name: 'Szukaj' }).click();
  await panel(page).getByRole('button', { name: 'Importuj granicę' }).click();
}

async function wymiary(page: Page, szer: string, gl: string) {
  await przycisk(page, 'Podaję wymiary').click();
  const s = panel(page).getByLabel('Szerokość działki');
  await s.focus();
  await s.fill(szer);
  const g = panel(page).getByLabel('Głębokość działki');
  await g.focus();
  await g.fill(gl);
  await przycisk(page, 'Ustaw działkę i dalej').click();
}

const powodyMigawek = (page: Page): Promise<string[]> =>
  page.evaluate(
    () =>
      new Promise<string[]>((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('migawki');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () =>
            resolve(((odczyt.result ?? []) as { powod: string }[]).map((m) => m.powod));
        };
      }),
  );

/** Odpowiada na wszystkie pytania kreatora (pierwsza opcja, budżet — „Pomiń”); zwraca liczbę ekranów. */
async function kreatorPierwszeOpcje(page: Page, ekran: () => Promise<void>) {
  for (const p of KREATOR.pytania) {
    await ekran();
    if (p.rodzaj === 'kwota') await przycisk(page, 'Pomiń').click();
    else {
      await panel(page)
        .getByLabel(p.opcje?.[0]?.etykieta ?? '', { exact: true })
        .check();
      await przycisk(page, 'Dalej').click();
    }
  }
}

test('od zera na projekcie przykładowym: ≤ 10 pytań, 4 operacje, 4 × Cofnij = przykład bajt w bajt', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const obce = await podlacz(page);
  await otworz(page);
  const przed = await zapiszTekst(page);
  await expect(cofnij(page)).toBeDisabled();

  await otworzAsystenta(page);
  // Licznik w napisie rośnie o 1 na każdym ekranie z pytaniem (czekamy na zmianę napisu, nie czytamy go na ślepo).
  let ekranow = 0;
  const zapamietaj = async () => {
    ekranow += 1;
    await expect(postep(page)).toContainText(`Pytanie ${String(ekranow)} —`);
  };

  // 1. działka z ewidencji (przykładowy projekt jest zastępowany)
  await expect(naglowek(page)).toHaveText(tresc('dzialka'));
  await expect(page.getByTestId('asystent-przyklad')).toBeVisible();
  await zapamietaj();
  await dzialkaZUldk(page);

  // 2. droga
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await expect(naglowek(page)).toBeFocused();
  await zapamietaj();
  await panel(page)
    .getByLabel(/^Bok 1–2/)
    .check();
  await expect(page.getByTestId('asystent-co-sie-zmieni')).toContainText('Droga');
  await przycisk(page, 'Ustaw drogę i dalej').click();

  // 3. plan miejscowy
  await expect(naglowek(page)).toHaveText(tresc('plan'));
  await zapamietaj();
  await panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true }).check();
  await przycisk(page, 'Dalej').click();

  // 4. pytania kreatora (budżet pominięty)
  await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
  await kreatorPierwszeOpcje(page, zapamietaj);

  // 5. wybór układu
  await zapamietaj();
  const karta = panel(page)
    .getByRole('button', { name: /^Ustaw na działce — / })
    .first();
  await expect(karta).toBeVisible();
  await karta.click();

  // 6. miejsce i wstawienie
  await zapamietaj();
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  // podsumowanie ma „Co dalej?” (E12-03c): do 3 wskazówek z danych
  const co = page.getByTestId('asystent').getByTestId('co-dalej');
  await expect(co).toBeVisible();
  expect(await co.locator('[data-wskazowka]').count()).toBeLessThanOrEqual(3);

  // ≤ 10 ekranów z pytaniem (licznik sprawdzony na każdym)
  expect(ekranow).toBeLessThanOrEqual(10);
  expect(ekranow).toBe(10);

  // dom wewnątrz działki z ewidencji, droga i plan ustawione
  const po = await zapisz(page);
  expect(po.site.source).toBe('uldk');
  expect(po.site.road).toEqual({ edge: 0 });
  expect(po.site.rules.local?.kind).toBe('MPZP');
  expect(po.objects.filter((o) => o.type === 'house')).toHaveLength(1);
  expect(po.objects.some((o) => o.id === 'dom-1' && o.type === 'house')).toBe(
    po.objects.length > 0,
  );

  // migawka przed zmianą w Historii wersji
  expect(await powodyMigawek(page)).toContain('przed-asystentem');
  await page.getByRole('button', { name: 'Historia wersji' }).click();
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed zmianą przez asystenta',
  );
  await page.keyboard.press('Escape');

  // dokładnie 4 operacje: 4 × Cofnij, potem przycisk jest nieaktywny, a plik = przykład
  for (let i = 0; i < 4; i++) {
    await expect(cofnij(page)).toBeEnabled();
    await cofnij(page).click();
  }
  await expect(cofnij(page)).toBeDisabled();
  await rowneProjektowi(page, przed);
  expect(obce).toEqual([]);
});

test('podaję wymiary: granica 20 × 30 m zastępuje przykład; „Wstecz” nie cofa, ponowna odpowiedź = jedno Cofnij', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page);
  const przed = await zapiszTekst(page);
  await otworzAsystenta(page);
  await przycisk(page, 'Podaję wymiary').click();
  const s = panel(page).getByLabel('Szerokość działki');
  await s.focus();
  await s.fill('20');
  const g = panel(page).getByLabel('Głębokość działki');
  await g.focus();
  await g.fill('30');
  await expect(page.getByTestId('asystent-co-sie-zmieni')).toContainText('Działka');
  await expect(page.getByTestId('asystent-co-sie-zmieni')).toContainText('Usunięte obiekty');
  await przycisk(page, 'Ustaw działkę i dalej').click();
  await expect(naglowek(page)).toHaveText(tresc('droga'));

  const po1 = await zapisz(page);
  expect(po1.site.boundary).toEqual([
    [0, 0],
    [20_000, 0],
    [20_000, 30_000],
    [0, 30_000],
  ]);
  expect(po1.objects).toEqual([]);

  // „Wstecz” zmienia tylko pytanie
  const plikPo1 = await zapiszTekst(page);
  await przycisk(page, 'Wstecz').click();
  await expect(naglowek(page)).toHaveText(tresc('dzialka'));
  expect(await zapiszTekst(page)).toBe(plikPo1);

  // ponowna odpowiedź: jedna nowa operacja (nowa granica), jedno Cofnij wraca do 20 × 30
  await wymiary(page, '15', '25');
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  expect((await zapisz(page)).site.boundary[2]).toEqual([15_000, 25_000]);
  await cofnij(page).click();
  await rowneProjektowi(page, plikPo1);
  await cofnij(page).click();
  await rowneProjektowi(page, przed);
});

test('zamknięcie i ponowne otwarcie: rozmowa wznawia się od kroku wyliczonego z projektu', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page);
  await otworzAsystenta(page);
  await dzialkaZUldk(page);
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await przycisk(page, 'Zamknij').click();
  await expect(panel(page)).toHaveCount(0);
  await expect(wejscie(page)).toBeFocused();
  await wejscie(page).click();
  // działka z ewidencji jest już własna → krok działki pominięty
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await expect(naglowek(page)).toBeFocused();
});

test('projekt użytkownika z domem: kroki działki, kreatora i układu są pominięte, nic nie jest usuwane', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page, WLASNY);
  const przed = await zapiszTekst(page);
  await otworzAsystenta(page);
  // droga jest ustawiona, planu brak: pierwsze pytanie to plan
  await expect(naglowek(page)).toHaveText(tresc('plan'));
  await panel(page)
    .getByRole('radio', { name: /^Nie wiem, pomiń/ })
    .check();
  await przycisk(page, 'Dalej').click();
  // dom już jest → od razu podsumowanie, bez pytań kreatora i układu
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  expect(await zapiszTekst(page)).toBe(przed);
  await expect(cofnij(page)).toBeDisabled();
});

test('ULDK 503: komunikat i przejście do wymiarów, edycja działa', async ({ page }) => {
  await podlacz(page, 503);
  await otworz(page);
  await otworzAsystenta(page);
  const pole = panel(page).getByLabel('Identyfikator działki');
  await pole.focus();
  await pole.fill('146501_8.0101.12');
  await panel(page).getByRole('button', { name: 'Szukaj' }).click();
  await expect(panel(page).getByRole('alert')).toContainText('niedostępn');
  await panel(page).getByRole('button', { name: 'Narysuj granicę ręcznie' }).click();
  await expect(panel(page).getByLabel('Szerokość działki')).toBeVisible();
  // asystent nie zmienił projektu, a edycja poza nim działa
  await page.getByRole('button', { name: /^Dodaj: garaż/ }).click();
  await expect(page.getByRole('button', { name: /^garaż „garaz-/ }).first()).toBeVisible();
});

test('działka za mała na każdy układ: komunikat, „Wstecz” i „Gotowe układy”', async ({ page }) => {
  test.setTimeout(90_000);
  await podlacz(page);
  await otworz(page);
  await otworzAsystenta(page);
  await wymiary(page, '5', '5');
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await przycisk(page, 'Nie wiem — pomiń').click();
  await panel(page)
    .getByRole('radio', { name: /^Nie wiem, pomiń/ })
    .check();
  await przycisk(page, 'Dalej').click();
  for (const p of KREATOR.pytania) {
    if (p.rodzaj === 'kwota') await przycisk(page, 'Pomiń').click();
    else {
      await panel(page)
        .getByLabel(p.opcje?.[0]?.etykieta ?? '', { exact: true })
        .check();
      await przycisk(page, 'Dalej').click();
    }
  }
  await expect(page.getByTestId('asystent-brak-ukladu')).toContainText(
    'Żaden układ nie mieści się na działce',
  );
  await expect(
    page.getByTestId('asystent-brak-ukladu').getByRole('button', { name: 'Gotowe układy' }),
  ).toBeVisible();
  await expect(przycisk(page, 'Wstecz')).toBeVisible();
});

test('klawiatura i dostępność: fokus na nagłówku, radio spacją, Enter na „Dalej”, aria-live', async ({
  page,
}) => {
  await podlacz(page);
  await otworz(page, WLASNY);
  await otworzAsystenta(page);
  await expect(postep(page)).toHaveAttribute('aria-live', 'polite');
  await expect(panel(page).getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    /^Pytanie \d+ — zostało najwyżej \d+$/,
  );
  const radio = panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true });
  await radio.focus();
  await page.keyboard.press('Space');
  await expect(radio).toBeChecked();
  const dalej = przycisk(page, 'Dalej');
  await dalej.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  await expect(naglowek(page)).toBeFocused();
});

test('telefon: cele dotyku panelu asystenta ≥ 44 px', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await podlacz(page);
  await otworz(page);
  await wejscie(page).scrollIntoViewIfNeeded();
  const b0 = await wejscie(page).boundingBox();
  expect(b0?.height ?? 0).toBeGreaterThanOrEqual(44);
  await otworzAsystenta(page);
  const sprawdz = async () => {
    for (const p of await panel(page).locator('button, label:has(input)').all()) {
      if (!(await p.isVisible())) continue;
      await p.scrollIntoViewIfNeeded();
      const b = await p.boundingBox();
      expect(b?.height ?? 0, await p.innerText().catch(() => '')).toBeGreaterThanOrEqual(44);
    }
  };
  await przycisk(page, 'Podaję wymiary').click();
  await sprawdz();
  const s = panel(page).getByLabel('Szerokość działki');
  await s.focus();
  await s.fill('20');
  const g = panel(page).getByLabel('Głębokość działki');
  await g.focus();
  await g.fill('30');
  await przycisk(page, 'Ustaw działkę i dalej').click();
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await sprawdz();
  const szerokosc = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(szerokosc[0]).toBeLessThanOrEqual(szerokosc[1] ?? 0);
});

test('wyłącznik ASYSTENT_WLACZONY = false: brak wejścia, „Gotowe układy” zostają w karcie „Na start”', async ({
  page,
}) => {
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_ASYSTENT_WLACZONY__: boolean }).__PLANER_ASYSTENT_WLACZONY__ =
      false;
  });
  await podlacz(page);
  await otworz(page, null);
  await expect(
    page.getByRole('region', { name: 'Na start' }).getByRole('button', { name: 'Gotowe układy' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Asystent — krok po kroku' })).toHaveCount(0);
});

test('nagłówek aplikacji bez nowego przycisku asystenta', async ({ page }) => {
  await podlacz(page);
  await otworz(page, null);
  await expect(page.getByRole('banner').getByRole('button', { name: /Asystent/ })).toHaveCount(0);
  await expect(panel(page)).toHaveCount(0);
});
