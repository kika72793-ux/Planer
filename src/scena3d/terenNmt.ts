import { posadowienie } from '@/gis/spadki';
import {
  utworzSiatke,
  wstawBlok,
  zaokraglijMm,
  type BlokWysokosci,
  type SiatkaWysokosci,
} from '@/gis/nmt';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia, odlegloscOdBrzegu, polozeniePunktu } from '@/geometria/wielokat';
import { maPolozenie, rzutObiektu, srodekObiektu } from '@/projekt/obiekty';
import type { Dzialka, Obiekt } from '@/projekt/schemat';
import { mmNaScene, punktZeSceny, srodekSceny } from './uklad';

/**
 * Teren 3D z NMT (E11-03b, ADR-045). Czysty (bez Reacta i Three.js): model wysokości terenu w układzie
 * działki, wyrównanie pod budynkami i nawierzchniami (tylko w scenie — dane NMT bez zmian), siatka
 * trójkątów z ograniczeniem liczby trójkątów (LOD) i otoczeniem na wysokości krawędzi siatki.
 *
 * Wysokości w mm WZGLĘDEM `bazaMm` (rzędna terenu w środku sceny, mm n.p.m.): scena rysuje y = 0 tam, gdzie
 * jest baza, a bez NMT scena jest płaska na y = 0 jak dotąd. Metry powstają tylko przez `uklad.ts`.
 */

/** Szerokość przejścia od wyrównanego podłoża do terenu (mm). */
export const PRZEJSCIE_MM = 1000;
/** Największy krok podziału komórki siatki przy podłożu (mm): w przejściu 1 m są co najmniej 4 odcinki. */
export const KROK_PRZEJSCIA_MM = 250;
/** Najwięcej podziałów boku komórki przy podłożu. */
export const MAKS_PODZIALOW = 16;
/** O ile otoczenie sięga poza siatkę NMT (mm): razem z 20 m marginesu pobrania to 100 m od działki. */
export const OTOCZENIE_MM = 80_000;
/** Zapas kamery orbity nad terenem (m). */
export const ZAPAS_KAMERY_M = 0.3;

const BUDYNKI: ReadonlySet<Obiekt['type']> = new Set([
  'house',
  'garage',
  'outbuilding',
  'carport',
  'gazebo',
]);
const NAWIERZCHNIE: ReadonlySet<Obiekt['type']> = new Set(['terrace', 'driveway', 'parking']);

/** Wyrównane podłoże: obrys w mm (układ działki) i poziom (mm względem bazy). */
export interface PodlozeTerenu {
  id: string;
  obrys: readonly Punkt[];
  poziomMm: number;
  /** Obwiednia obrysu rozszerzona o `PRZEJSCIE_MM` (szybkie odrzucanie). */
  min: Punkt;
  max: Punkt;
}

export interface DaneTerenu {
  siatka: SiatkaWysokosci;
  site: Pick<Dzialka, 'boundary' | 'origin2180'>;
  obiekty: readonly Obiekt[];
}

export interface TerenNmt {
  readonly siatka: SiatkaWysokosci;
  /** Rzędna (mm n.p.m.) odpowiadająca y = 0 sceny. */
  readonly bazaMm: number;
  readonly podloza: readonly PodlozeTerenu[];
  /** Wysokość terenu w punkcie (mm względem bazy), z wyrównaniem pod podłożami; poza siatką — krawędź. */
  wysokosc(p: Punkt): number;
  /** Wysokość z samego NMT (mm względem bazy), bez wyrównania. */
  wysokoscNmt(p: Punkt): number;
  /** Poziom obiektu (mm względem bazy): podłoże albo teren w jego środku; ogrodzenie — `null` (po wierzchołkach). */
  poziomObiektu(o: Obiekt): number | null;
  /** Klucz podłoży i bazy: ten sam klucz i ta sama siatka NMT — ta sama siatka trójkątów. */
  readonly klucz: string;
  /** Wysokości węzłów (mm n.p.m.) z wypełnionymi brakami — dla siatki trójkątów. */
  readonly wypelnione: Float64Array;
  /** Położenie siatki NMT względem układu działki. */
  readonly origin: readonly [number, number];
  /**
   * Id budynków i nawierzchni, których posadowienie jest niepewne: pod obrysem brakuje danych NMT, więc rzędna
   * to maksimum z dostępnych próbek (teren wypełniony sąsiadami), nie wynik `posadowienie()`. UI może pokazać
   * „posadowienie niepewne — brak danych NMT pod domem”. Obiekty bez żadnej próbki nie mają podłoża.
   */
  readonly niepewne: readonly string[];
}

