import { describe, expect, it } from 'vitest';
import {
  mozeDodac,
  noweIdKondygnacji,
  operacjaDodajKondygnacje,
  pozycjeUsuniecia,
  skutkiUsunieciaKondygnacji,
} from '@/app/kondygnacjePanel';
import { projektDemo } from '@/projekt/demo';
import type { Obiekt } from '@/projekt/schemat';

type Dom = Obiekt & { type: 'house' };
const obiekty = projektDemo().objects;
const dom = obiekty.find((o): o is Dom => o.type === 'house') as Dom;

describe('panel kondygnacji — logika (E13-01d)', () => {
  it('dodanie piętra to batch setFloor + setHeight zgodny z sumą kondygnacji', () => {
    const { op, id } = operacjaDodajKondygnacje(obiekty, dom, 'upper');
    expect(op.type).toBe('batch');
    expect(id).toBe(`${dom.id}-pietro`);
    if (op.type !== 'batch') return;
    const h = op.ops[1];
    expect(h?.type).toBe('setHeight');
    expect(h?.type === 'setHeight' ? h.height : 0).toBe(dom.height + 2600 + 250);
  });

  it('poddasze i piwnica to pojedyncze setFloor; poddasze tylko jedno', () => {
    expect(operacjaDodajKondygnacje(obiekty, dom, 'attic').op.type).toBe('setFloor');
    expect(mozeDodac(dom, 'attic')).toBe(true);
    const zPoddaszem = {
      ...dom,
      floors: [
        ...dom.floors,
        {
          id: 'p',
          name: 'P',
          kind: 'attic' as const,
          height: 2400,
          slab: 0,
          rooms: [],
          stairs: [],
          furniture: [],
        },
      ],
    };
    expect(mozeDodac(zPoddaszem, 'attic')).toBe(false);
  });

  it('identyfikator omija zajęte', () => {
    const zajete = [
      ...obiekty,
      {
        ...dom,
        id: 'inny',
        floors: [{ ...(dom.floors[0] as Dom['floors'][number]), id: `${dom.id}-pietro` }],
      },
    ];
    expect(noweIdKondygnacji(zajete as Obiekt[], dom, 'upper')).toBe(`${dom.id}-pietro-2`);
  });

  it('skutki usunięcia liczą otwory, ściany działowe, schody, pomieszczenia i meble', () => {
    const s = skutkiUsunieciaKondygnacji(obiekty, dom, dom.floors[0]?.id ?? '');
    expect(pozycjeUsuniecia(s)).toHaveLength(5);
    expect(s.sciany).toBe(0);
    expect(s.meble).toBe(0);
    const zMeblem = {
      ...dom,
      floors: dom.floors.map((f, i) =>
        i === 0
          ? {
              ...f,
              furniture: [
                {
                  id: 'mebel-1',
                  catalogId: 'sofa',
                  pos: [1000, 1000],
                  rot: 0,
                  size: [2000, 900, 850],
                },
              ],
            }
          : f,
      ),
    } as typeof dom;
    expect(skutkiUsunieciaKondygnacji(obiekty, zMeblem, dom.floors[0]?.id ?? '').meble).toBe(1);
  });
});
