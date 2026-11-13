import { odlegloscPunktOdcinek, odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { boki, czyProsty, pole } from '@/geometria/wielokat';
import { formatujM, formatujPole } from '@/wspolne/jednostki';

/**
 * Pomiar na zdjęciu (E11-05a, ADR-045): czyste funkcje narzędzia „zmierz”. Punkty w mm lokalnych
 * działki (liczby całkowite), wyniki w mm / mm² (całkowite) i w tekście po polsku (m z 2 miejscami).
 * Pomiar niczego nie zmienia w projekcie — stan należy do widoku. Długość liczona w układzie
 * PL-1992, jak w ewidencji (różni się od długości w terenie, zwykle o ~0,1 %).
 */

export type RodzajPomiaru = 'dlugosc' | 'pole';

export interface StanPomiaru {
  readonly rodzaj: RodzajPomiaru;
  readonly punkty: readonly Punkt[];
  /** Esc: pomiar zakończony — wynik zostaje, kolejne kliknięcia nie dodają punktów. */
  readonly zakonczony: boolean;
}

export const OPIS_UKLADU = 'długość w układzie PL-1992, jak w ewidencji';
export const KOMUNIKAT_SAMOPRZECIECIE =
  'Obrys przecina sam siebie — pole nie ma sensu. Cofnij ostatni punkt (Backspace).';
export const KOMUNIKAT_ZA_MALO_PUNKTOW_POLA = 'Wskaż co najmniej 3 punkty, żeby zmierzyć pole.';
export const KOMUNIKAT_ZA_MALO_PUNKTOW_DLUGOSCI =
  'Wskaż co najmniej 2 punkty, żeby zmierzyć długość.';
/** Promień przyciągania do wierzchołków granicy (px ekranu). */
export const PROMIEN_PRZYCIAGANIA_PX = 12;

export const pustyPomiar = (rodzaj: RodzajPomiaru): StanPomiaru => ({
  rodzaj,
  punkty: [],
  zakonczony: false,
});

const rownePunkty = (a: Punkt, b: Punkt) => a[0] === b[0] && a[1] === b[1];

/** Dodaje punkt (zaokrąglony do mm); identyczny z ostatnim i punkty po zakończeniu są pomijane. */
export function dodajPunkt(stan: StanPomiaru, p: Punkt): StanPomiaru {
  if (stan.zakonczony) return stan;
  const q: Punkt = [Math.round(p[0]), Math.round(p[1])];
  const ostatni = stan.punkty[stan.punkty.length - 1];
  if (ostatni && rownePunkty(ostatni, q)) return stan;
  return { ...stan, punkty: [...stan.punkty, q] };
}

/** Backspace: cofa ostatni punkt (i wznawia zakończony pomiar). */
export function cofnijPunkt(stan: StanPomiaru): StanPomiaru {
  if (stan.punkty.length === 0) return stan;
  return { ...stan, punkty: stan.punkty.slice(0, -1), zakonczony: false };
}

/** Wymagana liczba punktów wyniku. */
const minimum = (r: RodzajPomiaru) => (r === 'pole' ? 3 : 2);

/**
 * Esc: pierwsze naciśnięcie kończy pomiar (wynik zostaje), kolejne — albo Esc przy za małej liczbie
 * punktów — oznacza wyjście z narzędzia (`wyjscie: true`).
 */
export function zakonczPomiar(stan: StanPomiaru): { stan: StanPomiaru; wyjscie: boolean } {
  if (stan.zakonczony || stan.punkty.length < minimum(stan.rodzaj)) {
    return { stan, wyjscie: true };
  }
  return { stan: { ...stan, zakonczony: true }, wyjscie: false };
}

/**
 * Przyciąganie do wierzchołków granicy: gdy najbliższy leży w promieniu `promienMm`, wynik to
 * dokładnie ten wierzchołek; inaczej punkt zaokrąglony do mm. `wlaczone = false` — bez przyciągania.
 */
export function przyciagnij(
  p: Punkt,
  granica: readonly Punkt[],
  promienMm: number,
  wlaczone = true,
): Punkt {
  const zaokraglony: Punkt = [Math.round(p[0]), Math.round(p[1])];
  if (!wlaczone) return zaokraglony;
  let najlepszy: Punkt | null = null;
  let d = Infinity;
  for (const w of granica) {
    const odl = odlegloscPunktow(p, w);
    if (odl <= promienMm && odl < d) {
      najlepszy = w;
      d = odl;
    }
  }
  return najlepszy ?? zaokraglony;
}

/** Długość łamanej (albo obwód zamkniętego wielokąta) w mm, zaokrąglona raz na końcu. */
export function dlugoscMm(punkty: readonly Punkt[], zamknieta = false): number {
  let suma = 0;
  const n = zamknieta ? punkty.length : punkty.length - 1;
  for (let i = 0; i < n; i++) {
    suma += odlegloscPunktow(punkty[i] as Punkt, punkty[(i + 1) % punkty.length] as Punkt);
  }
  return Math.round(suma);
}

/** Pole prostego wielokąta w mm² (całkowite) albo null (za mało punktów / samoprzecięcie). */
export function poleMm2(punkty: readonly Punkt[]): number | null {
  if (punkty.length < 3 || !czyProsty(punkty)) return null;
  return Math.round(pole(punkty));
}

export interface BokPorownania {
  /** Numer boku granicy (0 = od wierzchołka 0 do 1). */
  readonly bok: number;
  readonly dlugoscBokuMm: number;
  /** (pomiar − bok) / bok w setnych procenta (całkowite). */
  readonly roznicaSetnePromila: number;
  readonly tekst: string;
}

/** Setne procenta jako tekst: 52 → „+0,52 %”, −7 → „−0,07 %”. */
export function formatujRoznice(setne: number): string {
  const a = Math.abs(setne);
  const tekst = `${Math.floor(a / 100)},${String(a % 100).padStart(2, '0')} %`;
  return setne > 0 ? `+${tekst}` : setne < 0 ? `−${tekst}` : tekst;
}

/** Bok granicy najbliższy odcinkowi pomiaru (suma odległości końców) i różnica względem jego długości. */
export function porownajZBokiem(
  a: Punkt,
  b: Punkt,
  granica: readonly Punkt[],
): BokPorownania | null {
  if (granica.length < 3) return null;
  let wybrany = -1;
  let min = Infinity;
  boki(granica).forEach(([c, d], i) => {
    const s = odlegloscPunktOdcinek(a, c, d) + odlegloscPunktOdcinek(b, c, d);
    if (s < min) {
      min = s;
      wybrany = i;
    }
  });
  const [c, d] = boki(granica)[wybrany] as [Punkt, Punkt];
  const bok = Math.round(odlegloscPunktow(c, d));
  if (bok <= 0) return null;
  const pomiar = Math.round(odlegloscPunktow(a, b));
  const setne = Math.round(((pomiar - bok) * 10_000) / bok);
  return {
    bok: wybrany,
    dlugoscBokuMm: bok,
    roznicaSetnePromila: setne,
    tekst: `Bok granicy ${formatujM(bok, 2)}; różnica ${formatujRoznice(setne)}`,
  };
}

export interface OpisPomiaru {
  /** Długość łamanej (rodzaj „dlugosc”) albo obwód (rodzaj „pole”) w mm; null — za mało punktów. */
  readonly dlugoscMm: number | null;
  readonly poleMm2: number | null;
  /** Odcinki łamanej w mm (przy polu — także zamykający). */
  readonly odcinkiMm: readonly number[];
  readonly porownanie: BokPorownania | null;
  /** Komunikat zamiast wyniku (za mało punktów, samoprzecięcie) albo null. */
  readonly komunikat: string | null;
  /** Gotowy tekst wyniku do regionu `aria-live` (m z 2 miejscami) albo null. */
  readonly tekst: string | null;
}

/** Wynik pomiaru ze stanu: liczby (mm, mm²) i tekst dla interfejsu. */
export function opiszPomiar(stan: StanPomiaru, granica: readonly Punkt[]): OpisPomiaru {
  const p = stan.punkty;
  const zamknieta = stan.rodzaj === 'pole' && p.length >= 3;
  const odcinki: number[] = [];
  const n = zamknieta ? p.length : p.length - 1;
  for (let i = 0; i < n; i++) {
    odcinki.push(Math.round(odlegloscPunktow(p[i] as Punkt, p[(i + 1) % p.length] as Punkt)));
  }
  if (stan.rodzaj === 'dlugosc') {
    if (p.length < 2) {
      return {
        dlugoscMm: null,
        poleMm2: null,
        odcinkiMm: odcinki,
        porownanie: null,
        komunikat: KOMUNIKAT_ZA_MALO_PUNKTOW_DLUGOSCI,
        tekst: null,
      };
    }
    const d = dlugoscMm(p);
    const por = p.length === 2 ? porownajZBokiem(p[0] as Punkt, p[1] as Punkt, granica) : null;
    return {
      dlugoscMm: d,
      poleMm2: null,
      odcinkiMm: odcinki,
      porownanie: por,
      komunikat: null,
      tekst: `Długość: ${formatujM(d, 2)} (${OPIS_UKLADU})` + (por ? `. ${por.tekst}` : ''),
    };
  }
  if (p.length < 3) {
    return {
      dlugoscMm: null,
      poleMm2: null,
      odcinkiMm: odcinki,
      porownanie: null,
      komunikat: KOMUNIKAT_ZA_MALO_PUNKTOW_POLA,
      tekst: null,
    };
  }
  const pl = poleMm2(p);
  if (pl === null) {
    return {
      dlugoscMm: null,
      poleMm2: null,
      odcinkiMm: odcinki,
      porownanie: null,
      komunikat: KOMUNIKAT_SAMOPRZECIECIE,
      tekst: null,
    };
  }
  const obwod = dlugoscMm(p, true);
  return {
    dlugoscMm: obwod,
    poleMm2: pl,
    odcinkiMm: odcinki,
    porownanie: null,
    komunikat: null,
    tekst: `Pole: ${formatujPole(pl)}; obwód: ${formatujM(obwod, 2)} (${OPIS_UKLADU})`,
  };
}
