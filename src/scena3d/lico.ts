import type { Rgb } from './materialy';
import type { BudowniczySiatki } from './siatka';
import { EPS, szyj, type NazwaCzesci, type V3, type Wierzcholek } from './siatka';
import { zjednocLiczby } from './wielokaty2d';

/**
 * Lico ściany w jej płaszczyźnie (ADR-022): s — wzdłuż ściany, h — w górę. Obszar to
 * [0, gora(s)] bez otworów. Zamiast triangulować wielokąt z dziurami (otwór przy ziemi albo
 * stykający się z konturem psuje earcut), dzielimy lico na **kolumny** w krawędziach otworów
 * i załamaniach profilu; w kolumnie zostają pasy poza otworem. Każda kolumna to „zamek”
 * między łańcuchami wierzchołków jej lewej i prawej krawędzi, a łańcuch krawędzi zależy tylko
 * od s — dzięki temu sąsiednie kolumny, ościeża i wierzch ściany mają wspólne wierzchołki
 * (siatka zamknięta, bez węzłów T).
 */

/** Otwór w płaszczyźnie lica: zakres s i wysokości dolnej oraz górnej krawędzi. */
export interface OtworLica {
  a: number;
  b: number;
  dol: number;
  gora: number;
}

export interface OpisLica {
  /** Zakres s lica (początek, koniec). */
  zakres: readonly [number, number];
  /** Wysokość górnej krawędzi lica (spód dachu nad linią lica) w punkcie s. */
  gora: (s: number) => number;
  /** Załamania profilu górnej krawędzi (s wewnątrz zakresu). */
  przelamania: readonly number[];
  /**
   * Otwory w całości w zakresie, posortowane po początku. Dwa otwory nie nachodzą na siebie w rzucie
   * i w pionie jednocześnie; leżące nad sobą (okna kolejnych kondygnacji) mają rozłączne przedziały
   * wysokości.
   */
  otwory: readonly OtworLica[];
  /**
   * Dodatkowe poziomy na pionowych krawędziach końców lica — wierzchołki, które sąsiednia
   * ściana ma na wspólnej krawędzi narożnika (otwory dochodzące do narożnika).
   */
  krance: { poczatek: readonly number[]; koniec: readonly number[] };
  /** Punkt lica (s, h) w układzie lokalnym obiektu. */
  punkt: (s: number, h: number) => V3;
}

export class Lico {
  /** Wszystkie granice kolumn: posortowane s, od początku do końca zakresu. */
  readonly s: readonly number[];
  private readonly wysokosci = new Map<number, number>();

  constructor(readonly opis: OpisLica) {
    const [sa, sb] = opis.zakres;
    const granice = zjednocLiczby(
      [sa, sb, ...opis.przelamania, ...opis.otwory.flatMap((o) => [o.a, o.b])]
        .filter((s) => s >= sa - EPS && s <= sb + EPS)
        .map((s) => Math.min(sb, Math.max(sa, s))),
    );
    granice[0] = sa;
    granice[granice.length - 1] = sb;
    this.s = granice;
  }

  gora(s: number): number {
    let h = this.wysokosci.get(s);
    if (h === undefined) {
      h = this.opis.gora(s);
      this.wysokosci.set(s, h);
    }
    return h;
  }

  /** Poziomy (h) wierzchołków na pionowej krawędzi w s, od dołu. */
  poziomy(s: number): number[] {
    const { zakres, otwory, krance } = this.opis;
    const gora = this.gora(s);
    const h: number[] = [0, gora];
    for (const o of otwory) {
      if (s >= o.a - EPS && s <= o.b + EPS) h.push(o.dol, o.gora);
    }
    if (Math.abs(s - zakres[0]) <= EPS) h.push(...krance.poczatek);
    if (Math.abs(s - zakres[1]) <= EPS) h.push(...krance.koniec);
    return zjednocLiczby(h.filter((x) => x >= -EPS && x <= gora + EPS));
  }

  /** Łańcuch wierzchołków krawędzi w s między wysokościami `od` i `do` (parametr: h). */
  lancuch(s: number, od: number, doH: number): Wierzcholek[] {
    const h = this.poziomy(s).filter((x) => x >= od - EPS && x <= doH + EPS);
    return h.map((x) => ({ p: this.opis.punkt(s, x), t: x }));
  }

