import { expect, test } from '@playwright/test';
import {
  WLASNY,
  tresc,
  KREATOR,
  podlacz,
  otworz,
  zapiszTekst,
  zapisz,
  rowneProjektowi,
  panel,
  naglowek,
  postep,
  wejscie,
  cofnij,
  przycisk,
  otworzAsystenta,
  dzialkaZUldk,
  wymiary,
  powodyMigawek,
  kreatorPierwszeOpcje,
} from './asystentPomocnicze';
import { klikNaglowka } from './naglowek';

/*
 * E12-01d (ADR-046): asystent „krok po kroku” — „od zera” na projekcie przykładowym w ≤ 10 pytaniach,
 * jedna operacja na krok (4 × Cofnij wraca do przykładu, plik bajt w bajt), „Wstecz” bez cofania zmian,
 * pominięcia przy istniejącym projekcie, migawka przed zmianą, ULDK 503, za mała działka, wyłącznik.
 * Scenariusz i pytania kreatora — prawdziwe dane (`dane/scenariusze/`); ULDK z fikstury, żadnych innych żądań.
 */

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
    await expect(postep(page)).toContainText(
      ekranow === 10 ? 'Ostatnie pytanie' : `Pytanie ${String(ekranow)} —`,
    );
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
  // ADR-046: jedna migawka na sesję rozmowy, nie na każdy krok (4 operacje → 1 migawka)
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-asystentem')).toHaveLength(1);
  await expect(page.getByRole('region', { name: 'Asystent', exact: true })).toBeVisible();
  await klikNaglowka(page, 'Historia wersji');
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

test('migawka „przed-asystentem”: raz na sesję; ponowne otwarcie = nowa sesja; rysowanie sesji nie kończy', async ({
  page,
}) => {
  const migawki = async () =>
    (await powodyMigawek(page)).filter((p) => p === 'przed-asystentem').length;
  await podlacz(page);
  await otworz(page);
  await otworzAsystenta(page);
  await wymiary(page, '20', '30');
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  expect(await migawki()).toBe(1);
  await panel(page)
    .getByLabel(/^Bok 1–2/)
    .check();
  await przycisk(page, 'Ustaw drogę i dalej').click();
  await expect(naglowek(page)).toHaveText(tresc('plan'));
  expect(await migawki()).toBe(1);

  // rysowanie granicy zamyka panel na czas rysowania; po nim rozmowa wraca od kroku z projektu, w tej samej sesji
  await page.getByRole('button', { name: 'Narysuj granicę od nowa' }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeVisible();
  await expect(naglowek(page)).toHaveText(tresc('plan'));
  expect(await migawki()).toBe(1);

  // zamknięcie i ponowne otwarcie = nowa sesja: kolejna migawka przy pierwszej zmianie (plan miejscowy)
  await przycisk(page, 'Zamknij').click();
  await expect(panel(page)).toHaveCount(0);
  await wejscie(page).click();
  await expect(naglowek(page)).toHaveText(tresc('plan'));
  expect(await migawki()).toBe(1);
  await panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true }).check();
  await przycisk(page, 'Dalej').click();
  await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
  expect(await migawki()).toBe(2);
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
  await expect(
    page.locator('[aria-label="Obiekty"] [data-obiekt-id^="garaz-"]').first(),
  ).toBeVisible();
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
    /^(Pytanie \d+ — zostało najwyżej \d+|Ostatnie pytanie)$/,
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
  // E23-23: pasek przycisków kroku w jednym rzędzie (pionowe zakresy przycisków się pokrywają)
  // i nie wychodzi poza ekran.
  const jedenRzad = async () => {
    const pasek = page.getByTestId('asystent-przyciski');
    await pasek.scrollIntoViewIfNeeded();
    const ramki = await Promise.all(
      (await pasek.getByRole('button').all()).map((p) => p.boundingBox()),
    );
    expect(ramki.length).toBeGreaterThanOrEqual(1);
    const gora = Math.max(...ramki.map((r) => r?.y ?? 0));
    const dol = Math.min(...ramki.map((r) => (r?.y ?? 0) + (r?.height ?? 0)));
    expect(gora, 'przyciski paska w jednym rzędzie').toBeLessThan(dol);
    for (const r of ramki)
      expect((r?.x ?? 0) + (r?.width ?? 0)).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  };
  await przycisk(page, 'Podaję wymiary').click();
  await sprawdz();
  await jedenRzad();
  const s = panel(page).getByLabel('Szerokość działki');
  await s.focus();
  await s.fill('20');
  const g = panel(page).getByLabel('Głębokość działki');
  await g.focus();
  await g.fill('30');
  await przycisk(page, 'Ustaw działkę i dalej').click();
  await expect(naglowek(page)).toHaveText(tresc('droga'));
  await sprawdz();
  await jedenRzad();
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
