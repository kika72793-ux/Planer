import { wspolczynnikU } from '@/geometria/przenikanie';
import type { Przegroda, Projekt } from '@/projekt/schemat';
import { regulyNaDzien } from './naDzien';
import type { PodstawaPrawna } from './ocena';
import type { Regula, Zestaw } from './schemat';
import { opisPodstawy } from './zestaw';

/**
 * Ocena U przegród według reguł (E22-06b, ADR-051 p. 10). U liczy `geometria/przenikanie`
 * (mW/(m²·K), liczby całkowite); granica `u-max` (reguła rodzaju `przenikanie-przegrody`)
 * pochodzi wyłącznie z danych zestawu — w kodzie nie ma żadnej wartości granicznej.
 * Wynik jest orientacyjny: bez mostków, poprawek ΔU i charakterystyki energetycznej.
 */

/** Opis dla interfejsu, gdy zestaw nie ma jeszcze wartości granicznej z tekstu jednolitego. */
export const CZEKA_NA_TEKST_JEDNOLITY = 'czeka na tekst jednolity';

/** Nazwa progu reguły `przenikanie-przegrody` (`rodzaje.ts`). */
const PROG_U = 'u-max';

export type StatusPrzegrody = 'spelnia' | 'nie-spelnia' | 'wymaga-sprawdzenia' | 'brak-danych';

export type PowodBrakuDanych =
  /** Przegroda z warstwami bez `rs` — oporów przejmowania nie zgadujemy. */
  | 'brak-rs'
  /** Klucz `wt-u-<rodzaj>` jest w `doUzupelnienia` — czeka na tekst jednolity. */
  | 'czeka-na-tekst'
  /** Reguła dla rodzaju istnieje, lecz nie obowiązuje w dniu oceny. */
  | 'nie-obowiazuje'
  /** Żaden zestaw nie ma ani reguły, ani wpisu do uzupełnienia dla tego rodzaju. */
  | 'brak-reguly';

export interface WynikPrzegrody {
  przegrodaId: string;
  nazwa: string;
  rodzaj: Przegroda['kind'];
  status: StatusPrzegrody;
  /** U przegrody w mW/(m²·K); `null` — nie da się policzyć (brak `rs`). 0 = poniżej dokładności. */
  uMW: number | null;
  /** Wartość graniczna z reguły (mW/(m²·K)); `null` — brak progu w danych. */
  uMaxMW: number | null;
  /** Zapas `uMax − U` w mW/(m²·K), ujemny — przekroczenie; `null` bez obu wartości. */
  odlegloscMW: number | null;
  /** Dlaczego `brak-danych` (jedyny status bez wartości do porównania). */
  powod?: PowodBrakuDanych;
  /** Opis do pokazania: komunikat „czeka na tekst jednolity” itp. */
  opis: string;
  /** Akt, paragraf/załącznik i cytat — tylko gdy znaleziono regułę. */
  podstawa: PodstawaPrawna | null;
  regulaId: string | null;
  zestaw: { id: string; wersja: string; stanPrawnyNa: string | null } | null;
}

const OPISY_BRAKU: Readonly<Record<PowodBrakuDanych, string>> = {
  'brak-rs': 'brak oporów przejmowania (rs) — nie można policzyć U',
  'czeka-na-tekst': CZEKA_NA_TEKST_JEDNOLITY,
  'nie-obowiazuje': 'reguła nie obowiązuje w dniu oceny',
  'brak-reguly': 'brak reguły dla tego rodzaju przegrody w zestawach',
};

function uPrzegrody(p: Przegroda): number | null {
  if (p.uValue !== undefined) return p.uValue;
  /* v8 ignore next -- schemat: przegroda bez uValue ma warstwy (schemat.ts) */
  const warstwy = (p.layers ?? []).map((w) => ({ gruboscMm: w.thickness, lambdaMW: w.lambda }));
  return wspolczynnikU(warstwy, p.rs)?.uMW ?? null;
}

