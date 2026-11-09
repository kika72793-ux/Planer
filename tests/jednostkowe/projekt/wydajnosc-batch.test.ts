import { applyPatches } from 'immer';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import { MAKS_MEBLI_KONDYGNACJI, type Dom, type Mebel, type Projekt } from '@/projekt/schemat';

// Wydajność operacji zbiorczej (przed E15-03b): odniesienia podoperacji sprawdzane na szkicu
// Immera zamiast na `current(draft)` — bez kopiowania całego projektu po każdej podoperacji.

const CZAS = new Date('2026-11-09T12:00:00.000Z');
const KONDYGNACJE = 6;

/** Dom demo z 6 kondygnacjami (parter + 5 pięter), bez mebli. */
function projekt(): Projekt {
  const p = projektDemo();
  const d = p.objects[0] as Dom;
  const pietra = Array.from({ length: KONDYGNACJE - 1 }, (_, i) => ({
    id: `dom-1-p${i + 1}`,
    name: `Piętro ${i + 1}`,
    kind: 'upper' as const,
    height: 2500,
    slab: 200,
    rooms: [],
    stairs: [],
    furniture: [],
  }));
  return { ...p, objects: [{ ...d, height: 30_000, floors: [...d.floors, ...pietra] }] };
}

const idKondygnacji = (p: Projekt) => (p.objects[0] as Dom).floors.map((f) => f.id);

const mebel = (i: number): Mebel => ({
  id: `m-${i + 1}`,
  catalogId: 'szafka-dolna-600',
  pos: [100 + (i % 10) * 700, 100 + Math.floor(i / 60) * 100],
  rot: (i * 1500) % 36_000,
  size: [600, 560, 850],
});

/** 900 × setFurniture: po 150 na każdą z 6 kondygnacji. */
function batch900(p: Projekt) {
  const floors = idKondygnacji(p);
  return {
    type: 'batch',
    ops: Array.from({ length: KONDYGNACJE * MAKS_MEBLI_KONDYGNACJI }, (_, i) => ({
      type: 'setFurniture',
      objectId: 'dom-1',
      floorId: floors[i % KONDYGNACJE],
      furniture: mebel(i),
    })),
  };
}

describe('batch 900 × setFurniture (dom 6 × 150)', () => {
  it('trwa < 300 ms (najlepszy z 3; próg z zapasem na instrumentację pokrycia)', () => {
    const p = projekt();
    const op = batch900(p);
    let najlepszy = Infinity;
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      const w = zastosuj(p, op, CZAS);
      najlepszy = Math.min(najlepszy, performance.now() - t);
      expect(w.ok).toBe(true);
    }
    expect(najlepszy).toBeLessThan(300);
  });

  it('wynik: 150 mebli na każdej kondygnacji; łatki odwrotne dają stan wyjściowy, łatki — wynik', () => {
    const p = projekt();
    const w = zastosuj(p, batch900(p), CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    const d = w.wartosc.projekt.objects[0] as Dom;
    expect(d.floors.map((f) => f.furniture.length)).toEqual(
      Array.from({ length: KONDYGNACJE }, () => MAKS_MEBLI_KONDYGNACJI),
    );
    expect(applyPatches(w.wartosc.projekt, w.wartosc.latkiOdwrotne)).toEqual(p);
    expect(applyPatches(p, w.wartosc.latki)).toEqual(w.wartosc.projekt);
    expect(w.wartosc.projekt.history).toHaveLength(1);
    // Jedno cofnięcie cofa cały batch.
    const stan = wykonaj(nowaHistoria(p), batch900(p), CZAS);
    if (!stan.ok) throw new Error('batch');
    expect(cofnij(stan.wartosc).projekt).toEqual(p);
  });

  it('atomowość: 151. mebel na kondygnacji odrzuca cały batch z numerem podoperacji', () => {
    const p = projekt();
    const op = batch900(p);
    const zaDuzo = {
      ...op,
      ops: [
        ...op.ops,
        { type: 'setFurniture', objectId: 'dom-1', floorId: 'dom-1-p1', furniture: mebel(900) },
      ],
    };
    const w = zastosuj(p, zaDuzo, CZAS);
    expect(w.ok).toBe(false);
    if (w.ok) return;
    expect(w.blad.kod).toBe('niepoprawna-operacja');
    expect(w.blad.komunikaty[0]).toMatch(/^Operacja 901:/);
  });

  it('podoperacja widzi skutki poprzednich (kondygnacja dodana i mebel usunięty w tym samym batch)', () => {
    const p = projekt();
    const w = zastosuj(
      p,
      {
        type: 'batch',
        ops: [
          // Dom ma już największą liczbę kondygnacji — najpierw jedna znika.
          { type: 'removeFloor', objectId: 'dom-1', floorId: 'dom-1-p5' },
          {
            type: 'setFloor',
            objectId: 'dom-1',
            floor: { id: 'dom-1-p6', name: 'Piętro 6', kind: 'upper', height: 2500, slab: 200 },
          },
          { type: 'setFurniture', objectId: 'dom-1', floorId: 'dom-1-p6', furniture: mebel(0) },
          { type: 'removeFurniture', objectId: 'dom-1', furnitureId: 'm-1' },
          { type: 'removeFurniture', objectId: 'dom-1', furnitureId: 'm-1' },
        ],
      },
      CZAS,
    );
    expect(w.ok).toBe(false);
    if (w.ok) return;
    expect(w.blad.kod).toBe('brak-mebla');
    expect(w.blad.komunikaty[0]).toMatch(/^Operacja 5:/);
  });
});
