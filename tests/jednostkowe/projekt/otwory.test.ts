import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Budynek } from '@/projekt/obiekty';
import { zastosuj } from '@/projekt/operacje';
import {
  DOMYSLNY_OTWOR,
  nazwaSciany,
  noweIdOtworu,
  operacjaDodajOtwor,
  operacjaUsunOtwor,
  operacjaZmienOtwor,
  wolneMiejsce,
} from '@/projekt/otwory';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { dlugoscSciany, scianyDomu, STRONY_SCIAN } from '@/projekt/sciany';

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
    expect(scianyDomu(dom(p)).find((s) => s.strona === 'N')?.zOtworami).toBe(true);
    const po = ok(p, operacjaUsunOtwor(dom(p), 'drzwi-1'));
    expect(scianyDomu(dom(po)).find((s) => s.strona === 'N')?.zOtworami).toBe(false);
  });

  it('dodanie okna: wartości domyślne, id „okno-1”, pierwsze wolne miejsce', () => {
    const op = operacjaDodajOtwor(dom(), 'S', 'window');
    expect(op).toEqual({
      ok: true,
      wartosc: {
        type: 'setOpening',
        objectId: 'dom-1',
        side: 'S',
        opening: { id: 'okno-1', kind: 'window', at: 0, ...DOMYSLNY_OTWOR.window },
      },
    });
    // Na ścianie N są drzwi 4,00–5,00 m: pierwsze wolne miejsce od narożnika to 0.
    const n = operacjaDodajOtwor(dom(), 'N', 'door');
    expect(
      n.ok && n.wartosc.type === 'setOpening' && [n.wartosc.opening.id, n.wartosc.opening.at],
    ).toEqual(['drzwi-2', 0]);
  });

  it('wolne miejsce: kolejne okna obok siebie, brak miejsca, wyśrodkowanie na kliknięciu', () => {
    let p = projektDemo();
    for (let i = 0; i < 8; i++) {
      const op = operacjaDodajOtwor(dom(p), 'S', 'window');
      if (!op.ok) break;
      p = ok(p, op.wartosc);
    }
    // Ściana 10 m: 8 okien po 1,20 m = 9,60 m.
    expect(scianyDomu(dom(p))[0]?.otwory.map((o) => o.otwor.at)).toEqual([
      0, 1200, 2400, 3600, 4800, 6000, 7200, 8400,
    ]);
    expect(operacjaDodajOtwor(dom(p), 'S', 'window')).toEqual({
      ok: false,
      blad: 'Na tej ścianie nie ma miejsca na nowy otwór',
    });
    expect(wolneMiejsce(dom(), 'E', 1200, 5003)).toBe(4400);
    expect(wolneMiejsce(dom(), 'E', 1200, 100)).toBe(0);
    expect(wolneMiejsce(dom(), 'E', 1200, 9990)).toBe(8800);
    expect(wolneMiejsce(dom(), 'N', 1200, 4500)).toBeNull();
    expect(wolneMiejsce(dom(), 'N', 20_000)).toBeNull();
  });

  it('zmiana i usunięcie; zmiana nieistniejącego — powód', () => {
    const z = operacjaZmienOtwor(dom(), 'drzwi-1', { width: 1100, sill: 0 });
    expect(z.ok && z.wartosc).toEqual({
      type: 'setOpening',
      objectId: 'dom-1',
      side: 'N',
      opening: { id: 'drzwi-1', kind: 'door', at: 4000, width: 1100, height: 2100, sill: 0 },
    });
    expect(operacjaZmienOtwor(dom(), 'nie-ma', {}).ok).toBe(false);
  });

  it('niska ściana (altana jako budynek gospodarczy 2,00 m) — drzwi domyślne się nie mieszczą', () => {
    const b = { ...obiektDomyslny('outbuilding', 'b'), height: 2000 };
    expect(operacjaDodajOtwor(b, 'S', 'door').ok).toBe(false);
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
    expect(nazwaSciany(dom(), 'S', 0)).toBe('ściana S (południowa)');
    // Północ na lokalnej osi +x: ściana S (normalna −y) patrzy na wschód.
    expect(nazwaSciany(dom(), 'S', 9000)).toBe('ściana S (wschodnia)');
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
      expect(wolneMiejsce(b, 'S', 1200, 0)).toBe(0);
      expect(wolneMiejsce(b, 'S', 1200, 599)).toBe(0);
      expect(wolneMiejsce(b, 'S', 1200, 10_000)).toBe(8800);
      expect(wolneMiejsce(b, 'S', 1200, 100_000)).toBe(8800);
      expect(wolneMiejsce(b, 'S', 1200, -500)).toBe(0);
      // Ściana E ma długość równą głębokości (8 m).
      expect(wolneMiejsce(b, 'E', 1200, 8000)).toBe(6800);
    });

    it('wolneMiejsce: zaokrąglenie do 1 cm i otwór równy długości ściany', () => {
      const b = pusty();
      expect(wolneMiejsce(b, 'S', 1200, 5004)).toBe(4400);
      expect(wolneMiejsce(b, 'S', 1200, 5006)).toBe(4410);
      expect(wolneMiejsce(b, 'S', 10_000)).toBe(0);
      expect(wolneMiejsce(b, 'S', 10_001)).toBeNull();
      expect(wolneMiejsce(b, 'S', 10_000, 3000)).toBe(0);
    });

    it('wolneMiejsce: stykanie się otworów jest dozwolone, nachodzenie nie; „pomin” zwalnia miejsce', () => {
      const b = dom(); // drzwi-1: 4000–5000 na ścianie N
      expect(wolneMiejsce(b, 'N', 1000, 3500)).toBe(3000); // kończy się dokładnie na 4000
      expect(wolneMiejsce(b, 'N', 1000, 6500)).toBe(6000); // zaczyna się dokładnie na 5000
      expect(wolneMiejsce(b, 'N', 1000, 3510)).toBeNull();
      expect(wolneMiejsce(b, 'N', 1000, 4500)).toBeNull();
      expect(wolneMiejsce(b, 'N', 1000, 4500, 'drzwi-1')).toBe(4000);
      // Pierwsze wolne miejsce za otworem, gdy przed nim za ciasno.
      expect(wolneMiejsce(b, 'N', 4500)).toBe(5000);
      expect(wolneMiejsce(b, 'N', 5001)).toBeNull();
    });

    it('operacjaDodajOtwor: puste miejsce przy kliknięciu w zajęte ma powód „już otwór”', () => {
      expect(operacjaDodajOtwor(dom(), 'N', 'window', 4500)).toEqual({
        ok: false,
        blad: 'W tym miejscu jest już otwór',
      });
    });

    it('ściana krótsza niż otwór domyślny: brak miejsca', () => {
      const b = pusty([1100, 1100]);
      expect(operacjaDodajOtwor(b, 'S', 'window').ok).toBe(false);
      expect(operacjaDodajOtwor(b, 'S', 'door').ok).toBe(true);
    });

    it('niskie ściany: okno 2,40 m i drzwi 2,10 m — granica wysokości ściany', () => {
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2400), 'S', 'window').ok).toBe(true);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2399), 'S', 'window').ok).toBe(false);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2100), 'S', 'door').ok).toBe(true);
      expect(operacjaDodajOtwor(pusty([5000, 5000], 2099), 'S', 'door').ok).toBe(false);
    });

    it('garaż (2,50 m): okno domyślne mieści się, parapet 1,20 m — nie; brama ze wzorca jest otworem', () => {
      const g = { ...obiektDomyslny('garage', 'garaz-1') } as Budynek;
      expect(g.height).toBe(2500);
      const op = operacjaDodajOtwor(g, 'N', 'window');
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
        at: 4000,
        width: 1000,
      });
      // Ściana S nie ma wpisu w pliku, a mimo to jest w wyniku, bez otworów.
      expect(scianyDomu(dom())[0]).toMatchObject({ strona: 'S', zOtworami: false, otwory: [] });
    });

    it('zmiana poza ścianą / z nachodzeniem przechodzi operację, ale walidacja ją odrzuca', () => {
      let p = projektDemo();
      p = ok(p, (operacjaDodajOtwor(dom(p), 'S', 'window') as { wartosc: Operacja }).wartosc);
      p = ok(p, (operacjaDodajOtwor(dom(p), 'S', 'window') as { wartosc: Operacja }).wartosc);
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
      strona: fc.constantFrom(...STRONY_SCIAN),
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
            const op = operacjaDodajOtwor(dom(p), k.strona, k.rodzaj, k.srodek);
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
                const dl = dlugoscSciany(dom(p).size, k.strona);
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
              (dom(p).walls.find((x) => x.side === s.strona)?.openings.length ?? 0) > 0,
            );
          }
        }),
        { numRuns: 150 },
      );
    });

    it('usuwanie wszystkich otworów ściany po kolei zawsze kończy się flagą false', () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...STRONY_SCIAN),
          fc.integer({ min: 1, max: 8 }),
          (strona, ile) => {
            let p = projektDemo();
            for (let i = 0; i < ile; i++) {
              const op = operacjaDodajOtwor(dom(p), strona, 'window');
              if (op.ok) p = ok(p, op.wartosc);
            }
            const przed = scianyDomu(dom(p)).find((s) => s.strona === strona);
            for (const { otwor } of przed?.otwory ?? [])
              p = ok(p, operacjaUsunOtwor(dom(p), otwor.id));
            expect(scianyDomu(dom(p)).find((s) => s.strona === strona)?.zOtworami).toBe(false);
          },
        ),
        { numRuns: 60 },
      );
    });
  });
});
