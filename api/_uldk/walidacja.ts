import { porazka, sukces, type Wynik } from '../../src/wspolne/wynik.ts';

/** Kody błędów proxy ULDK (ADR-027). */
export type KodBleduUldk = 'niepoprawne-dane' | 'nie-znaleziono' | 'usluga-niedostepna' | 'limit';

export interface BladUldk {
  kod: KodBleduUldk;
  komunikat: string;
}

/** Zwalidowane zapytanie — jedyna postać, z której budujemy adres do GUGiK. */
export type ZapytanieUldk =
  | { rodzaj: 'id'; id: string }
  | { rodzaj: 'nr'; obreb: string; nr: string }
  | { rodzaj: 'xy'; x: number; y: number };

// Identyfikator TERYT (R: rodzaj jednostki 1–9, m.in. 8 — dzielnice Warszawy, 9 — delegatury): WWPPGG_R.OOOO[.AR_n].NR[/n], np. 141201_1.0001.123/4.
const ID_DZIALKI = /^\d{6}_[1-9]\.\d{4}(\.AR_\d{1,3})?\.\d{1,5}[A-Za-z]?(\/\d{1,5})?$/;
const OBREB = /^\d{6}_[1-9]\.\d{4}$/;
const NR_DZIALKI = /^\d{1,5}[A-Za-z]?(\/\d{1,5})?$/;
const LICZBA = /^\d{1,7}(\.\d{1,2})?$/;

/** Zakres EPSG:2180 obejmujący Polskę (metry) — z zapasem. */
export const ZAKRES_2180 = { min: 100_000, max: 900_000 } as const;

const blad = (komunikat: string) => porazka<BladUldk>({ kod: 'niepoprawne-dane', komunikat });

/** Waliduje parametry zapytania (query string); nie przyjmuje żadnych adresów. */
export function waliduj(p: URLSearchParams): Wynik<ZapytanieUldk, BladUldk> {
  const rodzaj = p.get('zapytanie');
  if (rodzaj === 'id') {
    const id = (p.get('id') ?? '').trim();
    return ID_DZIALKI.test(id)
      ? sukces({ rodzaj, id })
      : blad('Niepoprawny identyfikator działki.');
  }
  if (rodzaj === 'nr') {
    const obreb = (p.get('obreb') ?? '').trim();
    const nr = (p.get('nr') ?? '').trim();
    if (!OBREB.test(obreb)) return blad('Niepoprawny identyfikator obrębu.');
    return NR_DZIALKI.test(nr) ? sukces({ rodzaj, obreb, nr }) : blad('Niepoprawny numer działki.');
  }
  if (rodzaj === 'xy') {
    const sx = (p.get('x') ?? '').trim();
    const sy = (p.get('y') ?? '').trim();
    if (!LICZBA.test(sx) || !LICZBA.test(sy)) return blad('Współrzędne muszą być liczbami (m).');
    const x = Number(sx);
    const y = Number(sy);
    const wZakresie = (v: number) => v >= ZAKRES_2180.min && v <= ZAKRES_2180.max;
    return wZakresie(x) && wZakresie(y)
      ? sukces({ rodzaj, x, y })
      : blad('Współrzędne poza zakresem EPSG:2180 dla Polski.');
  }
  return blad('Nieznany rodzaj zapytania (id, nr, xy).');
}
