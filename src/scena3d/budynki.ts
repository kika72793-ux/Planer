import type { Punkt } from '@/geometria/odcinki';
import { liniaWewnetrzna } from '@/geometria/wielokat';
import { polacieDachu, wysokoscDachu } from '@/projekt/dach';
import { poziomyKondygnacji } from '@/projekt/kondygnacje';
import type { Budynek } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import { ukladDomu } from '@/projekt/sciany';
import type { Mm } from '@/wspolne/jednostki';
import { Lico, osciezaOtworu, wierzchSciany, type OtworPrzelotowy } from './lico';
import { indeksRodzaju } from './grafika/powierzchnie';
import { KOLORY_LINIOWE, type Rgb } from './materialy';
import { EPS, type BudowniczySiatki, type V3 } from './siatka';
import { przeciecia, przytnijDoWypuklego, triangulacja } from './wielokaty2d';

/**
 * Grubość ścian garażu i budynku gospodarczego (ADR-022) — stała sceny, nie pole schematu: 250 mm.
 * Grubość ścian domu to pole `wallThickness` (ADR-039) — czytaj ją przez `gruboscScian`. Ściana leży
 * **do wnętrza** od obrysu, więc nie zmienia żadnego wymiaru z 2D.
 */
export const GRUBOSC_SCIANY: Readonly<Record<Exclude<Budynek['type'], 'house'>, Mm>> = {
  garage: 250,
  outbuilding: 250,
};

/** Grubość ścian zewnętrznych budynku: dom — `wallThickness` z projektu, reszta — `GRUBOSC_SCIANY`. */
export function gruboscScian(b: Budynek): Mm {
  return b.type === 'house' ? b.wallThickness : GRUBOSC_SCIANY[b.type];
}

/**
 * Najmniejszy pas ściany (mm) między otworem kondygnacji a stropem nad nią: przy stropie cieńszym
 * otwór kończy się niżej, żeby w licu nie powstał pas węższy niż ta wartość (siatka zostaje zamknięta).
 */
export const MIN_PRZEGRODA: Mm = 50;

/** Poziom posadzki kondygnacji otworu i wysokość, wyżej której otwór nie sięga (mm nad terenem). */
function zakresKondygnacjiOtworu(b: Budynek, floor: string | undefined): { poziom: Mm; sufit: Mm } {
  if (b.type !== 'house' || floor === undefined) return { poziom: 0, sufit: Infinity };
  const i = b.floors.findIndex((f) => f.id === floor);
  const f = b.floors[i];
  if (!f) return { poziom: 0, sufit: Infinity };
  const poziom = poziomyKondygnacji(b.floors)[i] ?? 0;
  const nastepna = b.floors[i + 1];
  // Najwyższa kondygnacja ogranicza tylko wysokość ścian; niższe — strop nad nimi (z pasem ściany).
  if (!nastepna || nastepna.kind === 'attic') return { poziom, sufit: Infinity };
  return { poziom, sufit: poziom + f.height - Math.max(0, MIN_PRZEGRODA - f.slab) };
}

/**
 * Wymiary otworu bez `height` / `sill` w pliku (ADR-018). Te same liczby ma
 * `DOMYSLNY_OTWOR` w `src/projekt/otwory.ts`; scena nie importuje tego modułu (granica
 * sprawdzana w testach architektury), a test jednostkowy pilnuje zgodności.
 */
export const DOMYSLNE_WYMIARY_OTWORU = {
  window: { height: 1500, sill: 900 },
  door: { height: 2100, sill: 0 },
} as const;

/** Przeniesione do `geometria` (ADR-039); re-eksport dla dotychczasowych importów. */
export { liniaWewnetrzna };

/**
 * Spód dachu różniący się od wysokości ścian o mniej niż tyle (mm) przyjmujemy za tę wysokość. Otwór
 * sięgający stropu kończy się na `height`, a spód dachu przy bardzo płaskim dachu (nachylenie 0,01°)
 * jest nad ścianą wyższy o ułamki mm — powstawały pasy cieńsze od 0,01 mm (wierzchołki prawie
 * w jednym punkcie, trójkąty zdegenerowane po zaokrągleniu), widoczne jako otwarte krawędzie siatki.
 * Zmiana wysokości ściany o 0,05 mm jest niewidoczna.
 */
