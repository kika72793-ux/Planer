import {
  MAKS_WPISANA_DLUGOSC,
  czyWyrazenie,
  formatujM,
  parsujDlugosc,
  parsujKat,
} from './jednostki';
import type { JednostkaDlugosci, Mm, SetneStopnia } from './jednostki';
import type { Wynik } from './wynik';

// Literały zamiast `porazka`/`sukces`: moduł doczytywany leniwie nie zależy od innych kawałków.
const porazka = (blad: string): Wynik<never> => ({ ok: false, blad });
const sukces = <T>(wartosc: T): Wynik<T> => ({ ok: true, wartosc });

/**
 * Wyrażenia w polach liczbowych (E23-09b, ADR-050 p. 8): `+ − × * / :`, nawiasy, przecinek
 * dziesiętny, jednostka przy składniku („2 m + 30 cm”). Parser zstępujący — bez `eval` i
 * `new Function` (CSP). Cała arytmetyka na ułamkach `BigInt` (licznik/mianownik), więc
 * „(4+2)/3” to dokładnie 2, a „0,1+0,2” dokładnie 0,3.
 *
 * Wymiar: składnik z jednostką to długość, bez jednostki — liczba (w jednostce domyślnej pola
 * dopiero w wyniku albo przy dodawaniu do długości). Długość × długość i liczba ÷ długość są
 * błędem; długość ÷ długość to liczba.
 *
 * Reguła zaokrąglenia: wynik końcowy do pełnej jednostki (1 mm; kąt 0,01°) „połowa od zera”
 * (2,5 mm → 3 mm, −2,5 mm → −3 mm); wcześniej nic nie jest zaokrąglane.
 */

export const MAKS_ZNAKOW_WYRAZENIA = 64;

const ZERO = BigInt(0);
const JEDEN = BigInt(1);
const DZIESIEC = BigInt(10);

interface Ulamek {
  n: bigint;
  d: bigint;
  /** 0 — liczba, 1 — długość (kąt). */
  w: number;
}

const nwd = (a: bigint, b: bigint): bigint => {
  while (b) [a, b] = [b, a % b];
  return a < ZERO ? -a : a;
};
const ul = (n: bigint, d: bigint, w: number): Ulamek => {
  const g = nwd(n, d);
  const z = d < ZERO ? -JEDEN : JEDEN;
  return { n: (n / g) * z, d: (d / g) * z, w };
};

/** Błąd wewnętrzny parsera — łapany w `licz`. */
class Blad {
  constructor(readonly tekst: string) {}
}

/**
 * Rdzeń wyrażeń: `domyslna` — mm na jednostkę składników bez jednostki, `jednostki` — nazwy
 * jednostek z mnożnikami, `maks` — największy dopuszczony wynik (opis w `opisMaks`). Bez importów
 * z `jednostki`: pola doczytują ten moduł leniwie, więc kawałek nie zależy od reszty startu.
 */
