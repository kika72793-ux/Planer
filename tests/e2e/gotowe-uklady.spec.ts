import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

/**
 * E14-02d (ADR-043): dialog „Gotowe układy”, podgląd ustawienia na rzucie i wstawienie układu
 * jedną operacją po migawce „przed-gotowcem”. Oczekiwane położenia pochodzą z niezależnych plików
 * wzorcowych (`demo-20x48.ustawienie.json`, rachunek w jego `opis`) albo z rachunku w teście.
 */

const DEMO = 'tests/wzorcowe/demo-20x48.planer.json';
const USTAWIENIE = JSON.parse(
  readFileSync(new URL('../wzorcowe/demo-20x48.ustawienie.json', import.meta.url), 'utf8'),
) as {
  uklady: Record<string, { kat: number; pos: [number, number]; najmniejszaOdlegloscMm: number }[]>;
};

const ID_UKLADU = 'parterowy-3-sypialnie-dwuspadowy';
const NAZWA_UKLADU = 'Parterowy, 3 sypialnie, ok. 112 m², dach dwuspadowy';
const NAZWA_PARY = 'Bliźniak (para domów), 4 sypialnie, ok. 135 m² razem, dach dwuspadowy';

interface ObiektPliku {
  id: string;
  type: string;
  pos?: [number, number];
  rot?: number;
  size?: [number, number];
  floors?: {
    rooms: { name?: string }[];
    stairs: unknown[];
    furniture: unknown[];
  }[];
  walls?: { openings: unknown[] }[];
}
interface Zapisany {
  objects: ObiektPliku[];
}

async function zapisz(page: Page): Promise<Zapisany> {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  const tekst = readFileSync((await (await pobieranie).path()) ?? '', 'utf8');
  return JSON.parse(tekst) as Zapisany;
}

const dialog = (page: Page) => page.getByTestId('gotowe-uklady');
const ustawienie = (page: Page) => page.getByTestId('ustawienie-gotowca');
const wejscie = (page: Page) => page.getByRole('button', { name: 'Gotowe układy', exact: true });
const karta = (page: Page, nazwa: string) =>
  page.getByRole('button', { name: `Ustaw na działce — ${nazwa}`, exact: true });

async function wczytajPlik(page: Page, plik: string) {
  await page.getByTestId('wybor-pliku').setInputFiles(plik);
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function otworz(page: Page, plik = DEMO) {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wczytajPlik(page, plik);
  // Stan sprzed otwarcia okna (zapis pliku nie działa pod oknem modalnym).
  const przed = await zapisz(page);
  await wejscie(page).click();
  await expect(dialog(page)).toBeVisible();
  return przed;
}

async function wybierz(page: Page, nazwa: string) {
  await karta(page, nazwa).click();
  await expect(ustawienie(page)).toBeVisible();
  await expect(page.getByTestId('gotowiec-duch')).toBeVisible();
}

const domy = (p: Zapisany) => p.objects.filter((o) => o.type === 'house');

/** Powody migawek w IndexedDB (od najstarszej). */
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

const srodek = async (l: Locator) => {
  const r = await l.boundingBox();
  return [(r?.x ?? 0) + (r?.width ?? 0) / 2, (r?.y ?? 0) + (r?.height ?? 0) / 2] as const;
};

/**
 * Przeciągnięcie od punktu do punktu: myszą na komputerze, a na telefonie prawdziwym gestem
 * dotykowym (CDP `Input.dispatchTouchEvent` — zdarzenia pointer z `pointerType: 'touch'`).
 */
async function przeciagnij(
  page: Page,
  isMobile: boolean,
  [x0, y0]: readonly [number, number],
  [x1, y1]: readonly [number, number],
  kroki = 8,
) {
  if (!isMobile) {
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x1, y1, { steps: kroki });
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const wyslij = (type: 'touchStart' | 'touchMove' | 'touchEnd', x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
    });
  await wyslij('touchStart', x0, y0);
  for (let i = 1; i <= kroki; i++) {
    await wyslij('touchMove', x0 + ((x1 - x0) * i) / kroki, y0 + ((y1 - y0) * i) / kroki);
  }
  await wyslij('touchEnd', x1, y1);
  await cdp.detach();
}

