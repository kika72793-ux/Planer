import { execSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import {
  DZIALKA,
  KREATOR,
  kreatorPierwszeOpcje,
  naglowek,
  panel,
  podlacz,
  postep,
  powodyMigawek,
  przycisk,
  tresc,
  wymiary,
  zapiszTekst,
} from './asystentPomocnicze';
import { klikNaglowka, otworzMenu, przyciskNaglowka } from './naglowek';
import { tekstStronPdf } from './tekstPdf';

/*
 * E23-11 — test akceptacyjny etapu 23 („Dopracowanie i pierwsze wrażenie”), dwa przejścia:
 *  (A) nowicjusz na telefonie (Pixel 7, pionowo): „Zacznij tutaj” → asystent do „Ostatnie pytanie” →
 *      „Wstaw” (rzut na dom, „Cofnij wstawienie”) → „Obejrzyj w 3D” (kadr od drogi, podgląd ładowania) →
 *      „Co dalej” → kosztorys bez cen (pusty stan, bez „0,00 zł”) → zgodność („w przygotowaniu”) → „Menu”
 *      z podpisami → przypomnienie o zapisie po 8 dniach → kopia projektu z ekranu błędu;
 *  (B) profesjonalista na komputerze: spis sekcji → wyrażenia w polach → strzałki (jedna operacja) → menu
 *      pod prawym przyciskiem → sterowanie 3D z klawiatury → okna nagłówka (jedno naraz, Esc) → „Wyczyść
 *      historię zmian” po migawce, przywrócenie, plik bez historii → PDF z tabliczką na każdym arkuszu
 *      i tabelą stolarki;
 *  oraz axe bez `serious/critical` w obu przejściach (motyw jasny i ciemny) i budżet JS startowego.
 * Szczegółowe kryteria zadań są w osobnych specach (`pierwsze-wrazenie`, `asystent-koniec`, `trwalosc-i-
 * granica-bledu`, `wyrazenia-menu-strzalki`, `mobilne-klawiatura-3d`, `mobilne-okna-naglowka`,
 * `historia-czyszczenie`, `eksport-pdf`, `dostepnosc-axe`); tu — sklejone w dwa przejścia użytkownika.
 */

const DZIEN = 86_400_000;
const WZORZEC_STOLARKI = JSON.parse(
  readFileSync(
    new URL('../wzorcowe/dom-pietrowy-pokoje-schody.stolarka-oczekiwane.json', import.meta.url),
    'utf8',
  ),
) as { pozycje: { oznaczenie: string; szerokosc: number; wysokosc: number }[] };

const projekt = () => test.info().project.name;

/** Metry w zapisie interfejsu: 1200 → „1,20”. */
const metry = (mm: number) =>
  `${Math.trunc(mm / 1000)},${String((mm % 1000) / 10).padStart(2, '0')}`;

/* ---------- axe ---------- */

async function axe(page: Page, ekran: string) {
  const wynik = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  const ciezkie = wynik.violations
    .filter((n) => n.impact === 'serious' || n.impact === 'critical')
    .map((n) => ({
      regula: n.id,
      wplyw: n.impact,
      elementy: n.nodes
        .slice(0, 4)
        .map((e) => `${e.target.join(' ')} :: ${e.failureSummary ?? ''}`),
    }));
  expect(ciezkie, `${ekran}: naruszenia axe`).toEqual([]);
}

/** Bieżący projekt z autozapisu w IndexedDB (nie dotyka stanu „Zapisz plik” i przypomnienia). */
const autozapis = (page: Page): Promise<{ history: unknown[]; objects: unknown[] }> =>
  page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const otwarcie = indexedDB.open('planer-dzialki');
        otwarcie.onerror = () => reject(otwarcie.error);
        otwarcie.onsuccess = () => {
          const odczyt = otwarcie.result
            .transaction('autozapis', 'readonly')
            .objectStore('autozapis')
            .get('biezacy');
          odczyt.onerror = () => reject(odczyt.error);
          odczyt.onsuccess = () => resolve(JSON.parse((odczyt.result as { tekst: string }).tekst));
        };
      }),
  );

