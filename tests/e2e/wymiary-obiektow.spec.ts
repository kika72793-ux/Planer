import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { klikNaglowka } from './naglowek';

const WSZYSTKIE = readFileSync(
  new URL('../wzorcowe/wszystkie-obiekty.planer.json', import.meta.url),
  'utf8',
);
const TRZYDZIESCI = readFileSync(
  new URL('../wzorcowe/30-obiektow.planer.json', import.meta.url),
  'utf8',
);

const panel = (page: Page) => page.getByTestId('panel-obiektu');
const rzut = (page: Page) => page.getByTestId('rzut');

async function otworz(page: Page, tekst: string) {
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'wzorzec.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(tekst),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

async function zapisz(page: Page) {
  const pobieranie = page.waitForEvent('download');
  await klikNaglowka(page, 'Zapisz plik');
  return JSON.parse(readFileSync((await (await pobieranie).path()) ?? '', 'utf8'));
}

/** Teksty etykiet (data-testid) w kolejności dokumentu. */
const teksty = (page: Page, testid: string) =>
  page.locator(`[data-testid="${testid}"]`).allTextContents();

/** Długość linii wymiaru w mm (z geometrii SVG i skali widoku) — działa też bez etykiety. */
async function dlugosciLinii(page: Page, selektor: string): Promise<number[]> {
  const skala = Number(await rzut(page).getAttribute('data-skala'));
  const px = await page.locator(`${selektor} line`).evaluateAll((l) =>
    l.map((e) => {
      const a = (n: string) => Number(e.getAttribute(n));
      return Math.hypot(a('x2') - a('x1'), a('y2') - a('y1'));
    }),
  );
  return px.map((p) => p / skala);
}

async function srodekObiektu(page: Page, id: string) {
  const box = await page
    .locator(`[data-testid="obiekt"][data-id="${id}"] [data-testid="obrys-obiektu"]`)
    .boundingBox();
  if (!box) throw new Error(`brak obrysu ${id}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, box };
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('zaznaczenie domu: cztery wymiary do granic z etykietami 12,00 / 5,40 / 26,10 / 5,40 m', async ({
  page,
  isMobile,
}) => {
  // Bez zaznaczenia nie ma wymiarów obiektu.
  await expect(page.getByTestId('wymiary-obiektu')).toHaveCount(0);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  // Wybór boku w panelu (E2-06) zamienia jeden z czterech wymiarów w wymiar odległości — razem 4.
  await panel(page).getByLabel('Odległość od granicy').selectOption('0');
  await expect(page.getByTestId('wymiar-odleglosci')).toHaveCount(1);
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('12,00 m');
  const wymiary = page.getByTestId('wymiar-do-granicy');
  await expect(wymiary).toHaveCount(3);
  // Kierunki w osiach obiektu (dom nieobrócony: E/N/W).
  for (const k of ['E', 'N', 'W']) {
    await expect(wymiary.and(page.locator(`[data-kierunek="${k}"]`))).toHaveCount(1);
  }
  if (!isMobile) {
    // Na telefonie rzut jest tak mały, że krótkie linie nie mieszczą etykiety — tam geometria.
    const etykieta = (k: string) =>
      wymiary.and(page.locator(`[data-kierunek="${k}"]`)).locator('text');
    await expect(etykieta('E')).toHaveText('5,40 m');
    await expect(etykieta('N')).toHaveText('26,10 m');
    await expect(etykieta('W')).toHaveText('5,40 m');
  }
  const dl = await dlugosciLinii(page, '[data-testid="wymiar-do-granicy"]');
  expect(dl.map(Math.round).sort((a, b) => a - b)).toEqual([5400, 5400, 26_100]);
  // Zmiana wybranego boku zamienia wymiar odległości z powrotem w zwykły wymiar do granicy.
  await panel(page).getByLabel('Odległość od granicy').selectOption('2');
  await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('26,10 m');
  await expect(wymiary).toHaveCount(3);
  await expect(wymiary.and(page.locator('[data-kierunek="S"]')).locator('text')).toHaveText(
    '12,00 m',
  );
  // Odznaczenie (Esc) usuwa wszystkie wymiary obiektu.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('wymiary-obiektu')).toHaveCount(0);
});

test('wymiar do sąsiedniego obiektu: dom – garaż 1,10 m na wschód; styczny taras pominięty', async ({
  page,
  isMobile,
}) => {
  await otworz(page, WSZYSTKIE);
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  const doGaraza = page.locator('[data-testid="wymiar-do-obiektu"][data-cel="garaz-1"]');
  await expect(doGaraza).toHaveAttribute('data-kierunek', 'E');
  expect((await dlugosciLinii(page, '[data-cel="garaz-1"]'))[0]).toBeCloseTo(1100, 0);
  // Taras styka się z domem (y = 22 m) — bez wymiaru.
  await expect(page.locator('[data-testid="wymiar-do-obiektu"][data-cel="taras-1"]')).toHaveCount(
    0,
  );
  // Najwyżej jeden wymiar na kierunek.
  const kierunki = await page
    .getByTestId('wymiar-do-obiektu')
    .evaluateAll((g) => g.map((x) => x.getAttribute('data-kierunek')));
  expect(new Set(kierunki).size).toBe(kierunki.length);

  if (isMobile) return; // etykieta mieści się dopiero po przybliżeniu; na telefonie sprawdzona geometria
  const box = await doGaraza.locator('line').boundingBox();
  if (!box) throw new Error('brak linii wymiaru');
  for (let i = 0; i < 6; i++) {
    await page.mouse.move(box.x + box.width / 2, box.y);
    await page.mouse.wheel(0, -300);
    const b = await doGaraza.locator('line').boundingBox();
    if (b) {
      box.x = b.x;
      box.y = b.y;
      box.width = b.width;
    }
  }
  await expect(page.getByTestId('etykieta-do-obiektu').first()).toBeVisible();
  const etykiety = await teksty(page, 'etykieta-do-obiektu');
  expect(etykiety).toContain('1,10 m');
});

test('łańcuch wymiarów po zaznaczeniu pola: ogniwa 5,40 + 10,00 + 5,40 oraz 12,00 + 10,00 + 26,10 m', async ({
  page,
  isMobile,
}) => {
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await expect(page.getByTestId('ogniwo-lancucha')).toHaveCount(0);
  const pole = panel(page).getByLabel('Łańcuch wymiarów wzdłuż osi obiektu');
  await pole.check();
  await expect(page.getByTestId('ogniwo-lancucha')).toHaveCount(6);
  const dl = (await dlugosciLinii(page, '[data-testid="ogniwo-lancucha"]')).map(Math.round);
  expect(dl).toEqual([5400, 10_000, 5400, 12_000, 10_000, 26_100]);
  if (!isMobile) {
    // Na komputerze ogniwa są dość długie na etykiety.
    expect(await teksty(page, 'etykieta-lancucha')).toEqual([
      '5,40 m',
      '10,00 m',
      '5,40 m',
      '12,00 m',
      '10,00 m',
      '26,10 m',
    ]);
  }
  await pole.uncheck();
  await expect(page.getByTestId('ogniwo-lancucha')).toHaveCount(0);
});

test.describe('na żywo podczas przeciągania', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'przeciąganie myszą tylko na komputerze');
  });

  test('etykiety wymiarów zmieniają się w trakcie przeciągania, przed puszczeniem przycisku', async ({
    page,
  }) => {
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await panel(page).getByLabel('Odległość od granicy').selectOption('0');
    const w = page.locator('[data-testid="wymiar-do-granicy"][data-kierunek="W"] text');
    const e = page.locator('[data-testid="wymiar-do-granicy"][data-kierunek="E"] text');
    await expect(w).toHaveText('5,40 m');
    await expect(e).toHaveText('5,40 m');

    const skala = Number(await rzut(page).getAttribute('data-skala'));
    const s = await srodekObiektu(page, 'dom-1');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    // 1 m w prawo (px = mm · skala) i 3 m w górę — nie na wielokrotności siatki 5 cm w kroku.
    await page.mouse.move(s.x + 1000 * skala, s.y - 3000 * skala, { steps: 8 });
    // Obiekt jeszcze nie zapisany, a wymiary już pokazują nowe położenie.
    await expect(w).toHaveText('6,40 m');
    await expect(e).toHaveText('4,40 m');
    await expect(page.getByTestId('etykieta-odleglosci')).toHaveText('15,00 m');
    await expect(page.getByText('zmian w historii: 0')).toBeVisible();
    // Dalszy ruch w tej samej gałęzi gestu — dalej na żywo.
    await page.mouse.move(s.x + 1500 * skala, s.y - 3000 * skala, { steps: 4 });
    await expect(w).toHaveText('6,90 m');
    // Wschodni wymiar jest już za krótki na etykietę — sprawdzamy długość linii.
    const wschod = await dlugosciLinii(
      page,
      '[data-testid="wymiar-do-granicy"][data-kierunek="E"]',
    );
    expect(wschod[0]).toBeCloseTo(3900, -1);
    await page.mouse.up();
    await expect(page.getByText('zmian w historii: 1')).toBeVisible();
    // Po puszczeniu wymiary pokazują zapisane położenie.
    await expect(w).toHaveText('6,90 m');
    expect((await zapisz(page)).objects[0].pos).toEqual([6900, 15_000]);
  });

  test('wymiar do sąsiedniego obiektu i łańcuch też aktualizują się na żywo', async ({ page }) => {
    await otworz(page, WSZYSTKIE);
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    await panel(page).getByLabel('Łańcuch wymiarów wzdłuż osi obiektu').check();
    const skala = Number(await rzut(page).getAttribute('data-skala'));
    const przed = await dlugosciLinii(page, '[data-cel="garaz-1"]');
    const lancuchPrzed = await dlugosciLinii(page, '[data-testid="ogniwo-lancucha"]');
    const s = await srodekObiektu(page, 'dom-1');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await page.mouse.move(s.x - 400 * skala, s.y, { steps: 6 }); // 40 cm w lewo
    const po = await dlugosciLinii(page, '[data-cel="garaz-1"]');
    expect(po[0]).toBeCloseTo((przed[0] ?? 0) + 400, -1);
    const lancuchPo = await dlugosciLinii(page, '[data-testid="ogniwo-lancucha"]');
    expect(lancuchPo).not.toEqual(lancuchPrzed);
    await page.mouse.up();
  });

  test('Esc w trakcie przeciągania przywraca wymiary sprzed gestu', async ({ page }) => {
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
    const w = page.locator('[data-testid="wymiar-do-granicy"][data-kierunek="W"] text');
    await expect(w).toHaveText('5,40 m');
    const skala = Number(await rzut(page).getAttribute('data-skala'));
    const s = await srodekObiektu(page, 'dom-1');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await page.mouse.move(s.x + 1000 * skala, s.y, { steps: 5 });
    await expect(w).toHaveText('6,40 m');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(w).toHaveText('5,40 m');
    await expect(page.getByText('zmian w historii: 0')).toBeVisible();
  });

  test('kryterium E2-07: przeciąganie obiektu przy 30 obiektach daje ≥ 30 klatek/s', async ({
    page,
  }) => {
    await otworz(page, TRZYDZIESCI);
    await expect(page.getByTestId('obiekt')).toHaveCount(30);
    await page.locator('[aria-label="Obiekty"] [data-obiekt-id="house-1"]').click();
    await panel(page).getByLabel('Łańcuch wymiarów wzdłuż osi obiektu').check();
    const s = await srodekObiektu(page, 'house-1');
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    // Prawdziwy wciśnięty przycisk myszy; ruch to zdarzenia pointermove wysyłane z pętli
    // requestAnimationFrame — każda klatka musi zdążyć przeliczyć i narysować wymiary.
    const wynik = await page.evaluate(
      async ({ x, y }) => {
        const cel = document.querySelector('[data-testid="rzut"]');
        if (!cel) throw new Error('brak rzutu');
        const KLATKI = 90;
        const odstepy: number[] = [];
        const etykiety = () =>
          [...document.querySelectorAll('[data-testid="wymiary-obiektu"] text')]
            .map((t) => t.textContent)
            .join('|');
        const poczatkowe = etykiety();
        let zmian = 0;
        let ostatnie = poczatkowe;
        await new Promise<void>((koniec) => {
          let nr = 0;
          let poprzednia = performance.now();
          const klatka = (t: number) => {
            odstepy.push(t - poprzednia);
            poprzednia = t;
            const e = etykiety();
            if (e !== ostatnie) zmian++;
            ostatnie = e;
            if (nr >= KLATKI) return koniec();
            nr++;
            cel.dispatchEvent(
              new PointerEvent('pointermove', {
                bubbles: true,
                pointerId: 1,
                pointerType: 'mouse',
                isPrimary: true,
                buttons: 1,
                clientX: x + nr * 5,
                clientY: y + Math.sin(nr / 6) * 20,
              }),
            );
            requestAnimationFrame(klatka);
          };
          requestAnimationFrame(klatka);
        });
        // Pierwsza klatka (rozgrzewka) nie liczy się do średniej.
        const rzeczywiste = odstepy.slice(2);
        const suma = rzeczywiste.reduce((a, b) => a + b, 0);
        return {
          klatekNaSekunde: (rzeczywiste.length / suma) * 1000,
          najdluzszaKlatka: Math.max(...rzeczywiste),
          zmian,
          poczatkowe,
          koncowe: ostatnie,
        };
      },
      { x: s.x, y: s.y },
    );
    await page.mouse.up();
    // Wymiary naprawdę się zmieniały podczas pomiaru (a nie stały w miejscu).
    expect(wynik.zmian).toBeGreaterThan(10);
    expect(wynik.koncowe).not.toBe(wynik.poczatkowe);
    expect(wynik.klatekNaSekunde).toBeGreaterThanOrEqual(30);
  });
});

test.describe('wymiar ręczny', () => {
  test('„Dodaj wymiar”: dwa kliknięcia w narożnikach domu, zapis w pliku, usunięcie', async ({
    page,
    isMobile,
  }) => {
    const dodaj = page.getByRole('button', { name: 'Dodaj wymiar' });
    await expect(dodaj).toHaveAttribute('aria-pressed', 'false');
    await dodaj.click();
    await expect(dodaj).toHaveAttribute('aria-pressed', 'true');

    const { box } = await srodekObiektu(page, 'dom-1');
    // Lekko obok narożników (3 px) — przyciąganie do narożnika daje dokładne punkty.
    await page.mouse.click(box.x + 3, box.y + box.height - 3); // (5400, 12000)
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(0);
    await page.mouse.move(box.x + box.width - 3, box.y + box.height - 3);
    await expect(page.getByTestId('podglad-wymiaru')).toBeVisible();
    await page.mouse.click(box.x + box.width - 3, box.y + box.height - 3); // (15400, 12000)

    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(1);
    await expect(page.getByTestId('wymiar-reczny')).toHaveAttribute('data-id', 'wymiar-1');
    await expect(page.getByTestId('podglad-wymiaru')).toHaveCount(0);
    expect((await dlugosciLinii(page, '[data-testid="wymiar-reczny"]'))[0]).toBeCloseTo(10_000, 0);
    if (!isMobile)
      await expect(page.getByTestId('etykieta-wymiaru-recznego')).toHaveText('10,00 m');
    await expect(page.getByText('zmian w historii: 1')).toBeVisible();
    // Dom nie został zaznaczony ani przesunięty tymi kliknięciami.
    await expect(page.locator('[data-zaznaczony]')).toHaveCount(0);

    const p = await zapisz(page);
    expect(p.schemaVersion).toBe(19);
    expect(p.dimensions).toEqual([{ id: 'wymiar-1', a: [5400, 12_000], b: [15_400, 12_000] }]);
    expect(p.history).toHaveLength(1);
    expect(p.history[0].op.type).toBe('addDimension');
    expect(p.objects[0].pos).toEqual([5400, 12_000]);

    // Lista wymiarów w panelu i usunięcie jedną operacją.
    await expect(page.getByRole('region', { name: 'Wymiary' })).toContainText('wymiar-1: 10,00 m');
    await page.getByRole('button', { name: 'Usuń wymiar-1' }).click();
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(0);
    expect((await zapisz(page)).dimensions).toEqual([]);
    // Cofnij przywraca wymiar.
    await page.getByRole('button', { name: 'Cofnij' }).click();
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(1);
  });

  test('wymiar ręczny przeżywa zapis i ponowne wczytanie pliku', async ({ page }) => {
    await page.getByRole('button', { name: 'Dodaj wymiar' }).click();
    const { box } = await srodekObiektu(page, 'dom-1');
    await page.mouse.click(box.x + 3, box.y + 3); // (5400, 22000)
    await page.mouse.click(box.x + box.width - 3, box.y + 3); // (15400, 22000)
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(1);
    const tekst = JSON.stringify(await zapisz(page));
    await page.evaluate(() => indexedDB.deleteDatabase('planer-dzialki'));
    await page.goto('/');
    await otworz(page, tekst);
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(1);
    expect((await dlugosciLinii(page, '[data-testid="wymiar-reczny"]'))[0]).toBeCloseTo(10_000, 0);
  });

  test('Esc kończy tryb dodawania (także po pierwszym punkcie); kolejne kliknięcie zaznacza', async ({
    page,
  }) => {
    const dodaj = page.getByRole('button', { name: 'Dodaj wymiar' });
    await dodaj.click();
    const { box, x, y } = await srodekObiektu(page, 'dom-1');
    await page.mouse.click(box.x + 3, box.y + 3);
    await page.mouse.move(x, y);
    await expect(page.getByTestId('podglad-wymiaru')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dodaj).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('podglad-wymiaru')).toHaveCount(0);
    // Poza trybem klik zaznacza obiekt, a nie dodaje wymiaru.
    await page.mouse.click(x, y);
    await expect(page.locator('[data-id="dom-1"]')).toHaveAttribute('data-zaznaczony', 'true');
    await expect(page.getByTestId('wymiar-reczny')).toHaveCount(0);
    await expect(page.getByText('zmian w historii: 0')).toBeVisible();
  });
});

// ---------------------------------------------------------------------------------------
// Etykiety wymiarów granicy nie nachodzą na linie obiektów (otwarta sprawa z E2-04).
// ---------------------------------------------------------------------------------------

/** W przeglądarce: prostokąty etykiet granicy (getBBox + getCTM) i przecięcia z obrysami obiektów. */
async function kontrolaEtykietObiektow(page: Page) {
  return page.evaluate(() => {
    type P = [number, number];
    const iloczyn = (o: P, a: P, b: P) =>
      (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const przecinaja = (a: P, b: P, c: P, d: P) =>
      iloczyn(a, b, c) * iloczyn(a, b, d) < 0 && iloczyn(c, d, a) * iloczyn(c, d, b) < 0;
    const wCzworokacie = (p: P, q: P[]) => {
      const z = q.map((a, i) => Math.sign(iloczyn(a, q[(i + 1) % 4] as P, p)));
      return z.every((s) => s > 0) || z.every((s) => s < 0);
    };
    const odcinekICzworokat = (a: P, b: P, q: P[]) =>
      wCzworokacie(a, q) ||
      wCzworokacie(b, q) ||
      q.some((c, i) => przecinaja(a, b, c, q[(i + 1) % 4] as P));

    const etykiety = [
      ...document.querySelectorAll<SVGTextElement>('[data-testid="etykieta-wymiaru"]'),
    ].map((t) => {
      const b = t.getBBox();
      const m = t.getCTM();
      const n = (x: number, y: number): P => {
        const p = new DOMPoint(x, y).matrixTransform(m ?? undefined);
        return [p.x, p.y];
      };
      return {
        tekst: t.textContent ?? '',
        q: [
          n(b.x, b.y),
          n(b.x + b.width, b.y),
          n(b.x + b.width, b.y + b.height),
          n(b.x, b.y + b.height),
        ],
      };
    });

    const odcinki: [P, P, string][] = [];
    const sciezki = [
      ...document.querySelectorAll(
        '[data-testid="obiekt"] [data-testid="obrys-obiektu"], [data-testid="obiekt"] [data-testid="okap"], [data-testid="linia-ogrodzenia"]',
      ),
    ];
    for (const s of sciezki) {
      const d = s.getAttribute('d') ?? '';
      // Podścieżki rozdzielone literą M; zamknięte kończą się Z.
      for (const czesc of d.split(/(?=M)/)) {
        const pkt = [...czesc.matchAll(/[ML]\s*(-?[\d.]+)[ ,](-?[\d.]+)/g)].map(
          (m) => [Number(m[1]), Number(m[2])] as P,
        );
        const zamknieta = /Z/i.test(czesc);
        const rodzaj = s.getAttribute('data-testid') ?? '';
        pkt.forEach((p, i) => {
          const nast = i + 1 < pkt.length ? pkt[i + 1] : zamknieta ? pkt[0] : undefined;
          if (nast) odcinki.push([p, nast, rodzaj]);
        });
      }
    }
    const bledy: string[] = [];
    for (const e of etykiety) {
      for (const [a, b, rodzaj] of odcinki) {
        if (odcinekICzworokat(a, b, e.q)) bledy.push(`„${e.tekst}” × ${rodzaj}`);
      }
    }
    return { bledy, etykiet: etykiety.length, odcinkow: odcinki.length };
  });
}

test('wzorzec wszystkie-obiekty: etykiety wymiarów granicy nie nachodzą na linie obiektów', async ({
  page,
  isMobile,
}) => {
  await otworz(page, WSZYSTKIE);
  const sprawdz = async (opis: string, wymagaj = true, minOdcinkow = 0) => {
    const k = await kontrolaEtykietObiektow(page);
    expect(k.odcinkow, `${opis}: obrysy obiektów muszą być wczytane`).toBeGreaterThan(minOdcinkow);
    expect(k.bledy, opis).toEqual([]);
    if (wymagaj) expect(k.etykiet, `${opis}: coś musi być widoczne`).toBeGreaterThan(0);
  };
  await sprawdz('dopasowany widok', true, 40);

  // Zaznaczenie obiektu nie zmienia sytuacji (wymiary obiektu to osobne linie).
  await page.locator('[aria-label="Obiekty"] [data-obiekt-id="dom-1"]').click();
  await sprawdz('z zaznaczonym domem', true, 40);
  await page.keyboard.press('Escape');

  // Przybliżanie w stronę lewego dolnego rogu działki (tam stoją wiata, szambo, ogrodzenie).
  for (let krok = 1; krok <= 6; krok++) {
    if (isMobile) {
      await page.getByRole('button', { name: 'Przybliż' }).click();
    } else {
      const box = await page.getByTestId('dzialka').boundingBox();
      const obszar = await rzut(page).boundingBox();
      if (!box || !obszar) throw new Error('brak rzutu');
      await page.mouse.move(
        Math.max(obszar.x + 5, box.x + 3),
        Math.min(obszar.y + obszar.height - 5, box.y + box.height - 3),
      );
      await page.mouse.wheel(0, -300);
    }
    await sprawdz(`po ${krok} przybliżeniach`, false);
  }
});