export const PRZYCIAGANIE_WYSOKOSCI_SCIAN: Mm = 0.05;

export interface TrapezSciany {
  /** Numer boku obrysu (ściany). */
  bok: number;
  /** Czworokąt ściany w rzucie: zewnętrzny bok od, do, wewnętrzny do, od. Układ lokalny. */
  lokalnie: [Punkt, Punkt, Punkt, Punkt];
  /** To samo w układzie działki (mm). */
  naDzialce: [Punkt, Punkt, Punkt, Punkt];
}

/**
 * Rzuty ścian budynku jako trapezy między obrysem a linią wewnętrzną (styk sąsiednich ścian
 * po dwusiecznej). null — linia wewnętrzna jest niepoprawna (wąskie skrzydło); wtedy model
 * jest bryłą pełną. Z tych trapezów korzystają kolizje spaceru (E3-04).
 */
export function trapezyScian(b: Budynek): TrapezSciany[] | null {
  const obrys = obrysLokalny(b);
  const wewn = liniaWewnetrzna(obrys, gruboscScian(b));
  if (!wewn) return null;
  const { naDzialke } = ukladDomu(b);
  return obrys.map((p, bok) => {
    const lokalnie: [Punkt, Punkt, Punkt, Punkt] = [
      p,
      obrys[(bok + 1) % obrys.length] as Punkt,
      wewn[(bok + 1) % wewn.length] as Punkt,
      wewn[bok] as Punkt,
    ];
    return {
      bok,
      lokalnie,
      naDzialce: lokalnie.map(naDzialke) as [Punkt, Punkt, Punkt, Punkt],
    };
  });
}

export interface OtworSciany extends OtworPrzelotowy {
  rodzaj: 'window' | 'door';
  /** Drzwi ze skrzydłem (ADR-039): zawiasy przy początku / końcu otworu i kierunek otwierania (E13-03d). */
  hinge?: 'start' | 'end';
  swing?: 'in' | 'out';
}

/** Otwór, który model 3D rysuje jako przelotowy, z numerem boku obrysu (ADR-024). */
export interface OtworPrzelotowyBoku extends OtworSciany {
  bok: number;
}

export interface ScianaModelu {
  /** Początek boku (zewnętrzna linia), jednostkowy kierunek i zewnętrzna normalna. */
  p: Punkt;
  koniec: Punkt;
  u: Punkt;
  n: Punkt;
  dlugosc: number;
  /** Zakres s linii wewnętrznej (od początku zewnętrznej, wzdłuż u). */
  sa: number;
  sb: number;
  w0: Punkt;
  w1: Punkt;
  otwory: OtworSciany[];
}

/**
 * Otwory budynku, które model 3D rysuje jako przelotowe (ADR-024: jedno źródło dla modelu ścian
 * i kolizji spaceru). Pomijane: pusty, nachodzący na poprzedni na tym samym boku, w całości
 * w narożniku (bez przejścia na drugą stronę ściany); przycięcie do linii wewnętrznej daje
 * [ai, bi]. Wąskie skrzydło (brak linii wewnętrznej) nie ma otworów — bryła jest pełna.
 */
export function otworyPrzelotowe(b: Budynek): OtworPrzelotowyBoku[] {
  const obrys = obrysLokalny(b);
  const wewn = liniaWewnetrzna(obrys, gruboscScian(b));
  if (!wewn) return [];
  return obrys.flatMap((_, bok) => otworyBoku(b, obrys, wewn, bok).map((o) => ({ ...o, bok })));
}

function zakresBoku(obrys: readonly Punkt[], wewn: readonly Punkt[], bok: number) {
  const p = obrys[bok] as Punkt;
  const koniec = obrys[(bok + 1) % obrys.length] as Punkt;
  const dlugosc = Math.hypot(koniec[0] - p[0], koniec[1] - p[1]);
  const u: Punkt = [(koniec[0] - p[0]) / dlugosc, (koniec[1] - p[1]) / dlugosc];
  const w0 = wewn[bok] as Punkt;
  const w1 = wewn[(bok + 1) % wewn.length] as Punkt;
  const sa = (w0[0] - p[0]) * u[0] + (w0[1] - p[1]) * u[1];
  const sb = (w1[0] - p[0]) * u[0] + (w1[1] - p[1]) * u[1];
  return { p, koniec, dlugosc, u, w0, w1, sa, sb };
}