/* ---------- 3D ---------- */

type Trojka = [number, number, number];
interface Kamera {
  pozycja: Trojka;
  cel: Trojka;
}
const kamera = (page: Page) =>
  page.evaluate(() => (window as never as { __scena: { kamera: Kamera } }).__scena.kamera);
const polozenie = async (page: Page) => {
  const k = await kamera(page);
  const [dx, dy, dz] = [0, 1, 2].map((i) => (k.pozycja[i] ?? 0) - (k.cel[i] ?? 0)) as Trojka;
  return { azymut: (Math.atan2(dx, dz) * 180) / Math.PI, odleglosc: Math.hypot(dx, dy, dz) };
};
const roznicaKata = (a: number, b: number) => ((((a - b) % 360) + 540) % 360) - 180;

async function czekajNaScene(page: Page) {
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  await expect(page.getByTestId('scena-3d-przygotowanie')).toBeHidden({ timeout: 60_000 });
}

/* ================================================================================================
 * (A) NOWICJUSZ NA TELEFONIE
 * ============================================================================================== */

test.describe('(A) nowicjusz na telefonie', () => {
  test.skip(() => projekt() !== 'telefon', 'przejście (A) tylko w projekcie telefon (Pixel 7)');

  test('Zacznij tutaj → asystent → Wstaw → Cofnij wstawienie → 3D → Co dalej → kosztorys → przepisy → Menu → przypomnienie → kopia z ekranu błędu', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const obce = await podlacz(page, 200, DZIALKA);
    // Zegar: ostatni zapis pliku 8 dni temu, bez zmian od tej pory; hak podglądu ładowania 3D
    // (element przygotowania bywa widoczny tylko chwilę — obserwator zapamiętuje, czy się pojawił).
    await page.addInitScript((osiemDni) => {
      if (!localStorage.getItem('planer-dzialki:zapis-pliku'))
        localStorage.setItem(
          'planer-dzialki:zapis-pliku',
          JSON.stringify({ zapis: Date.now() - osiemDni, zmiany: false }),
        );
      const w = window as unknown as { __przygotowanie?: string };
      new MutationObserver(() => {
        const el = document.querySelector('[data-testid="scena-3d-przygotowanie"]');
        if (el && el.textContent) w.__przygotowanie = el.textContent;
      }).observe(document, { childList: true, subtree: true, characterData: true });
    }, 8 * DZIEN);

    // --- pierwszy start: karta „Zacznij tutaj” w pierwszym ekranie panelu ---
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.waitForLoadState('networkidle');
    const karta = page.locator('.karta-start');
    await expect(page.getByRole('heading', { name: 'Zacznij tutaj' })).toBeVisible();
    const wysokoscOkna = page.viewportSize()?.height ?? 0;
    const ostatni = await karta.getByRole('button', { name: 'Otwórz plik projektu' }).boundingBox();
    expect((ostatni?.y ?? 9999) + (ostatni?.height ?? 0)).toBeLessThanOrEqual(wysokoscOkna);
    await axe(page, 'telefon: pierwszy start (karta „Zacznij tutaj”)');

    // --- „Poprowadź mnie (10 pytań)” → 10 pytań, na końcu „Ostatnie pytanie” ---
    await karta.getByRole('button', { name: 'Poprowadź mnie (10 pytań)', exact: true }).click();
    await expect(panel(page)).toBeVisible();
    await expect(naglowek(page)).toBeFocused();
    let ekranow = 0;
    let ostatniPostep = '';
    const zapamietaj = async () => {
      ekranow += 1;
      await expect(postep(page)).toContainText(
        ekranow === 10 ? 'Ostatnie pytanie' : `Pytanie ${String(ekranow)} —`,
      );
      ostatniPostep = (await postep(page).innerText()).trim();
    };
    await expect(naglowek(page)).toHaveText(tresc('dzialka'));
    await zapamietaj();
    await wymiary(page, '20', '30');
    await expect(naglowek(page)).toHaveText(tresc('droga'));
    await zapamietaj();
    await panel(page)
      .getByLabel(/^Bok 1–2/)
      .check();
    await przycisk(page, 'Ustaw drogę i dalej').click();
    await expect(naglowek(page)).toHaveText(tresc('plan'));
    await zapamietaj();
    await panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true }).check();
    await przycisk(page, 'Dalej').click();
    await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
    await kreatorPierwszeOpcje(page, zapamietaj);
    expect(KREATOR.pytania.length).toBeGreaterThan(0);
    await zapamietaj();
    const kartaUkladu = panel(page)
      .getByRole('button', { name: /^Ustaw na działce — / })
      .first();
    await expect(kartaUkladu).toBeVisible();
    await kartaUkladu.click();
    await zapamietaj();
    expect(ekranow).toBe(10);
    expect(ostatniPostep).toContain('Ostatnie pytanie');
    expect(ostatniPostep).not.toContain('najwyżej 0');

    // Ocena ustawienia na zestawie bez reguł: neutralny komunikat (to samo co w panelu zgodności).
    await expect(page.getByTestId('ocena-ustawienia')).toContainText(
      'Sprawdzanie przepisów jest w przygotowaniu',
    );
    await expect(page.getByTestId('ocena-ustawienia').getByRole('alert')).toHaveCount(0);

    // --- „Wstaw”: dom dopasowany do rzutu, komunikat z „Cofnij wstawienie” (bez „OK”) ---
    // Przed „Wstaw” asystent zapisał działkę, drogę i plan (3 operacje).
    await expect.poll(async () => (await autozapis(page)).history.length).toBe(3);
    const przedWstawieniem = await autozapis(page);
    await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
    await expect(page.getByTestId('asystent-koniec')).toBeVisible();
    await expect.poll(async () => (await autozapis(page)).history.length).toBe(4);
    const po = await autozapis(page);
    expect(po.objects.length).toBeGreaterThan(0);
    expect(przedWstawieniem.objects).toHaveLength(0);
    const komunikat = page.getByTestId('komunikat-tresc');
    await expect(komunikat).toContainText('Wstawiono układ');
    const pasek = page.locator('main').getByRole('status').filter({ has: komunikat });
    await expect(pasek.getByRole('button', { name: 'OK' })).toHaveCount(0);
    await expect
      .poll(async () => {
        const rzut = await page.getByTestId('rzut').boundingBox();
        const dom = await page.getByTestId('rzut').getByTestId('obiekt').first().boundingBox();
        return rzut && dom ? Math.max(dom.width / rzut.width, dom.height / rzut.height) : 0;
      })
      .toBeGreaterThanOrEqual(0.4);

    // --- „Cofnij wstawienie” cofa całe wstawienie (jedna operacja); Ponów oddaje to samo ---
    await pasek.getByRole('button', { name: 'Cofnij wstawienie' }).click();
    await expect.poll(() => autozapis(page)).toEqual(przedWstawieniem);
    await expect(komunikat).toBeHidden();
    await otworzMenu(page);
    await page.locator('header').getByRole('button', { name: 'Ponów', exact: true }).click();
    await expect.poll(() => autozapis(page)).toEqual(po);
    expect((await powodyMigawek(page)).filter((p) => p === 'przed-asystentem')).toHaveLength(1);

    // --- „Co dalej” na końcu asystenta, potem „Obejrzyj w 3D” (kadr z poziomu oczu od drogi) ---
    const coDalej = panel(page).getByTestId('co-dalej');
    await expect(coDalej).toBeVisible();
    const wskazowek = await coDalej.locator('[data-wskazowka]').count();
    expect(wskazowek).toBeGreaterThanOrEqual(1);
    expect(wskazowek).toBeLessThanOrEqual(3);
    await axe(page, 'telefon: koniec asystenta');
    await przycisk(page, 'Obejrzyj w 3D').click();
    await expect(page.getByTestId('scena-3d')).toBeVisible();
    // Podgląd w czasie ładowania: napis przygotowania pojawił się (nie pusta biel).
    await page.waitForFunction(
      () => (window as unknown as { __przygotowanie?: string }).__przygotowanie !== undefined,
    );
    expect(
      await page.evaluate(() => (window as unknown as { __przygotowanie: string }).__przygotowanie),
    ).toContain('Przygotowuję widok 3D');
    await czekajNaScene(page);
    // E23-16: kamera leci do kadru z góry — czekamy, aż stanie na wysokości oczu.
    await expect
      .poll(async () => {
        const y = (await kamera(page)).pozycja[1];
        return y >= 1.4 && y <= 1.8;
      })
      .toBe(true);
    const k = await kamera(page);
    expect(k.pozycja[2]).toBeGreaterThan(k.cel[2]);
    await axe(page, 'telefon: widok 3D po „Obejrzyj w 3D”');

    // --- powrót do 2D ---
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await expect(page.getByTestId('dzialka')).toBeVisible();

    // --- pasek z „Menu” i podpisami pozycji ---
    const naglowekStrony = page.locator('header');
    const widoczne = await naglowekStrony.evaluate((h) =>
      [...h.querySelectorAll('button')]
        .filter((b) => b.getClientRects().length > 0)
        .map((b) => (b.textContent ?? '').trim()),
    );
    expect(widoczne).toEqual(['2D', '3D', 'Cofnij', 'Menu']);
    await otworzMenu(page);
    const arkusz = page.locator('.menu-naglowka');
    await expect(arkusz).toBeVisible();
    for (const nazwa of [
      'Ponów',
      'Otwórz plik',
      'Zapisz plik',
      'Eksport PDF',
      'Historia wersji',
      'Poradniki',
      'Pomoc i dane',
      'Motyw: systemowy',
    ]) {
      const p = arkusz.getByRole('button', { name: nazwa, exact: true });
      await expect(p).toBeVisible();
      await expect(p).toContainText(
        nazwa.startsWith('Motyw') ? 'Motyw' : (nazwa.split(' ')[0] ?? ''),
      );
    }
    await axe(page, 'telefon: arkusz „Menu”');
    await page.keyboard.press('Escape');
    await expect(arkusz).toBeHidden();

    // --- przypomnienie o zapisie (zegar: 8 dni od ostatniego zapisu, są zmiany) ---
    const przypomnienie = page.getByTestId('przypomnienie-zapisu');
    await expect(przypomnienie).toBeVisible();
    await expect(przypomnienie).toContainText('od 8 dni');
    for (const nazwa of ['Zapisz plik', 'Przypomnij później']) {
      const b = await przypomnienie.getByRole('button', { name: nazwa }).boundingBox();
      expect(b?.height ?? 0, nazwa).toBeGreaterThanOrEqual(44);
    }
    const zapis = page.waitForEvent('download');
    await przypomnienie.getByRole('button', { name: 'Zapisz plik' }).click();
    const wzorzec = readFileSync((await (await zapis).path()) ?? '', 'utf8');
    const zamknij = page.getByTestId('po-zapisie').getByRole('button', { name: 'Zamknij' });
    if (await zamknij.isVisible().catch(() => false)) await zamknij.click();
    await expect(przypomnienie).toHaveCount(0);

    // --- błąd aplikacji: ekran z kopią projektu równą temu, co w magazynie ---
    await page.evaluate(() => window.dispatchEvent(new Event('planer:blad-renderu')));
    const ekran = page.getByTestId('granica-bledu');
    await expect(ekran).toBeVisible();
    await expect(ekran).toContainText('Twój projekt jest zapisany w tej przeglądarce');
    await axe(page, 'telefon: ekran błędu aplikacji');
    const pobranie = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Pobierz kopię projektu' }).click();
    const plik = await pobranie;
    expect(plik.suggestedFilename()).toMatch(/^dzialka-projekt-\d{4}-\d{2}-\d{2}\.planer\.json$/);
    const kopia = readFileSync((await plik.path()) ?? '', 'utf8');
    expect(JSON.parse(kopia)).toEqual(JSON.parse(wzorzec));
    expect((JSON.parse(kopia) as { objects: unknown[] }).objects.length).toBeGreaterThan(0);
    await page.getByRole('button', { name: 'Odśwież' }).click();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await expect.poll(() => autozapis(page)).toEqual(JSON.parse(wzorzec));

    // --- ciemny motyw: axe na głównym ekranie ---
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await axe(page, 'telefon: ekran główny, motyw ciemny');

    // --- kosztorys bez cen: pusty stan z radą, nie „0,00 zł” (na końcu: karta wariantów ma znane naruszenie axe) ---
    const kosztorys = page.getByTestId('kosztorys');
    await kosztorys.scrollIntoViewIfNeeded();
    await kosztorys.getByRole('button', { name: 'Utwórz kosztorys' }).click();
    const pusty = kosztorys.getByTestId('kosztorys-bez-cen');
    await expect(pusty).toBeVisible();
    await expect(pusty).toContainText('Nie mamy jeszcze cen');
    await expect(pusty).toContainText('Wpisz ceny z oferty wykonawcy');
    await expect(kosztorys).not.toContainText('0,00 zł');
    await expect(kosztorys.getByTestId('suma-brutto')).toHaveCount(0);

    // --- zgodność: komunikat neutralny, bez alarmu i czerwieni ---
    const zgodnosc = page.getByTestId('panel-zgodnosci');
    await zgodnosc.scrollIntoViewIfNeeded();
    const wPrzygotowaniu = zgodnosc.getByTestId('zgodnosc-w-przygotowaniu');
    await expect(wPrzygotowaniu).toContainText('Sprawdzanie przepisów jest w przygotowaniu');
    await expect(zgodnosc.getByRole('alert')).toHaveCount(0);
    await expect(zgodnosc.locator('.text-blad')).toHaveCount(0);

    // Żadnego żądania poza własną domeną (i poza /api/uldk).
    expect(obce).toEqual([]);
  });
});