const dotyczyRodzaju = (r: Regula, rodzaj: string): boolean => {
  const w = r.warunki['przegrody'];
  return r.rodzaj === 'przenikanie-przegrody' && Array.isArray(w) && w.includes(rodzaj);
};

/**
 * Ocena przegród projektu (`energy.partitions`, w kolejności projektu) według reguł zestawów
 * obowiązujących w dniu `dzien` (RRRR-MM-DD). Brak `energy` → pusta lista.
 *
 * Status: `spelnia` (U ≤ `u-max`) / `nie-spelnia` / `brak-danych` (brak `rs`, brak progu w danych
 * albo reguły). Reguła niezweryfikowana z tekstem jednolitym daje co najwyżej
 * `wymaga-sprawdzenia` (jak `ocenProjekt`). Pierwsza pasująca reguła z listy zestawów wygrywa.
 */
export function ocenPrzegrody(
  projekt: Projekt,
  zestawy: readonly Zestaw[],
  dzien: string,
): WynikPrzegrody[] {
  const obowiazujace = zestawy.map((zestaw) => ({ zestaw, reguly: regulyNaDzien(zestaw, dzien) }));
  return (projekt.energy?.partitions ?? []).map((p): WynikPrzegrody => {
    const uMW = uPrzegrody(p);
    const wspolne = { przegrodaId: p.id, nazwa: p.name, rodzaj: p.kind, uMW };
    const brak = (powod: PowodBrakuDanych): WynikPrzegrody => ({
      ...wspolne,
      status: 'brak-danych',
      uMaxMW: null,
      odlegloscMW: null,
      powod,
      opis: OPISY_BRAKU[powod],
      podstawa: null,
      regulaId: null,
      zestaw: null,
    });
    let znaleziona: { regula: Regula; zestaw: Zestaw; uMax: number } | undefined;
    for (const { zestaw, reguly } of obowiazujace) {
      for (const regula of reguly.filter((r) => dotyczyRodzaju(r, p.kind))) {
        // Schemat gwarantuje próg `u-max` (rodzaje.ts) — pusty próg to wyłącznie `doUzupelnienia`.
        const prog = regula.progi.find((x) => x.nazwa === PROG_U);
        if (znaleziona === undefined && prog !== undefined) {
          znaleziona = { regula, zestaw, uMax: prog.wartosc };
        }
      }
    }
    if (uMW === null) return brak('brak-rs');
    if (znaleziona === undefined) {
      const klucz = `wt-u-${p.kind}`;
      if (zestawy.some((z) => z.doUzupelnienia.some((d) => d.klucz === klucz))) {
        return brak('czeka-na-tekst');
      }
      const istnieje = zestawy.some((z) => z.reguly.some((r) => dotyczyRodzaju(r, p.kind)));
      return brak(istnieje ? 'nie-obowiazuje' : 'brak-reguly');
    }
    const { regula, zestaw, uMax } = znaleziona;
    const zgodnie = uMW <= uMax ? 'spelnia' : 'nie-spelnia';
    const status: StatusPrzegrody =
      regula.weryfikacja.status === 'niezweryfikowana' ? 'wymaga-sprawdzenia' : zgodnie;
    return {
      ...wspolne,
      status,
      uMaxMW: uMax,
      odlegloscMW: uMax - uMW,
      opis:
        zgodnie === 'spelnia'
          ? 'U nie przekracza wartości granicznej'
          : 'U przekracza wartość graniczną',
      podstawa: {
        opis: opisPodstawy(regula),
        cytat: regula.cytat,
        akt: regula.akt,
        nazwaReguly: regula.nazwa,
      },
      regulaId: regula.id,
      zestaw: { id: zestaw.id, wersja: zestaw.wersja, stanPrawnyNa: zestaw.stanPrawnyNa },
    };
  });
}