function otworyBoku(
  b: Budynek,
  obrys: readonly Punkt[],
  wewn: readonly Punkt[],
  bok: number,
): OtworSciany[] {
  const { dlugosc, sa, sb } = zakresBoku(obrys, wewn, bok);
  const otwory: OtworSciany[] = [];
  const zapisane = [...(b.walls.find((s) => s.side === bok)?.openings ?? [])].sort(
    (x, y) => x.at - y.at,
  );
  // Nachodzenie sprawdzamy w parze (ściana, kondygnacja): okna różnych pięter mogą leżeć nad sobą.
  const koniecNaKondygnacji = new Map<string | undefined, number>();
  for (const o of zapisane) {
    const domyslne = DOMYSLNE_WYMIARY_OTWORU[o.kind];
    const { poziom, sufit } = zakresKondygnacjiOtworu(b, o.floor);
    const a = Math.max(0, o.at);
    const koniecOtworu = Math.min(dlugosc, o.at + o.width);
    // Otwór pod terenem (piwnica) jest ucięty do h = 0; nad stropem kondygnacji — do stropu.
    const dol = Math.max(0, Math.min(poziom + (o.sill ?? domyslne.sill), b.height));
    const gora = Math.min(
      poziom + (o.sill ?? domyslne.sill) + (o.height ?? domyslne.height),
      sufit,
      b.height,
    );
    const ai = Math.max(a, sa);
    const bi = Math.min(koniecOtworu, sb);
    const poprzedni = koniecNaKondygnacji.get(o.floor) ?? -Infinity;
    // Otwór pusty, nachodzący na poprzedni albo cały w narożniku (bez przejścia na drugą
    // stronę ściany) pomijamy — bryła zostaje zamknięta.
    if (koniecOtworu - a <= EPS || gora - dol <= EPS || bi - ai <= EPS || a < poprzedni - EPS) {
      continue;
    }
    koniecNaKondygnacji.set(o.floor, koniecOtworu);
    otwory.push({
      a,
      b: koniecOtworu,
      ai,
      bi,
      dol,
      gora,
      rodzaj: o.kind,
      ...(o.kind === 'door' && o.hinge !== undefined && o.swing !== undefined
        ? { hinge: o.hinge, swing: o.swing }
        : {}),
    });
  }
  return otwory;
}

/** Ściany budynku do modelu i kolizji; null — wąskie skrzydło (bryła pełna). */
export function scianyModelu(b: Budynek): ScianaModelu[] | null {
  const obrys = obrysLokalny(b);
  const wewn = liniaWewnetrzna(obrys, gruboscScian(b));
  if (!wewn) return null;
  const wszystkie = otworyPrzelotowe(b);
  return obrys.map((_, bok) => {
    const { p, koniec, dlugosc, u, w0, w1, sa, sb } = zakresBoku(obrys, wewn, bok);
    const n: Punkt = [u[1], -u[0]];
    const otwory = wszystkie.filter((o) => o.bok === bok);
    return { p, koniec, u, n, dlugosc, sa, sb, w0, w1, otwory };
  });
}

const poziomyOtworow = (otwory: readonly OtworSciany[]) => otwory.flatMap((o) => [o.dol, o.gora]);

/**
 * Szyby okien ze szczegółami architektury (E9-10): kolor szkła i to, czy okno o danym numerze (po
 * kolei: ściany w kolejności boków, otwory po `at`) świeci nocą — wtedy ma rodzaj powierzchni
 * `szklo-swiatlo` zamiast `szklo`. Bez opcji: dawna szyba (kolor `szyba`).
 */
export interface OpcjeSzyb {
  kolor: Rgb;
  swieci: (numerOkna: number) => boolean;
}

