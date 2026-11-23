import { wskaznikiProjektu } from '@/reguly/wskazniki';
import { formatujKwote } from '@/koszty/kwoty';
import type { Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji, sumaPolMm2 } from '@/wnetrza/pomieszczenia';

/**
 * Porównanie wariantu z bieżącym projektem (E22-11b): czysta funkcja bez Reacta. Liczby z istniejących
 * funkcji (`wskaznikiProjektu`, `pomieszczeniaKondygnacji`, koszt z kosztorysu podany przez wywołującego),
 * bez wartości na sztywno. Różnica to „wariant − bieżący”; minus to U+2212.
 */

const MINUS = '−';
const NBSP = ' ';

export interface PodsumowanieProjektu {
  /** Liczba kondygnacji wszystkich domów. */
  kondygnacje: number;
  pomieszczenia: number;
  /** Suma pól pomieszczeń (mm²). */
  powierzchniaPomieszczenMm2: number;
  /** Suma pól pomieszczeń per nazwa kondygnacji (mm²), w kolejności pierwszego wystąpienia. */
  powierzchnieKondygnacjiMm2: ReadonlyMap<string, number>;
  powierzchniaZabudowyMm2: number;
  powierzchniaBiologicznieCzynnaMm2: number;
  /** Koszt brutto z kosztorysu (grosze); `null` — kosztorys wyłączony albo niedostępny. */
  kosztBruttoGr: number | null;
}

export type JednostkaWiersza = 'liczba' | 'm2' | 'zl';

export interface WierszPorownania {
  klucz: string;
  etykieta: string;
  jednostka: JednostkaWiersza;
  biezacy: number | null;
  wariant: number | null;
  /** „wariant − bieżący” w tych samych jednostkach (mm², grosze, sztuki); `null`, gdy brak którejś wartości. */
  roznica: number | null;
  biezacyTekst: string;
  wariantTekst: string;
  roznicaTekst: string;
}

export function podsumujProjekt(
  projekt: Projekt,
  kosztBruttoGr: number | null = null,
): PodsumowanieProjektu {
  let kondygnacje = 0;
  let pomieszczenia = 0;
  let suma = 0;
  const poKondygnacji = new Map<string, number>();
  for (const o of projekt.objects) {
    if (o.type !== 'house') continue;
    for (const f of o.floors) {
      kondygnacje += 1;
      const w = pomieszczeniaKondygnacji(projekt, o.id, f.id);
      const pole = sumaPolMm2(w);
      pomieszczenia += w.pomieszczenia.length;
      suma += pole;
      poKondygnacji.set(f.name, (poKondygnacji.get(f.name) ?? 0) + pole);
    }
  }
  const w = wskaznikiProjektu(projekt);
  return {
    kondygnacje,
    pomieszczenia,
    powierzchniaPomieszczenMm2: suma,
    powierzchnieKondygnacjiMm2: poKondygnacji,
    powierzchniaZabudowyMm2: w.powierzchniaZabudowy,
    powierzchniaBiologicznieCzynnaMm2: w.powierzchniaBiologicznieCzynna,
    kosztBruttoGr,
  };
}

const grupuj = (cyfry: string) => cyfry.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

/** mm² → „128,24 m²” (zaokrąglenie do 0,01 m² na liczbach całkowitych, bez zmiennoprzecinkowych). */
function tekstM2(mm2: number): string {
  const abs = Math.abs(mm2);
  const setne = Math.floor((abs + 5000) / 10_000);
  const znak = mm2 < 0 && setne > 0 ? MINUS : '';
  const cale = grupuj(String(Math.floor(setne / 100)));
  return `${znak}${cale},${String(setne % 100).padStart(2, '0')}${NBSP}m²`;
}

const tekstZl = (gr: number) => formatujKwote(gr).replace(/^-/, MINUS);
const tekstLiczby = (n: number) => (n < 0 ? `${MINUS}${-n}` : String(n));

const TEKST: Record<JednostkaWiersza, (x: number) => string> = {
  liczba: tekstLiczby,
  m2: tekstM2,
  zl: tekstZl,
};

function wiersz(
  klucz: string,
  etykieta: string,
  jednostka: JednostkaWiersza,
  biezacy: number | null,
  wariant: number | null,
): WierszPorownania {
  const roznica = biezacy === null || wariant === null ? null : wariant - biezacy;
  const t = TEKST[jednostka];
  const znakowana = (r: number) => (r > 0 ? `+${t(r)}` : t(r));
  return {
    klucz,
    etykieta,
    jednostka,
    biezacy,
    wariant,
    roznica,
    biezacyTekst: biezacy === null ? 'brak' : t(biezacy),
    wariantTekst: wariant === null ? 'brak' : t(wariant),
    roznicaTekst: roznica === null ? '—' : roznica === 0 ? 'bez zmian' : znakowana(roznica),
  };
}

/** Wiersze porównania: wartości bieżącego projektu i wariantu oraz różnica „wariant − bieżący”. */
export function porownajWarianty(
  biezacy: PodsumowanieProjektu,
  wariant: PodsumowanieProjektu,
): WierszPorownania[] {
  const nazwy = [
    ...new Set([
      ...biezacy.powierzchnieKondygnacjiMm2.keys(),
      ...wariant.powierzchnieKondygnacjiMm2.keys(),
    ]),
  ];
  const wiersze = [
    wiersz('kondygnacje', 'Liczba kondygnacji', 'liczba', biezacy.kondygnacje, wariant.kondygnacje),
    wiersz(
      'pomieszczenia',
      'Liczba pomieszczeń',
      'liczba',
      biezacy.pomieszczenia,
      wariant.pomieszczenia,
    ),
    wiersz(
      'powierzchnia-pomieszczen',
      'Powierzchnia pomieszczeń',
      'm2',
      biezacy.powierzchniaPomieszczenMm2,
      wariant.powierzchniaPomieszczenMm2,
    ),
    ...nazwy.map((n) =>
      wiersz(
        `kondygnacja:${n}`,
        `Powierzchnia pomieszczeń — ${n}`,
        'm2',
        biezacy.powierzchnieKondygnacjiMm2.get(n) ?? 0,
        wariant.powierzchnieKondygnacjiMm2.get(n) ?? 0,
      ),
    ),
    wiersz(
      'zabudowa',
      'Powierzchnia zabudowy',
      'm2',
      biezacy.powierzchniaZabudowyMm2,
      wariant.powierzchniaZabudowyMm2,
    ),
    wiersz(
      'biologicznie-czynna',
      'Powierzchnia biologicznie czynna',
      'm2',
      biezacy.powierzchniaBiologicznieCzynnaMm2,
      wariant.powierzchniaBiologicznieCzynnaMm2,
    ),
  ];
  if (biezacy.kosztBruttoGr !== null || wariant.kosztBruttoGr !== null) {
    wiersze.push(
      wiersz('koszt', 'Koszt planowany brutto', 'zl', biezacy.kosztBruttoGr, wariant.kosztBruttoGr),
    );
  }
  return wiersze;
}