function licz(
  tekst: string,
  domyslna: number,
  jednostki: Record<string, number>,
  opis: string,
  maks: number,
  opisMaks: string,
): Wynik<number> {
  const t = tekst.trim();
  const zle = () => new Blad(`„${t}” nie jest poprawnym wyrażeniem (${opis})`);
  let i = 0;
  const nazwy = Object.keys(jednostki).sort((a, b) => b.length - a.length);
  const spacje = () => {
    while (t[i] === ' ') i++;
  };
  const znak = (z: string) => {
    spacje();
    const c = t[i];
    return c !== undefined && z.includes(c) ? t[i++] : undefined;
  };
  const dodaj = (a: Ulamek, b: Ulamek, minus: boolean): Ulamek => {
    // Liczba dodawana do długości (i odwrotnie) ma jednostkę domyślną pola.
    const w = Math.max(a.w, b.w);
    const doW = (x: Ulamek) => (x.w < w ? ul(x.n * BigInt(domyslna), x.d, w) : x);
    const [x, y] = [doW(a), doW(b)];
    const n = x.n * y.d + (minus ? -y.n : y.n) * x.d;
    return ul(n, x.d * y.d, w);
  };

  const liczba = (): Ulamek => {
    spacje();
    const m = /^(\d+)(?:[.,](\d+))?/.exec(t.slice(i));
    if (!m) throw zle();
    i += m[0].length;
    const ulamek = m[2] ?? '';
    let w = ul(BigInt(m[1] + ulamek), DZIESIEC ** BigInt(ulamek.length), 0);
    spacje();
    const reszta = t.slice(i);
    const nazwa = nazwy.find(
      (n) => reszta.startsWith(n) && !/^[a-ząćęłńóśźż]/i.test(reszta.slice(n.length)),
    );
    if (nazwa) {
      i += nazwa.length;
      w = ul(w.n * BigInt(jednostki[nazwa] as number), w.d, 1);
    }
    return w;
  };
  const czynnik = (): Ulamek => {
    if (znak('-−')) {
      const x = czynnik();
      return { ...x, n: -x.n };
    }
    if (znak('+')) return czynnik();
    if (znak('(')) {
      const x = wyrazenie();
      if (!znak(')')) throw zle();
      return x;
    }
    return liczba();
  };
  const skladnik = (): Ulamek => {
    let x = czynnik();
    for (let op = znak('*×/:'); op; op = znak('*×/:')) {
      const y = czynnik();
      const dziel = op === '/' || op === ':';
      if (dziel && y.n === ZERO) throw new Blad(`Dzielenie przez zero w „${t}”`);
      const w = x.w + (dziel ? -y.w : y.w);
      if (w < 0 || w > 1) {
        throw new Blad(`W „${t}” mnożenie lub dzielenie nie daje długości (np. 2 m * 3, 6 m / 2)`);
      }
      x = dziel ? ul(x.n * y.d, x.d * y.n, w) : ul(x.n * y.n, x.d * y.d, w);
    }
    return x;
  };
  function wyrazenie(): Ulamek {
    let x = skladnik();
    for (let op = znak('+-−'); op; op = znak('+-−')) x = dodaj(x, skladnik(), op !== '+');
    return x;
  }

  if (t.length > MAKS_ZNAKOW_WYRAZENIA) {
    return porazka(`Wyrażenie jest za długie (najwyżej ${MAKS_ZNAKOW_WYRAZENIA} znaków)`);
  }
  try {
    const x = wyrazenie();
    spacje();
    if (i < t.length) throw zle();
    const n = x.w === 0 ? x.n * BigInt(domyslna) : x.n;
    // Połowa od zera: floor((2|n| + d) / 2d) ze znakiem n.
    const mod = n < ZERO ? -n : n;
    const q = (mod * BigInt(2) + x.d) / (x.d * BigInt(2));
    const wynik = Number(n < ZERO ? -q : q);
    if (!(Math.abs(wynik) <= maks)) {
      return porazka(`Wynik „${t}” przekracza ${opisMaks}`);
    }
    return sukces(wynik === 0 ? 0 : wynik);
  } catch (e) {
    // Tylko `Blad` (długość tekstu ≤ 64 znaki, więc arytmetyka `BigInt` nie zawodzi).
    return porazka((e as Blad).tekst);
  }
}

const SKALA_DLUGOSCI: Record<JednostkaDlugosci, number> = { m: 1000, cm: 10, mm: 1 };

/**
 * Długość z wyrażenia — dla pól (`ui/wyrazeniaLeniwe.ts`, bez importu `jednostki` w tym module):
 * `maks` to największy dopuszczony wynik w mm, `opisMaks` jego zapis w komunikacie.
 */
export const liczDlugosc = (
  tekst: string,
  maks: Mm,
  opisMaks: string,
  jednostkaDomyslna: JednostkaDlugosci = 'm',
): Wynik<Mm> =>
  licz(
    tekst,
    SKALA_DLUGOSCI[jednostkaDomyslna],
    SKALA_DLUGOSCI,
    'np. 22+3, 2 m + 30 cm, (4+2)/3',
    maks,
    opisMaks,
  );

/** Kąt z wyrażenia (setne stopnia); „°” przy składniku jest dozwolone. */
export const liczKat = (tekst: string): Wynik<SetneStopnia> =>
  licz(
    tekst,
    100,
    { '°': 100 },
    'np. 30+15, 90/4',
    Number.MAX_SAFE_INTEGER,
    'zakres liczb całkowitych',
  );

/**
 * Oblicza długość: zwykła liczba z jednostką idzie jak dotąd przez `parsujDlugosc` (te same
 * komunikaty i ścisłość), wyrażenie — przez parser. Wynik w mm, zaokrąglony do 1 mm.
 */
export function obliczDlugosc(
  tekst: string,
  jednostkaDomyslna: JednostkaDlugosci = 'm',
): Wynik<Mm> {
  const t = tekst.trim();
  if (!czyWyrazenie(t) && t.length <= MAKS_ZNAKOW_WYRAZENIA) {
    return parsujDlugosc(tekst, jednostkaDomyslna);
  }
  return liczDlugosc(
    tekst,
    MAKS_WPISANA_DLUGOSC,
    formatujM(MAKS_WPISANA_DLUGOSC, 0),
    jednostkaDomyslna,
  );
}

/** Jak `obliczDlugosc`, dla kątów w stopniach (wynik w setnych stopnia, np. „30+15” → 4500). */
export function obliczKat(tekst: string): Wynik<SetneStopnia> {
  const t = tekst.trim();
  if (!czyWyrazenie(t.replace(/\s*°$/, '')) && t.length <= MAKS_ZNAKOW_WYRAZENIA) {
    return parsujKat(tekst);
  }
  return liczKat(tekst);
}