const cofnij = (page: Page) => page.getByRole('button', { name: 'Cofnij', exact: true });

test('otwarcie: 24 układy z miniaturą i dopiskiem, filtry, Esc oddaje fokus przyciskowi wejścia', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wejscie(page).click();
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Gotowe układy' })).toBeVisible();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await expect(
    dialog(page).getByRole('list', { name: 'Lista układów' }).getByRole('listitem'),
  ).toHaveCount(24);
  await expect(dialog(page)).toContainText('nie jest projektem budowlanym');
  await expect(dialog(page)).toContainText('Wczytaj rzut jako podkład');
  // Karta pokazuje pełny opis z katalogu: bliźniak (segment) — „wymaga sprawdzenia przepisów”.
  const segment = dialog(page).locator('[data-karta="blizniak-segment-pietrowy-3-sypialnie"]');
  await segment.scrollIntoViewIfNeeded();
  await expect(segment.getByTestId('opis-ukladu')).toContainText('wymaga sprawdzenia przepisów');
  await expect(segment).toContainText('przykładowy');
  await expect(segment).toContainText(
    'przed budową potrzebny projekt i adaptacja przez uprawnionego projektanta',
  );
  // Szczegóły: metraż per kondygnacja „orientacyjnie”, lista pokoi i wymiary obrysu.
  const szczegoly = segment.getByTestId('szczegoly-ukladu');
  await expect(szczegoly).toBeVisible();
  await szczegoly.locator('summary').click();
  await expect(szczegoly).toContainText('Obrys: 9,50 × 8,20 m');
  await expect(szczegoly).toContainText('(orientacyjnie)');
  await expect(szczegoly.locator('li').first()).toContainText('m²');
  // Miniatura doczytuje się, gdy karta jest widoczna (pierwsza od razu).
  await expect(page.getByTestId('miniatura-ukladu').first()).toBeVisible();

  await dialog(page).getByLabel('Rodzaj', { exact: true }).selectOption('blizniak');
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 4 z 24 układów');
  await dialog(page).getByLabel('Sypialnie', { exact: true }).selectOption('4');
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 2 z 24 układów');
  await dialog(page).getByLabel('Garaż', { exact: true }).selectOption('w-bryle');
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 0 z 24 układów');
  await dialog(page).getByRole('button', { name: 'Wyczyść filtry' }).click();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await dialog(page).getByLabel('Metraż (orientacyjnie)').selectOption('od-150');
  await expect(page.getByTestId('licznik-ukladow')).not.toHaveText('Pokazano 24 z 24 układów');

  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
  // Zamknięcie bez „Wstaw” — żadnej operacji w historii.
  await expect(cofnij(page)).toBeDisabled();
});

