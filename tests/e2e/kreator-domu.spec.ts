import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ZESTAWY_KREATORA } from './zestawyKreatora';
import { klikNaglowka } from './naglowek';

/**
 * E14-03c (ADR-043): kreator „dobierz gotowy układ” — pytania krok po kroku, do 3 propozycji z
 * „dlaczego”, przejście do istniejącego ustawienia i wstawienie (migawka, jedno Cofnij). Oczekiwane
 * propozycje wynikają z tabeli katalogu (`katalog.json`) i opcji pytań, nie z kodu kreatora.
 */

const DEMO = 'tests/wzorcowe/demo-20x48.planer.json';
/** Jedyny układ katalogu: parterowy, garaż w bryle, gabinet, co najmniej 2 sypialnie. */
const ID_PELNEGO = 'parterowy-3-sypialnie-gabinet-garaz-czterospadowy';

interface Zapisany {
  objects: { id: string; type: string }[];
}

const dialog = (page: Page) => page.getByTestId('kreator-ukladu');
const naglowek = (page: Page) => page.getByTestId('kreator-naglowek');
const wejscie = (page: Page) => page.getByRole('button', { name: 'Gotowe układy', exact: true });
const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });
const przycisk = (page: Page, nazwa: string) =>
  dialog(page).getByRole('button', { name: nazwa, exact: true });

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8')) as Zapisany;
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
            .get('migawki:indeks');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () =>
            resolve(((odczyt.result ?? []) as { powod: string }[]).map((m) => m.powod));
        };
      }),
  );

/** Licznik interakcji użytkownika (kliknięcia, zaznaczenia) od otwarcia kreatora. */
function licznik() {
  let n = 0;
  return {
    get wartosc() {
      return n;
    },
    async klik(l: Locator) {
      n += 1;
      await l.click();
    },
    async zaznacz(l: Locator) {
      n += 1;
      await l.check();
    },
  };
}

async function otworzKreator(page: Page, plik: string | null = DEMO) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  if (plik) {
    await page.getByTestId('wybor-pliku').setInputFiles(plik);
    await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  }
  // Stan sprzed otwarcia okna (zapis pliku nie działa pod oknem modalnym).
  const przed = await zapisz(page);
  await wejscie(page).click();
  await page.getByRole('button', { name: 'Dobierz układ pytaniami', exact: true }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(naglowek(page)).toContainText('Pytanie 1 z 5');
  return przed;
}

/** Pytania kreatora (`dane/scenariusze/kreator-domu.json`): id, id opcji i ich etykiety. */
const PYTANIA = (
  JSON.parse(readFileSync('dane/scenariusze/kreator-domu.json', 'utf8')) as {
    pytania: { id: string; opcje?: { id: string; etykieta: string }[] }[];
  }
).pytania.map((p) => ({
  id: p.id,
  opcje: (p.opcje ?? []).map((o) => [o.id, o.etykieta] as const),
}));

const karty = (page: Page) => dialog(page).getByRole('list', { name: 'Propozycje układów' });

test('przejście wszystkich pytań: 3 propozycje z „dlaczego”, pierwsza spełnia wszystko', async ({
  page,
}) => {
  await otworzKreator(page);
  await expect(dialog(page).getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    'Pytanie 1 z 5',
  );
  // Fokus na nagłówku kroku, „Dalej” zablokowane do wyboru.
  await expect(naglowek(page)).toBeFocused();
  await expect(przycisk(page, 'Dalej')).toBeDisabled();

  await dialog(page).getByLabel('Trzy albo cztery osoby').check();
  await przycisk(page, 'Dalej').click();
  await expect(naglowek(page)).toContainText('Pytanie 2 z 5');
  await expect(naglowek(page)).toBeFocused();
  await dialog(page).getByLabel('Parterowy, wszystko na jednym poziomie').check();
  await przycisk(page, 'Dalej').click();
  await expect(naglowek(page)).toContainText('Pytanie 3 z 5');
  await dialog(page).getByLabel('Tak, w bryle domu').check();
  await przycisk(page, 'Dalej').click();
  await expect(naglowek(page)).toContainText('Pytanie 4 z 5');
  await dialog(page).getByLabel('Tak, osobny gabinet').check();
  await przycisk(page, 'Dalej').click();
  await expect(naglowek(page)).toContainText('Pytanie 5 z 5');
  await expect(dialog(page).getByRole('progressbar')).toHaveAttribute(
    'aria-valuetext',
    'Pytanie 5 z 5',
  );
  await przycisk(page, 'Pomiń').click();

  await expect(naglowek(page)).toHaveText('Propozycje dla Ciebie');
  await expect(naglowek(page)).toBeFocused();
  const lista = karty(page).locator('[data-propozycja]');
  await expect(lista).toHaveCount(3);
  await expect(lista.first()).toHaveAttribute('data-propozycja', ID_PELNEGO);
  await expect(lista.first().getByTestId('kreator-dlaczego')).toContainText(
    'Spełnia wszystkie Twoje kryteria',
  );
  await expect(lista.first().getByRole('list', { name: 'Spełnia' })).toContainText('garaż w bryle');
  for (const i of [0, 1, 2]) {
    await expect(lista.nth(i).getByTestId('kreator-dlaczego')).not.toBeEmpty();
    await expect(lista.nth(i).getByRole('button', { name: /^Ustaw na działce — / })).toBeVisible();
  }
  // Pozostałe dwie nie spełniają wszystkiego i mówią, czego brakuje.
  await expect(lista.nth(1).getByRole('list', { name: 'Nie spełnia' })).toBeVisible();
  await expect(dialog(page).getByTestId('kreator-uwagi')).toContainText('podpowiedź, nie norma');
});