/* ================================================================================================
 * (B) PROFESJONALISTA NA KOMPUTERZE
 * ============================================================================================== */

test.describe('(B) profesjonalista na komputerze', () => {
  test.skip(() => projekt() !== 'desktop', 'przejście (B) tylko w projekcie desktop');

  const panelObiektu = (page: Page) => page.getByTestId('panel-obiektu');
  const pole = (page: Page, nazwa: string) => panelObiektu(page).getByLabel(nazwa, { exact: true });
  const liczbaZmian = (page: Page) => page.getByText(/zmian w historii: \d+/);
  const historia = (page: Page) => page.getByRole('region', { name: 'Historia wersji' });

  async function wpisz(page: Page, nazwa: string, tekst: string) {
    await pole(page, nazwa).click();
    await pole(page, nazwa).fill(tekst);
    await pole(page, nazwa).press('Enter');
  }

  test('spis sekcji → wyrażenia → strzałki → menu → 3D z klawiatury → okna → czyszczenie historii → PDF', async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const bledy: string[] = [];
    page.on('pageerror', (e) => bledy.push(e.message));
    await page.goto('/');
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await page.waitForLoadState('networkidle');

    // --- spis sekcji: „Przepisy” przewija i przenosi fokus na nagłówek sekcji ---
    const spis = page.getByRole('navigation', { name: 'Spis sekcji panelu' });
    await expect(spis).toBeVisible();
    await spis.getByRole('button', { name: 'Przepisy', exact: true }).click();
    const naglowekZgodnosci = page.getByRole('heading', { name: 'Zgodność z przepisami' });
    await expect(naglowekZgodnosci).toBeFocused();
    await expect(naglowekZgodnosci).toBeInViewport();
    await spis.getByRole('button', { name: 'Dom', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Dodaj obiekt' })).toBeFocused();
    await axe(page, 'komputer: pierwszy ekran');

    // --- wyrażenia w polach: „9,00+0,25” → 9,25 m, „22+3” → 25,00 m, każde jedną operacją ---
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await expect(pole(page, 'Położenie x')).toHaveValue('5,40 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 0$/);
    await wpisz(page, 'Położenie x', '9,00+0,25');
    await expect(pole(page, 'Położenie x')).toHaveValue('9,25 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
    const szerokoscPrzed = await pole(page, 'Szerokość').inputValue();
    await wpisz(page, 'Szerokość', '22+3');
    await expect(pole(page, 'Szerokość')).toHaveValue('25,00 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 2$/);
    await page.getByRole('button', { name: 'Cofnij', exact: true }).click();
    await expect(pole(page, 'Szerokość')).toHaveValue(szerokoscPrzed);
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);
    await wpisz(page, 'Położenie x', '1/0');
    await expect(page.getByRole('alert')).toContainText('Dzielenie przez zero');
    await pole(page, 'Położenie x').press('Escape');
    await expect(pole(page, 'Położenie x')).toHaveValue('9,25 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 1$/);

    // --- strzałki: trzy naciśnięcia = jedna operacja `moveObject`, +30 mm ---
    const obrys = page.locator(
      '[data-testid="obiekt"][data-id="dom-1"] [data-testid="obrys-obiektu"]',
    );
    const srodek = async () => {
      const b = await obrys.boundingBox();
      if (!b) throw new Error('brak domu w rzucie');
      return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    };
    const s = await srodek();
    await page.mouse.click(s.x, s.y);
    await expect(page.getByTestId('komunikat-strzalek')).toBeAttached();
    await page.getByTestId('rzut').focus();
    for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('komunikat-strzalek')).toContainText(
      'Przesunięto o 30 mm w prawo',
    );
    await expect(pole(page, 'Położenie x')).toHaveValue('9,28 m');
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 2$/);

    // --- menu pod prawym przyciskiem: pozycje jak po przytrzymaniu, Esc zamyka, bez zmian w projekcie ---
    const s2 = await srodek();
    await page.mouse.click(s2.x, s2.y, { button: 'right' });
    const menu = page.getByRole('menu', { name: 'Menu obiektu' });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText(['Powiel', 'Usuń', 'Obróć']);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(liczbaZmian(page)).toHaveText(/zmian w historii: 2$/);

    // --- „Zapisz plik” z historią i z opcją „bez historii” (przed czyszczeniem) ---
    const zHistoria = JSON.parse(await zapiszTekst(page)) as { history: unknown[] };
    expect(zHistoria.history.length).toBe(2);
    await klikNaglowka(page, 'Historia wersji');
    await expect(historia(page)).toContainText('nie przyciskiem Cofnij');
    await historia(page).getByLabel('Zapisuj plik bez historii zmian').check();
    const bez = JSON.parse(await zapiszTekst(page)) as { history: unknown[] };
    expect(bez).toEqual({ ...zHistoria, history: [] });
    await historia(page).getByLabel('Zapisuj plik bez historii zmian').uncheck();
    await expect(historia(page).getByTestId('historia-rozmiar')).toContainText('2 wpisy');
    await axe(page, 'komputer: Historia wersji');

    // --- „Wyczyść historię zmian”: po migawce, stan bez zmian, Cofnij nieaktywne ---
    await historia(page).getByRole('button', { name: 'Wyczyść historię zmian' }).click();
    await page
      .getByTestId('potwierdzenie')
      .getByRole('button', { name: 'Wyczyść historię', exact: true })
      .click();
    await expect(historia(page).getByTestId('historia-rozmiar')).toContainText('0 wpisów');
    expect(await powodyMigawek(page)).toContain('przed-wyczyszczeniem-historii');
    await expect(page.getByRole('button', { name: 'Cofnij', exact: true })).toBeDisabled();
    const poCzyszczeniu = JSON.parse(await zapiszTekst(page)) as { history: unknown[] };
    expect(poCzyszczeniu).toEqual({ ...zHistoria, history: [] });
    // Przywrócenie z migawki oddaje wpisy historii.
    const migawka = historia(page)
      .getByRole('listitem')
      .filter({ hasText: 'Przed wyczyszczeniem historii zmian' });
    await expect(migawka).toHaveCount(1);
    await migawka.getByRole('button', { name: 'Przywróć' }).click();
    expect(JSON.parse(await zapiszTekst(page))).toEqual(zHistoria);

    // --- sterowanie 3D z klawiatury: strzałka obraca o 15°, „+” przybliża (×0,8) ---
    await page.getByRole('button', { name: '3D', exact: true }).click();
    await czekajNaScene(page);
    await axe(page, 'komputer: widok 3D');
    await page.getByTestId('scena-3d').focus();
    const start3d = await polozenie(page);
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => roznicaKata((await polozenie(page)).azymut, start3d.azymut))
      .toBeCloseTo(15, 0);
    await page.keyboard.press('+');
    await expect
      .poll(async () => (await polozenie(page)).odleglosc)
      .toBeCloseTo(start3d.odleglosc * 0.8, 2);
    await expect(page.getByTestId('orbita-status')).toBeAttached();
    await page.getByRole('button', { name: '2D', exact: true }).click();
    await expect(page.getByTestId('dzialka')).toBeVisible();

    // --- okna nagłówka: jedno naraz, Esc zamyka, fokus wraca do przycisku ---
    const okna = [
      { przycisk: 'Skróty', region: 'Skróty klawiaturowe' },
      { przycisk: 'Eksport PDF', region: 'Eksport PDF' },
      { przycisk: 'Historia wersji', region: 'Historia wersji' },
    ] as const;
    // Historia wersji jest otwarta od poprzedniego kroku — zamykamy, żeby zacząć od czystego stanu.
    if (
      await historia(page)
        .isVisible()
        .catch(() => false)
    )
      await page.keyboard.press('Escape');
    for (const o of okna) {
      await (await przyciskNaglowka(page, o.przycisk)).click();
      await expect(page.getByRole('region', { name: o.region })).toBeVisible();
      for (const inne of okna) {
        if (inne !== o)
          await expect(page.getByRole('region', { name: inne.region })).toHaveCount(0);
      }
    }
    await page.keyboard.press('Escape');
    for (const o of okna) await expect(page.getByRole('region', { name: o.region })).toHaveCount(0);
    await expect(
      page.locator('header').getByRole('button', { name: 'Historia wersji' }),
    ).toBeFocused();

    // --- PDF: tabliczka „Arkusz n z m” na każdym arkuszu, wymiary i tabela stolarki ---
    await page.getByTestId('wybor-pliku').setInputFiles({
      name: 'pietrowy.planer.json',
      mimeType: 'application/json',
      buffer: readFileSync(
        new URL('../wzorcowe/dom-pietrowy-pokoje-schody.planer.json', import.meta.url),
      ),
    });
    await expect(page.locator('main').getByRole('status').first()).toContainText('Otwarto plik');
    await klikNaglowka(page, 'Eksport PDF');
    const eksport = page.getByTestId('panel-eksportu-pdf');
    await expect(eksport).toBeVisible();
    await eksport.getByLabel('Dołącz raport zgodności').uncheck();
    const pdf = page.waitForEvent('download');
    await eksport.getByRole('button', { name: 'Pobierz PDF' }).click();
    const strony = await tekstStronPdf(readFileSync((await (await pdf).path()) ?? ''));
    expect(strony).toHaveLength(3);
    strony.forEach((t, i) => {
      expect(t, `strona ${String(i + 1)}`).toContain(`Arkusz ${String(i + 1)} z 3`);
      expect(t, `strona ${String(i + 1)}`).toContain('Działka: bez numeru ewidencyjnego');
      expect(t, `strona ${String(i + 1)}`).not.toContain('Działka: —');
    });
    for (const x of ['10,00 m', '8,00 m', '4,50 m', 'Szer. × wys.']) {
      expect(strony[1], x).toContain(x);
    }
    const rzuty = (strony[1] ?? '') + (strony[2] ?? '');
    for (const p of WZORZEC_STOLARKI.pozycje) {
      expect(rzuty, p.oznaczenie).toContain(p.oznaczenie);
      expect(rzuty, `${p.oznaczenie} ${metry(p.szerokosc)} × ${metry(p.wysokosc)} m`).toContain(
        `${metry(p.szerokosc)} × ${metry(p.wysokosc)} m`,
      );
    }
    await page.keyboard.press('Escape');

    // --- ciemny motyw: axe na głównym ekranie i w oknie PDF ---
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
    await page.reload();
    await expect(page.getByTestId('dzialka')).toBeVisible();
    await axe(page, 'komputer: ekran główny, motyw ciemny');
    await klikNaglowka(page, 'Eksport PDF');
    await expect(page.getByTestId('panel-eksportu-pdf')).toBeVisible();
    await axe(page, 'komputer: Eksport PDF, motyw ciemny');

    expect(bledy).toEqual([]);
  });
});

/* ================================================================================================
 * axe: kosztorys z porównaniem wariantów (po „Utwórz kosztorys”) — osobny test, żeby ewentualne
 * naruszenie nie zasłaniało reszty przejść (A) i (B).
 * ============================================================================================== */

test('axe: kosztorys bez cen z wariantami — bez serious/critical', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  const kosztorys = page.getByTestId('kosztorys');
  await kosztorys.scrollIntoViewIfNeeded();
  await kosztorys.getByRole('button', { name: 'Utwórz kosztorys' }).click();
  await expect(kosztorys.getByTestId('kosztorys-bez-cen')).toBeVisible();
  await expect(page.getByTestId('warianty')).toBeVisible();
  await axe(page, 'kosztorys bez cen z wariantami');
});