test('wybór, propozycja z pliku wzorcowego, podgląd z oceną, R i Odbij, Wstaw, migawka i jedno Cofnij', async ({
  page,
}) => {
  const przed = await otworz(page);

  await wybierz(page, NAZWA_UKLADU);
  const oczekiwane = USTAWIENIE.uklady[ID_UKLADU]?.[0];
  expect(oczekiwane).toBeDefined();
  const pierwsza = ustawienie(page).getByRole('button', { name: /^Propozycja 1:/ });
  await expect(pierwsza).toHaveAttribute('aria-pressed', 'true');
  await expect(pierwsza).toContainText('obrót 90°');
  await expect(ustawienie(page).getByRole('button', { name: /^Propozycja/ })).toHaveCount(4);

  // Ocena: mieści się, odległości od boków, brak zweryfikowanych przepisów.
  const ocena = page.getByTestId('ocena-ustawienia');
  await expect(ocena).toContainText('Mieści się w granicach działki');
  await expect(ocena).toContainText('Odległość od granicy działki');
  await expect(ocena).toContainText('Bok 1');
  await expect(ocena).toContainText('Sprawdzanie przepisów jest w przygotowaniu');
  await expect(page.getByTestId('gotowiec-odleglosc').first()).toBeVisible();

  // Wstawienie propozycji 1 bez zmian: pos i rot jak w pliku wzorcowym.
  const migawkiPrzed = (await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem');
  expect(migawkiPrzed).toHaveLength(0);
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(ustawienie(page)).toBeHidden();
  await expect(page.getByTestId('gotowiec-duch')).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
  await expect(page.locator('main').getByRole('status')).toContainText('Wstawiono układ');
  const po = await zapisz(page);
  const nowe = po.objects.filter((o) => !przed.objects.some((s) => s.id === o.id));
  const nowyDom = nowe.find((o) => o.type === 'house');
  expect(nowyDom?.pos).toEqual(oczekiwane?.pos);
  expect(nowyDom?.rot).toBe(oczekiwane?.kat);
  expect(domy(po)).toHaveLength(2);
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(1);
  // Historia wersji nazywa migawkę po polsku.
  await klikNaglowka(page, 'Historia wersji');
  await expect(page.getByRole('region', { name: 'Historia wersji' })).toContainText(
    'przed wstawieniem gotowego układu',
  );

  // Jedno „Cofnij” przywraca obiekty sprzed wstawienia.
  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
  await expect(cofnij(page)).toBeDisabled();
});

test('R i „Odbij” zmieniają przekształcenie wstawianego domu (rachunek: środek zostaje, rot += 90°)', async ({
  page,
}) => {
  await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  const odbij = ustawienie(page).getByRole('button', { name: 'Odbij', exact: true });
  await expect(odbij).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('r');
  await odbij.click();
  await expect(odbij).toHaveAttribute('aria-pressed', 'true');
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  const po = await zapisz(page);
  const dom = domy(po).find((d) => d.id !== 'dom-1');
  // Propozycja 1: pos [15500, 22000], kąt 90°, dom 13000 × 10000 → środek (10500, 28500).
  // Po R: kąt 180° wokół tego samego środka → pos = środek − R(180°)(6500, 5000) = (17000, 33500).
  // Odbicie względem osi pionowej przez środek nie zmienia prostokąta domu.
  expect(dom?.size).toEqual([13000, 10000]);
  expect(dom?.rot).toBe(18000);
  expect(dom?.pos).toEqual([17000, 33500]);
});

test('przeciąganie ducha zmienia położenie wstawianego domu (mysz / dotyk)', async ({
  page,
  isMobile,
}) => {
  await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  const korpus = page.getByTestId('gotowiec-korpus');
  const [x, y] = await srodek(korpus);
  await przeciagnij(page, isMobile, [x, y], [x + 30, y + 10], 5);
  // Po przesunięciu układ może kolidować z domem — wtedy wstawienie wymaga potwierdzenia.
  await ustawienie(page)
    .getByRole('button', { name: /^Wstaw/ })
    .click();
  const potwierdzenie = page.getByTestId('potwierdzenie');
  if (await potwierdzenie.isVisible()) {
    await potwierdzenie.getByRole('button', { name: /^Wstaw/ }).click();
  }
  await expect(dialog(page)).toBeHidden();
  const dom = domy(await zapisz(page)).find((d) => d.id !== 'dom-1');
  expect(dom?.pos).not.toEqual(USTAWIENIE.uklady[ID_UKLADU]?.[0]?.pos);
  expect(dom?.rot).toBe(9000);
});

test('uchwyt obrotu obraca wstawiany dom co 15° (mysz / dotyk)', async ({ page, isMobile }) => {
  await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  const uchwyt = page.getByTestId('gotowiec-uchwyt-obrotu');
  await expect(uchwyt).toHaveAttribute('aria-valuenow', '90');
  const [ux, uy] = await srodek(page.getByTestId('gotowiec-cel-uchwytu'));
  const [cx, cy] = await srodek(page.getByTestId('gotowiec-korpus'));
  // Uchwyt leży „nad” układem; przeciągnięcie go na prawo od środka obraca układ w prawo.
  const promien = Math.hypot(ux - cx, uy - cy);
  await przeciagnij(page, isMobile, [ux, uy], [cx + promien, cy], 6);
  const kat = Number(await uchwyt.getAttribute('aria-valuenow'));
  expect(kat).not.toBe(90);
  expect(kat % 15).toBe(0);
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  const dom = domy(await zapisz(page)).find((d) => d.id !== 'dom-1');
  expect(dom?.rot).toBe(kat * 100);
});

test('Zastąp dom: potwierdzenie z licznikami usuwanych elementów, wynik i jedno Cofnij', async ({
  page,
}) => {
  const PLIK = 'tests/wzorcowe/wnetrze-kuchnia-lazienka.planer.json';
  const wzorzec = JSON.parse(readFileSync(PLIK, 'utf8')) as Zapisany;
  const stary = wzorzec.objects.find((o) => o.type === 'house');
  const zFloors = <T>(f: (fl: NonNullable<ObiektPliku['floors']>[number]) => T[]) =>
    (stary?.floors ?? []).flatMap(f);
  const otwory = (stary?.walls ?? []).reduce((n, s) => n + s.openings.length, 0);
  const pokojeZNazwa = zFloors((fl) => fl.rooms).filter((r) => r.name !== undefined).length;
  const schody = zFloors((fl) => fl.stairs).length;
  const meble = zFloors((fl) => fl.furniture).length;
  const dzialowe = wzorzec.objects.filter((o) => o.type === 'partition').length;
  expect(meble).toBeGreaterThan(0);

  const przed = await otworz(page, PLIK);
  await wybierz(page, NAZWA_UKLADU);
  // Etykieta opisuje dom (wymiary i liczba kondygnacji), nie pokazuje surowego id.
  const [szer, gl] = (stary?.size ?? [0, 0]).map((mm) => (mm / 1000).toFixed(2).replace('.', ','));
  const k = stary?.floors?.length ?? 0;
  const opisDomu = `${szer} × ${gl} m, ${k === 1 ? '1 kondygnacja' : `${k} kondygnacje`}`;
  await ustawienie(page).getByLabel(`Zastąp dom (${opisDomu}) tym układem`).check();
  const zastap = ustawienie(page).getByRole('button', {
    name: `Zastąp dom (${opisDomu})`,
    exact: true,
  });
  await expect(zastap).toBeVisible();
  await expect(ustawienie(page)).not.toContainText('„dom-1”');
  await zastap.click();
  const potwierdzenie = page.getByTestId('potwierdzenie');
  await expect(potwierdzenie).toBeVisible();
  await expect(potwierdzenie).toContainText(`Ściany działowe: ${dzialowe}`);
  await expect(potwierdzenie).toContainText(`Okna i drzwi: ${otwory}`);
  await expect(potwierdzenie).toContainText(`Pomieszczenia z nazwą: ${pokojeZNazwa}`);
  await expect(potwierdzenie).toContainText(`Schody: ${schody}`);
  await expect(potwierdzenie).toContainText(`Meble: ${meble}`);

  // Anuluj: nic się nie zmienia, okno ustawienia zostaje.
  await potwierdzenie.getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie).toBeHidden();
  await expect(ustawienie(page)).toBeVisible();
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(0);

  await zastap.click();
  await page
    .getByTestId('potwierdzenie')
    .getByRole('button', { name: 'Zastąp dom', exact: true })
    .click();
  await expect(dialog(page)).toBeHidden();
  const po = await zapisz(page);
  expect(po.objects.some((o) => o.id === 'dom-1' && o.size?.[0] === 10000)).toBe(false);
  // Stare ściany działowe zniknęły; zostały ściany układu (liczone z jego pliku).
  const plikUkladu = JSON.parse(
    readFileSync(`dane/gotowce/uklady/${ID_UKLADU}.planer.json`, 'utf8'),
  ) as Zapisany;
  expect(po.objects).toHaveLength(plikUkladu.objects.length);
  expect(po.objects.filter((o) => o.type === 'partition')).toHaveLength(
    plikUkladu.objects.filter((o) => o.type === 'partition').length,
  );
  expect(domy(po)).toHaveLength(1);
  expect(domy(po)[0]?.size).toEqual([13000, 10000]);
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(1);

  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
});

