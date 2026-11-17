import { describe, expect, it, vi } from 'vitest';
import { obroc, type KontekstSchowka } from '@/app/schowekUi';
import type { Obiekt } from '@/projekt/schemat';

function kontekst(objects: unknown[]) {
  const sprobuj = vi.fn(() => ({ ok: true }));
  const k = {
    magazyn: { getState: () => ({ historia: { projekt: { objects } }, sprobuj }) },
    czyscBlad: vi.fn(),
    ustawKomunikat: vi.fn(),
    ustawPanelOtwarty: vi.fn(),
  } as unknown as KontekstSchowka;
  return { k, sprobuj };
}

describe('obroc (menu kontekstowe rzutu)', () => {
  it('obiekt z kątem: jedna operacja rotate o 90°, z zawijaniem do 360°', () => {
    const { k, sprobuj } = kontekst([
      { id: 'a', rot: 1000 },
      { id: 'b', rot: 31000 },
    ] as unknown as Obiekt[]);
    obroc(k, 'a');
    obroc(k, 'b');
    expect(sprobuj).toHaveBeenNthCalledWith(1, { type: 'rotate', id: 'a', rot: 10000 });
    expect(sprobuj).toHaveBeenNthCalledWith(2, { type: 'rotate', id: 'b', rot: 4000 });
  });

  it('obiekt z łamaną (bez kąta) i nieznane id: nic nie robi', () => {
    const { k, sprobuj } = kontekst([{ id: 'p', points: [[0, 0]] }]);
    obroc(k, 'p');
    obroc(k, 'brak');
    expect(sprobuj).not.toHaveBeenCalled();
  });
});
