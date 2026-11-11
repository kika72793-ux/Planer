import {
  wczytajKatalogGotowcow,
  wczytajUklad,
  type KatalogGotowcow,
  type ZrodlaUkladow,
} from '@/gotowce/katalog';
import type { Projekt } from '@/projekt/schemat';
import type { Wynik } from '@/wspolne/wynik';

/**
 * Źródła danych gotowych układów (E14-02d, ADR-043) — tylko w leniwym kawałku „Gotowe układy”.
 * Katalog to jeden mały plik, każdy układ — osobny kawałek (`import.meta.glob` bez `eager`),
 * wczytywany dopiero, gdy jego karta jest widoczna albo wybrana. Wczytane układy zostają w pamięci
 * (do końca sesji); nieudane pobranie (brak sieci) nie jest zapamiętywane, więc ponowienie działa.
 */
const ZRODLA_UKLADOW = import.meta.glob('../../dane/gotowce/uklady/*.planer.json', {
  query: '?raw',
  import: 'default',
}) as ZrodlaUkladow;

let katalog: Promise<KatalogGotowcow> | null = null;

/** Katalog z pamięci podręcznej; błąd (brak sieci) nie jest zapamiętywany. */
export function katalogGotowcow(): Promise<KatalogGotowcow> {
  katalog ??= wczytajKatalogGotowcow(() => import('@dane/gotowce/katalog.json')).catch(
    (blad: unknown) => {
      katalog = null;
      throw blad;
    },
  );
  return katalog;
}

const wczytane = new Map<string, Promise<Wynik<Projekt, string>>>();

/** Układ o danym id z pamięci podręcznej (jedno pobranie na sesję). */
export function ukladGotowca(id: string): Promise<Wynik<Projekt, string>> {
  let obietnica = wczytane.get(id);
  if (!obietnica) {
    obietnica = wczytajUklad(id, ZRODLA_UKLADOW).then((w) => {
      if (!w.ok) wczytane.delete(id);
      return w;
    });
    wczytane.set(id, obietnica);
  }
  return obietnica;
}