/**
 * Kryterium E14-03c: odpowiedzi z zestawu dają w interfejsie te same 3 id w tej samej kolejności,
 * które `dobierzUklady` zwraca na prawdziwym katalogu — zgodność zestawu z `dobierzUklady`
 * sprawdza `tests/jednostkowe/app/kreatorZestawy.test.ts` (e2e nie wczyta modułów z danymi JSON).
 */
for (const zestaw of ZESTAWY_KREATORA) {
  test(`te same odpowiedzi w interfejsie i w dobierzUklady: 3 id w tej samej kolejności — ${zestaw.nazwa}`, async ({
    page,
  }) => {
    await otworzKreator(page);
    for (const pytanie of PYTANIA) {
      if (pytanie.id === 'budzet') {
        if (zestaw.budzet) {
          await dialog(page).getByLabel('Twoja kwota na budowę (zł)').fill(zestaw.budzet[0]);
          await dialog(page).getByLabel('Twój koszt 1 m² (zł)').fill(zestaw.budzet[1]);
          await przycisk(page, 'Dalej').click();
        } else {
          await przycisk(page, 'Pomiń').click();
        }
        continue;
      }
      const etykieta = pytanie.opcje.find(([id]) => id === zestaw.wybory[pytanie.id])?.[1];
      if (etykieta) {
        await dialog(page).getByLabel(etykieta, { exact: true }).check();
        await przycisk(page, 'Dalej').click();
      } else {
        await przycisk(page, 'Pomiń').click();
      }
    }
    await expect(naglowek(page)).toHaveText('Propozycje dla Ciebie');

    const oczekiwane = zestaw.id;
    const wUi = await karty(page)
      .locator('[data-propozycja]')
      .evaluateAll((el) => el.map((e) => e.getAttribute('data-propozycja')));
    expect(wUi).toEqual(oczekiwane);
  });
}

test('karty propozycji mają plakietkę „przykładowy”, pełny dopisek i opis z katalogu', async ({
  page,
}) => {
  await otworzKreator(page);
  await dialog(page).getByLabel('Trzy albo cztery osoby').check();
  await przycisk(page, 'Dalej').click();
  await dialog(page).getByLabel('Bliźniak', { exact: false }).first().check();
  await przycisk(page, 'Dalej').click();
  for (let i = 0; i < 3; i += 1) await przycisk(page, 'Pomiń').click();
  const lista = karty(page).locator('[data-propozycja]');
  await expect(lista).toHaveCount(3);
  for (const i of [0, 1, 2]) {
    await expect(lista.nth(i)).toContainText('przykładowy');
    await expect(lista.nth(i)).toContainText(
      'przed budową potrzebny projekt i adaptacja przez uprawnionego projektanta',
    );
    await expect(lista.nth(i).getByTestId('opis-ukladu')).not.toBeEmpty();
  }
});

test('Pomiń i Wstecz: pominięcie czyści wybór, Wstecz zachowuje odpowiedzi', async ({ page }) => {
  await otworzKreator(page);
  await dialog(page).getByLabel('Pięć albo sześć osób').check();
  await przycisk(page, 'Dalej').click();
  await dialog(page).getByLabel('Z poddaszem użytkowym').check();
  await przycisk(page, 'Pomiń').click();
  await expect(naglowek(page)).toContainText('Pytanie 3 z 5');
  await przycisk(page, 'Wstecz').click();
  await expect(naglowek(page)).toContainText('Pytanie 2 z 5');
  // Pominięte pytanie nie ma wyboru; poprzednie zachowało odpowiedź.
  await expect(dialog(page).getByLabel('Z poddaszem użytkowym')).not.toBeChecked();
  await przycisk(page, 'Wstecz').click();
  await expect(dialog(page).getByLabel('Pięć albo sześć osób')).toBeChecked();
  // Wstecz z pierwszego pytania wraca do listy układów.
  await przycisk(page, 'Wstecz').click();
  await expect(page.getByTestId('gotowe-uklady')).toBeVisible();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
});

