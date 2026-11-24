import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';
import { bledyDachu, obrysOkapu, wysokoscCalkowita, zakresWysokosciDachu } from '@/projekt/dach';
import type { Budynek } from '@/projekt/obiekty';
import { ObiektSchemat } from '@/projekt/schemat';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaBryly, obwiedniaSiatki } from '@/scena3d/siatka';
import { punktNaScene, srodekSceny } from '@/scena3d/uklad';
import { wczytajTekst } from '@/zapis/plik';
import { dom13, krawedzieOtwarte, trojkaty } from './pomocnicze-modele';

/*
 * E3-02, kryterium „wymiary w 3D zgadzają się z 2D”: obwiednie siatek wzorca `modele-3d` muszą
 * równać się wartościom policzonym ręcznie (`obwiednie3dMm` w pliku oczekiwanym), a dla
 * losowych domów — obwiedni obrysu okapu i pionowi [min(0, okap), wysokość całkowita].
 *
 * Tolerancje (siatka to Float32Array w metrach względem środka sceny):
 * - wzorzec: wynik zamieniamy z powrotem na mm; pojedyncze zaokrąglenie double → float32
 *   daje błąd ≤ pół ulp = 2^-24 · |v|, dla |v| < 32 m to < 1,9 · 10^-6 m (0,0019 mm; inżynier
 *   zgłosił ≈ 1e-6 m przy > 16 m). Wartości oczekiwane są zaokrąglone do 0,001 mm (±0,0005).
 *   Razem < 0,0025 mm, bierzemy 0,005 mm (5e-6 m) — ponad 1000 razy mniej niż 1 mm z kryterium;
 * - własność: błąd względny jeden ulp (2^-23 · max(|v|, 1) m), czyli dwukrotny zapas.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const TOLERANCJA_MM = 0.005;

interface Obwiednia3dMm {
  min: [number, number, number];
  max: [number, number, number];
}

const wczytaj = () => {
  const w = wczytajTekst(readFileSync(`${KATALOG}modele-3d.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  const oczekiwane = JSON.parse(readFileSync(`${KATALOG}modele-3d.oczekiwane.json`, 'utf8')) as {
    obwiednie3dMm: Record<string, Obwiednia3dMm>;
  };
  return { projekt: w.wartosc.projekt, oczekiwane: oczekiwane.obwiednie3dMm };
};

describe('wzorzec modele-3d: obwiednie 3D = wartości policzone ręcznie', () => {
  const { projekt, oczekiwane } = wczytaj();
  const srodek = srodekSceny(projekt.site.boundary);

  it('środek sceny to środek działki 40 × 50 m', () => {
    expect(srodek).toEqual([20000, 25000]);
  });

  it('oczekiwane obejmują dokładnie obiekty z modelem', () => {
    expect(Object.keys(oczekiwane).sort()).toEqual(projekt.objects.map((o) => o.id).sort());
  });

  it.each(Object.keys(oczekiwane))('%s', (id) => {
    const o = projekt.objects.find((x) => x.id === id);
    if (!o) throw new Error(`brak obiektu ${id}`);
    const s = siatkaObiektu(o, srodek);
    if (!s) throw new Error(`brak siatki ${id}`);
    const { min, max } = obwiedniaSiatki(s);
    // Scena (x, h, −y) → działka (x, y, h) w mm.
    const wmm: Obwiednia3dMm = {
      min: [min[0] * 1000 + srodek[0], -max[2] * 1000 + srodek[1], min[1] * 1000],
      max: [max[0] * 1000 + srodek[0], -min[2] * 1000 + srodek[1], max[1] * 1000],
    };
    const e = oczekiwane[id] as Obwiednia3dMm;
    for (const k of ['min', 'max'] as const)
      for (let i = 0; i < 3; i++)
        expect(
          Math.abs((wmm[k][i] as number) - (e[k][i] as number)),
          `${id} ${k}[${i}]`,
        ).toBeLessThan(TOLERANCJA_MM);
  });

  it('wzorzec pokrywa dachy płaski, jednospadowy, dwuspadowy i czterospadowy oraz obrót', () => {
    const typy = new Set(
      projekt.objects.flatMap((o) => ('roof' in o ? [`${o.type}:${o.roof.type}`] : [o.type])),
    );
    for (const t of ['house:gable', 'house:shed', 'house:hip', 'garage:flat', 'carport:flat'])
      expect(typy.has(t), t).toBe(true);
    expect(typy.has('gazebo:hip') && typy.has('fence')).toBe(true);
    expect(projekt.objects.find((o) => o.id === 'garaz-1')).toMatchObject({ rot: 3000 });
  });
});

// ---------------------------------------------------------------------------------------------
// Własność: losowy dom — obwiednia 3D = obrys okapu (rzut) i [min(0, okap), całkowita] (pion).
// ---------------------------------------------------------------------------------------------

const L_PUNKTY = (w: number, d: number, a: number, b: number) => [
  [0, 0],
  [w, 0],
  [w, b],
  [a, b],
  [a, d],
  [0, d],
];

const dach = fc.record({
  typ: fc.constantFrom('flat', 'shed', 'gable', 'hip'),
  spadek: fc.integer({ min: 0, max: 5 }),
  kalenica: fc.constantFrom('x', 'y'),
  nachylenie: fc.integer({ min: 0, max: 6000 }),
  okap: fc.integer({ min: 0, max: 1200 }),
});

const otwor = fc.record({
  bok: fc.integer({ min: 0, max: 5 }),
  rodzaj: fc.constantFrom('window', 'door'),
  at: fc.integer({ min: 0, max: 12000 }),
  szerokosc: fc.integer({ min: 600, max: 2400 }),
});

const pietro = fc.record({
  wysokosc: fc.integer({ min: 1800, max: 3200 }),
  strop: fc.integer({ min: 0, max: 400 }),
});

const schodyLosowe = fc.record({
  kind: fc.constantFrom('straight', 'l', 'winder'),
  width: fc.integer({ min: 600, max: 1200 }),
  risers: fc.integer({ min: 3, max: 16 }),
  going: fc.integer({ min: 200, max: 350 }),
  turn: fc.constantFrom('left', 'right'),
  podzial: fc.integer({ min: 0, max: 100 }),
  pos: fc.tuple(fc.integer({ min: 0, max: 8000 }), fc.integer({ min: 0, max: 8000 })),
  rot: fc.integer({ min: 0, max: 35999 }),
});

const losowyDom = fc
  .record({
    szerokosc: fc.integer({ min: 4000, max: 20000 }),
    glebokosc: fc.integer({ min: 4000, max: 20000 }),
    zL: fc.boolean(),
    ramie: fc.record({
      a: fc.integer({ min: 3000, max: 12000 }),
      b: fc.integer({ min: 3000, max: 12000 }),
    }),
    obrot: fc.integer({ min: 0, max: 35999 }),
    wysokosc: fc.integer({ min: 2000, max: 4000 }),
    pos: fc.tuple(fc.integer({ min: 0, max: 30000 }), fc.integer({ min: 0, max: 30000 })),
    dach,
    otwory: fc.array(otwor, { maxLength: 4 }),
    // Losowe kondygnacje (E13-01e): pusta lista = dawny dom parterowy; inaczej parter + 0–2 piętra.
    pietra: fc.array(pietro, { maxLength: 3 }),
    schody: fc.array(schodyLosowe, { maxLength: 2 }),
    skrzydla: fc.boolean(),
  })
  .map((r) => {
    const { szerokosc: w, glebokosc: d } = r;
    const outline = r.zL
      ? L_PUNKTY(w, d, Math.min(r.ramie.a, w - 3000), Math.min(r.ramie.b, d - 3000))
      : undefined;
    const liczbaBokow = outline ? 6 : 4;
    const walls = new Map<number, unknown[]>();
    r.otwory.forEach((x, i) => {
      const bok = x.bok % liczbaBokow;
      walls.set(bok, [
        ...(walls.get(bok) ?? []),
        {
          id: `o${i}`,
          kind: x.rodzaj,
          at: x.at,
          width: x.szerokosc,
          height: x.rodzaj === 'door' ? 2000 : 1200,
          sill: x.rodzaj === 'door' ? 0 : 800,
        },
      ]);
    });
    const roof: Record<string, unknown> = {
      type: r.dach.typ,
      pitch: r.dach.typ === 'flat' ? 0 : r.dach.nachylenie,
      overhang: r.dach.okap,
      windows: [],
    };
    if (r.dach.typ === 'shed') roof.fall = r.dach.spadek % liczbaBokow;
    if (r.dach.typ === 'gable') roof.ridge = r.dach.kalenica;
    return {
      id: 'dom-1',
      type: 'house',
      pos: r.pos,
      rot: r.obrot,
      size: [w, d],
      ...(outline ? { outline } : {}),
      height: r.wysokosc,
      roof,
      walls: [...walls].map(([side, openings]) => ({ side, openings })),
      pietra: r.pietra,
      schody: r.schody,
      skrzydla: r.skrzydla,
    };
  });

/** Dom poprawny wobec schematu i reguł dachu (typ dachu dozwolony dla obrysu, otwory w ścianach). */
const poprawnyDom = losowyDom
  .map((d) => ObiektSchemat.safeParse(dom13(d)))
  .filter((w) => w.success && bledyDachu(w.data as Budynek).length === 0)
  .map((w) => (w.success ? (w.data as Budynek) : (null as never)));

