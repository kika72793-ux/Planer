import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Układ współrzędnych geoportalu (E11-01a, ADR-045): EPSG:2180 (PL-1992) ↔ lokalny układ działki.
 * Lokalny układ z ULDK ma osie siatki PL-1992 (x = wschód, y = północ) i początek w `origin2180`
 * (ADR-028), więc przejście to samo przesunięcie w mm całkowitych — bez obrotu, skali i błędów
 * zaokrągleń. Wszystko tu to liczby całkowite w mm; nigdzie nie ma `-0`.
 */

/** Punkt w EPSG:2180 w mm: `[wschód, północ]` (jak `origin2180` i osie lokalne x, y). */
export type Punkt2180Mm = readonly [number, number];

/** Obszar w EPSG:2180 w mm (półotwarty: `min ≤ w < max`), wyrównany do wielokrotności kroku. */
export interface Obszar2180Mm {
  readonly minWschod: number;
  readonly minPolnoc: number;
  readonly maxWschod: number;
  readonly maxPolnoc: number;
}

/** Tyle z działki potrzebuje geoportal (`Dzialka` z projektu pasuje strukturalnie). */
export interface DzialkaGis {
  readonly boundary: readonly (readonly [number, number])[];
  readonly origin2180?: readonly [number, number];
}

export const BRAK_POLOZENIA =
  'Działka nie ma położenia w układzie państwowym. Zaimportuj granicę z ULDK, żeby pobrać zdjęcie i teren.';

/** Domyślny margines obszaru pobrania wokół granicy: 20 m. */
export const MARGINES_POBRANIA_MM = 20_000;
/** Domyślny krok wyrównania obszaru: 2 m (węzły NMT co 1 m i co 2 m leżą w tej siatce). */
export const KROK_OBSZARU_MM = 2_000;

/** Zamiana `-0` na `0`. */
const bezMinusZera = (x: number): number => x + 0;

const calkowity = (x: number): boolean => Number.isSafeInteger(x);

function originDzialki(site: Pick<DzialkaGis, 'origin2180'>): Wynik<Punkt2180Mm> {
  const o = site.origin2180;
  if (o === undefined) return porazka(BRAK_POLOZENIA);
  if (!calkowity(o[0]) || !calkowity(o[1])) {
    return porazka('Położenie działki (origin2180) musi być liczbą całkowitą mm.');
  }
  return sukces(o);
}

/** Punkt lokalny (mm) → EPSG:2180 (mm): dodanie `origin2180`. */
export function na2180(
  p: readonly [number, number],
  site: Pick<DzialkaGis, 'origin2180'>,
): Wynik<Punkt2180Mm> {
  const o = originDzialki(site);
  if (!o.ok) return o;
  if (!calkowity(p[0]) || !calkowity(p[1]))
    return porazka('Punkt musi mieć współrzędne w pełnych mm.');
  return sukces([bezMinusZera(p[0] + o.wartosc[0]), bezMinusZera(p[1] + o.wartosc[1])] as const);
}

/** Punkt w EPSG:2180 (mm) → lokalny (mm): odjęcie `origin2180`. */
export function naLokalny(
  p: Punkt2180Mm,
  site: Pick<DzialkaGis, 'origin2180'>,
): Wynik<readonly [number, number]> {
  const o = originDzialki(site);
  if (!o.ok) return o;
  if (!calkowity(p[0]) || !calkowity(p[1]))
    return porazka('Punkt musi mieć współrzędne w pełnych mm.');
  return sukces([bezMinusZera(p[0] - o.wartosc[0]), bezMinusZera(p[1] - o.wartosc[1])] as const);
}

/**
 * Liczba dziesiętna z tekstu (metry) → mm całkowite, bez liczb zmiennoprzecinkowych:
 * `'637928.125'` → 637928125. Więcej niż 3 miejsca po kropce → zaokrąglenie połówek od zera, raz
 * (decyduje czwarta cyfra: reszta ≥ 0,5 mm daje +1 mm co do modułu). Przyjmuje `[+-]cyfry[.cyfry]`
 * (kropka dziesiętna, bez przecinka, wykładnika i spacji w środku; brzegowe odstępy są ucinane).
 */
export function mmZTekstu(tekst: string): Wynik<number> {
  const m = /^([+-]?)(\d{1,12})(?:\.(\d+))?$/.exec(tekst.trim());
  if (m === null) return porazka(`Niepoprawna liczba dziesiętna: „${tekst.slice(0, 40)}”.`);
  const [, znak, calosci, ulamek = ''] = m;
  const miejsca = (ulamek + '000').slice(0, 3);
  let mm = Number(calosci) * 1000 + Number(miejsca);
  if (ulamek.length > 3 && ulamek.charCodeAt(3) >= 53) mm += 1; // '5'
  return sukces(znak === '-' ? bezMinusZera(-mm) : mm);
}

/** Mm całkowite → metry tekstem z trzema miejscami: `637928125` → `'637928.125'` (odwrotność `mmZTekstu`). */
export function formatM(mm: number): string {
  if (!calkowity(mm)) throw new RangeError(`Niepoprawna długość: ${mm}`);
  const modul = Math.abs(mm);
  const calosci = Math.trunc(modul / 1000);
  const reszta = String(modul - calosci * 1000).padStart(3, '0');
  return `${mm < 0 ? '-' : ''}${calosci}.${reszta}`;
}

function wDol(a: number, krok: number): number {
  return bezMinusZera(a - (((a % krok) + krok) % krok));
}
function wGore(a: number, krok: number): number {
  return -wDol(-a, krok) + 0;
}

/**
 * Obszar pobrania danych: obwiednia granicy w EPSG:2180 z marginesem, wyrównana na zewnątrz do
 * wielokrotności `krok` (te same węzły dla sąsiednich pobrań — wspólna pamięć). Błąd, gdy działka
 * nie ma `origin2180` albo parametry nie są całkowite (`margines` ≥ 0, `krok` > 0).
 */
export function obszarPobrania(
  site: DzialkaGis,
  margines: number = MARGINES_POBRANIA_MM,
  krok: number = KROK_OBSZARU_MM,
): Wynik<Obszar2180Mm> {
  const o = originDzialki(site);
  if (!o.ok) return o;
  if (!calkowity(margines) || margines < 0)
    return porazka('Margines musi być całkowity i nieujemny.');
  if (!calkowity(krok) || krok <= 0) return porazka('Krok obszaru musi być całkowity i dodatni.');
  if (site.boundary.length === 0) return porazka('Granica działki jest pusta.');
  let minE = Infinity;
  let minN = Infinity;
  let maxE = -Infinity;
  let maxN = -Infinity;
  for (const [x, y] of site.boundary) {
    if (!calkowity(x) || !calkowity(y))
      return porazka('Granica musi mieć współrzędne w pełnych mm.');
    minE = Math.min(minE, x);
    maxE = Math.max(maxE, x);
    minN = Math.min(minN, y);
    maxN = Math.max(maxN, y);
  }
  const [oE, oN] = o.wartosc;
  const obszar: Obszar2180Mm = {
    minWschod: wDol(minE + oE - margines, krok),
    minPolnoc: wDol(minN + oN - margines, krok),
    maxWschod: wGore(maxE + oE + margines, krok),
    maxPolnoc: wGore(maxN + oN + margines, krok),
  };
  return Object.values(obszar).every(calkowity)
    ? sukces(obszar)
    : porazka('Obszar pobrania poza zakresem liczb całkowitych.');
}
