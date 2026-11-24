import type { SetneStopnia } from '@/wspolne/jednostki';
import type { Punkt } from './odcinki';
import { boki, orientacja, type Wielokat } from './wielokat';

/**
 * Kierunki geograficzne w lokalnym układzie działki (ADR-004): `north` to kąt od osi +y do
 * północy geograficznej, mierzony zgodnie z ruchem wskazówek zegara (jak azymut).
 */

export type Kierunek = 'N' | 'NE' | 'E' | 'SE' | 'S' | 'SW' | 'W' | 'NW';

const KIERUNKI: readonly Kierunek[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

const PRZYMIOTNIK: Record<Kierunek, string> = {
  N: 'północna',
  NE: 'północno-wschodnia',
  E: 'wschodnia',
  SE: 'południowo-wschodnia',
  S: 'południowa',
  SW: 'południowo-zachodnia',
  W: 'zachodnia',
  NW: 'północno-zachodnia',
};

/** Przymiotnik kierunku dla ściany lub granicy, np. „południowa”. */
export const przymiotnikKierunku = (k: Kierunek): string => PRZYMIOTNIK[k];

/** Azymut geograficzny wektora v (stopnie, 0 = północ, 90 = wschód). */
export function azymut(v: Punkt, north: SetneStopnia): number {
  const lokalny = (Math.atan2(v[0], v[1]) * 180) / Math.PI; // od +y, zgodnie z zegarem
  const wynik = (((lokalny - north / 100) % 360) + 360) % 360;
  return wynik === 0 ? 0 : wynik;
}

/** Kierunek z róży 8 wiatrów (sektory po 45°, granice przypisane do kierunku zgodnie z zegarem). */
export function kierunek(azymutStopnie: number): Kierunek {
  const indeks = Math.floor(((((azymutStopnie + 22.5) % 360) + 360) % 360) / 45);
  return KIERUNKI[indeks] as Kierunek;
}

export interface OpisBoku {
  indeks: number;
  /** Kierunek, w którą stronę bok „patrzy” na zewnątrz działki. */
  kierunek: Kierunek;
  przyDrodze: boolean;
  /** Nazwa do komunikatów: „granica wschodnia”, „granica od drogi”, „ściana południowa (2)”. */
  nazwa: string;
}

/**
 * Opisy boków granicy: kierunek normalnej zewnętrznej względem północy i bok przy drodze.
 * Dwa boki o tym samym kierunku dostają numer: „granica wschodnia (2)”. Ten sam algorytm
 * nazywa ściany budynku (ADR-020): `rzeczownik` „ściana” → „ściana południowa (2)”.
 */
export function opisyBokow(
  granica: Wielokat,
  north: SetneStopnia,
  bokDrogi?: number,
  rzeczownik = 'granica',
): OpisBoku[] {
  const znak = orientacja(granica) === 'zgodnie' ? -1 : 1;
  const opisy = boki(granica).map(([a, b], indeks) => {
    // Dla obiegu przeciwnego do zegara wnętrze jest po lewej, więc na zewnątrz — w prawo.
    const zewnatrz: Punkt = [znak * (b[1] - a[1]), znak * -(b[0] - a[0])];
    const k = kierunek(azymut(zewnatrz, north));
    return { indeks, kierunek: k, przyDrodze: indeks === bokDrogi, nazwa: '' };
  });
  const liczniki = new Map<Kierunek, number>();
  const ile = (k: Kierunek) => opisy.filter((o) => !o.przyDrodze && o.kierunek === k).length;
  return opisy.map((o) => {
    if (o.przyDrodze) return { ...o, nazwa: `${rzeczownik} od drogi` };
    const nr = (liczniki.get(o.kierunek) ?? 0) + 1;
    liczniki.set(o.kierunek, nr);
    const sufiks = ile(o.kierunek) > 1 ? ` (${nr})` : '';
    return { ...o, nazwa: `${rzeczownik} ${PRZYMIOTNIK[o.kierunek]}${sufiks}` };
  });
}