test('para bliźniaków: miniatura z dwoma domami i wstawienie dwóch domów jedną operacją', async ({
  page,
}) => {
  const przed = await otworz(page);
  await dialog(page).getByLabel('Rodzaj', { exact: true }).selectOption('blizniak');
  const miniatura = karta(page, NAZWA_PARY)
    .locator('xpath=ancestor::li')
    .getByTestId('miniatura-ukladu');
  // Miniatura doczytuje się dopiero, gdy karta jest widoczna (telefon: poniżej widocznego obszaru).
  await karta(page, NAZWA_PARY).scrollIntoViewIfNeeded();
  await expect(miniatura).toBeVisible();
  await expect(miniatura.locator('polygon.stroke-tekst-slaby').first()).toBeVisible();
  // Dwa obrysy budynków (pierwsze dwa wielokąty o grubszym obrysie) — oba domy w miniaturze.
  await expect(miniatura.locator('polygon.fill-powierzchnia')).toHaveCount(2);

  await wybierz(page, NAZWA_PARY);
  await expect(page.getByTestId('gotowiec-budynek')).toHaveCount(2);
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  const po = await zapisz(page);
  expect(domy(po)).toHaveLength(przed.objects.filter((o) => o.type === 'house').length + 2);
  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
});

test('kolizja jest opisana tekstem, a wstawienie mimo kolizji wymaga potwierdzenia (mysz / dotyk)', async ({
  page,
  isMobile,
}) => {
  const przed = await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  await expect(page.getByTestId('gotowiec-etykieta-oceny')).toHaveCount(0);
  await expect(ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true })).toBeVisible();
  const [x0, y0] = await srodek(page.getByTestId('gotowiec-korpus'));
  const [x1, y1] = await srodek(page.getByTestId('obiekt').first());
  await przeciagnij(page, isMobile, [x0, y0], [x1, y1]);
  await expect(page.getByTestId('ocena-ustawienia')).toContainText(
    'Kolizja z istniejącym obiektem',
  );
  await expect(page.getByTestId('gotowiec-etykieta-oceny')).toContainText('Kolizja');

  // Wstawienie zostaje możliwe, ale pod nazwą mówiącą o kolizji i z potwierdzeniem.
  await expect(ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true })).toHaveCount(0);
  const mimo = ustawienie(page).getByRole('button', { name: /^Wstaw mimo kolizji/ });
  await mimo.click();
  const potwierdzenie = page.getByTestId('potwierdzenie');
  await expect(potwierdzenie).toContainText('Wstawić układ mimo kolizji?');
  await expect(potwierdzenie).toContainText('Koliduje z istniejącym obiektem');
  await potwierdzenie.getByRole('button', { name: 'Anuluj' }).click();
  await expect(potwierdzenie).toBeHidden();
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(0);

  await mimo.click();
  await page
    .getByTestId('potwierdzenie')
    .getByRole('button', { name: /^Wstaw mimo kolizji/ })
    .click();
  await expect(dialog(page)).toBeHidden();
  expect(domy(await zapisz(page))).toHaveLength(domy(przed).length + 1);
  await cofnij(page).click();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
});

