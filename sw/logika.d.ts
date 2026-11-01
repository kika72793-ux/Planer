export const PLIKI_PUBLICZNE: string[];
export function listaPrecache(
  pliki: { nazwa: string; rozmiar: number; dynamiczny: boolean }[],
  limitDynamicznych?: number,
): string[];
export function wersjaPrecache(adresy: string[]): string;
export function decyzja(z: {
  sciezka: string;
  wlasnyOrigin: boolean;
  metoda: string;
  nawigacja: boolean;
  precache: Set<string>;
}): 'siec' | 'nawigacja' | 'cache-pierwszy' | 'runtime';
