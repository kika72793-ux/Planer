import { expect, test, type Page } from '@playwright/test';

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

/** Sprawdza w przeglądarce, że żadna widoczna etykieta nie nachodzi na linie ani na inne etykiety. */
async function kolizjeEtykiet(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    type P = [number, number];
    type Prost = { x0: number; y0: number; x1: number; y1: number };
    const svg = document.querySelector('[data-testid="rzut"] svg');
    if (!svg) return ['brak svg'];
    const o = svg.getBoundingClientRect();
    const naEkranie = (r: DOMRect): Prost => ({
      x0: r.left - o.left,
      y0: r.top - o.top,
      x1: r.right - o.left,
      y1: r.bottom - o.top,
    });
    const widoczny = (p: Prost) => p.x1 > 0 && p.y1 > 0 && p.x0 < o.width && p.y0 < o.height;
    const etykiety = [
      ...document.querySelectorAll<SVGTextElement>(
        '[data-testid="etykieta-wymiaru"], [data-testid="kat"]',
      ),
    ]
      .map((t) => ({ tekst: t.textContent ?? '', p: naEkranie(t.getBoundingClientRect()) }))
      .filter((e) => widoczny(e.p));

    const odcinki: [P, P, string][] = [];
    const d = document.querySelector('[data-testid="dzialka"]')?.getAttribute('d') ?? '';
    const pkt = [...d.matchAll(/[ML]([-\d.]+) ([-\d.]+)/g)].map(
      (m) => [Number(m[1]), Number(m[2])] as P,
    );
    pkt.forEach((p, i) => odcinki.push([p, pkt[(i + 1) % pkt.length] ?? p, 'granica']));
    document.querySelectorAll('[data-testid="wymiar"] line').forEach((l) => {
      const a = (n: string) => Number(l.getAttribute(n));
      odcinki.push([[a('x1'), a('y1')], [a('x2'), a('y2')], 'linia wymiarowa']);
    });

    // Odcinek przecina prostokąt (zmniejszony o 1 px — styk krawędzią nie jest nachodzeniem).
    const przecina = ([a, b]: [P, P], r: Prost) => {
      const q = { x0: r.x0 + 1, y0: r.y0 + 1, x1: r.x1 - 1, y1: r.y1 - 1 };
      for (let t = 0; t <= 1; t += 1 / 200) {
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        if (x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1) return true;
      }
      return false;
    };
    const bledy: string[] = [];
    for (const e of etykiety) {
      for (const [a, b, rodzaj] of odcinki) {
        if (przecina([a, b], e.p)) bledy.push(`„${e.tekst}” nachodzi na: ${rodzaj}`);
      }
    }
    etykiety.forEach((e, i) =>
      etykiety.slice(i + 1).forEach((f) => {
        const wspolne = e.p.x0 < f.p.x1 && f.p.x0 < e.p.x1 && e.p.y0 < f.p.y1 && f.p.y0 < e.p.y1;
        if (wspolne) bledy.push(`„${e.tekst}” nachodzi na „${f.tekst}”`);
      }),
    );
    return bledy;
  });
}

test('etykiety nie nachodzą na linie ani na siebie przy żadnym przybliżeniu', async ({ page }) => {
  const przybliz = page.getByRole('button', { name: 'Przybliż' });
  const oddal = page.getByRole('button', { name: 'Oddal' });
  expect(await kolizjeEtykiet(page)).toEqual([]);
  for (const krok of [1, 2, 4, 8, 16]) {
    for (let i = 0; i < krok; i++) await przybliz.click();
    expect(await kolizjeEtykiet(page), `po ${krok} przybliżeniach`).toEqual([]);
  }
  await page.getByRole('button', { name: 'Dopasuj widok' }).click();
  for (let i = 0; i < 12; i++) {
    await oddal.click();
    expect(await kolizjeEtykiet(page), `po ${i + 1} oddaleniach`).toEqual([]);
  }
  // Przy dużym oddaleniu etykiety się nie mieszczą — są ukryte, a nie nałożone.
  await expect(page.getByTestId('etykieta-wymiaru')).toHaveCount(0);
  await expect(page.getByTestId('kat')).toHaveCount(0);
});
