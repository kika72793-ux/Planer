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
}): 'siec' | 'powloka' | 'nawigacja' | 'cache-pierwszy' | 'runtime';
export function listaDocache(
  pliki: { nazwa: string; rozmiar: number; dynamiczny: boolean; bajty?: number }[],
  limitDynamicznych?: number,
): { adres: string; bajty: number }[];
export function sumaBajtow(lista: { adres: string; bajty: number }[]): number;
export function doCachePoAktywacji(wybor: unknown): boolean;