/** Wypełnia braki danych średnią sąsiadów warstwa po warstwie; `null`, gdy wszystkie węzły są puste. */
export function wypelnijBraki(s: SiatkaWysokosci): Float64Array | null {
  const n = s.h.length;
  const h = new Float64Array(n);
  const jest = new Uint8Array(n);
  let wolne = 0;
  for (let i = 0; i < n; i++) {
    if (s.brak[i] === 1) wolne++;
    else {
      h[i] = s.h[i] as number;
      jest[i] = 1;
    }
  }
  if (wolne === n) return null;
  const K = s.kolumny;
  while (wolne > 0) {
    const nowe: [number, number][] = [];
    for (let idx = 0; idx < n; idx++) {
      if (jest[idx] === 1) continue;
      const i = idx % K;
      const j = (idx - i) / K;
      let suma = 0;
      let ile = 0;
      const dodaj = (k: number): void => {
        if (jest[k] === 1) {
          suma += h[k] as number;
          ile++;
        }
      };
      if (i > 0) dodaj(idx - 1);
      if (i < K - 1) dodaj(idx + 1);
      if (j > 0) dodaj(idx - K);
      if (j < s.wiersze - 1) dodaj(idx + K);
      if (ile > 0) nowe.push([idx, suma / ile]);
    }
    for (const [idx, v] of nowe) {
      h[idx] = v;
      jest[idx] = 1;
    }
    wolne -= nowe.length;
  }
  return h;
}

const ogranicz = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

/** Dwuliniowa wysokość (mm n.p.m.) z wypełnionej tablicy; punkt poza siatką jest rzutowany na jej brzeg. */
function probka(s: SiatkaWysokosci, h: Float64Array, e: number, n: number): number {
  const k = s.krokMm;
  const ee = ogranicz(e, s.e0Mm, s.e0Mm + (s.kolumny - 1) * k);
  const nn = ogranicz(n, s.n0Mm, s.n0Mm + (s.wiersze - 1) * k);
  const i = Math.min(Math.floor((ee - s.e0Mm) / k), Math.max(s.kolumny - 2, 0));
  const j = Math.min(Math.floor((nn - s.n0Mm) / k), Math.max(s.wiersze - 2, 0));
  const tx = ee - (s.e0Mm + i * k);
  const ty = nn - (s.n0Mm + j * k);
  const i1 = Math.min(i + 1, s.kolumny - 1);
  const j1 = Math.min(j + 1, s.wiersze - 1);
  const w = (a: number, b: number): number => h[b * s.kolumny + a] as number;
  return (
    (w(i, j) * (k - tx) * (k - ty) +
      w(i1, j) * tx * (k - ty) +
      w(i, j1) * (k - tx) * ty +
      w(i1, j1) * tx * ty) /
    (k * k)
  );
}

/** Odległość od obrysu: 0 w środku. */
function odlegloscOdPodloza(p: Punkt, pd: PodlozeTerenu): number {
  if (p[0] < pd.min[0] || p[0] > pd.max[0] || p[1] < pd.min[1] || p[1] > pd.max[1]) {
    return PRZEJSCIE_MM;
  }
  return polozeniePunktu(p, pd.obrys) === 'na-zewnatrz' ? odlegloscOdBrzegu(p, pd.obrys) : 0;
}

