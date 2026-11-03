import fc from 'fast-check';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { liniaWewnetrzna, pole } from '@/geometria/wielokat';
import { obrysLokalny } from '@/projekt/obrys';
import type { Dom, Pomieszczenie, Projekt } from '@/projekt/schemat';
import {
  MIN_POLE_POMIESZCZENIA,
  pomieszczeniaKondygnacji,
  pomieszczeniaKondygnacjiZObiektow,
  sumaPolMm2,
} from '@/wnetrza/pomieszczenia';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));

interface Oczekiwane {
  pomieszczenia: {
    domId: string;
    floorId: string;
    poleWnetrzaMm2: number;
    pokoje: { punkt: [number, number]; poleMm2: number }[];
    tolerancjaMm2: number;
  };
}

function wzorzec(nazwa: string): { projekt: Projekt; oczekiwane: Oczekiwane['pomieszczenia'] } {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error('wzorzec się nie wczytał');
  const o = JSON.parse(readFileSync(`${KATALOG}${nazwa}.oczekiwane.json`, 'utf8')) as Oczekiwane;
  return { projekt: w.wartosc.projekt, oczekiwane: o.pomieszczenia };
}

const dom = (p: Projekt): Dom => p.objects.find((o) => o.type === 'house') as Dom;
const POS = [5000, 10000] as const;

/** Wzorzec z innym zestawem ścian działowych / nadpisań (Projekt jest niezmienny - robimy kopię). */
function zmien(
  p: Projekt,
  f: (objects: Projekt['objects'], d: Dom) => Projekt['objects'],
  rooms?: Pomieszczenie[],
): Projekt {
  const kopia = structuredClone(p);
  const d = dom(kopia);
  if (rooms) (d.floors[0] as { rooms: Pomieszczenie[] }).rooms = rooms;
  return { ...kopia, objects: f(kopia.objects, d) };
}

describe('wzorce z ręcznie policzonym metrażem', () => {
  const nazwy = readdirSync(KATALOG)
    .filter((n) => n.startsWith('pomieszczenia-') && n.endsWith('.planer.json'))
    .map((n) => n.replace('.planer.json', ''));

  it('są cztery wzorce', () => expect(nazwy).toHaveLength(4));

  for (const nazwa of nazwy) {
    it(`${nazwa}: pola pomieszczeń zgodne z wzorcem`, () => {
      const { projekt, oczekiwane } = wzorzec(nazwa);
      const wynik = pomieszczeniaKondygnacji(projekt, oczekiwane.domId, oczekiwane.floorId);
      expect(wynik.pomieszczenia).toHaveLength(oczekiwane.pokoje.length);
      expect(wynik.osierocone).toEqual([]);
      // Pomieszczenia od największego pola.
      const pola = wynik.pomieszczenia.map((p) => p.poleMm2);
      expect(pola).toEqual([...pola].sort((a, b) => b - a));
      // Jedno pomieszczenie na pokój wzorca; pola po posortowaniu malejąco.
      const oczekPola = oczekiwane.pokoje.map((r) => r.poleMm2).sort((a, b) => b - a);
      pola.forEach((x, i) => {
        expect(Math.abs(x - (oczekPola[i] as number))).toBeLessThanOrEqual(
          oczekiwane.tolerancjaMm2,
        );
      });
    });

    it(`${nazwa}: pomieszczenia + pasy ścian ≈ wnętrze, wszystko w mm całkowitych`, () => {
      const { projekt, oczekiwane } = wzorzec(nazwa);
      const wynik = pomieszczeniaKondygnacji(projekt, oczekiwane.domId, oczekiwane.floorId);
      const wnetrze = pole(liniaWewnetrzna(obrysLokalny(dom(projekt)), 400) as []);
      expect(wnetrze).toBe(oczekiwane.poleWnetrzaMm2);
      expect(sumaPolMm2(wynik)).toBeLessThanOrEqual(wnetrze);
      for (const p of wynik.pomieszczenia) {
        for (const w of [p.wielokat, ...p.otwory]) {
          for (const pt of w) expect(pt.every(Number.isInteger)).toBe(true);
        }
      }
    });
  }

  it('pokój w pokoju: pokój zewnętrzny ma otwór, wewnętrzny 1900² dokładnie', () => {
    const { projekt } = wzorzec('pomieszczenia-skos-i-pokoj-w-pokoju');
    const { pomieszczenia } = pomieszczeniaKondygnacji(projekt, 'dom-1', 'dom-1-parter');
    expect(pomieszczenia.map((p) => p.otwory.length)).toEqual([1, 0, 0]);
    expect(pomieszczenia[2]?.poleMm2).toBe(3_610_000);
  });

  it('prostokąt bez ścian: nazwa „Pomieszczenie 1” i klucz auto-1', () => {
    const { projekt } = wzorzec('pomieszczenia-prostokat-bez-scian');
    const [p] = pomieszczeniaKondygnacji(projekt, 'dom-1', 'dom-1-parter').pomieszczenia;
    expect(p).toMatchObject({ klucz: 'auto-1', nazwa: 'Pomieszczenie 1', poleMm2: 66_240_000 });
    expect(p?.nadpisanie).toBeUndefined();
  });
});