/** Model ścian budynku: lica, ościeża, szyby i wierzch (części `sciany` i `szyby`). */
export function dodajSciany(bld: BudowniczySiatki, b: Budynek, szyby?: OpcjeSzyb): void {
  const obrys = obrysLokalny(b);
  const grubosc = gruboscScian(b);
  const polacie = polacieDachu(b).map((p) => p.lokalnie);
  const wysokosc = (x: number, y: number) => {
    const h = wysokoscDachu(b, [x, y]);
    return Math.abs(h - b.height) < PRZYCIAGANIE_WYSOKOSCI_SCIAN ? b.height : h;
  };
  const sciany = scianyModelu(b);
  if (!sciany) {
    dodajBryle(bld, b, obrys, polacie);
    return;
  }
  const n = sciany.length;
  let numerOkna = 0;
  sciany.forEach((s, bok) => {
    const poprzednia = sciany[(bok + n - 1) % n] as ScianaModelu;
    const nastepna = sciany[(bok + 1) % n] as ScianaModelu;
    const { p, u, n: nz, dlugosc, sa, sb } = s;
    const zewn = new Lico({
      zakres: [0, dlugosc],
      gora: (t) => wysokosc(p[0] + u[0] * t, p[1] + u[1] * t),
      przelamania: przeciecia(p, s.koniec, polacie),
      otwory: s.otwory.map((o) => ({ a: o.a, b: o.b, dol: o.dol, gora: o.gora })),
      krance: {
        poczatek: poziomyOtworow(poprzednia.otwory.filter((o) => o.b >= poprzednia.dlugosc - EPS)),
        koniec: poziomyOtworow(nastepna.otwory.filter((o) => o.a <= EPS)),
      },
      punkt: (t, h) => [p[0] + u[0] * t, p[1] + u[1] * t, h],
    });
    const wewnPunkt = (t: number): Punkt => [
      p[0] + u[0] * t - nz[0] * grubosc,
      p[1] + u[1] * t - nz[1] * grubosc,
    ];
    const lWewn = new Lico({
      zakres: [sa, sb],
      gora: (t) => wysokosc(...wewnPunkt(t)),
      przelamania: przeciecia(s.w0, s.w1, polacie).map((d) => sa + d),
      otwory: s.otwory.map((o) => ({ a: o.ai, b: o.bi, dol: o.dol, gora: o.gora })),
      krance: {
        poczatek: poziomyOtworow(poprzednia.otwory.filter((o) => o.bi >= poprzednia.sb - EPS)),
        koniec: poziomyOtworow(nastepna.otwory.filter((o) => o.ai <= nastepna.sa + EPS)),
      },
      punkt: (t, h) => [...wewnPunkt(t), h],
    });
    const kierunek: V3 = [u[0], u[1], 0];
    const normalna: V3 = [nz[0], nz[1], 0];
    zewn.trojkaty(bld, 'sciany', KOLORY_LINIOWE.sciana, normalna);
    lWewn.trojkaty(bld, 'sciany', KOLORY_LINIOWE.scianaWewnatrz, [-nz[0], -nz[1], 0]);
    const zakryte = s.otwory.filter(
      (o) => zewn.gorneNaPoziomie(o.gora, o.a, o.b) && lWewn.gorneNaPoziomie(o.gora, o.ai, o.bi),
    );
    s.otwory.forEach((o) => {
      const wysokosci = (x: OtworSciany) => [x.dol, x.gora] as const;
      const stykaSie = (x: OtworSciany, y: OtworSciany) =>
        Math.abs(x.b - y.a) <= EPS && Math.abs(x.bi - y.ai) <= EPS;
      // Otwory różnych kondygnacji mogą leżeć nad sobą, więc sąsiadów szukamy wśród wszystkich.
      const lewiSasiedzi = s.otwory.filter((x) => x !== o && stykaSie(x, o));
      const prawiSasiedzi = s.otwory.filter((x) => x !== o && stykaSie(o, x));
      // Narożnik wypukły (cięcie po dwusiecznej): ościeże jest płaszczyzną dwusiecznej, wspólną
      // z sąsiednią ścianą, o ile i jej otwór dochodzi do tego narożnika.
      const lewe = [
        ...lewiSasiedzi.map(wysokosci),
        ...(o.a <= EPS && sa >= -EPS
          ? poprzednia.otwory
              .filter(
                (x) => x.b >= poprzednia.dlugosc - EPS && poprzednia.sb <= poprzednia.dlugosc + EPS,
              )
              .map(wysokosci)
          : []),
      ];
      const prawe = [
        ...prawiSasiedzi.map(wysokosci),
        ...(o.b >= dlugosc - EPS && sb <= dlugosc + EPS
          ? nastepna.otwory.filter((x) => x.a <= EPS && nastepna.sa >= -EPS).map(wysokosci)
          : []),
      ];
      osciezaOtworu(bld, zewn, lWewn, o, kierunek, KOLORY_LINIOWE.osciezne, {
        lewe,
        prawe,
        bezNadproza: zakryte.includes(o),
      });
      if (o.rodzaj === 'window') {
        const lewo = (o.a + o.ai) / 2;
        const prawo = (o.b + o.bi) / 2;
        const punkt = (t: number, h: number): V3 => [
          p[0] + u[0] * t - nz[0] * (grubosc / 2),
          p[1] + u[1] * t - nz[1] * (grubosc / 2),
          h,
        ];
        const naroza = [
          punkt(lewo, o.dol),
          punkt(prawo, o.dol),
          punkt(prawo, o.gora),
          punkt(lewo, o.gora),
        ] as [V3, V3, V3, V3];
        const kolorSzyby = szyby?.kolor ?? KOLORY_LINIOWE.szyba;
        const rodzaj = szyby?.swieci(numerOkna) ? indeksRodzaju('szklo-swiatlo') : undefined;
        numerOkna++;
        bld.czworokat('szyby', ...naroza, kolorSzyby, normalna, rodzaj);
        bld.czworokat('szyby', ...naroza, kolorSzyby, [-nz[0], -nz[1], 0], rodzaj);
      }
    });
    wierzchSciany(bld, zewn, lWewn, KOLORY_LINIOWE.sciana, zakryte);
  });
}