test('układ poza działką: „Wstaw poza działką” z potwierdzeniem (mysz / dotyk)', async ({
  page,
  isMobile,
}) => {
  const przed = await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  const [x0, y0] = await srodek(page.getByTestId('gotowiec-korpus'));
  const dzialka = await page.getByTestId('dzialka').boundingBox();
  // Środek układu na lewy brzeg działki: połowa domu leży poza granicą.
  const x1 = Math.max(2, dzialka?.x ?? 0) + 2;
  await przeciagnij(page, isMobile, [x0, y0], [x1, y0], 10);
  await expect(page.getByTestId('ocena-ustawienia')).toContainText('Poza granicą działki');
  const przycisk = ustawienie(page).getByRole('button', {
    name: /^Wstaw (mimo kolizji i )?poza działką$/,
  });
  await expect(przycisk).toBeVisible();
  await przycisk.click();
  const potwierdzenie = page.getByTestId('potwierdzenie');
  await expect(potwierdzenie).toContainText('Poza granicą działki');
  await potwierdzenie.getByRole('button', { name: 'Anuluj' }).click();
  expect((await powodyMigawek(page)).filter((p) => p === 'przed-gotowcem')).toHaveLength(0);
  await przycisk.click();
  await page
    .getByTestId('potwierdzenie')
    .getByRole('button', { name: /poza działką$/ })
    .click();
  await expect(dialog(page)).toBeHidden();
  expect(domy(await zapisz(page))).toHaveLength(domy(przed).length + 1);
});

