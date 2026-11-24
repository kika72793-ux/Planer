import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Budynek } from '@/projekt/obiekty';
import { zastosuj } from '@/projekt/operacje';
import {
  DOMYSLNY_OTWOR,
  nazwaSciany,
  nazwyScian,
  noweIdOtworu,
  operacjaDodajOtwor,
  operacjaUsunOtwor,
  operacjaZmienOtwor,
  wolneMiejsce,
} from '@/projekt/otwory';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { obrysL } from '@/projekt/obrys';
import { dlugoscSciany, scianyDomu } from '@/projekt/sciany';

/** Ściany prostokąta (ADR-020): 0 = S, 1 = E, 2 = N, 3 = W. */
const BOKI_PROSTOKATA = [0, 1, 2, 3] as const;

const CZAS = new Date('2026-10-28T12:00:00.000Z');
const dom = (p: Projekt = projektDemo()) => p.objects[0] as Budynek;

function ok(p: Projekt, op: Operacja): Projekt {
  const w = zastosuj(p, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

describe('otwory (E2-08)', () => {
  it('kryterium: usunięcie ostatniego otworu ze ściany zmienia flagę „z otworami” na false', () => {
    const p = projektDemo();
    expect(scianyDomu(dom(p)).find((s) => s.bok === 2)?.zOtworami).toBe(true);
    const po = ok(p, operacjaUsunOtwor(dom(p), 'drzwi-1'));
    expect(scianyDomu(dom(po)).find((s) => s.bok === 2)?.zOtworami).toBe(false);
  });

  it('dodanie okna: wartości domyślne, id „okno-1”, pierwsze wolne miejsce', () => {
    const op = operacjaDodajOtwor(dom(), 0, 'window');
    expect(op).toEqual({
      ok: true,
      wartosc: {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 0,
        // Nowy otwór w domu — na parterze (ADR-039).
        opening: {
          id: 'okno-1',
          kind: 'window',
          at: 0,
          ...DOMYSLNY_OTWOR.window,
          floor: 'dom-1-parter',
        },
      },
    });
    // Na ścianie 2 (N) są drzwi 5,00–6,00 m od jej początku (narożnik wschodni): pierwsze
    // wolne miejsce to 0.
    const n = operacjaDodajOtwor(dom(), 2, 'door');
    expect(
      n.ok && n.wartosc.type === 'setOpening' && [n.wartosc.opening.id, n.wartosc.opening.at],
    ).toEqual(['drzwi-2', 0]);
  });

  it('wolne miejsce: kolejne okna obok siebie, brak miejsca, wyśrodkowanie na kliknięciu', () => {
    let p = projektDemo();
    for (let i = 0; i < 8; i++) {
      const op = operacjaDodajOtwor(dom(p), 0, 'window');
      if (!op.ok) break;
      p = ok(p, op.wartosc);
    }
    // Ściana 10 m: 8 okien po 1,20 m = 9,60 m.
    expect(scianyDomu(dom(p))[0]?.otwory.map((o) => o.otwor.at)).toEqual([
      0, 1200, 2400, 3600, 4800, 6000, 7200, 8400,
    ]);
    expect(operacjaDodajOtwor(dom(p), 0, 'window')).toEqual({
      ok: false,
      blad: 'Na tej ścianie nie ma miejsca na nowy otwór',
    });
    expect(wolneMiejsce(dom(), 1, 1200, 5003)).toBe(4400);
    expect(wolneMiejsce(dom(), 1, 1200, 100)).toBe(0);
    expect(wolneMiejsce(dom(), 1, 1200, 9990)).toBe(8800);
    expect(wolneMiejsce(dom(), 2, 1200, 4500)).toBeNull();
    expect(wolneMiejsce(dom(), 2, 20_000)).toBeNull();
  });

  it('zmiana i usunięcie; zmiana nieistniejącego — powód', () => {
    const z = operacjaZmienOtwor(dom(), 'drzwi-1', { width: 1100, sill: 0 });
    expect(z.ok && z.wartosc).toEqual({
      type: 'setOpening',
      objectId: 'dom-1',
      side: 2,
      opening: {
        id: 'drzwi-1',
        kind: 'door',
        at: 5000,
        width: 1100,
        height: 2100,
        sill: 0,
        floor: 'dom-1-parter',
      },
    });
    expect(operacjaZmienOtwor(dom(), 'nie-ma', {}).ok).toBe(false);
  });

  it('niska ściana (altana jako budynek gospodarczy 2,00 m) — drzwi domyślne się nie mieszczą', () => {
    const b = { ...obiektDomyslny('outbuilding', 'b'), height: 2000 };
    expect(operacjaDodajOtwor(b, 0, 'door').ok).toBe(false);
  });

  it('otwór garażu nie ma kondygnacji; w domu bez parteru — pierwsza kondygnacja (ADR-039)', () => {
    const g = operacjaDodajOtwor(obiektDomyslny('garage', 'g'), 0, 'door');
    expect(g.ok && g.wartosc.type === 'setOpening' && 'floor' in g.wartosc.opening).toBe(false);
    const d = obiektDomyslny('house', 'd');
    const bezParteru = { ...d, floors: d.floors.map((f) => ({ ...f, kind: 'upper' as const })) };
    const w = operacjaDodajOtwor(bezParteru, 0, 'door');
    expect(w.ok && w.wartosc.type === 'setOpening' && w.wartosc.opening.floor).toBe('d-parter');
    const bezKondygnacji = operacjaDodajOtwor({ ...d, floors: [] }, 0, 'door');
    expect(
      bezKondygnacji.ok &&
        bezKondygnacji.wartosc.type === 'setOpening' &&
        'floor' in bezKondygnacji.wartosc.opening,
    ).toBe(false);
  });

  it('identyfikatory unikalne z oknami dachowymi; nazwa ściany z kierunkiem geograficznym', () => {
    const b = {
      ...dom(),
      roof: {
        ...dom().roof,
        windows: [
          { id: 'okno-1', pos: [0, 0] as [number, number], size: [500, 500] as [number, number] },
        ],
      },
    };
    expect(noweIdOtworu(b, 'window')).toBe('okno-2');
    // E2-11 (ADR-020): nazwy z kierunku geograficznego, bez litery strony (świadoma zmiana).
    expect(nazwaSciany(dom(), 0, 0)).toBe('ściana południowa');
    // Północ na lokalnej osi +x: ściana 0 (normalna −y) patrzy na wschód.
    expect(nazwaSciany(dom(), 0, 9000)).toBe('ściana wschodnia');
    expect(nazwaSciany(dom(), 7, 0)).toBe('ściana 7');
  });

  describe('przypadki brzegowe', () => {
    const pusty = (rozmiar: [number, number] = [10_000, 8000], wysokosc = 3000): Budynek => ({
      ...(obiektDomyslny('house', 'dom-1') as Budynek),
      size: rozmiar,
      height: wysokosc,
      walls: [],
    });

    it('wolneMiejsce: kliknięcie przy krawędziach dosuwa otwór do narożnika (do 1 cm)', () => {
      const b = pusty();
      expect(wolneMiejsce(b, 0, 1200, 0)).toBe(0);
      expect(wolneMiejsce(b, 0, 1200, 599)).toBe(0);
      expect(wolneMiejsce(b, 0, 1200, 10_000)).toBe(8800);
      expect(wolneMiejsce(b, 0, 1200, 100_000)).toBe(8800);
      expect(wolneMiejsce(b, 0, 1200, -500)).toBe(0);
      // Ściana E ma długość równą głębokości (8 m).
      expect(wolneMiejsce(b, 1, 1200, 8000)).toBe(6800);
    });

    it('wolneMiejsce: zaokrąglenie do 1 cm i otwór równy długości ściany', () => {
      const b = pusty();
      expect(wolneMiejsce(b, 0, 1200, 5004)).toBe(4400);
      expect(wolneMiejsce(b, 0, 1200, 5006)).toBe(4410);
      expect(wolneMiejsce(b, 0, 10_000)).toBe(0);
      expect(wolneMiejsce(b, 0, 10_001)).toBeNull();
      expect(wolneMiejsce(b, 0, 10_000, 3000)).toBe(0);
    });

    it('wolneMiejsce: stykanie się otworów jest dozwolone, nachodzenie nie; „pomin” zwalnia miejsce', () => {
      // drzwi-1 przesunięte na 4000–5000 od początku ściany 2 (N).
      const b: Budynek = {
        ...dom(),
        walls: [
          {
            side: 2,
            openings: [
              {
                id: 'drzwi-1',
                kind: 'door',
                at: 4000,
                width: 1000,
                height: 2100,
                floor: 'dom-1-parter',
              },
            ],
          },
        ],
      };
      expect(wolneMiejsce(b, 2, 1000, 3500)).toBe(3000); // kończy się dokładnie na 4000
      expect(wolneMiejsce(b, 2, 1000, 6500)).toBe(6000); // zaczyna się dokładnie na 5000
      expect(wolneMiejsce(b, 2, 1000, 3510)).toBeNull();
      expect(wolneMiejsce(b, 2, 1000, 4500)).toBeNull();
      expect(wolneMiejsce(b, 2, 1000, 4500, 'drzwi-1')).toBe(4000);
      // Pierwsze wolne miejsce za otworem, gdy przed nim za ciasno.
      expect(wolneMiejsce(b, 2, 4500)).toBe(5000);
      expect(wolneMiejsce(b, 2, 5001)).toBeNull();
    });

    it('operacjaDodajOtwor: puste miejsce przy kliknięciu w zajęte ma powód „już otwór”', () => {
      expect(operacjaDodajOtwor(dom(), 2, 'window', 4500)).toEqual({
        ok: false,
        blad: 'W tym miejscu jest już otwór',
      });
    });

    it('ściana krótsza niż otwór domyślny: brak miejsca', () => {
      const b = pusty([1100, 1100]);
      expect(operacjaDodajOtwor(b, 0, 'window').ok).toBe(false);
      expect(operacjaDodajOtwor(b, 0, 'door').ok).toBe(true);
    });

    it('niskie ściany: okno 2,40 m i drzwi 2,10 m — granica wysokości ściany', () => {
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2400), 0, 'window').ok).toBe(true);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2399), 0, 'window').ok).toBe(false);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2100), 0, 'door').ok).toBe(true);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2099), 0, 'door').ok).toBe(false);
    });

    it('garaż (2,50 m): okno domyślne mieści się, parapet 1,20 m — nie; brama ze wzorca jest otworem', () => {
      const g = { ...obiektDomyslny('garage', 'garaz-1') } as Budynek;
      expect(g.height).toBe(2500);
      const op = operacjaDodajOtwor(g, 2, 'window');
      expect(op.ok).toBe(true);
      const p: Projekt = { ...projektDemo(), objects: [g] };
      const po = ok(p, op.ok ? op.wartosc : (undefined as never));
      const z = operacjaZmienOtwor(po.objects[0] as Budynek, 'okno-1', { sill: 1200 });
      expect(z.ok).toBe(true);
      // Zmiana przechodzi przez operację, ale walidacja schematu ją odrzuca.
      const w = zastosuj(po, z.ok ? z.wartosc : (undefined as never), CZAS);
      expect(w.ok).toBe(false);
      expect(!w.ok && w.blad.komunikaty.join(' ')).toContain('wyższy niż ściana');
    });

    it('usunięcie nieistniejącego otworu jest odrzucane przez operację', () => {
      const w = zastosuj(projektDemo(), operacjaUsunOtwor(dom(), 'nie-ma'), CZAS);
      expect(w.ok).toBe(false);
    });

    it('zmiana rodzaju zachowuje położenie i wymiary; nieistniejąca ściana w pliku = brak otworów', () => {
      const po = ok(projektDemo(), {
        ...(operacjaZmienOtwor(dom(), 'drzwi-1', { kind: 'window' }) as { wartosc: Operacja })
          .wartosc,
      });
      expect(scianyDomu(dom(po))[2]?.otwory[0]?.otwor).toMatchObject({
        id: 'drzwi-1',
        kind: 'window',
        at: 5000,
        width: 1000,
      });
      // Ściana 0 (S) nie ma wpisu w pliku, a mimo to jest w wyniku, bez otworów.
      expect(scianyDomu(dom())[0]).toMatchObject({ bok: 0, zOtworami: false, otwory: [] });
    });

    it('zmiana poza ścianą / z nachodzeniem przechodzi operację, ale walidacja ją odrzuca', () => {
      let p = projektDemo();
      p = ok(p, (operacjaDodajOtwor(dom(p), 0, 'window') as { wartosc: Operacja }).wartosc);
      p = ok(p, (operacjaDodajOtwor(dom(p), 0, 'window') as { wartosc: Operacja }).wartosc);
      const poza = operacjaZmienOtwor(dom(p), 'okno-2', { at: 9500 });
      const nachodzi = operacjaZmienOtwor(dom(p), 'okno-2', { at: 600 });
      for (const [op, tekst] of [
        [poza, 'poza ścianę'],
        [nachodzi, 'nachodzą'],
      ] as const) {
        const w = zastosuj(p, op.ok ? op.wartosc : (undefined as never), CZAS);
        expect(w.ok).toBe(false);
        expect(!w.ok && w.blad.komunikaty.join(' ')).toContain(tekst);
      }
    });
  });

  describe('własności (fast-check)', () => {
    const budynekArb = fc.record({
      szer: fc.integer({ min: 1500, max: 20_000 }),
      gl: fc.integer({ min: 1500, max: 20_000 }),
      rot: fc.integer({ min: 0, max: 35_999 }),
      wysokosc: fc.integer({ min: 2000, max: 4000 }),
    });
    const krokArb = fc.record({
      bok: fc.constantFrom(...BOKI_PROSTOKATA),
      rodzaj: fc.constantFrom('window' as const, 'door' as const),
      srodek: fc.option(fc.integer({ min: -2000, max: 22_000 }), { nil: undefined }),
    });

    it('każdy dodany otwór przechodzi walidację; otwory nie nachodzą na siebie i mieszczą się w ścianie', () => {
      fc.assert(
        fc.property(budynekArb, fc.array(krokArb, { maxLength: 30 }), (cfg, kroki) => {
          const b: Budynek = {
            ...(obiektDomyslny('house', 'dom-1') as Budynek),
            size: [cfg.szer, cfg.gl],
            rot: cfg.rot,
            height: cfg.wysokosc,
            walls: [],
          };
          let p: Projekt = { ...projektDemo(), objects: [b] };
          const idy = new Set<string>();
          for (const k of kroki) {
            const op = operacjaDodajOtwor(dom(p), k.bok, k.rodzaj, k.srodek);
            if (!op.ok) continue;
            const w = zastosuj(p, op.wartosc, CZAS);
            // Operacja z „ok” zawsze jest poprawna dla schematu.
            expect(w.ok).toBe(true);
            if (!w.ok) return;
            p = w.wartosc.projekt;
            if (op.wartosc.type === 'setOpening') {
              expect(idy.has(op.wartosc.opening.id)).toBe(false);
              idy.add(op.wartosc.opening.id);
              if (k.srodek !== undefined) {
                const o = op.wartosc.opening;
                const dl = dlugoscSciany(dom(p), k.bok);
                const srodekOtworu = o.at + o.width / 2;
                const doKlikniecia = Math.abs(srodekOtworu - k.srodek);
                // Wyśrodkowany w kliknięciu (±5 mm), chyba że dosunięty do narożnika.
                if (o.at > 0 && o.at + o.width < dl) {
                  expect(doKlikniecia).toBeLessThanOrEqual(5);
                  expect(o.at % 10).toBe(0);
                }
              }
            }
          }
          for (const s of scianyDomu(dom(p))) {
            let koniec = 0;
            for (const { otwor } of s.otwory) {
              expect(otwor.at).toBeGreaterThanOrEqual(koniec);
              koniec = otwor.at + otwor.width;
              expect(koniec).toBeLessThanOrEqual(s.dlugosc);
              expect((otwor.sill ?? 0) + (otwor.height ?? 0)).toBeLessThanOrEqual(cfg.wysokosc);
            }
            // Flaga dla reguły 3 m / 4 m zgadza się z danymi.
            expect(s.zOtworami).toBe(s.otwory.length > 0);
            expect(s.zOtworami).toBe(
              (dom(p).walls.find((x) => x.side === s.bok)?.openings.length ?? 0) > 0,
            );
          }
        }),
        { numRuns: 150 },
      );
    });

    it('usuwanie wszystkich otworów ściany po kolei zawsze kończy się flagą false', () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...BOKI_PROSTOKATA),
          fc.integer({ min: 1, max: 8 }),
          (strona, ile) => {
            let p = projektDemo();
            for (let i = 0; i < ile; i++) {
              const op = operacjaDodajOtwor(dom(p), strona, 'window');
              if (op.ok) p = ok(p, op.wartosc);
            }
            const przed = scianyDomu(dom(p)).find((s) => s.bok === strona);
            for (const { otwor } of przed?.otwory ?? [])
              p = ok(p, operacjaUsunOtwor(dom(p), otwor.id));
            expect(scianyDomu(dom(p)).find((s) => s.bok === strona)?.zOtworami).toBe(false);
          },
        ),
        { numRuns: 60 },
      );
    });
  });

  describe('obrys wielokątny (E2-11, ADR-020)', () => {
    const plaski = { type: 'flat' as const, pitch: 0, overhang: 0, windows: [] };
    const zObrysem = (outline: [number, number][], size: [number, number]): Budynek => ({
      ...(obiektDomyslny('house', 'dom-1') as Budynek),
      size,
      outline,
      roof: plaski,
      walls: [],
    });

    it('nazwy ścian „L”: dwie wschodnie i dwie północne dostają numer (2)', () => {
      const b = zObrysem(obrysL(12_000, 10_000, 5000, 4000), [12_000, 10_000]);
      expect(nazwyScian(b, 0)).toEqual([
        'ściana południowa',
        'ściana wschodnia (1)',
        'ściana północna (1)',
        'ściana wschodnia (2)',
        'ściana północna (2)',
        'ściana zachodnia',
      ]);
      expect(nazwaSciany(b, 3, 0)).toBe('ściana wschodnia (2)');
      // Obrót o 90°: ściana 3 patrzy na północ.
      expect(nazwaSciany({ ...b, rot: 9000 }, 3, 0)).toBe('ściana północna (2)');
    });

    it('wolneMiejsce na ścianie ukośnej: długość rzeczywista, `at` całkowite', () => {
      // Trójkąt prostokątny 3 × 3 m: ściana 1 ma √2 · 3000 ≈ 4242,64 mm.
      const b = zObrysem(
        [
          [0, 0],
          [3000, 0],
          [0, 3000],
        ],
        [3000, 3000],
      );
      expect(dlugoscSciany(b, 1)).toBeCloseTo(4242.640687, 5);
      expect(wolneMiejsce(b, 1, 1200)).toBe(0);
      expect(wolneMiejsce(b, 1, 1200, 100_000)).toBe(3042);
      expect(wolneMiejsce(b, 1, 4242)).toBe(0);
      expect(wolneMiejsce(b, 1, 4243)).toBeNull();
      const op = operacjaDodajOtwor(b, 1, 'window', 100_000);
      expect(op.ok && op.wartosc.type === 'setOpening' && op.wartosc.opening.at).toBe(3042);
      const p: Projekt = { ...projektDemo(), objects: [b] };
      const po = ok(p, op.ok ? op.wartosc : (undefined as never));
      expect(scianyDomu(dom(po))[1]?.otwory[0]?.otwor.at).toBe(3042);
    });
  });
});
