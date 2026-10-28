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
import { scianyDomu } from '@/projekt/sciany';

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
});
