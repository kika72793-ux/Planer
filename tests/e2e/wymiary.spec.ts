import { expect, test, type Page } from '@playwright/test';
import { projektDemo } from '../../src/projekt/demo';

/** Działki testowe: demo, ostry kąt, wąskie wcięcie, boki ukośne. */
const DZIALKI: Record<string, [number, number][]> = {
  demo: projektDemo().site.boundary,
  'trójkąt z kątem 10°': [
    [0, 0],
    [30_000, 0],
    [0, 5290],
  ],
  'U z wcięciem 2 m': [
    [0, 0],
    [30_000, 0],
    [30_000, 30_000],
    [16_000, 30_000],
    [16_000, 10_000],
    [14_000, 10_000],
    [14_000, 30_000],
    [0, 30_000],
  ],
  'równoległobok ukośny': [
    [0, 0],
    [20_000, 0],
    [28_000, 15_000],
    [8_000, 15_000],
  ],
  // 5. recenzja (D1): obieg zgodny z ruchem wskazówek zegara (np. z ULDK albo narysowany tak).
  'L zgodnie z zegarem': [
    [0, 0],
    [0, 30_000],
    [10_000, 30_000],
    [10_000, 10_000],
    [20_000, 10_000],
    [20_000, 0],
  ],
};

async function otworzDzialke(page: Page, granica: [number, number][]) {
  const projekt = { ...projektDemo(), objects: [] };
  projekt.site = { ...projekt.site, boundary: granica, road: { edge: 0 } };
  await page.getByTestId('wybor-pliku').setInputFiles({
    name: 'dzialka.planer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(projekt)),
  });
  await expect(page.locator('main').getByRole('status')).toContainText('Otwarto plik');
}

interface Kontrola {
  bledy: string[];
  widoczne: number;
}

/**
 * W przeglądarce: prostokąty etykiet z prawdziwej geometrii tekstu (getBBox + getCTM, z obrotem)
 * i analityczne przecięcia z bokami granicy, liniami wymiarowymi i innymi etykietami.
 */
async function kontrola(page: Page): Promise<Kontrola> {
  return page.evaluate(() => {
    type P = [number, number];
    const svg = document.querySelector<SVGSVGElement>('[data-testid="rzut"] svg');
    if (!svg) return { bledy: ['brak svg'], widoczne: 0 };
    const szer = svg.width.baseVal.value;
    const wys = svg.height.baseVal.value;

    const iloczyn = (o: P, a: P, b: P) =>
      (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const przecinaja = (a: P, b: P, c: P, d: P) => {
      const d1 = iloczyn(a, b, c);
      const d2 = iloczyn(a, b, d);
      const d3 = iloczyn(c, d, a);
      const d4 = iloczyn(c, d, b);
      return d1 * d2 < 0 && d3 * d4 < 0;
    };
    const wCzworokacie = (p: P, q: P[]) => {
      const znaki = q.map((a, i) => Math.sign(iloczyn(a, q[(i + 1) % 4] as P, p)));
      return znaki.every((z) => z > 0) || znaki.every((z) => z < 0);
    };
    const odcinekICzworokat = (a: P, b: P, q: P[]) =>
      wCzworokacie(a, q) ||
      wCzworokacie(b, q) ||
      q.some((c, i) => przecinaja(a, b, c, q[(i + 1) % 4] as P));

    const etykiety = [
      ...document.querySelectorAll<SVGTextElement>(
        '[data-testid="etykieta-wymiaru"], [data-testid="kat"]',
      ),
    ].map((t, nr) => {
      const b = t.getBBox();
      const m = t.getCTM();
      const naroznik = (x: number, y: number): P => {
        const p = new DOMPoint(x, y).matrixTransform(m ?? undefined);
        return [p.x, p.y];
      };
      const indeks = t.getAttribute('data-indeks');
      return {
        // Etykieta wymiaru: indeks boku (dwa boki mogą mieć ten sam tekst, np. „20,80 m”).
        id: indeks === null ? `kąt nr ${nr}` : `wymiar ${indeks}`,
        tekst: t.textContent ?? '',
        q: [
          naroznik(b.x, b.y),
          naroznik(b.x + b.width, b.y),
          naroznik(b.x + b.width, b.y + b.height),
          naroznik(b.x, b.y + b.height),
        ],
      };
    });
    const widoczne = etykiety;
    const bledy: string[] = [];
    // 5. recenzja (D2): każda narysowana etykieta mieści się w całości w widoku.
    for (const e of widoczne) {
      if (!e.q.every(([x, y]) => x >= -0.5 && y >= -0.5 && x <= szer + 0.5 && y <= wys + 0.5)) {
        bledy.push(`„${e.tekst}” (${e.id}) wystaje poza widok`);
      }
    }
    // 5. recenzja (W6): nakładki rzutu — prostokąty z DOM, w układzie svg.
    const s = svg.getBoundingClientRect();
    const nakladki = [
      ['północ', '[data-testid="polnoc"]'],
      ['podziałka', '[data-testid="podzialka"]'],
      ['przyciski', '[data-testid="przyciski-rzutu"]'],
    ].flatMap(([nazwa, sel]) => {
      const el = document.querySelector(sel ?? '');
      if (!el) return [];
      const r = el.getBoundingClientRect();
      const x0 = r.left - s.left;
      const y0 = r.top - s.top;
      const q: P[] = [
        [x0, y0],
        [x0 + r.width, y0],
        [x0 + r.width, y0 + r.height],
        [x0, y0 + r.height],
      ];
      return [{ nazwa: nazwa ?? '', q }];
    });

    const odcinki: [P, P, string][] = [];
    const d = document.querySelector('[data-testid="dzialka"]')?.getAttribute('d') ?? '';
    const pkt = [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(
      (m) => [Number(m[1]), Number(m[2])] as P,
    );
    pkt.forEach((p, i) => odcinki.push([p, pkt[(i + 1) % pkt.length] ?? p, 'granica']));
    document.querySelectorAll('[data-testid="wymiar"]').forEach((g) => {
      const l = g.querySelector('line');
      if (!l) return;
      const a = (n: string) => Number(l.getAttribute(n));
      odcinki.push([
        [a('x1'), a('y1')],
        [a('x2'), a('y2')],
        `linia wymiar ${g.getAttribute('data-indeks')}`,
      ]);
    });

    const czworokatyNachodza = (e: P[], f: P[]) =>
      e.some((p) => wCzworokacie(p, f)) ||
      f.some((p) => wCzworokacie(p, e)) ||
      e.some((a, j) => odcinekICzworokat(a, e[(j + 1) % 4] as P, f));
    for (const e of widoczne) {
      for (const [a, b, rodzaj] of odcinki) {
        // Etykieta wymiaru stoi nad własną linią — tej jednej nie sprawdzamy.
        if (rodzaj === `linia ${e.id}`) continue;
        if (odcinekICzworokat(a, b, e.q)) bledy.push(`„${e.tekst}” (${e.id}) × ${rodzaj}`);
      }
      for (const n of nakladki) {
        if (czworokatyNachodza(e.q, n.q)) bledy.push(`„${e.tekst}” (${e.id}) × ${n.nazwa}`);
      }
    }
    widoczne.forEach((e, i) =>
      widoczne.slice(i + 1).forEach((f) => {
        if (czworokatyNachodza(e.q, f.q)) bledy.push(`„${e.tekst}” × „${f.tekst}”`);
      }),
    );
    return { bledy, widoczne: widoczne.length };
  });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('dzialka')).toBeVisible();
});

