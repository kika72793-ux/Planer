import { afterEach, describe, expect, it, vi } from 'vitest';
import { GEOPORTAL_WLACZONY, geoportalWlaczony } from '@/app/geoportalFlaga';

describe('wyłącznik geoportalu (ADR-045)', () => {
  afterEach(() => vi.unstubAllGlobals());
  const okno = (search: string, podmiana?: boolean) =>
    vi.stubGlobal('window', {
      location: { search },
      __PLANER_GEOPORTAL_WLACZONY__: podmiana,
    });

  it('w produkcji wyłączony do E11-08', () => {
    expect(GEOPORTAL_WLACZONY).toBe(false);
  });

  it('parametr ?geoportal=1 włącza, =0 wyłącza', () => {
    okno('?geoportal=1');
    expect(geoportalWlaczony()).toBe(true);
    okno('?geoportal=0');
    expect(geoportalWlaczony()).toBe(false);
  });

  it('bez parametru: w teście (nie dev, nie e2e) decyduje stała', () => {
    okno('');
    expect(geoportalWlaczony()).toBe(import.meta.env.DEV || GEOPORTAL_WLACZONY);
  });
});
