import { expect, test, type Page } from '@playwright/test';
import {
  KREATOR,
  kreatorPierwszeOpcje,
  naglowek,
  otworz,
  otworzAsystenta,
  panel,
  podlacz,
  przycisk,
  tresc,
  wymiary,
  zapiszTekst,
  rowneProjektowi,
} from './asystentPomocnicze';

/*
 * E23-02b: koniec asystenta — rzut dopasowany do domu, „Obejrzyj w 3D” z kadru od strony drogi, komunikat
 * z „Cofnij wstawienie” znikający po 12 s, jedna kolejność przycisków (Wstecz po lewej, główny po prawej),
 * podświetlenie boku działki w kroku o drodze. Dane z prawdziwych scenariuszy, żadnych żądań poza lokalnymi.
 */

const komunikat = (page: Page) => page.getByTestId('komunikat-tresc');
const guzik = (page: Page, nazwa: string) =>
  panel(page).getByRole('button', { name: nazwa, exact: true });

/** Kolejność: „Wstecz” leży na lewo od przycisku głównego i występuje w DOM przed nim. */
async function sprawdzKolejnosc(page: Page, glowny: string) {
  const wstecz = guzik(page, 'Wstecz');
  const g = guzik(page, glowny);
  await expect(wstecz).toBeVisible();
  await expect(g).toBeVisible();
  const nazwy = await panel(page).getByRole('button').allInnerTexts();
  expect(nazwy.indexOf('Wstecz')).toBeGreaterThanOrEqual(0);
  expect(nazwy.indexOf('Wstecz')).toBeLessThan(nazwy.indexOf(glowny));
  const [a, b] = [await wstecz.boundingBox(), await g.boundingBox()];
  // W jednym rzędzie (środki pionowe blisko siebie; E23-23) decyduje x, inaczej y.
  const srodekA = (a?.y ?? 0) + (a?.height ?? 0) / 2;
  const srodekB = (b?.y ?? 0) + (b?.height ?? 0) / 2;
  if (Math.abs(srodekA - srodekB) < 12) expect(a?.x ?? 0).toBeLessThan(b?.x ?? 0);
  else expect(srodekA).toBeLessThan(srodekB);
}

/** Od zera do ekranu „Ustaw na działce” z jedną dodatkową kontrolą kolejności przycisków w każdym kroku. */
async function doUstawienia(page: Page, kolejnosc = false) {
  await otworz(page);
  await otworzAsystenta(page);
  await wymiary(page, '20', '30');
  await expect(naglowek(page)).toHaveText(tresc('droga'));

  // Podświetlenie boku: wybór opcji i najechanie; numery wierzchołków widoczne w tym kroku.
  await expect(page.getByTestId('numer-wierzcholka')).toHaveCount(4);
  const bok1 = panel(page).getByLabel(/^Bok 1–2/);
  await bok1.check();
  await expect(page.getByTestId('bok-podswietlony')).toHaveAttribute('data-bok', '0');
  if (kolejnosc) await sprawdzKolejnosc(page, 'Ustaw drogę i dalej');
  await przycisk(page, 'Ustaw drogę i dalej').click();
  await expect(page.getByTestId('bok-podswietlony')).toHaveCount(0);

  await expect(naglowek(page)).toHaveText(tresc('plan'));
  await panel(page).getByRole('radio', { name: 'Jest plan miejscowy', exact: true }).check();
  if (kolejnosc) {
    const nazwy = await panel(page).getByRole('button').allInnerTexts();
    expect(nazwy.indexOf('Wstecz')).toBeLessThan(nazwy.indexOf('Dalej'));
    await sprawdzKolejnosc(page, 'Dalej');
  }
  await przycisk(page, 'Dalej').click();

  await expect(panel(page).getByRole('radiogroup').first()).toBeVisible();
  if (kolejnosc) {
    await sprawdzKolejnosc(page, 'Dalej');
    const wPasku = await page.getByTestId('asystent-przyciski').getByRole('button').allInnerTexts();
    expect(wPasku).toEqual(['Wstecz', 'Pomiń', 'Dalej']);
  }
  await kreatorPierwszeOpcje(page, async () => {});
  expect(KREATOR.pytania.length).toBeGreaterThan(0);

  const karta = panel(page)
    .getByRole('button', { name: /^Ustaw na działce — / })
    .first();
  await expect(karta).toBeVisible();
  if (kolejnosc) await expect(guzik(page, 'Wstecz')).toBeVisible();
  await karta.click();
  await expect(panel(page).getByRole('button', { name: 'Wstaw', exact: true })).toBeVisible();
  if (kolejnosc) await sprawdzKolejnosc(page, 'Wstaw');
}

test('kolejność przycisków: Wstecz po lewej, główny po prawej w każdym kroku', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page, true);
});

