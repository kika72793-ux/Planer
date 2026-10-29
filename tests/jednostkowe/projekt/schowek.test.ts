import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import { zastosuj } from '@/projekt/operacje';
import type { Projekt } from '@/projekt/schemat';
import {
  noweIdObiektu,
  obiektWPunkcie,
  operacjaUsunWiele,
  operacjaWklej,
  operacjaZPalety,
  PRZESUNIECIE_WKLEJENIA,
} from '@/projekt/schowek';

const CZAS = new Date('2026-10-29T10:00:00.000Z');
function ok(p: Projekt, op: unknown): Projekt {
  const w = zastosuj(p, op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc.projekt;
}

describe('paleta i schowek (E2-09)', () => {
  it('nowe id według typu, pierwszy wolny numer', () => {
    expect(noweIdObiektu(new Set(['dom-1']), 'house')).toBe('dom-2');
    expect(noweIdObiektu(new Set(['garaz-1', 'garaz-3']), 'garage')).toBe('garaz-2');
    expect(noweIdObiektu(new Set(), 'well')).toBe('studnia-1');
    // E3-03 (ADR-023): przedrostki zieleni.
    expect(noweIdObiektu(new Set(['drzewo-1']), 'tree')).toBe('drzewo-2');
    expect(noweIdObiektu(new Set(), 'shrub')).toBe('krzew-1');
  });

  it('obiekt z palety wyśrodkowany na punkcie (siatka 10 cm); ogrodzenie — środek odcinka', () => {
    expect(obiektWPunkcie('garage', 'g', [10_430, 20_000])).toMatchObject({
      pos: [8900, 17_000],
      size: [3000, 6000],
    });
    expect(obiektWPunkcie('fence', 'p', [10_000, 5000])).toMatchObject({
      points: [
        [5000, 5000],
        [15_000, 5000],
      ],
    });
  });

  it('kryterium: jedno kliknięcie w palecie = jedna operacja addObject z poprawnym obiektem', () => {
    const { op, id } = operacjaZPalety(projektDemo().objects, 'carport', [10_400, 30_000]);
    const p = ok(projektDemo(), op);
    expect(id).toBe('wiata-1');
    expect(p.objects.at(-1)).toMatchObject({ id: 'wiata-1', type: 'carport', parking: true });
    expect(p.history).toHaveLength(1);
  });

  it('wklejenie kilku obiektów — jedna operacja batch, nowe id, przesunięcie; cofnięcie jednym krokiem', () => {
    const start = ok(projektDemo(), {
      type: 'addObject',
      object: obiektDomyslny('fence', 'ogrodzenie-1', [0, 1000]),
    });
    const w = operacjaWklej(start.objects, start.objects);
    if (!w) throw new Error('brak operacji');
    expect(w.ids).toEqual(['dom-2', 'ogrodzenie-2']);
    const p = ok(start, w.op);
    expect(w.op.type).toBe('batch');
    expect(p.objects.find((o) => o.id === 'dom-2')).toMatchObject({
      pos: [5400 + PRZESUNIECIE_WKLEJENIA[0], 12_000 + PRZESUNIECIE_WKLEJENIA[1]],
    });
    expect(p.objects.find((o) => o.id === 'ogrodzenie-2')).toMatchObject({
      points: [
        [1000, 0],
        [11_000, 0],
      ],
    });
    expect(p.history).toHaveLength(2);
    // Kopia nie dzieli danych z oryginałem.
    const dom2 = p.objects.find((o) => o.id === 'dom-2');
    const dom1 = p.objects.find((o) => o.id === 'dom-1');
    expect(
      dom2 && dom1 && dom2.type === 'house' && dom1.type === 'house' && dom2.walls !== dom1.walls,
    ).toBe(true);
    expect(operacjaWklej([], start.objects)).toBeNull();
    // Jeden obiekt — zwykłe addObject.
    expect(operacjaWklej(start.objects.slice(0, 1), start.objects)?.op.type).toBe('addObject');
  });

  it('usunięcie wielu — batch; jednego — removeObject; żadnego — null', () => {
    expect(operacjaUsunWiele([])).toBeNull();
    expect(operacjaUsunWiele(['a'])).toEqual({ type: 'removeObject', id: 'a' });
    const start = ok(projektDemo(), {
      type: 'addObject',
      object: obiektDomyslny('well', 'studnia-1', [0, 0]),
    });
    const p = ok(start, operacjaUsunWiele(['dom-1', 'studnia-1']));
    expect(p.objects).toEqual([]);
    expect(p.history.at(-1)?.op.type).toBe('batch');
  });
});
