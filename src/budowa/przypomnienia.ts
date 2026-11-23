import type { Projekt } from '@/projekt/schemat';
import { regulyNaDzien } from '@/reguly/naDzien';
import type { Zestaw } from '@/reguly/schemat';
import { dodajDni, dodajMiesiace, numerDnia } from './daty';
import type { Harmonogram } from './harmonogram';
import type { PunktListy } from './listy';

/**
 * Przypomnienia (E16-02a, ADR-041): same dane „za X dni” / „po terminie” — tylko w aplikacji
 * (plakietka, „Na dziś”), bez push i serwera. Horyzont to wygoda, nie prawo.
 */

/** Ile dni przed startem planu przypominamy (wygoda, nie przepis). */
export const HORYZONT_PRZYPOMNIEN_DNI = 7;

export type RodzajPrzypomnienia = 'wlasne' | 'start-wkrotce' | 'po-terminie' | 'brak-dokumentu';

export interface Przypomnienie {
  rodzaj: RodzajPrzypomnienia;
  krokId: string;
  /**
   * `start-wkrotce`: dni do startu (0 = dziś); `po-terminie` i `wlasne`: dni od terminu
   * (0 = dziś); `brak-dokumentu`: dni do startu planu (ujemne — już po starcie), `null` bez planu.
   */
  dni: number | null;
  dokumentId?: string;
}

const KOLEJNOSC: Record<RodzajPrzypomnienia, number> = {
  'po-terminie': 0,
  'brak-dokumentu': 1,
  wlasne: 2,
  'start-wkrotce': 3,
};

export function przypomnienia(h: Harmonogram, dzis: string): Przypomnienie[] {
  const dzien = numerDnia(dzis);
  if (dzien === null) return [];
  const wynik: Przypomnienie[] = [];
  for (const s of h.kroki) {
    if (s.status !== 'todo' && s.status !== 'doing') continue;
    const rn = s.przypomnijDnia === null ? null : numerDnia(s.przypomnijDnia);
    if (rn !== null && rn <= dzien) wynik.push({ rodzaj: 'wlasne', krokId: s.id, dni: dzien - rn });
    const start = s.plan ? (numerDnia(s.plan.start) as number) : null;
    const koniec = s.plan ? (numerDnia(s.plan.koniec) as number) : null;
    if (s.status === 'todo' && start !== null) {
      const doStartu = start - dzien;
      if (doStartu >= 0 && doStartu <= HORYZONT_PRZYPOMNIEN_DNI) {
        wynik.push({ rodzaj: 'start-wkrotce', krokId: s.id, dni: doStartu });
      }
    }
    if (koniec !== null && koniec < dzien) {
      wynik.push({ rodzaj: 'po-terminie', krokId: s.id, dni: dzien - koniec });
    }
    const wCzasie = start !== null && start - dzien <= HORYZONT_PRZYPOMNIEN_DNI;
    if (wCzasie) {
      for (const b of s.blokery) {
        if (b.rodzaj === 'dokument') {
          wynik.push({
            rodzaj: 'brak-dokumentu',
            krokId: s.id,
            dni: start - dzien,
            dokumentId: b.dokumentId,
          });
        }
      }
    }
  }
  return wynik.sort(
    (a, b) => KOLEJNOSC[a.rodzaj] - KOLEJNOSC[b.rodzaj] || (a.dni ?? 0) - (b.dni ?? 0),
  );
}

/* ---- Przypomnienia okresowe (E22-04a, ADR-051 p. 8) ---- */

/** Ile dni przed kolejnym terminem cyklicznym przypominamy (wygoda, nie przepis). */
export const HORYZONT_POWTORZEN_DNI = 7;
/** Ile dni przed końcem okresu (rękojmia, gwarancja) przypominamy (wygoda, nie przepis). */
export const HORYZONT_OKRESU_DNI = 30;

export type RodzajPrzypomnieniaOkresowego =
  /** Cykliczny termin (`repeat`): `dni` = dni do terminu (0 = dziś). */
  | 'powtorzenie'
  /** Okres kończy się w horyzoncie: `dni` = dni do końca (0 = dziś). */
  | 'koniec-okresu'
  /** Okres minął: `dni` = dni od końca. */
  | 'okres-minal'
  /** Okres bez wartości (brak w umowie i w `reguly/`): „sprawdź okres w umowie / u prawnika”. */
  | 'okres-bez-daty';

export interface PrzypomnienieOkresowe {
  rodzaj: RodzajPrzypomnieniaOkresowego;
  /** Id punktu listy. */
  punktId: string;
  /** Data terminu (następny termin albo koniec okresu); `null` przy `okres-bez-daty`. */
  termin: string | null;
  dni: number | null;
  /** `projekt` — `months` wpisane z umowy; `reguly` — wartość z reguły `okres-prawny`. */
  zrodlo?: 'projekt' | 'reguly';
}