/** Wyrównanie: waga 1 w obrysie, liniowo do 0 w odległości `PRZEJSCIE_MM`; kolejne podłoża nadpisują. */
function wyrownaj(podloza: readonly PodlozeTerenu[], p: Punkt, h0: number): number {
  let h = h0;
  for (const pd of podloza) {
    const d = odlegloscOdPodloza(p, pd);
    if (d >= PRZEJSCIE_MM) continue;
    const w = 1 - d / PRZEJSCIE_MM;
    h = h * (1 - w) + pd.poziomMm * w;
  }
  return h;
}

/**
 * Posadowienie przy brakach danych pod obrysem: najwyższy teren z wypełnionej siatki — w wierzchołkach obrysu
 * (dwuliniowo) i w węzłach leżących wewnątrz. Dom nie „tonie”: stoi nie niżej niż wypełniony teren w żadnym
 * narożniku. `null` — brak jakichkolwiek próbek (obrys poza siatką liczony po brzegu siatki, więc praktycznie nie
 * zachodzi).
 */
function posadowienieZBrakami(
  s: SiatkaWysokosci,
  h: Float64Array,
  origin: readonly [number, number],
  obrys: readonly Punkt[],
): number | null {
  if (obrys.length < 3) return null;
  let maks = -Infinity;
  for (const [x, y] of obrys) maks = Math.max(maks, probka(s, h, x + origin[0], y + origin[1]));
  const { min, max } = obwiednia(obrys);
  const k = s.krokMm;
  const i0 = Math.max(0, Math.ceil((min[0] + origin[0] - s.e0Mm) / k));
  const i1 = Math.min(s.kolumny - 1, Math.floor((max[0] + origin[0] - s.e0Mm) / k));
  const j0 = Math.max(0, Math.ceil((min[1] + origin[1] - s.n0Mm) / k));
  const j1 = Math.min(s.wiersze - 1, Math.floor((max[1] + origin[1] - s.n0Mm) / k));
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const p: Punkt = [s.e0Mm + i * k - origin[0], s.n0Mm + j * k - origin[1]];
      if (polozeniePunktu(p, obrys) !== 'na-zewnatrz')
        maks = Math.max(maks, h[j * s.kolumny + i] as number);
    }
  }
  return Number.isFinite(maks) ? zaokraglijMm(maks) : null;
}

/**
 * Model terenu z siatki NMT i obiektów. `null` — nie ma z czego zbudować (działka bez `origin2180` albo
 * siatka bez żadnych danych): scena zostaje płaska. Posadowienie to najwyższy teren pod obrysem
 * (`gis/spadki`); gdy w obrysie brakuje danych, liczone z dostępnych próbek i zapisane w `niepewne`.
 * Podłoża: najpierw nawierzchnie i zadaszenia nie, potem budynki — budynek wygrywa z nawierzchnią.
 */
export function zbudujTeren(dane: DaneTerenu): TerenNmt | null {
  const o = dane.site.origin2180;
  if (!o) return null;
  const { siatka } = dane;
  const wypelnione = wypelnijBraki(siatka);
  if (!wypelnione) return null;
  const abs = (p: Punkt): number => probka(siatka, wypelnione, p[0] + o[0], p[1] + o[1]);
  const srodek = srodekSceny(dane.site.boundary as readonly Punkt[]);
  const bazaMm = zaokraglijMm(abs(srodek));
  const nmt = (p: Punkt): number => zaokraglijMm(abs(p)) - bazaMm;

  const podloza: PodlozeTerenu[] = [];
  const poziomy = new Map<string, number>();
  const niepewne: string[] = [];
  for (const typy of [NAWIERZCHNIE, BUDYNKI]) {
    for (const ob of dane.obiekty) {
      if (!typy.has(ob.type) || !maPolozenie(ob)) continue;
      const obrys = rzutObiektu(ob);
      const p = posadowienie(siatka, dane.site, obrys);
      let poziomAbs: number;
      if (p.ok) poziomAbs = p.wartosc;
      else {
        const z = posadowienieZBrakami(siatka, wypelnione, o, obrys);
        if (z === null) continue;
        poziomAbs = z;
        niepewne.push(ob.id);
      }
      const poziomMm = poziomAbs - bazaMm;
      const { min, max } = obwiednia(obrys);
      poziomy.set(ob.id, poziomMm);
      podloza.push({
        id: ob.id,
        obrys,
        poziomMm,
        min: [min[0] - PRZEJSCIE_MM, min[1] - PRZEJSCIE_MM],
        max: [max[0] + PRZEJSCIE_MM, max[1] + PRZEJSCIE_MM],
      });
    }
  }
  const wysokosc = (p: Punkt): number => wyrownaj(podloza, p, nmt(p));
  return {
    siatka,
    bazaMm,
    podloza,
    wysokosc,
    wysokoscNmt: nmt,
    poziomObiektu: (ob) =>
      maPolozenie(ob) ? (poziomy.get(ob.id) ?? wysokosc(srodekObiektu(ob))) : null,
    klucz: JSON.stringify([bazaMm, podloza.map((p) => [p.id, p.poziomMm, p.obrys])]),
    wypelnione,
    origin: o,
    niepewne,
  };
}