test('budżet z kosztem 1 m² ogranicza powierzchnię, bez kosztu — uwaga, błędna kwota — komunikat', async ({
  page,
}) => {
  await otworzKreator(page);
  for (let i = 0; i < 4; i += 1) await przycisk(page, 'Pomiń').click();
  await expect(naglowek(page)).toContainText('Pytanie 5 z 5');
  const kwota = dialog(page).getByLabel('Twoja kwota na budowę (zł)');
  const stawka = dialog(page).getByLabel('Twój koszt 1 m² (zł)');
  // Bez liczb rynkowych w podpowiedziach pól.
  await expect(kwota).not.toHaveAttribute('placeholder', /\d/);
  await expect(stawka).not.toHaveAttribute('placeholder', /\d/);

  await kwota.focus();
  await kwota.fill('abc');
  await expect(dialog(page).getByRole('alert')).toContainText('Niepoprawna kwota');
  await expect(przycisk(page, 'Dalej')).toBeDisabled();

  // 500 000 zł przy 5 000 zł/m² → najwyżej 100 m² (rachunek: 500000 / 5000).
  await kwota.focus();
  await kwota.fill('500 000');
  await stawka.focus();
  await stawka.fill('0');
  await expect(dialog(page).getByRole('alert')).toHaveText('Koszt 1 m² musi być większy od zera.');
  await expect(przycisk(page, 'Dalej')).toBeDisabled();
  await stawka.fill('5000');
  await przycisk(page, 'Dalej').click();
  const lista = karty(page).locator('[data-propozycja]');
  await expect(lista).toHaveCount(3);
  await expect(dialog(page).getByTestId('kreator-uwagi')).toHaveCount(0);
  for (const i of [0, 1, 2]) {
    await expect(lista.nth(i).getByRole('list', { name: 'Spełnia' })).toContainText(
      'mieści się w budżecie (powierzchnia najwyżej 100 m²)',
    );
  }

  // Bez kosztu 1 m²: budżet nie filtruje, jest uwaga.
  await przycisk(page, 'Wstecz').click();
  await stawka.focus();
  await stawka.fill('');
  await przycisk(page, 'Dalej').click();
  await expect(dialog(page).getByTestId('kreator-uwagi')).toContainText(
    'Podaj koszt 1 m², żeby uwzględnić budżet.',
  );
  await expect(karty(page).locator('[data-propozycja]')).toHaveCount(3);
  await expect(karty(page)).not.toContainText('mieści się w budżecie');
});

test('od otwarcia kreatora do wstawionego domu ≤ 10 interakcji; migawka i jedno Cofnij', async ({
  page,
}) => {
  const przed = await otworzKreator(page);
  const l = licznik();
  await l.zaznacz(dialog(page).getByLabel('Trzy albo cztery osoby'));
  await l.klik(przycisk(page, 'Dalej'));
  await l.zaznacz(dialog(page).getByLabel('Parterowy, wszystko na jednym poziomie'));
  await l.klik(przycisk(page, 'Dalej'));
  await l.klik(przycisk(page, 'Pomiń'));
  await l.klik(przycisk(page, 'Pomiń'));
  await l.klik(przycisk(page, 'Pomiń'));
  await expect(naglowek(page)).toHaveText('Propozycje dla Ciebie');
  const pierwsza = karty(page).locator('[data-propozycja]').first();
  const id = await pierwsza.getAttribute('data-propozycja');
  expect(id).not.toBeNull();
  await l.klik(pierwsza.getByRole('button', { name: /^Ustaw na działce — / }));

  const ustawienie = page.getByTestId('ustawienie-gotowca');
  await expect(ustawienie).toBeVisible();
  await expect(page.getByTestId('gotowiec-duch')).toBeVisible();
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(0);
  await l.klik(ustawienie.getByRole('button', { name: 'Wstaw', exact: true }));
  await expect(page.getByTestId('kreator-ukladu')).toBeHidden();
  await expect(page.locator('main').getByRole('status')).toContainText('Wstawiono układ');
  expect(l.wartosc).toBeLessThanOrEqual(10);

  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(1);
  const po = await zapisz(page);
  expect(po.objects.filter((o) => o.type === 'house').length).toBeGreaterThan(
    przed.objects.filter((o) => o.type === 'house').length,
  );
  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
  await expect(cofnij(page)).toBeDisabled();
});

