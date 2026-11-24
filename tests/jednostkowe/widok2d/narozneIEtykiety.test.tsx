// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import { trybEtykietyPokoju } from '@/widok2d/NakladkaPokoi';
import { Rzut } from '@/widok2d/Rzut';

const granica = [
  [0, 0],
  [10000, 0],
  [10000, 8000],
  [0, 8000],
] as const;
const dom = obiektDomyslny('house', 'dom-1', [2000, 3000]);

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private cb: (w: { contentRect: { width: number; height: number } }[]) => void) {}
      observe() {
        this.cb([{ contentRect: { width: 400, height: 600 } }]);
      }
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('E23-13 — podświetlony narożnik na rzucie', () => {
  it('znacznik tylko przy ustawionym podswietlNarozne', async () => {
    const bez = render(<Rzut granica={granica} north={0} obiekty={[dom]} />);
    await act(async () => {});
    expect(bez.queryByTestId('narozne-podswietlone')).toBeNull();
    cleanup();
    const z = render(<Rzut granica={granica} north={0} obiekty={[dom]} podswietlNarozne="dom-1" />);
    await act(async () => {});
    expect((await z.findByTestId('narozne-podswietlone')).getAttribute('data-obiekt')).toBe(
      'dom-1',
    );
  });
  it('nieistniejące id — brak znacznika', async () => {
    const z = render(<Rzut granica={granica} north={0} obiekty={[dom]} podswietlNarozne="x" />);
    await act(async () => {});
    expect(z.queryByTestId('narozne-podswietlone')).toBeNull();
  });
});

describe('E23-27 — tryb etykiety pokoju', () => {
  it('pełna, samo pole, numer, brak', () => {
    expect(trybEtykietyPokoju(120, 'Salon', '25,56 m²')).toBe('dwa');
    expect(trybEtykietyPokoju(70, 'Sypialnia rodziców', '9,00 m²')).toBe('pole');
    expect(trybEtykietyPokoju(30, 'Łazienka', '4,50 m²')).toBe('numer');
    expect(trybEtykietyPokoju(10, 'WC', '1,20 m²')).toBe('brak');
  });
});