/**
 * Krok decymacji siatki: najmniejszy krok (co ile węzłów NMT) przy którym siatka z otoczeniem —
 * 2 · (A + 1) · (B + 1) trójkątów dla A × B użytych węzłów — mieści się w `maksTrojkatow`.
 * Nie większy niż rozpiętość siatki (wtedy zostają same narożniki).
 */
export function krokDecymacji(kolumny: number, wiersze: number, maksTrojkatow: number): number {
  const maks = Math.max(1, kolumny - 1, wiersze - 1);
  for (let s = 1; s < maks; s++) {
    const a = Math.ceil((kolumny - 1) / s) + 1;
    const b = Math.ceil((wiersze - 1) / s) + 1;
    if (2 * (a + 1) * (b + 1) <= maksTrojkatow) return s;
  }
  return maks;
}

/** Siatka trójkątów terenu w metrach (układ sceny względem środka): wspólne wierzchołki, dwa zestawy indeksów. */
export interface SiatkaTerenu {
  /** Trzy liczby (x, h, −y) na wierzchołek. */
  pozycje: Float32Array;
  /** Normalne gładkie (jednostkowe), tyle co `pozycje`. */
  normalne: Float32Array;
  /** Trójkąty, których środek leży w granicy działki. */
  indeksyDzialki: Uint32Array;
  /** Reszta: pas NMT poza działką i otoczenie za siatką. */
  indeksyOtoczenia: Uint32Array;
  trojkaty: number;
  /** Użyty krok decymacji (1 — każdy węzeł NMT). */
  krok: number;
}

const indeksyOd = (krok: number, n: number): number[] => {
  const w: number[] = [];
  for (let i = 0; i < n - 1; i += krok) w.push(i);
  w.push(n - 1);
  return w;
};

/**
 * Siatka terenu: węzły NMT co `krok` (decymacja wg `maksTrojkatow`, 0 — `null`), przy podłożach komórki
 * dzielone co ≤ 250 mm (przejście 1 m), dookoła pas otoczenia na wysokości krawędzi siatki (do 100 m od działki).
 * Wierzchołki w węzłach NMT mają wysokość węzła (±0,5 mm po zaokrągleniu do mm); komórki przy podłożach i
 * sąsiednie dzielą krawędzie, więc nie ma szczelin.
 */