  /** Wierzchołki górnej krawędzi: (s, gora(s)) w granicach kolumn z zakresu [od, do]. */
  profil(od = -Infinity, doS = Infinity): Wierzcholek[] {
    return this.s
      .filter((s) => s >= od - EPS && s <= doS + EPS)
      .map((s) => ({ p: this.opis.punkt(s, this.gora(s)), t: s }));
  }

  /** Czy górna krawędź lica na całym zakresie [od, do] nie wystaje ponad wysokość h. */
  gorneNaPoziomie(h: number, od: number, doS: number): boolean {
    return this.s.every((s) => s < od - EPS || s > doS + EPS || this.gora(s) <= h + EPS);
  }

  /** Wierzchołki poziomej krawędzi na wysokości h między s = od i s = do. */
  poziomo(h: number, od: number, doS: number): Wierzcholek[] {
    return this.s
      .filter((s) => s >= od - EPS && s <= doS + EPS)
      .map((s) => ({ p: this.opis.punkt(s, h), t: s }));
  }

  /** Lico z otworami: kolumny pełne i pasy pod oraz nad otworem. */
  trojkaty(b: BudowniczySiatki, czesc: NazwaCzesci, kolor: Rgb, normalna: V3): void {
    const { otwory } = this.opis;
    for (let i = 0; i + 1 < this.s.length; i++) {
      const s0 = this.s[i] as number;
      const s1 = this.s[i + 1] as number;
      const srodek = (s0 + s1) / 2;
      // Otwory różnych kondygnacji mogą leżeć nad sobą: w kolumnie bywa ich kilka (od dołu).
      const wKolumnie = otwory
        .filter((o) => srodek > o.a && srodek < o.b)
        .sort((x, y) => x.dol - y.dol);
      const pas = (dol: number, gora: number | null) => {
        const lewy = this.lancuch(s0, dol, gora ?? this.gora(s0));
        const prawy = this.lancuch(s1, dol, gora ?? this.gora(s1));
        if (lewy.length > 0 && prawy.length > 0) szyj(b, czesc, lewy, prawy, kolor, normalna);
      };
      if (wKolumnie.length === 0) {
        pas(0, null);
        continue;
      }
      const pierwszy = wKolumnie[0] as OtworLica;
      if (pierwszy.dol > EPS) pas(0, pierwszy.dol);
      // Pasy między kolejnymi otworami (przegroda ponad oknem niższej kondygnacji).
      for (let k = 1; k < wKolumnie.length; k++) {
        const nizszy = wKolumnie[k - 1] as OtworLica;
        const wyzszy = wKolumnie[k] as OtworLica;
        if (wyzszy.dol - nizszy.gora > EPS) pas(nizszy.gora, wyzszy.dol);
      }
      const ostatni = wKolumnie[wKolumnie.length - 1] as OtworLica;
      if (Math.max(this.gora(s0), this.gora(s1)) - ostatni.gora > EPS) pas(ostatni.gora, null);
    }
  }
}

/** Zakres s i otwór po stronie zewnętrznej oraz wewnętrznej — do ościeży. */
export interface OtworPrzelotowy extends OtworLica {
  /** Zakres s otworu na licu wewnętrznym (przycięty do jego zakresu). */
  ai: number;
  bi: number;
}

/** Przedział wysokości [od, do] (mm). */
export type Przedzial = readonly [number, number];

/** Przedział bez części pokrytych przez `wyciete` (posortowane wyjście, bez przedziałów zerowych). */
export function odejmijPrzedzialy(p: Przedzial, wyciete: readonly Przedzial[]): Przedzial[] {
  let reszta: Przedzial[] = [p];
  for (const [od, doH] of wyciete) {
    reszta = reszta.flatMap(([a, b]): Przedzial[] => {
      if (doH <= a + EPS || od >= b - EPS) return [[a, b]];
      return [
        ...(od > a + EPS ? [[a, od] as Przedzial] : []),
        ...(doH < b - EPS ? [[doH, b] as Przedzial] : []),
      ];
    });
  }
  return reszta;
}