test('„Wróć do listy” oddaje fokus karcie, zamknięcie bez „Wstaw” nic nie zmienia', async ({
  page,
}) => {
  await otworz(page);
  await wybierz(page, NAZWA_UKLADU);
  await ustawienie(page).getByRole('button', { name: 'Wróć do listy' }).click();
  await expect(dialog(page)).toBeVisible();
  await expect(karta(page, NAZWA_UKLADU)).toBeFocused();
  await karta(page, NAZWA_UKLADU).click();
  await expect(ustawienie(page)).toBeVisible();
  await ustawienie(page).getByRole('button', { name: 'Zamknij', exact: true }).click();
  await expect(ustawienie(page)).toBeHidden();
  await expect(page.getByTestId('gotowiec-duch')).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
  await expect(cofnij(page)).toBeDisabled();
});

test('brak kopii (błąd zapisu migawek) i „Anuluj”: projekt bez zmian; zgoda wstawia', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (wartosc: unknown, klucz?: IDBValidKey) {
      if (String(klucz).startsWith('migawk'))
        throw new DOMException('Brak miejsca', 'QuotaExceededError');
      return put.call(this, wartosc, klucz);
    };
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const zgoda = page.getByRole('alertdialog', { name: 'Nie udało się zachować kopii projektu' });
  await page.getByTestId('wybor-pliku').setInputFiles(DEMO); // otwarcie pliku też pyta o brak kopii
  await zgoda.getByRole('button', { name: 'Kontynuuj bez kopii' }).click();
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
  const przed = await zapisz(page);
  await wejscie(page).click();
  await wybierz(page, NAZWA_UKLADU);

  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(zgoda).toContainText('Nie udało się zachować kopii');
  await zgoda.getByRole('button', { name: 'Anuluj' }).click();
  await expect(ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true })).toBeEnabled();
  await expect(ustawienie(page)).toBeVisible();
  expect((await zapisz(page)).objects).toEqual(przed.objects);
  await expect(cofnij(page)).toBeDisabled();

  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await zgoda.getByRole('button', { name: 'Kontynuuj bez kopii' }).click();
  await expect(dialog(page)).toBeHidden();
  expect(domy(await zapisz(page))).toHaveLength(2);
});

test('zbyt mała działka: powód zamiast propozycji, układ nadal można ustawić ręcznie', async ({
  page,
}) => {
  await otworz(page, 'tests/wzorcowe/dom-3-kondygnacje.planer.json');
  await dialog(page).getByLabel('Rodzaj', { exact: true }).selectOption('blizniak');
  await wybierz(page, NAZWA_PARY);
  const brak = page.getByTestId('brak-propozycji');
  await expect(
    brak.or(ustawienie(page).getByRole('button', { name: /^Propozycja 1:/ })),
  ).toBeVisible();
  await expect(ustawienie(page).getByRole('button', { name: 'Odbij', exact: true })).toBeVisible();
});