test('boki działki demo mają wymiary 20,80 i 48,10 m, kąty 90°, pole w panelu', async ({
  page,
}) => {
  await expect(page.getByTestId('etykieta-wymiaru')).toHaveText([
    '20,80 m',
    '48,10 m',
    '20,80 m',
    '48,10 m',
  ]);
  await expect(page.getByTestId('kat')).toHaveText(['90°', '90°', '90°', '90°']);
  await expect(page.getByTestId('pole-dzialki')).toHaveText('pole 1000,48 m²');
});

for (const [nazwa, granica] of Object.entries(DZIALKI)) {
  test(`${nazwa}: etykiety nie nachodzą na linie ani na siebie przy żadnym przybliżeniu`, async ({
    page,
    isMobile,
  }) => {
    if (nazwa !== 'demo') await otworzDzialke(page, granica);
    const sprawdz = async (opis: string, wymagajWidocznych = true) => {
      const k = await kontrola(page);
      expect(k.bledy, opis).toEqual([]);
      if (wymagajWidocznych)
        expect(k.widoczne, `${opis}: coś musi być widoczne`).toBeGreaterThan(0);
    };
    await sprawdz('dopasowany widok');

    // Przybliżanie w stronę pierwszego wierzchołka — jego boki zostają w widoku.
    const rzut = page.getByTestId('rzut');
    for (let krok = 1; krok <= 6; krok++) {
      if (isMobile) {
        await page.getByRole('button', { name: 'Przybliż' }).click();
      } else {
        const box = await page.getByTestId('dzialka').boundingBox();
        const obszar = await rzut.boundingBox();
        if (!box || !obszar) throw new Error('brak rzutu');
        // Lewy dolny róg działki (pierwszy wierzchołek), przycięty do widoku.
        const x = Math.max(obszar.x + 5, box.x + 3);
        const y = Math.min(obszar.y + obszar.height - 5, box.y + box.height - 3);
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, -300);
      }
      // Na telefonie przybliżamy wokół środka — po kilku krokach boki mogą wyjść z widoku.
      await sprawdz(`po ${krok} przybliżeniach`, !isMobile || krok <= 2);
    }

    await page.getByRole('button', { name: 'Dopasuj widok' }).click();
    for (let krok = 1; krok <= 20; krok++) {
      await page.getByRole('button', { name: 'Oddal' }).click();
      await sprawdz(`po ${krok} oddaleniach`, false);
    }
    // Przy dużym oddaleniu etykiety się nie mieszczą — są ukryte, a nie nałożone.
    await expect(page.getByTestId('etykieta-wymiaru')).toHaveCount(0);
    await expect(page.getByTestId('kat')).toHaveCount(0);
  });
}