/* ================================================================================================
 * Budżet JS startowego (bramka etapu 23, ADR-050 p. 2)
 * ============================================================================================== */

test('budżet: JS startowy (build produkcyjny, suma z index.html) ≤ 484 088 B, pomiar sieci ≤ 487 000 B', async ({
  browser,
}, testInfo) => {
  testInfo.setTimeout(240_000);
  const kontekst = await browser.newContext(testInfo.project.use);
  const page = await kontekst.newPage();
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
  await page.waitForLoadState('networkidle');
  const siec = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => /\.js(\?|$)/.test(e.name))
      .reduce((s, e) => s + (e as PerformanceResourceTiming).decodedBodySize, 0),
  );
  await kontekst.close();
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeGreaterThan(0);
  expect(siec, `JS startowy, pomiar sieci: ${siec} B`).toBeLessThanOrEqual(487_000);

  // Suma plików z `dist/index.html` w buildzie PRODUKCYJNYM (bez haków testowych — jak w etapach 18–20).
  const wyjscie = mkdtempSync(join(tmpdir(), `planer-start-e23-${testInfo.project.name}-`));
  execSync(`npx vite build --outDir ${wyjscie} --emptyOutDir`, { stdio: 'pipe' });
  const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
  const pliki = new Set(
    [...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.js)"/g)].map((m) => m[1] as string),
  );
  let suma = 0;
  for (const f of pliki) suma += statSync(join(wyjscie, f)).size;
  rmSync(wyjscie, { recursive: true, force: true });
  await testInfo.attach('budzet-etapu23.json', {
    body: JSON.stringify({ siecB: siec, indexHtmlB: suma, plikow: pliki.size }, null, 2),
    contentType: 'application/json',
  });
  expect(pliki.size).toBeGreaterThan(10);
  expect(suma, `JS startowy (build produkcyjny, suma z index.html): ${suma} B`).toBeLessThanOrEqual(
    484_088,
  );
});