test('GOTOWCE_WLACZONE = false: brak wejścia do gotowych układów', async ({ page }) => {
  await page.addInitScript(() => {
    (window as unknown as { __PLANER_GOTOWCE_WLACZONE__: boolean }).__PLANER_GOTOWCE_WLACZONE__ =
      false;
  });
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await expect(wejscie(page)).toHaveCount(0);
});

test('klawiatura i dostępność: okno modalne z pułapką Tab, role i etykiety', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wejscie(page).focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toHaveAttribute('aria-modal', 'true');
  await expect(dialog(page)).toBeFocused();
  // Tab krąży w oknie: po wielu naciśnięciach fokus nigdy nie wychodzi poza okno.
  for (let i = 0; i < 12; i++) {
    await page.keyboard.press('Tab');
    expect(
      await page.evaluate(() => !!document.activeElement?.closest('[data-testid="gotowe-uklady"]')),
    ).toBe(true);
  }
  await page.keyboard.press('Shift+Tab');
  expect(
    await page.evaluate(() => !!document.activeElement?.closest('[data-testid="gotowe-uklady"]')),
  ).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  await expect(wejscie(page)).toBeFocused();
});

test('telefon: cele dotyku okna i ustawienia ≥ 44 px, bez przewijania poziomego', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await otworz(page);
  const sprawdz = async (korzen: Locator) => {
    for (const p of await korzen.locator('button, select, label:has(input)').all()) {
      if (!(await p.isVisible())) continue;
      await p.scrollIntoViewIfNeeded();
      const b = await p.boundingBox();
      expect(b?.height ?? 0, await p.innerText().catch(() => '')).toBeGreaterThanOrEqual(44);
    }
  };
  await sprawdz(dialog(page));
  await wybierz(page, NAZWA_UKLADU);
  await sprawdz(ustawienie(page));
  const szerokosc = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(szerokosc[0]).toBeLessThanOrEqual(szerokosc[1] ?? 0);
});

test('od otwarcia do wstawionego domu w 3 interakcjach (otwórz, wybierz, wstaw)', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const przed = await zapisz(page);
  let interakcje = 0;
  await wejscie(page).click();
  interakcje++;
  await karta(page, NAZWA_UKLADU).click();
  interakcje++;
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  interakcje++;
  await expect(dialog(page)).toBeHidden();
  const po = await zapisz(page);
  expect(po.objects.length).toBeGreaterThan(przed.objects.length);
  expect(interakcje).toBeLessThanOrEqual(3);
});

test('telefon: przycisk wejścia „Gotowe układy” ma ≥ 44 px wysokości', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'cele dotyku sprawdzamy na telefonie');
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wejscie(page).scrollIntoViewIfNeeded();
  expect((await wejscie(page).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
});

test('bez sieci: po pierwszym otwarciu okna (z siecią) okno i wstawienie działają po przeładowaniu', async ({
  page,
  context,
}) => {
  await page.addInitScript(() => localStorage.setItem('planer-sw', '1'));
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  // Pierwsze otwarcie z siecią: katalog i miniatury doczytują się (kawałki trafiają do pamięci SW).
  await wejscie(page).click();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await expect(page.getByTestId('miniatura-ukladu').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await wejscie(page).click();
  await expect(page.getByTestId('licznik-ukladow')).toHaveText('Pokazano 24 z 24 układów');
  await expect(dialog(page)).not.toContainText('Nie udało się wczytać');
  await wybierz(page, NAZWA_UKLADU);
  await ustawienie(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.locator('main').getByRole('status')).toContainText('Wstawiono układ');
  expect(domy(await zapisz(page)).length).toBeGreaterThanOrEqual(2);
  await context.setOffline(false);
});
