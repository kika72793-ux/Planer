import type { ObiektTypu } from '@/projekt/obiekty';
import { kawalkiScianyDzialowej, pasSciany } from '@/projekt/scianyDzialowe';
import { KOLORY_LINIOWE } from './materialy';
import { pudelko, wieko, type BudowniczySiatki } from './siatka';

/**
 * Ściana działowa w 3D (E8-01): prostopadłościany wzdłuż odcinków łamanej (kawałki z
 * `kawalkiScianyDzialowej`), nadproża nad drzwiami. Czyste (bez Reacta i WebGL).
 */

const ZERO = 1e-6;

/** Ściana działowa: jasne prostopadłościany (część `sciany`), nadproża z dolną ścianą. */
export function dodajScianeDzialowa(bld: BudowniczySiatki, o: ObiektTypu<'partition'>): void {
  const kolor = KOLORY_LINIOWE.scianaWewnatrz;
  for (const k of kawalkiScianyDzialowej(o)) {
    if (k.z1 - k.z0 <= ZERO) continue;
    const rogi = pasSciany(k.od, k.do, o.thickness);
    pudelko(bld, 'sciany', kolor, rogi, k.z0, k.z1, { gora: true });
    if (k.nadproze) wieko(bld, 'sciany', kolor, rogi, k.z0, false);
  }
}