test('„Wróć do propozycji” z ustawienia zachowuje odpowiedzi; zamknięcie nie robi operacji', async ({
  page,
}) => {
  await otworzKreator(page);
  await dialog(page).getByLabel('Jedna albo dwie osoby').check();
  await przycisk(page, 'Dalej').click();
  for (let i = 0; i < 4; i += 1) await przycisk(page, 'Pomiń').click();
  const pierwsza = karty(page).locator('[data-propozycja]').first();
  const id = await pierwsza.getAttribute('data-propozycja');
  await pierwsza.getByRole('button', { name: /^Ustaw na działce — / }).click();
  await page
    .getByTestId('ustawienie-gotowca')
    .getByRole('button', { name: 'Wróć do propozycji' })
    .click();
  await expect(naglowek(page)).toHaveText('Propozycje dla Ciebie');
  await expect(naglowek(page)).toBeFocused();
  await expect(karty(page).locator('[data-propozycja]').first()).toHaveAttribute(
    'data-propozycja',
    id ?? '',
  );
  // „Pokaż wszystkie układy” wraca do listy.
  await przycisk(page, 'Pokaż wszystkie układy').click();
  await expect(page.getByTestId('gotowe-uklady')).toBeVisible();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('gotowe-uklady')).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
  await expect(cofnij(page)).toBeDisabled();
  // Odpowiedzi nie przeżywają zamknięcia ani nie trafiają do localStorage.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('kreator');
  await wejscie(page).click();
  await page.getByRole('button', { name: 'Dobierz układ pytaniami', exact: true }).click();
  await expect(dialog(page).getByLabel('Jedna albo dwie osoby')).not.toBeChecked();
});

test('klawiatura: wybór strzałką i spacją, Dalej Enterem, Esc zamyka i oddaje fokus', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'klawiatura fizyczna — dotyk sprawdzają pozostałe testy');
  await otworzKreator(page);
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
  await expect(naglowek(page)).toBeFocused();
  await page.keyboard.press('Tab'); // pierwszy przycisk radiowy
  await page.keyboard.press('ArrowDown');
  await expect(dialog(page).getByLabel('Trzy albo cztery osoby')).toBeChecked();
  await page.keyboard.press('Tab'); // Wstecz
  await page.keyboard.press('Tab'); // Pomiń
  await page.keyboard.press('Tab'); // Dalej
  await expect(przycisk(page, 'Dalej')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(naglowek(page)).toContainText('Pytanie 2 z 5');
  await expect(naglowek(page)).toBeFocused();
  // Pułapka fokusu: Shift+Tab z nagłówka trafia na ostatni element okna, nie poza nie.
  await page.keyboard.press('Shift+Tab');
  await expect(dialog(page).locator(':focus')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
});

test('cele dotyku ≥ 44 px na telefonie i brak przewijania poziomego', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'rozmiar celów dotyku dotyczy telefonu');
  await otworzKreator(page);
  const wysokosc = async (l: Locator) => (await l.boundingBox())?.height ?? 0;
  for (const nazwa of ['Wstecz', 'Pomiń', 'Dalej', 'Zamknij']) {
    expect(await wysokosc(przycisk(page, nazwa))).toBeGreaterThanOrEqual(44);
  }
  const opcje = dialog(page).locator('label');
  const n = await opcje.count();
  expect(n).toBeGreaterThanOrEqual(2);
  for (let i = 0; i < n; i += 1) expect(await wysokosc(opcje.nth(i))).toBeGreaterThanOrEqual(44);
  for (let i = 0; i < 4; i += 1) await przycisk(page, 'Pomiń').click();
  for (const pole of ['Twoja kwota na budowę (zł)', 'Twój koszt 1 m² (zł)']) {
    expect(await wysokosc(dialog(page).getByLabel(pole))).toBeGreaterThanOrEqual(44);
  }
  await przycisk(page, 'Pomiń').click();
  for (const b of await dialog(page).getByRole('button').all()) {
    expect(await wysokosc(b)).toBeGreaterThanOrEqual(44);
  }
  const przewiniecie = await page.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  expect(przewiniecie).toBe(true);
});

test('GOTOWCE_WLACZONE = false: brak wejścia, a więc i kreatora', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_GOTOWCE_WLACZONE__: boolean }).__PLANER_GOTOWCE_WLACZONE__ =
      false;
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(wejscie(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Dobierz układ pytaniami' })).toHaveCount(0);
});
