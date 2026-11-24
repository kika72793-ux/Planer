import type { IndeksPoradnikow } from './poradnik';
import { slowaTekstu } from './normalizuj';
import type { Slownik } from './slownik';

export { normalizuj } from './normalizuj';

/**
 * Wyszukiwanie offline (E19-02a, ADR-044) po indeksie poradników (tytuł, `slowa`, `krotko`) i
 * słowniku (termin, skrót, synonimy, definicja) — bez pełnego tekstu poradników, bez sieci,
 * bez zapisu zapytań. Wszystkie słowa zapytania muszą pasować (prefiks słowa albo rdzeń).
 *
 * Punkty słowa zapytania = najlepsze dopasowanie w polach wpisu: waga pola (A tytuł/termin/skrót
 * 30, B synonim/słowa 20, C krótko/definicja 10) + 5 za równe słowo; dopasowanie przez rdzeń
 * (zapytanie ≥ 5 znaków bez 1–2 ostatnich liter) = waga − 8. Całe zapytanie równe polu A: +100,
 * polu B: +50. Remis: rodzaj (`haslo` < `poradnik`), potem id.
 */

export type RodzajTrafienia = 'poradnik' | 'haslo';
export interface Trafienie {
  rodzaj: RodzajTrafienia;
  id: string;
  tytul: string;
  punkty: number;
}

type Waga = 30 | 20 | 10;
interface Pole {
  waga: Waga;
  /** Całe pole jako znormalizowane słowa połączone spacją. */
  pelne: string;
  slowa: string[];
}
interface Wpis {
  rodzaj: RodzajTrafienia;
  id: string;
  tytul: string;
  pola: Pole[];
}
export interface IndeksSzukania {
  wpisy: Wpis[];
}

const pole = (waga: Waga, t: string): Pole => {
  const slowa = slowaTekstu(t);
  return { waga, pelne: slowa.join(' '), slowa };
};

/** Indeks tylko z widocznych poradników (`do-recenzji`, `gotowy`) i wszystkich haseł. */
export function zbudujIndeksSzukania(
  indeks: IndeksPoradnikow,
  slownik: Slownik | null,
): IndeksSzukania {
  const wpisy: Wpis[] = [];
  for (const p of indeks.poradniki) {
    if (p.status === 'planowany') continue;
    const pola = [pole(30, p.tytul), ...(p.slowa ?? []).map((s) => pole(20, s))];
    if (p.krotko !== undefined) pola.push(pole(10, p.krotko));
    wpisy.push({ rodzaj: 'poradnik', id: p.slug, tytul: p.tytul, pola });
  }
  for (const h of slownik?.hasla ?? []) {
    const pola = [pole(30, h.termin), ...(h.synonimy ?? []).map((s) => pole(20, s))];
    if (h.skrot !== undefined) pola.push(pole(30, h.skrot));
    if (h.definicja !== undefined) pola.push(pole(10, h.definicja.tekst));
    wpisy.push({ rodzaj: 'haslo', id: h.id, tytul: h.termin, pola });
  }
  return { wpisy };
}

function punktySlowa(token: string, rdzen: string | null, pola: readonly Pole[]): number {
  let najlepsze = 0;
  for (const p of pola)
    for (const w of p.slowa) {
      let pkt = 0;
      if (w === token) pkt = p.waga + 5;
      else if (w.startsWith(token)) pkt = p.waga;
      else if (rdzen !== null && w.startsWith(rdzen)) pkt = p.waga - 8;
      if (pkt > najlepsze) najlepsze = pkt;
    }
  return najlepsze;
}

const rdzenSlowa = (t: string): string | null =>
  t.length >= 5 ? t.slice(0, t.length - Math.min(2, t.length - 4)) : null;

/** Najlepsze trafienia (≤ `limit`), bez powtórzeń; puste lub same odstępy → `[]`. */
export function szukaj(indeks: IndeksSzukania, zapytanie: string, limit: number): Trafienie[] {
  const tokeny = slowaTekstu(zapytanie);
  if (tokeny.length === 0 || !(limit >= 1)) return [];
  const calosc = tokeny.join(' ');
  const rdzenie = tokeny.map(rdzenSlowa);
  const wyniki: Trafienie[] = [];
  for (const w of indeks.wpisy) {
    let suma = 0;
    for (const [i, t] of tokeny.entries()) {
      const p = punktySlowa(t, rdzenie[i] ?? null, w.pola);
      if (p === 0) {
        suma = 0;
        break;
      }
      suma += p;
    }
    if (suma === 0) continue;
    let premia = 0;
    for (const p of w.pola) {
      if (p.pelne !== calosc) continue;
      premia = Math.max(premia, p.waga === 30 ? 100 : p.waga === 20 ? 50 : 0);
    }
    wyniki.push({ rodzaj: w.rodzaj, id: w.id, tytul: w.tytul, punkty: suma + premia });
  }
  wyniki.sort(
    (a, b) =>
      b.punkty - a.punkty ||
      (a.rodzaj === b.rodzaj ? 0 : a.rodzaj === 'haslo' ? -1 : 1) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return wyniki.slice(0, Math.floor(limit));
}
