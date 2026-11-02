import { describe, expect, it, vi } from 'vitest';
import { czyObraz, poWczytaniuObrazow, type ObrazWczytywany } from '@/scena3d/grafika/obrazy';

/** Obraz udający `HTMLImageElement`: `wczytaj()` ustawia `complete` i woła nasłuchy `load`. */
function obraz(complete = false) {
  const nasluchy = new Set<() => void>();
  const o = {
    complete,
    addEventListener: (_typ: 'load', f: () => void) => nasluchy.add(f),
    removeEventListener: (_typ: 'load', f: () => void) => nasluchy.delete(f),
    wczytaj() {
      o.complete = true;
      for (const f of [...nasluchy]) f();
    },
    liczbaNasluchow: () => nasluchy.size,
  };
  return o;
}

describe('czekanie na obrazy (SMAA a rysowanie na żądanie)', () => {
  it('woła naGotowe dopiero po wczytaniu wszystkich obrazów', () => {
    const a = obraz();
    const b = obraz();
    const naGotowe = vi.fn();
    poWczytaniuObrazow([a, b], naGotowe);
    expect(naGotowe).not.toHaveBeenCalled();
    a.wczytaj();
    expect(naGotowe).not.toHaveBeenCalled();
    b.wczytaj();
    expect(naGotowe).toHaveBeenCalledTimes(1);
  });

  it('obrazy już wczytane: od razu, a późne zdarzenie `load` zamawia klatkę jeszcze raz', () => {
    const a = obraz(true);
    const b = obraz(true);
    const naGotowe = vi.fn();
    poWczytaniuObrazow([a, b], naGotowe);
    expect(naGotowe).toHaveBeenCalledTimes(1);
    a.wczytaj();
    expect(naGotowe).toHaveBeenCalledTimes(2);
  });

  it('brak obrazów (węzeł bez pól): jedna klatka, bez nasłuchu', () => {
    const naGotowe = vi.fn();
    const przestan = poWczytaniuObrazow([], naGotowe);
    expect(naGotowe).toHaveBeenCalledTimes(1);
    przestan();
  });

  it('odpięcie nasłuchu: po zwolnieniu łańcucha nie zamawiamy klatek', () => {
    const a = obraz();
    const naGotowe = vi.fn();
    const przestan = poWczytaniuObrazow([a], naGotowe);
    expect(a.liczbaNasluchow()).toBe(1);
    przestan();
    expect(a.liczbaNasluchow()).toBe(0);
    a.wczytaj();
    expect(naGotowe).not.toHaveBeenCalled();
  });

  it('czyObraz: tylko obiekty z `complete` i zdarzeniami', () => {
    const dobry: ObrazWczytywany = obraz();
    expect(czyObraz(dobry)).toBe(true);
    for (const zly of [null, undefined, 5, 'x', {}, { complete: true }, { complete: 1 }]) {
      expect(czyObraz(zly), String(zly)).toBe(false);
    }
    expect(
      czyObraz({ complete: true, addEventListener: () => undefined, removeEventListener: 1 }),
    ).toBe(false);
  });
});