const KOLEJNOSC_OKRESOWYCH: Record<RodzajPrzypomnieniaOkresowego, number> = {
  'okres-minal': 0,
  'okres-bez-daty': 1,
  'koniec-okresu': 2,
  powtorzenie: 3,
};

/** Okres z `reguly/` w miesiącach albo dniach; `null` — reguły nie ma (jest w `doUzupelnienia`). */
function okresZRegul(
  zestawy: ReadonlyMap<string, Zestaw>,
  okres: NonNullable<PunktListy['okres']>,
  dzien: string,
): { miesiace: number } | { dni: number } | null {
  const zestaw = zestawy.get(okres.zestaw);
  if (zestaw === undefined) return null;
  const regula = regulyNaDzien(zestaw, dzien).find(
    (r) => r.klucz === okres.klucz && r.rodzaj === 'okres-prawny',
  );
  const p = regula?.progi.find((x) => okres.prog === undefined || x.nazwa === okres.prog);
  if (p === undefined) return null;
  if (p.jednostka === 'miesiace') return { miesiace: p.wartosc };
  if (p.jednostka === 'lata') return { miesiace: p.wartosc * 12 };
  if (p.jednostka === 'dni') return { dni: p.wartosc };
  return null;
}

/**
 * Przypomnienia okresowe punktów list (`checks.state[*].repeat/period`). `repeat`: najbliższy termin
 * `from` + k·`everyMonths` ≥ dziś (liczony od `from`, bez dryfu przycięć), w horyzoncie
 * `HORYZONT_POWTORZEN_DNI`. `period`: koniec = `from` + `months`; bez `months` wartość z reguły
 * `okres-prawny` wskazanej przez `okres` punktu, a gdy jej brak — przypomnienie bez daty.
 * Punkty ze statusem „nie dotyczy” pomijane. Bez zapisu wykonania powtórzeń nie ma „zaległych”.
 */
export function przypomnieniaOkresowe(
  projekt: Pick<Projekt, 'checks'>,
  widokList: readonly PunktListy[],
  zestawy: ReadonlyMap<string, Zestaw>,
  dzien: string,
): PrzypomnienieOkresowe[] {
  const dzisN = numerDnia(dzien);
  if (dzisN === null) return [];
  const punkty = new Map(widokList.map((p) => [p.id, p]));
  const wynik: PrzypomnienieOkresowe[] = [];
  for (const [punktId, stan] of Object.entries(projekt.checks?.state ?? {})) {
    if (stan.status === 'na') continue;
    if (stan.repeat !== undefined) {
      const { from, everyMonths } = stan.repeat;
      const fromN = numerDnia(from) as number;
      let termin = from;
      if (fromN < dzisN) {
        // Najmniejsze k, dla którego termin ≥ dziś; zaczynamy od oszacowania z różnicy miesięcy.
        const miesiecyOd = (Number(dzien.slice(0, 4)) - Number(from.slice(0, 4))) * 12;
        let k = Math.max(0, Math.floor((miesiecyOd - 12) / everyMonths));
        let t = dodajMiesiace(from, k * everyMonths);
        while (t !== null && (numerDnia(t) as number) < dzisN) {
          k += 1;
          t = dodajMiesiace(from, k * everyMonths);
        }
        if (t === null) continue;
        termin = t;
      }
      const dni = (numerDnia(termin) as number) - dzisN;
      if (dni <= HORYZONT_POWTORZEN_DNI) {
        wynik.push({ rodzaj: 'powtorzenie', punktId, termin, dni });
      }
    }
    if (stan.period !== undefined) {
      const { from, months } = stan.period;
      let koniec: string | null = null;
      let zrodlo: 'projekt' | 'reguly' = 'projekt';
      if (months !== undefined) {
        koniec = dodajMiesiace(from, months);
      } else {
        zrodlo = 'reguly';
        const okres = punkty.get(punktId)?.okres;
        const z = okres === undefined ? null : okresZRegul(zestawy, okres, dzien);
        if (z !== null)
          koniec = 'miesiace' in z ? dodajMiesiace(from, z.miesiace) : dodajDni(from, z.dni);
      }
      if (koniec === null) {
        wynik.push({ rodzaj: 'okres-bez-daty', punktId, termin: null, dni: null });
        continue;
      }
      const dni = (numerDnia(koniec) as number) - dzisN;
      if (dni < 0) {
        wynik.push({ rodzaj: 'okres-minal', punktId, termin: koniec, dni: -dni, zrodlo });
      } else if (dni <= HORYZONT_OKRESU_DNI) {
        wynik.push({ rodzaj: 'koniec-okresu', punktId, termin: koniec, dni, zrodlo });
      }
    }
  }
  return wynik.sort(
    (a, b) =>
      KOLEJNOSC_OKRESOWYCH[a.rodzaj] - KOLEJNOSC_OKRESOWYCH[b.rodzaj] ||
      (a.dni ?? 0) - (b.dni ?? 0) ||
      a.punktId.localeCompare(b.punktId),
  );
}