export function siatkaTerenu(
  t: TerenNmt,
  srodek: Punkt,
  granica: readonly Punkt[],
  maksTrojkatow: number,
): SiatkaTerenu | null {
  if (maksTrojkatow <= 0) return null;
  const s = t.siatka;
  const K = s.kolumny;
  const krok = krokDecymacji(K, s.wiersze, maksTrojkatow);
  const iw = indeksyOd(krok, K);
  const jw = indeksyOd(krok, s.wiersze);
  const A = iw.length;
  const B = jw.length;
  const podzialy = Math.min(
    MAKS_PODZIALOW,
    Math.max(1, Math.ceil((krok * s.krokMm) / KROK_PRZEJSCIA_MM)),
  );
  const X = (i: number): number => s.e0Mm + i * s.krokMm - t.origin[0];
  const Y = (j: number): number => s.n0Mm + j * s.krokMm - t.origin[1];
  const wezel = (a: number, b: number): number =>
    (t.wypelnione[(jw[b] as number) * K + (iw[a] as number)] as number) - t.bazaMm;

  // Wierzchołki: położenie lokalne (mm) i scena (m).
  const lx: number[] = [];
  const ly: number[] = [];
  const poz: number[] = [];
  const nowy = (x: number, y: number, h: number): number => {
    lx.push(x);
    ly.push(y);
    poz.push(mmNaScene(x - srodek[0]), mmNaScene(h), mmNaScene(srodek[1] - y));
    return lx.length - 1;
  };
  const baza = new Int32Array(A * B);
  for (let b = 0; b < B; b++) {
    for (let a = 0; a < A; a++) {
      const x = X(iw[a] as number);
      const y = Y(jw[b] as number);
      baza[b * A + a] = nowy(x, y, wyrownaj(t.podloza, [x, y], wezel(a, b)));
    }
  }

  const gMin = obwiednia(granica).min;
  const gMax = obwiednia(granica).max;
  const dzialka: number[] = [];
  const otoczenie: number[] = [];
  const trojkat = (p: number, q: number, r: number): void => {
    const cx = ((lx[p] as number) + (lx[q] as number) + (lx[r] as number)) / 3;
    const cy = ((ly[p] as number) + (ly[q] as number) + (ly[r] as number)) / 3;
    const wDzialce =
      cx >= gMin[0] &&
      cx <= gMax[0] &&
      cy >= gMin[1] &&
      cy <= gMax[1] &&
      polozeniePunktu([cx, cy], granica) !== 'na-zewnatrz';
    (wDzialce ? dzialka : otoczenie).push(p, q, r);
  };

  const dodatkowe = new Map<number, number>();
  const granicaKomorki = (a: number, b: number): [number, number, number, number] => [
    X(iw[a] as number),
    X(iw[a + 1] as number),
    Y(jw[b] as number),
    Y(jw[b + 1] as number),
  ];
  // Pierwszy przebieg: które komórki leżą przy podłożu (przecinają jego obwiednię z przejściem).
  const dzielona = new Uint8Array((A - 1) * (B - 1));
  const jestDzielona = (a: number, b: number): boolean =>
    a >= 0 && b >= 0 && a < A - 1 && b < B - 1 && dzielona[b * (A - 1) + a] === 1;
  for (let b = 0; b < B - 1; b++) {
    for (let a = 0; a < A - 1; a++) {
      const [x0, x1, y0, y1] = granicaKomorki(a, b);
      if (
        t.podloza.some((pd) => x0 < pd.max[0] && x1 > pd.min[0] && y0 < pd.max[1] && y1 > pd.min[1])
      ) {
        dzielona[b * (A - 1) + a] = 1;
      }
    }
  }
  // Podział ograniczony budżetem: komórki przy podłożach mogą zająć najwyżej połowę `maksTrojkatow`
  // (na telefonie przy zgrubnej siatce przejście jest wtedy mniej dokładne, ale siatka nie puchnie).
  let doPodzialu = 0;
  for (const d of dzielona) doPodzialu += d;
  const m =
    doPodzialu === 0
      ? 1
      : Math.max(
          1,
          Math.min(podzialy, Math.floor(Math.sqrt(maksTrojkatow / 2 / (2 * doPodzialu)))),
        );
  const szerokosc = B * m + 1;
  const klucz = (u: number, w: number): number => u * szerokosc + w;
  const wezlyKomorki = (a: number, b: number): [number, number, number, number] => [
    wezel(a, b),
    wezel(a + 1, b),
    wezel(a, b + 1),
    wezel(a + 1, b + 1),
  ];
  // Drugi przebieg: komórki dzielone na m × m (wierzchołki wspólne z sąsiadami przez `dodatkowe`).
  for (let b = 0; b < B - 1; b++) {
    for (let a = 0; a < A - 1; a++) {
      if (!jestDzielona(a, b)) continue;
      const [x0, x1, y0, y1] = granicaKomorki(a, b);
      const [h00, h10, h01, h11] = wezlyKomorki(a, b);
      const v = [
        baza[b * A + a],
        baza[b * A + a + 1],
        baza[(b + 1) * A + a],
        baza[(b + 1) * A + a + 1],
      ] as [number, number, number, number];
      const siatkaPodzialu: number[] = [];
      for (let sv = 0; sv <= m; sv++) {
        for (let su = 0; su <= m; su++) {
          if ((su === 0 || su === m) && (sv === 0 || sv === m)) {
            siatkaPodzialu.push(v[(su === m ? 1 : 0) + (sv === m ? 2 : 0)] as number);
            continue;
          }
          const k = klucz(a * m + su, b * m + sv);
          let id = dodatkowe.get(k);
          if (id === undefined) {
            const u = su / m;
            const w = sv / m;
            const x = x0 + (x1 - x0) * u;
            const y = y0 + (y1 - y0) * w;
            const h = h00 * (1 - u) * (1 - w) + h10 * u * (1 - w) + h01 * (1 - u) * w + h11 * u * w;
            id = nowy(x, y, wyrownaj(t.podloza, [x, y], h));
            dodatkowe.set(k, id);
          }
          siatkaPodzialu.push(id);
        }
      }
      for (let sv = 0; sv < m; sv++) {
        for (let su = 0; su < m; su++) {
          const p00 = siatkaPodzialu[sv * (m + 1) + su] as number;
          const p10 = siatkaPodzialu[sv * (m + 1) + su + 1] as number;
          const p01 = siatkaPodzialu[(sv + 1) * (m + 1) + su] as number;
          const p11 = siatkaPodzialu[(sv + 1) * (m + 1) + su + 1] as number;
          trojkat(p00, p10, p11);
          trojkat(p00, p11, p01);
        }
      }
    }
  }
  // Trzeci przebieg: komórki niedzielone. Przy sąsiedzie dzielonym brzeg zawiera jego wierzchołki
  // pośrednie (wachlarz od środka komórki — bez T-złączy), inaczej dwa trójkąty.
  for (let b = 0; b < B - 1; b++) {
    for (let a = 0; a < A - 1; a++) {
      if (jestDzielona(a, b)) continue;
      const v00 = baza[b * A + a] as number;
      const v10 = baza[b * A + a + 1] as number;
      const v01 = baza[(b + 1) * A + a] as number;
      const v11 = baza[(b + 1) * A + a + 1] as number;
      const [dol, prawo, gora, lewo] = [
        jestDzielona(a, b - 1),
        jestDzielona(a + 1, b),
        jestDzielona(a, b + 1),
        jestDzielona(a - 1, b),
      ];
      if (!dol && !prawo && !gora && !lewo) {
        trojkat(v00, v10, v11);
        trojkat(v00, v11, v01);
        continue;
      }
      const obwod: number[] = [v00];
      const pomocnicze = (czy: boolean, punkt: (i: number) => number, kierunek: 1 | -1): void => {
        if (!czy) return;
        for (let i = kierunek === 1 ? 1 : m - 1; i >= 1 && i <= m - 1; i += kierunek) {
          obwod.push(dodatkowe.get(punkt(i)) as number);
        }
      };
      pomocnicze(dol, (su) => klucz(a * m + su, b * m), 1);
      obwod.push(v10);
      pomocnicze(prawo, (sv) => klucz((a + 1) * m, b * m + sv), 1);
      obwod.push(v11);
      pomocnicze(gora, (su) => klucz(a * m + su, (b + 1) * m), -1);
      obwod.push(v01);
      pomocnicze(lewo, (sv) => klucz(a * m, b * m + sv), -1);
      const [x0, x1, y0, y1] = granicaKomorki(a, b);
      const [h00, h10, h01, h11] = wezlyKomorki(a, b);
      const srodekKomorki = nowy((x0 + x1) / 2, (y0 + y1) / 2, (h00 + h10 + h01 + h11) / 4);
      for (let k = 0; k < obwod.length; k++) {
        trojkat(srodekKomorki, obwod[k] as number, obwod[(k + 1) % obwod.length] as number);
      }
    }
  }

  // Otoczenie: brzegowe węzły rzutowane poziomo o `OTOCZENIE_MM` na tej samej wysokości.
  const wysokoscWierzcholka = (v: number): number => (poz[3 * v + 1] as number) * 1000;
  const na = (v: number, dx: number, dy: number): number =>
    nowy((lx[v] as number) + dx, (ly[v] as number) + dy, wysokoscWierzcholka(v));
  const E = OTOCZENIE_MM;
  const dolne = Array.from({ length: A }, (_, a) => baza[a] as number);
  const gorne = Array.from({ length: A }, (_, a) => baza[(B - 1) * A + a] as number);
  const lewe = Array.from({ length: B }, (_, b) => baza[b * A] as number);
  const prawe = Array.from({ length: B }, (_, b) => baza[b * A + A - 1] as number);
  const pas = (wewn: number[], dx: number, dy: number, doPrzodu: boolean): number[] => {
    const zewn = wewn.map((v) => na(v, dx, dy));
    for (let i = 0; i < wewn.length - 1; i++) {
      const [p, q, r, u] = [wewn[i], wewn[i + 1], zewn[i + 1], zewn[i]] as [
        number,
        number,
        number,
        number,
      ];
      if (doPrzodu) {
        trojkat(p, q, r);
        trojkat(p, r, u);
      } else {
        trojkat(p, r, q);
        trojkat(p, u, r);
      }
    }
    return zewn;
  };
  // Obieg trójkątów przeciwny do zegara patrząc z góry (normalne w górę).
  const zDolu = pas(dolne, 0, -E, false);
  const zGory = pas(gorne, 0, E, true);
  const zLewej = pas(lewe, -E, 0, true);
  const zPrawej = pas(prawe, E, 0, false);
  const naroznik = (
    wewn: number,
    a: number,
    b: number,
    dx: number,
    dy: number,
    odwroc: boolean,
  ): void => {
    const c = na(wewn, dx, dy);
    if (odwroc) {
      trojkat(wewn, b, c);
      trojkat(wewn, c, a);
    } else {
      trojkat(wewn, a, c);
      trojkat(wewn, c, b);
    }
  };
  // Narożniki: SW, SE, NE, NW — każdy łączy dwa pasy bocznych wierzchołków zewnętrznych.
  naroznik(dolne[0] as number, zDolu[0] as number, zLewej[0] as number, -E, -E, true);
  naroznik(dolne[A - 1] as number, zDolu[A - 1] as number, zPrawej[0] as number, E, -E, false);
  naroznik(gorne[A - 1] as number, zGory[A - 1] as number, zPrawej[B - 1] as number, E, E, true);
  naroznik(gorne[0] as number, zGory[0] as number, zLewej[B - 1] as number, -E, E, false);

  const pozycje = Float32Array.from(poz);
  const normalne = new Float32Array(pozycje.length);
  const wszystkie = [dzialka, otoczenie];
  for (const lista of wszystkie) {
    for (let i = 0; i < lista.length; i += 3) {
      const [p, q, r] = [lista[i], lista[i + 1], lista[i + 2]] as [number, number, number];
      const ux = (pozycje[3 * q] as number) - (pozycje[3 * p] as number);
      const uy = (pozycje[3 * q + 1] as number) - (pozycje[3 * p + 1] as number);
      const uz = (pozycje[3 * q + 2] as number) - (pozycje[3 * p + 2] as number);
      const vx = (pozycje[3 * r] as number) - (pozycje[3 * p] as number);
      const vy = (pozycje[3 * r + 1] as number) - (pozycje[3 * p + 1] as number);
      const vz = (pozycje[3 * r + 2] as number) - (pozycje[3 * p + 2] as number);
      const n: [number, number, number] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const w of [p, q, r]) {
        for (let k = 0; k < 3; k++)
          normalne[3 * w + k] = (normalne[3 * w + k] as number) + (n[k] as number);
      }
    }
  }
  for (let i = 0; i < normalne.length; i += 3) {
    const d = Math.hypot(
      normalne[i] as number,
      normalne[i + 1] as number,
      normalne[i + 2] as number,
    );
    if (d > 0) {
      normalne[i] = (normalne[i] as number) / d;
      normalne[i + 1] = (normalne[i + 1] as number) / d;
      normalne[i + 2] = (normalne[i + 2] as number) / d;
    } else normalne[i + 1] = 1;
  }
  return {
    pozycje,
    normalne,
    indeksyDzialki: Uint32Array.from(dzialka),
    indeksyOtoczenia: Uint32Array.from(otoczenie),
    trojkaty: (dzialka.length + otoczenie.length) / 3,
    krok,
  };
}

