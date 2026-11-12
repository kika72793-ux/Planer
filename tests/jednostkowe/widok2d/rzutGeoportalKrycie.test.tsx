// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PlanMozaiki } from '@/gis/ortofoto';
import { Rzut } from '@/widok2d/Rzut';

/** E11-02b: przy widocznej mozaice wypełnienie granicy ≤ 20 % (zdjęcie nie jest zasłonięte). */
const granica = [
  [0, 0],
  [10000, 0],
  [10000, 8000],
  [0, 8000],
] as const;
const plan = {
  cel: 'roboczy',
  poziom: 3,
  mmNaPx: 100,
  kafelPx: [256, 256],
  szerokoscPx: 256,
  wysokoscPx: 256,
  prostokat: { xMm: -5000, yMm: 20000, szerokoscMm: 25600, wysokoscMm: 25600 },
  kafle: [{ kafel: { poziom: 3, wiersz: 0, kolumna: 0 }, xPx: 0, yPx: 0, luka: false }],
  liczbaLuk: 0,
  ostrzezenia: [],
} as unknown as PlanMozaiki;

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

async function krycie(geoportal: Parameters<typeof Rzut>[0]['geoportal']): Promise<number> {
  const w = render(<Rzut granica={granica} north={0} geoportal={geoportal} />);
  await act(async () => {});
  const klasa = w.getByTestId('dzialka').getAttribute('class') ?? '';
  const m = /fill-rzut-dzialka\/(\d+)/.exec(klasa);
  return m ? Number(m[1]) : 100;
}

describe('Rzut — krycie wypełnienia granicy', () => {
  it('z mozaiką ≤ 20 %', async () => {
    const k = await krycie({
      mozaika: { plan, obraz: 'data:image/png;base64,AAAA', przezroczystosc: 1 },
      dataPobrania: '2026-11-12',
    });
    expect(k).toBeLessThanOrEqual(20);
  });
  it('bez mozaiki jak dotąd (70 %)', async () => {
    expect(await krycie(null)).toBe(70);
    cleanup();
    expect(await krycie({ dataPobrania: '2026-11-12' })).toBe(70);
  });
});