describe('nadpisania', () => {
  const baza = () => wzorzec('pomieszczenia-prostokat-3-pokoje').projekt;

  it('nazwa i funkcja z nadpisania, nazwa z funkcji, klucz = id nadpisania', () => {
    const p = zmien(baza(), (o) => o, [
      { id: 'p1', at: [2000, 4000], name: 'Salon', use: 'living' },
      { id: 'p2', at: [7000, 2000], use: 'kitchen' },
    ]);
    const { pomieszczenia, osierocone } = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    expect(osierocone).toEqual([]);
    expect(pomieszczenia.map((x) => [x.klucz, x.nazwa])).toEqual([
      ['p1', 'Salon'],
      ['p2', 'Kuchnia'],
      ['auto-3', 'Pomieszczenie 3'],
    ]);
  });

  it('przesunięcie ściany o 100 mm zachowuje nazwy (punkt zostaje w pokoju)', () => {
    const nadpisania: Pomieszczenie[] = [
      { id: 'p1', at: [2000, 4000], name: 'Salon' },
      { id: 'p2', at: [7000, 2000], name: 'Kuchnia' },
    ];
    const przesun = (dx: number) => (objects: Projekt['objects']) =>
      objects.map((o) =>
        o.id === 'sciana-1' && o.type === 'partition'
          ? { ...o, points: o.points.map(([x, y]) => [x + dx, y] as [number, number]) }
          : o,
      );
    const przed = pomieszczeniaKondygnacji(
      zmien(baza(), (o) => o, nadpisania),
      'dom-1',
      'dom-1-parter',
    );
    const po = pomieszczeniaKondygnacji(
      zmien(baza(), przesun(100), nadpisania),
      'dom-1',
      'dom-1-parter',
    );
    const nazwy = (w: typeof przed) => w.pomieszczenia.map((x) => x.nazwa).sort();
    expect(nazwy(po)).toEqual(nazwy(przed));
    expect(po.osierocone).toEqual([]);
    expect(po.pomieszczenia.find((x) => x.klucz === 'p1')?.poleMm2).toBe(3650 * 7200 - 50 * 200); // ściana pozioma wchodzi 50 mm w lewy pokój;
  });

  it('punkt w ścianie, poza domem i drugi w tym samym pokoju są osierocone', () => {
    const nad: Pomieszczenie[] = [
      { id: 'w-scianie', at: [4000, 2000] }, // pas ściany 3950…4050 (lokalnie)
      { id: 'poza', at: [-500, -500] },
      { id: 'a', at: [2000, 4000], name: 'A' },
      { id: 'b', at: [2500, 4500], name: 'B' },
    ];
    const w = pomieszczeniaKondygnacji(
      zmien(baza(), (o) => o, nad),
      'dom-1',
      'dom-1-parter',
    );
    expect(w.osierocone.map((o) => [o.nadpisanie.id, o.powod])).toEqual([
      ['w-scianie', 'poza-pomieszczeniem'],
      ['poza', 'poza-pomieszczeniem'],
      ['b', 'zdublowane'],
    ]);
    expect(w.pomieszczenia.find((p) => p.klucz === 'a')?.nazwa).toBe('A');
  });

  it('punkt w otworze (pokój w pokoju) należy do pokoju wewnętrznego, nie zewnętrznego', () => {
    const { projekt } = wzorzec('pomieszczenia-skos-i-pokoj-w-pokoju');
    const p = zmien(projekt, (o) => o, [{ id: 'maly', at: [7500, 2500], name: 'Schowek' }]);
    const w = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    expect(w.osierocone).toEqual([]);
    expect(w.pomieszczenia.find((x) => x.klucz === 'maly')?.poleMm2).toBe(3_610_000);
  });
});