test('po „Wstaw”: rzut dopasowany do domu, komunikat z „Cofnij wstawienie” i „Obejrzyj w 3D”', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();

  // Komunikat: bez „OK”, role status, przycisk „Cofnij wstawienie”.
  const pasek = page
    .locator('main')
    .getByRole('status')
    .filter({ has: komunikat(page) });
  await expect(komunikat(page)).toContainText('Wstawiono układ');
  await expect(pasek.getByRole('button', { name: 'OK' })).toHaveCount(0);
  await expect(pasek.getByRole('button', { name: 'Cofnij wstawienie' })).toBeVisible();
  // E23-22: komunikat leży w widocznym oknie (visualViewport), także na telefonie.
  const ramka = await pasek.boundingBox();
  const okno = await page.evaluate(() => ({
    w: window.visualViewport?.width ?? 0,
    h: window.visualViewport?.height ?? 0,
  }));
  expect(ramka?.y ?? -1).toBeGreaterThanOrEqual(0);
  expect((ramka?.y ?? 0) + (ramka?.height ?? 0)).toBeLessThanOrEqual(okno.h);
  expect((ramka?.x ?? 0) + (ramka?.width ?? 0)).toBeLessThanOrEqual(okno.w);

  // Dom zajmuje co najmniej 40 % szerokości albo wysokości widoku rzutu.
  await expect
    .poll(async () => {
      const rzut = await page.getByTestId('rzut').boundingBox();
      const dom = await page.getByTestId('rzut').getByTestId('obiekt').first().boundingBox();
      if (!rzut || !dom) return 0;
      return Math.max(dom.width / rzut.width, dom.height / rzut.height);
    })
    .toBeGreaterThanOrEqual(0.4);

  // „Obejrzyj w 3D”: kamera na 1600 mm ± 200 mm, po stronie boku drogi (bok 1–2 = południe, z > cel).
  await przycisk(page, 'Obejrzyj w 3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
  type Kam = { pozycja: number[]; cel: number[] };
  const kamera = () =>
    page.evaluate(() => (window as never as { __scena: { kamera: Kam } }).__scena.kamera);
  // E23-16: przy jakości ≥ średnia kamera najpierw leci do kadru — czekamy na jego koniec.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const p = (
          window as never as {
            __scena: { przelotKadru: { rozpoczete: number; zakonczone: number } };
          }
        ).__scena.przelotKadru;
        return p.rozpoczete === p.zakonczone;
      }),
    )
    .toBe(true);
  await expect.poll(async () => (await kamera()).pozycja[1]).toBeGreaterThanOrEqual(1.4);
  const k = await kamera();
  expect(k.pozycja[1]).toBeLessThanOrEqual(1.8);
  expect(k.pozycja[2]).toBeGreaterThan(k.cel[2] as number);
  // bok drogi (y = 0) leży na południe od środka działki: kamera na z > 0 (środek sceny w 0)
  expect(k.pozycja[2]).toBeGreaterThan(0);

  // E23-21: cała obwiednia domu (z dachem) w kadrze i niebo u góry.
  type Hak = {
    srodek: [number, number];
    klatki: { obiekty: Record<string, { min: number[]; max: number[] }> }[];
    ekranZMm(x: number, y: number, h: number): [number, number] | null;
  };
  const rog = await page.evaluate(() => {
    const h = (window as never as { __scena: Hak }).__scena;
    const l = (t: number[] | undefined, i: number) => t?.[i] ?? 0;
    const o = Object.values(h.klatki.at(-1)?.obiekty ?? {}).filter(
      (b) =>
        l(b.max, 1) - l(b.min, 1) > 3 &&
        (l(b.max, 0) - l(b.min, 0)) * (l(b.max, 2) - l(b.min, 2)) > 30,
    );
    const min = [0, 1, 2].map((i) => Math.min(...o.map((b) => l(b.min, i))));
    const max = [0, 1, 2].map((i) => Math.max(...o.map((b) => l(b.max, i))));
    const pts: ([number, number] | null)[] = [];
    for (const x of [l(min, 0), l(max, 0)])
      for (const z of [l(min, 2), l(max, 2)])
        for (const y of [l(min, 1), l(max, 1)])
          pts.push(
            h.ekranZMm(
              Math.round(x * 1000) + h.srodek[0],
              Math.round(-z * 1000) + h.srodek[1],
              Math.round(y * 1000),
            ),
          );
    return { liczba: o.length, pts };
  });
  expect(rog.liczba).toBeGreaterThan(0);
  expect(rog.pts).toHaveLength(8);
  const rogi = rog.pts.filter((pt): pt is [number, number] => pt !== null);
  expect(rogi).toHaveLength(8);
  const kadr = await page.getByTestId('scena-3d').locator('canvas').first().boundingBox();
  if (!kadr) throw new Error('brak płótna');
  for (const pt of rogi) {
    expect(pt[0]).toBeGreaterThanOrEqual(kadr.x);
    expect(pt[0]).toBeLessThanOrEqual(kadr.x + kadr.width);
    expect(pt[1]).toBeGreaterThanOrEqual(kadr.y);
    expect(pt[1]).toBeLessThanOrEqual(kadr.y + kadr.height);
  }
  const najwyzszy = Math.min(...rogi.map((q) => q[1]));
  // nad dachem zostaje pas nieba: górny pas kadru jaśniejszy niż jego środek
  const png = (await page.screenshot({ clip: kadr })).toString('base64');
  const jasnosc = await page.evaluate(
    async ([b64, wysokoscPx, gora]) => {
      const bmp = await createImageBitmap(
        await (await fetch('data:image/png;base64,' + b64)).blob(),
      );
      const c = document.createElement('canvas');
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('brak 2d');
      ctx.drawImage(bmp, 0, 0);
      const skala = bmp.height / (wysokoscPx as number);
      const sr = (y0: number, y1: number) => {
        const d = ctx.getImageData(
          0,
          Math.floor(y0 * skala),
          bmp.width,
          Math.max(1, Math.floor((y1 - y0) * skala)),
        ).data;
        let suma = 0;
        for (let i = 0; i + 2 < d.length; i += 4)
          suma += 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);
        return suma / (d.length / 4);
      };
      const gp = gora as number;
      return {
        pas: sr(0, Math.max(2, gp * 0.8)),
        srodek: sr((wysokoscPx as number) * 0.45, (wysokoscPx as number) * 0.55),
      };
    },
    [png, kadr.height, najwyzszy - kadr.y] as const,
  );
  expect(najwyzszy - kadr.y).toBeGreaterThan(0);
  expect(jasnosc.pas).toBeGreaterThan(jasnosc.srodek + 15);
});