/**
 * Wąskie skrzydło (linia wewnętrzna niepoprawna): bryła pełna do spodu dachu, bez otworów.
 * Lica boków mają łamania profilu tam, gdzie wierzch jest pocięty połaciami.
 */
function dodajBryle(
  bld: BudowniczySiatki,
  b: Budynek,
  obrys: readonly Punkt[],
  polacie: readonly (readonly Punkt[])[],
): void {
  const wysokosc = (p: Punkt) => wysokoscDachu(b, p);
  obrys.forEach((p, bok) => {
    const q = obrys[(bok + 1) % obrys.length] as Punkt;
    const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: Punkt = [(q[0] - p[0]) / dlugosc, (q[1] - p[1]) / dlugosc];
    const punkt = (t: number): Punkt => [p[0] + u[0] * t, p[1] + u[1] * t];
    const lico = new Lico({
      zakres: [0, dlugosc],
      gora: (t) => wysokosc(punkt(t)),
      przelamania: przeciecia(p, q, polacie),
      otwory: [],
      krance: { poczatek: [], koniec: [] },
      punkt: (t, h) => [...punkt(t), h],
    });
    lico.trojkaty(bld, 'sciany', KOLORY_LINIOWE.sciana, [u[1], -u[0], 0]);
  });
  const wierzch = (wielokat: readonly Punkt[]) => {
    const { punkty, trojkaty } = triangulacja(wielokat);
    for (const [i, j, k] of trojkaty) {
      const [a, c, d] = [punkty[i], punkty[j], punkty[k]] as [Punkt, Punkt, Punkt];
      const wynies = (q: Punkt): V3 => [q[0], q[1], wysokosc(q)];
      bld.trojkat('sciany', wynies(a), wynies(c), wynies(d), KOLORY_LINIOWE.sciana, [0, 0, 1]);
    }
  };
  if (polacie.length === 1) {
    wierzch(obrys);
    return;
  }
  for (const polac of polacie) {
    const kawalek = przytnijDoWypuklego(obrys, polac);
    if (kawalek.length >= 3) wierzch(kawalek);
  }
}