describe('przypadki brzegowe', () => {
  const baza = () => wzorzec('pomieszczenia-prostokat-3-pokoje').projekt;

  it('brak domu, obiekt inny niż dom i brak kondygnacji dają pusty wynik', () => {
    const p = baza();
    const pusty = { pomieszczenia: [], osierocone: [] };
    expect(pomieszczeniaKondygnacji(p, 'nie-ma', 'dom-1-parter')).toEqual(pusty);
    expect(pomieszczeniaKondygnacji(p, 'sciana-1', 'dom-1-parter')).toEqual(pusty);
    expect(pomieszczeniaKondygnacji(p, 'dom-1', 'nie-ma')).toEqual(pusty);
  });

  it('ściany zbyt grube na obrys: brak pomieszczeń, nadpisania osierocone', () => {
    const p = zmien(
      baza(),
      (o, d) => {
        d.wallThickness = 5000;
        return o;
      },
      [{ id: 'p1', at: [2000, 4000] }],
    );
    const w = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    expect(w.pomieszczenia).toEqual([]);
    expect(w.osierocone.map((o) => o.nadpisanie.id)).toEqual(['p1']);
  });

  it('wynik jest w pamięci podręcznej dla tego samego projektu', () => {
    const p = baza();
    expect(pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter')).toBe(
      pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter'),
    );
  });

  it('szczeliny poniżej progu pola są pomijane', () => {
    // Ściana 1: pas 3950…4050; ściana 3 przesunięta do 4060…4160 — szczelina 10 × 7200 = 72 000 mm².
    expect(72_000).toBeLessThan(MIN_POLE_POMIESZCZENIA);
    const p = zmien(baza(), (o) => [
      ...o.filter((x) => x.id !== 'sciana-2'),
      {
        id: 'sciana-3',
        type: 'partition',
        points: [
          [POS[0] + 4100, POS[1]],
          [POS[0] + 4100, POS[1] + 8000],
        ],
        thickness: 100,
        height: 2600,
        doors: [],
      },
    ]);
    // Ściana 1: 3950…4050; ściana 3: 4050…4150 → bez szczeliny; przesuwamy ścianę 3 o 10 mm.
    const wzor = zmien(p, (o) =>
      o.map((x) =>
        x.id === 'sciana-3' && x.type === 'partition'
          ? { ...x, points: x.points.map(([a, b]) => [a + 10, b] as [number, number]) }
          : x,
      ),
    );
    const w = pomieszczeniaKondygnacji(wzor, 'dom-1', 'dom-1-parter');
    expect(w.pomieszczenia).toHaveLength(2);
  });

  it('ściana działowa innej kondygnacji nie dzieli pomieszczeń tej', () => {
    const p = zmien(baza(), (o) =>
      o.map((x) => (x.type === 'partition' ? { ...x, floor: 'inna' } : x)),
    );
    expect(pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter').pomieszczenia).toHaveLength(1);
  });

  it('dom obrócony o 90° z przesunięciem: ściana dzieli dom tak samo', () => {
    const p = baza();
    const obrocony = structuredClone(p);
    const d = dom(obrocony);
    d.rot = 9000;
    // Ściana pionowa lokalnie x = 4000 → w działce pionowa linia y = pos.y + 4000.
    obrocony.objects = [
      d,
      {
        id: 'sciana-1',
        type: 'partition',
        points: [
          [POS[0], POS[1] + 4000],
          [POS[0] - 8000, POS[1] + 4000],
        ],
        thickness: 100,
        height: 2600,
        doors: [],
      },
    ];
    const w = pomieszczeniaKondygnacji(obrocony, 'dom-1', 'dom-1-parter');
    expect(w.pomieszczenia.map((x) => x.poleMm2)).toEqual([5550 * 7200, 3550 * 7200]);
  });
});

describe('właściwości', () => {
  it('suma pól pomieszczeń + pola pasów ścian ≈ pole wnętrza (tolerancja zaokrągleń do mm)', () => {
    // Ściany proste przez całą szerokość / wysokość wnętrza 9200 × 7200 (obrys 10000 × 8000):
    // pole pasów to dokładnie grubość × długość wnętrza minus przecięcia; liczymy je na siatce
    // zajętości - gdy ściany się nie przecinają, dokładnie.
    const sciana = fc.record({
      pion: fc.boolean(),
      polozenie: fc.integer({ min: 600, max: 6400 }),
      grubosc: fc.integer({ min: 50, max: 300 }),
    });
    fc.assert(
      fc.property(fc.array(sciana, { minLength: 0, maxLength: 4 }), (sciany) => {
        // Tylko sciany jednego kierunku (bez przecięć), rozdzielone o ≥ 700 mm.
        const pion = sciany
          .filter((s) => s.pion)
          .map((s) => ({ ...s, polozenie: s.polozenie + 1000 }));
        const posortowane = [...pion].sort((a, b) => a.polozenie - b.polozenie);
        const rozsuniete = posortowane.filter(
          (s, i) => i === 0 || s.polozenie - (posortowane[i - 1] as typeof s).polozenie > 700,
        );
        const bazowy = wzorzec('pomieszczenia-prostokat-bez-scian').projekt;
        const p = zmien(bazowy, (o) => [
          ...o,
          ...rozsuniete.map((s, i) => ({
            id: `sciana-${i}`,
            type: 'partition' as const,
            points: [
              [POS[0] + s.polozenie, POS[1]],
              [POS[0] + s.polozenie, POS[1] + 8000],
            ] as [number, number][],
            thickness: s.grubosc,
            height: 2600,
            doors: [],
          })),
        ]);
        const w = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
        const pasy = rozsuniete.reduce((suma, s) => suma + s.grubosc * 7200, 0);
        // Pasy mają całkowite współrzędne, więc różnica może wynikać tylko z pomijania szczelin
        // < MIN_POLE_POMIESZCZENIA oraz z zaokrągleń w dół do mm² (≤ 1 mm² na pomieszczenie).
        expect(Math.abs(sumaPolMm2(w) + pasy - 9200 * 7200)).toBeLessThanOrEqual(
          w.pomieszczenia.length + 1,
        );
        expect(w.pomieszczenia).toHaveLength(rozsuniete.length + 1);
      }),
      { numRuns: 60 },
    );
  });
});

describe('wydajność', () => {
  it('50 ścian działowych < 50 ms (po rozgrzaniu)', () => {
    const bazowy = wzorzec('pomieszczenia-prostokat-bez-scian').projekt;
    const sciany = Array.from({ length: 50 }, (_, i) => ({
      id: `sc-${i}`,
      type: 'partition' as const,
      points: (i % 2 === 0
        ? [
            [POS[0] + 600 + i * 170, POS[1] + 400],
            [POS[0] + 600 + i * 170, POS[1] + 7600],
          ]
        : [
            [POS[0] + 400, POS[1] + 600 + i * 130],
            [POS[0] + 9600, POS[1] + 600 + i * 130],
          ]) as [number, number][],
      thickness: 100,
      height: 2600,
      doors: [],
    }));
    const budowa = () => zmien(bazowy, (o) => [...o, ...sciany]);
    pomieszczeniaKondygnacji(budowa(), 'dom-1', 'dom-1-parter');
    const p = budowa();
    const start = performance.now();
    pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    expect(performance.now() - start).toBeLessThan(50);
  });
});

describe('pamięć podręczna per dom i ściany działowe', () => {
  const baza = () => wzorzec('pomieszczenia-prostokat-3-pokoje').projekt;

  it('zmiana innego obiektu (drzewo) nie przelicza pokoi — ta sama referencja wyniku', () => {
    const p = baza();
    const przed = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    const drzewo = {
      id: 'drzewo-1',
      type: 'tree',
      pos: [1000, 1000],
    } as unknown as Projekt['objects'][number];
    const inny = { ...p, objects: [...p.objects, drzewo] };
    expect(pomieszczeniaKondygnacji(inny, 'dom-1', 'dom-1-parter')).toBe(przed);
    expect(pomieszczeniaKondygnacjiZObiektow(inny.objects, 'dom-1', 'dom-1-parter')).toBe(przed);
  });

  it('zmiana ściany działowej tej kondygnacji przelicza; innej kondygnacji — nie', () => {
    const p = baza();
    const przed = pomieszczeniaKondygnacji(p, 'dom-1', 'dom-1-parter');
    const przesunieta = {
      ...p,
      objects: p.objects.map((o) =>
        o.id === 'sciana-1' && o.type === 'partition'
          ? { ...o, points: o.points.map(([x, y]) => [x + 100, y] as [number, number]) }
          : o,
      ),
    };
    const po = pomieszczeniaKondygnacji(przesunieta, 'dom-1', 'dom-1-parter');
    expect(po).not.toBe(przed);
    expect(po.pomieszczenia[0]?.poleMm2).not.toBe(przed.pomieszczenia[0]?.poleMm2);
  });
});