/** Odstęp punktów linii prowadzonej po terenie (mm). */
export const KROK_LINII_MM = 1000;

/**
 * Łamana w mm (układ działki) podniesiona na teren: odcinki dzielone co ≤ 1 m, wysokość = teren + `nadMm`.
 * Punkty (x, h, −y) w metrach względem środka sceny; `zamknieta` — dodaje punkt początkowy na końcu.
 */
export function liniaNaTerenie(
  t: TerenNmt,
  srodek: Punkt,
  punkty: readonly Punkt[],
  nadMm: number,
  zamknieta = false,
): [number, number, number][] {
  const wynik: [number, number, number][] = [];
  const dodaj = (p: Punkt): void => {
    wynik.push([
      mmNaScene(p[0] - srodek[0]),
      mmNaScene(t.wysokosc(p) + nadMm),
      mmNaScene(srodek[1] - p[1]),
    ]);
  };
  const lista = zamknieta ? [...punkty, punkty[0] as Punkt] : punkty;
  for (let i = 0; i < lista.length - 1; i++) {
    const a = lista[i] as Punkt;
    const b = lista[i + 1] as Punkt;
    const ile = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / KROK_LINII_MM));
    for (let k = 0; k < ile; k++) {
      dodaj([a[0] + ((b[0] - a[0]) * k) / ile, a[1] + ((b[1] - a[1]) * k) / ile]);
    }
  }
  if (lista.length > 0) dodaj(lista[lista.length - 1] as Punkt);
  return wynik;
}