test('„Cofnij wstawienie” w komunikacie cofa całe wstawienie jedną operacją', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  const przedWstawieniem = await zapiszTekst(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  await page.getByRole('button', { name: 'Cofnij wstawienie' }).click();
  await rowneProjektowi(page, przedWstawieniem);
  await expect(komunikat(page)).toBeHidden();
});

test('komunikat „Wstawiono układ” znika sam po 12 s (E23-22)', async ({ page }) => {
  test.setTimeout(120_000);
  await podlacz(page);
  await doUstawienia(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(komunikat(page)).toContainText('Wstawiono układ');
  await expect(komunikat(page)).toBeHidden({ timeout: 20_000 });
});

/** Stan przelotu do kadru (hak testowy) i wysokość kamery. */
const przelot = (page: Page) =>
  page.evaluate(() => {
    const h = (
      window as never as {
        __scena: {
          przelotKadru: { rozpoczete: number; zakonczone: number };
          kamera: { pozycja: number[] };
        };
      }
    ).__scena;
    return { ...h.przelotKadru, wysokosc: h.kamera.pozycja[1] ?? 0 };
  });

async function doTrzeciegoWymiaru(page: Page) {
  await podlacz(page);
  await doUstawienia(page);
  await panel(page).getByRole('button', { name: 'Wstaw', exact: true }).click();
  await expect(page.getByTestId('asystent-koniec')).toBeVisible();
  await przycisk(page, 'Obejrzyj w 3D').click();
  await expect(page.getByTestId('scena-3d')).toBeVisible();
  await page.waitForFunction(
    () => (window as never as { __scena?: { klatki: unknown[] } }).__scena?.klatki.length,
  );
}

test.describe('E23-16: przelot do kadru od drogi', () => {
  test('bez ograniczenia ruchu: przelot z góry kończy się kadrem od drogi', async ({ page }) => {
    test.setTimeout(120_000);
    await doTrzeciegoWymiaru(page);
    await expect.poll(async () => (await przelot(page)).rozpoczete).toBe(1);
    await expect
      .poll(async () => {
        const p = await przelot(page);
        return p.zakonczone;
      })
      .toBe(1);
    const koniec = await przelot(page);
    expect(koniec.wysokosc).toBeGreaterThanOrEqual(1.4);
    expect(koniec.wysokosc).toBeLessThanOrEqual(1.8);
  });

  test.describe('prefers-reduced-motion', () => {
    test.use({ reducedMotion: 'reduce' });
    test('kadr od razu, bez przelotu', async ({ page }) => {
      test.setTimeout(120_000);
      await doTrzeciegoWymiaru(page);
      await expect.poll(async () => (await przelot(page)).wysokosc).toBeGreaterThanOrEqual(1.4);
      const p = await przelot(page);
      expect(p.wysokosc).toBeLessThanOrEqual(1.8);
      expect(p.rozpoczete).toBe(0);
      expect(p.zakonczone).toBe(0);
    });
  });
});