const SRODEK: Punkt = [20000, 25000];
const tolerancjaFloat32 = (v: number) => Math.max(Math.abs(v), 1) * 2 ** -23;

describe('generator domów (E13-01e)', () => {
  it('daje też domy wielokondygnacyjne z otworami na różnych kondygnacjach', () => {
    const domy = fc.sample(poprawnyDom, 300) as unknown as {
      floors: unknown[];
      walls: unknown[];
    }[];
    expect(domy.filter((d) => d.floors.length > 1).length).toBeGreaterThan(30);
    expect(domy.filter((d) => d.floors.length > 2).length).toBeGreaterThan(5);
    // Parter z losowymi schodami (E13-03d).
    const zeSchodami = domy.filter(
      (d) => ((d.floors[0] as { stairs: unknown[] }).stairs ?? []).length > 0,
    );
    expect(zeSchodami.length).toBeGreaterThan(10);
  });
});

describe('własność: obwiednia 3D losowego domu = wymiary 2D', () => {
  it('rzut = obrys okapu / 1000, pion = [min(0, okap), wysokość całkowita] / 1000', () => {
    fc.assert(
      fc.property(poprawnyDom, (dom) => {
        // Losowe schody mogą wystawać poza dom (to ostrzeżenie, nie błąd): obwiednię 2D ma bryła domu.
        const wDomu = dom as Extract<Budynek, { type: 'house' }>;
        const bezSchodow = {
          ...wDomu,
          floors: wDomu.floors.map((f) => ({ ...f, stairs: [] })),
        } as unknown as Budynek;
        const s = siatkaObiektu(bezSchodow, SRODEK);
        if (!s) throw new Error('brak siatki');
        // Skrzydła otwarte na zewnątrz wystają poza rzut — obwiednia bryły ich nie liczy.
        const { min, max } = obwiedniaBryly(s);
        const okap = obrysOkapu(dom);
        const { min: a, max: b } = obwiednia(okap);
        const dol = Math.min(0, zakresWysokosciDachu(dom).okap);
        const dolny = punktNaScene(a, SRODEK, dol);
        const gorny = punktNaScene(b, SRODEK, wysokoscCalkowita(dom));
        const oczekiwane = {
          min: [dolny[0], dolny[1], gorny[2]],
          max: [gorny[0], gorny[1], dolny[2]],
        };
        for (const k of ['min', 'max'] as const)
          for (let i = 0; i < 3; i++) {
            const e = oczekiwane[k][i] as number;
            const wynik = (k === 'min' ? min : max)[i] as number;
            expect(Math.abs(wynik - e), `${k}[${i}]`).toBeLessThanOrEqual(tolerancjaFloat32(e));
          }
      }),
      { numRuns: 300 },
    );
  });

  it('bryła ścian jest zamknięta (każda krawędź w dwóch trójkątach), bez NaN', () => {
    fc.assert(
      fc.property(poprawnyDom, (dom) => {
        const s = siatkaObiektu(dom, SRODEK);
        if (!s) throw new Error('brak siatki');
        expect(s.pozycje.every(Number.isFinite)).toBe(true);
        expect(krawedzieOtwarte(trojkaty(s, 'sciany'))).toEqual([]);
        // Stropy domów wielokondygnacyjnych to osobne, zamknięte bryły wewnątrz ścian.
        expect(krawedzieOtwarte(trojkaty(s, 'stropy'))).toEqual([]);
        // Schody (pełne stopnie) i skrzydła drzwi to osobne zamknięte bryły (E13-03d).
        expect(krawedzieOtwarte(trojkaty(s, 'schody'))).toEqual([]);
        expect(krawedzieOtwarte(trojkaty(s, 'skrzydla'))).toEqual([]);
      }),
      { numRuns: 300 },
    );
  });
});