export interface WylaczeniaOsciezy {
  /** Wysokości, na których przeciwległa bryła też jest otwarta — ościeża nie powstają (błona). */
  lewe: readonly Przedzial[];
  prawe: readonly Przedzial[];
  /** Nadproże leży w płaszczyźnie wierzchu ściany (otwór sięga spodu dachu) — bez nadproża. */
  bezNadproza: boolean;
}

/**
 * Ościeża otworu przelotowego: boki, nadproże i (przy parapecie) spód łączą otwór na licu
 * zewnętrznym z otworem na wewnętrznym. Pasy są „zamkami” łańcuchów obu lic, więc mają te
 * same wierzchołki co kolumny. `kierunek` — jednostkowy kierunek rosnącego s w rzucie.
 * Dwa otwory, które stykają się (albo dochodzą do tego samego narożnika), mają wspólną
 * płaszczyznę ościeża skierowaną w przeciwne strony: na wysokościach wspólnych nie
 * rysujemy żadnej (`wylaczenia`), na pozostałych — jedną.
 */
export function osciezaOtworu(
  b: BudowniczySiatki,
  zewn: Lico,
  wewn: Lico,
  o: OtworPrzelotowy,
  kierunek: V3,
  kolor: Rgb,
  wylaczenia: WylaczeniaOsciezy,
): void {
  const czesc: NazwaCzesci = 'sciany';
  const wysokosci: Przedzial = [o.dol, o.gora];
  // Lewe ościeże zwrócone jest ku otworowi (+s), prawe w przeciwną stronę.
  for (const [od, doH] of odejmijPrzedzialy(wysokosci, wylaczenia.lewe)) {
    szyj(b, czesc, zewn.lancuch(o.a, od, doH), wewn.lancuch(o.ai, od, doH), kolor, kierunek);
  }
  const wstecz: V3 = [-kierunek[0], -kierunek[1], 0];
  for (const [od, doH] of odejmijPrzedzialy(wysokosci, wylaczenia.prawe)) {
    szyj(b, czesc, zewn.lancuch(o.b, od, doH), wewn.lancuch(o.bi, od, doH), kolor, wstecz);
  }
  if (!wylaczenia.bezNadproza) {
    const [a, c] = [zewn.poziomo(o.gora, o.a, o.b), wewn.poziomo(o.gora, o.ai, o.bi)];
    szyj(b, czesc, a, c, kolor, [0, 0, -1]);
  }
  if (o.dol > EPS) {
    szyj(
      b,
      czesc,
      zewn.poziomo(o.dol, o.a, o.b),
      wewn.poziomo(o.dol, o.ai, o.bi),
      kolor,
      [0, 0, 1],
    );
  }
}

/** Fragment wierzchu ściany pomijany nad otworem sięgającym spodu dachu (zakresy s obu lic). */
export interface WycieciaWierzchu {
  a: number;
  b: number;
  ai: number;
  bi: number;
}

/**
 * Wierzch ściany: pas między górną krawędzią lica zewnętrznego i wewnętrznego (podniesiony do
 * spodu dachu), bez części nad otworami sięgającymi spodu dachu. Wierzchołki pasa to granice
 * kolumn obu lic, więc pas nie ma węzłów T.
 */
export function wierzchSciany(
  b: BudowniczySiatki,
  zewn: Lico,
  wewn: Lico,
  kolor: Rgb,
  wyciete: readonly WycieciaWierzchu[],
): void {
  const posortowane = [...wyciete].sort((x, y) => x.a - y.a);
  let od = { z: zewn.opis.zakres[0], w: wewn.opis.zakres[0] };
  const kawalek = (z1: number, w1: number) => {
    const a = zewn.profil(od.z, z1);
    const c = wewn.profil(od.w, w1);
    if (a.length > 0 && c.length > 0) szyj(b, 'sciany', a, c, kolor, [0, 0, 1]);
  };
  for (const w of posortowane) {
    kawalek(w.a, w.ai);
    od = { z: w.b, w: w.bi };
  }
  kawalek(zewn.opis.zakres[1], wewn.opis.zakres[1]);
}
