import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ZalozeniaPrzedmiaru } from '@/koszty/przedmiar';
import { wczytajKatalogMebli, type KatalogMebli } from '@/wnetrza/katalogMebli';
import type { Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

export const KATALOG_WZORCOW = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));

/** Założenia testów (jak w `przedmiar-licz.py`). */
export const ZALOZENIA: ZalozeniaPrzedmiaru = {
  lawaSzerokoscMm: 500,
  lawaWysokoscMm: 300,
  scianaFundamentowaGruboscMm: 250,
  scianaFundamentowaWysokoscMm: 600,
  gruboscScianBudynkowMm: 250,
};

export function wczytajWzorzec(nazwa: string): Projekt {
  const w = wczytajTekst(readFileSync(`${KATALOG_WZORCOW}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(`Wzorzec ${nazwa} się nie wczytał`);
  return w.wartosc.projekt;
}

export interface OczekiwanyPrzedmiar {
  opis: string;
  zalozenia: Record<string, number>;
  pozycje: { klucz: string; element: string; miary: Record<string, number>; rachunek: string }[];
}

export function wczytajOczekiwany(nazwa: string): OczekiwanyPrzedmiar {
  return JSON.parse(
    readFileSync(`${KATALOG_WZORCOW}${nazwa}.przedmiar.json`, 'utf8'),
  ) as OczekiwanyPrzedmiar;
}

export async function katalogMebli(): Promise<KatalogMebli> {
  return wczytajKatalogMebli(() => import('../../../dane/meble/katalog.json'));
}