/** Wysokość terenu (m, układ sceny) pod punktem sceny (x, z) w metrach. */
export function terenPodPunktemM(t: TerenNmt, srodek: Punkt, x: number, z: number): number {
  return mmNaScene(t.wysokosc(punktZeSceny(x, z, srodek)));
}

/** Wysokość kamery orbity podniesiona nad teren (m): nie mniej niż teren + zapas. */
export function ponadTerenM(t: TerenNmt, srodek: Punkt, x: number, y: number, z: number): number {
  return Math.max(y, terenPodPunktemM(t, srodek, x, z) + ZAPAS_KAMERY_M);
}

/** Czy dwa modele dają tę samą siatkę trójkątów i te same wysokości obiektów (null = brak terenu). */
export function tenSamTeren(a: TerenNmt | null, b: TerenNmt | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    a.siatka === b.siatka &&
    a.klucz === b.klucz &&
    a.origin[0] === b.origin[0] &&
    a.origin[1] === b.origin[1]
  );
}

/** Siatka NMT z bloku danych (np. fikstury e2e, odpowiedź `api/gis`); `null` — blok niezgodny albo bez danych. */
export function siatkaZBloku(blok: BlokWysokosci): SiatkaWysokosci | null {
  const s = utworzSiatke(blok);
  const w = wstawBlok(s, blok);
  return w.ok && w.wartosc > 0 ? s : null;
}
