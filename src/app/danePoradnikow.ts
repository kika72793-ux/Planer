import { wczytajWarianty, type DaneWariantow } from '@/koszty/warianty';
import type { IndeksPoradnikow, Poradnik } from '@/wiedza/poradnik';
import { przeczytajSlownik, type Slownik } from '@/wiedza/slownik';
import { wczytajIndeksPoradnikow, wczytajPoradnik, type ZrodlaPoradnikow } from '@/wiedza/wczytaj';
import { porazka, type Wynik } from '@/wspolne/wynik';

/**
 * Źródła danych poradników (E19-01f, ADR-044) — tylko w leniwych kawałkach. Każdy poradnik to osobny
 * kawałek (`import.meta.glob` bez `eager`, bez indeksu i słownika); indeks i słownik — małe pliki
 * (`import()`). Udane wczytanie zostaje w pamięci do końca sesji; nieudane (brak sieci) nie jest
 * zapamiętywane, więc ponowienie ładuje od nowa.
 */
const ZRODLA_PORADNIKOW = import.meta.glob([
  '../../dane/poradniki/*.json',
  '!../../dane/poradniki/indeks.json',
  '!../../dane/poradniki/slownik.json',
]) as ZrodlaPoradnikow;

function pamietaj<T>(wczytaj: () => Promise<Wynik<T, string[]>>) {
  let obietnica: Promise<Wynik<T, string[]>> | null = null;
  return (): Promise<Wynik<T, string[]>> => {
    const p = (obietnica ??= wczytaj());
    void p.then((w) => {
      if (!w.ok && obietnica === p) obietnica = null;
    });
    return p;
  };
}

/**
 * Indeks poradników. Tylko w trybie e2e (`--mode e2e`; w buildzie produkcyjnym gałąź jest usuwana)
 * test może go podmienić przez `window.__PLANER_INDEKS_PORADNIKOW__` (np. dopisać `warianty`).
 */
export const indeksPoradnikow = pamietaj<IndeksPoradnikow>(() => {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_INDEKS_PORADNIKOW__?: unknown })
      .__PLANER_INDEKS_PORADNIKOW__;
    if (podmiana !== undefined) return wczytajIndeksPoradnikow(() => Promise.resolve(podmiana));
  }
  return wczytajIndeksPoradnikow(() => import('@dane/poradniki/indeks.json'));
});

export const slownikPoradnikow = pamietaj<Slownik>(async () => {
  try {
    const m = await import('@dane/poradniki/slownik.json');
    const w = przeczytajSlownik(m.default);
    return w.ok ? w : porazka(w.blad.split(' | '));
  } catch {
    return porazka(['Nie udało się wczytać: słownik.']);
  }
});

const poradniki = new Map<string, Promise<Wynik<Poradnik, string[]>>>();

/** Treść poradnika o danym slugu (jedno pobranie na sesję). */
export function trescPoradnika(slug: string): Promise<Wynik<Poradnik, string[]>> {
  let p = poradniki.get(slug);
  if (!p) {
    const nowa = wczytajPoradnik(slug, ZRODLA_PORADNIKOW);
    p = nowa;
    poradniki.set(slug, nowa);
    void nowa.then((w) => {
      if (!w.ok && poradniki.get(slug) === nowa) poradniki.delete(slug);
    });
  }
  return p;
}

/** Warianty materiałowe (`dane/ceny/warianty.json`) — plusy i minusy żyją tylko tam (ADR-042, ADR-044). */
export const daneWariantowPoradnikow = pamietaj<DaneWariantow>(() =>
  wczytajWarianty(() => import('@dane/ceny/warianty.json')),
);
