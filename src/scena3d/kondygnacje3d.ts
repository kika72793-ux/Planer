import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import type { Obszar } from '@/geometria/strefy';
import { liniaWewnetrzna, odsunWielokat, poleZeZnakiem, type Wielokat } from '@/geometria/wielokat';
import {
  kondygnacjaSciany,
  poziomKondygnacji,
  poziomyKondygnacji,
  RANGA_KONDYGNACJI,
} from '@/projekt/kondygnacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Mm } from '@/wspolne/jednostki';
import { geometriaSchodow } from '@/wnetrza/schody';
import { KOLORY_LINIOWE } from './materialy';
import { graniastoslup, wieko, type BudowniczySiatki, type V3 } from './siatka';
import { triangulacja } from './wielokaty2d';
import type { WykonczeniaDomu } from './wykonczenia3d';

/**
 * Kondygnacje domu w scenie 3D (E13-01e, ADR-039): stropy, ściany działowe na poziomie swojej
 * kondygnacji i widok „Pokaż do kondygnacji” (ściany zewnętrzne przebudowane do wierzchu wybranej,
 * bez dachu i wyższych kondygnacji — bez płaszczyzn przycinania, ADR-038). Czyste (bez Reacta i WebGL);
 * poziomy pochodzą z `src/projekt/kondygnacje.ts`, scena niczego nie zapisuje.
 */

type Dom = ObiektTypu<'house'>;

/** Opcje modelu obiektu zależne od kondygnacji; domyślnie pełny model bez przesunięcia. */
export interface OpcjeModelu {
  /** Dom: rysuj stropy między kondygnacjami (domyślnie tak; wyłącznik — `PoziomJakosci.kondygnacje`). */
  stropy?: boolean;
  /** Dom: pokaż do kondygnacji o tym id — wierzch ścian na jej spodzie stropu, bez dachu i wyższych. */
  doKondygnacji?: string | null;
  /** Ściana działowa: poziom posadzki jej kondygnacji (mm nad terenem). */
  poziom?: Mm;
  /** Dom: wykończenia pokojów (E13-04c) — posadzki, sufity, okładzina ścian; brak — bez nich. */
  wykonczenia?: WykonczeniaDomu | null;
}

/** Strop nad kondygnacją: przedział wysokości (mm nad terenem, tylko część nad terenem). */
export interface StropDomu {
  kondygnacja: string;
  od: Mm;
  do: Mm;
}

/**
 * Indeks kondygnacji, do której można „pokazać do”: parter i piętra. Piwnica leży pod terenem
 * (nie widać jej), poddasze to cały dach — dla nich i dla nieznanego id null (widok pełny).
 */
export function indeksPrzyciecia(dom: Dom, floorId: string | null | undefined): number | null {
  if (floorId === null || floorId === undefined) return null;
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const f = dom.floors[i];
  return f && (f.kind === 'ground' || f.kind === 'upper') ? i : null;
}

/**
 * Dom przycięty do wierzchu kondygnacji `indeks`: wysokość ścian = poziom + wysokość w świetle,
 * dach płaski bez okapu i okien dachowych. Kondygnacje zostają, więc poziomy są te same.
 */
export function przytnijDom(dom: Dom, indeks: number): Dom {
  const poziom = poziomyKondygnacji(dom.floors)[indeks] ?? 0;
  const f = dom.floors[indeks];
  return {
    ...dom,
    height: poziom + (f?.height ?? 0),
    roof: { type: 'flat', pitch: dom.roof.pitch, overhang: 0, windows: [] },
  };
}

/**
 * Stropy domu nad kondygnacjami (bez poddasza, bez grubości 0): od spodu stropu (poziom + wysokość
 * w świetle) o `slab`, ucięte do terenu (strop piwnicy pod ziemią nie jest widoczny) i do wysokości
 * ścian. `doIndeksu` — tylko kondygnacje niższe od tej (widok przycięty nie ma stropu nad wybraną).
 */
export function stropyDomu(dom: Dom, doIndeksu?: number): StropDomu[] {
  const poziomy = poziomyKondygnacji(dom.floors);
  return dom.floors.flatMap((f, i): StropDomu[] => {
    if (f.kind === 'attic' || f.slab <= 0 || (doIndeksu !== undefined && i >= doIndeksu)) return [];
    const spod = (poziomy[i] ?? 0) + f.height;
    const od = Math.max(0, spod);
    const doH = Math.min(spod + f.slab, dom.height);
    return doH - od > 0 ? [{ kondygnacja: f.id, od, do: doH }] : [];
  });
}

/** Otwory w stropie nad kondygnacją `i`: rzut schodów tej kondygnacji (prowadzą na kondygnację wyżej). */
function otworyStropu(dom: Dom, i: number): Wielokat[] {
  const f = dom.floors[i];
  if (!f) return [];
  return f.stairs.map((s) => geometriaSchodow(s, f.height + f.slab).otwor);
}

/**
 * Dzieli krawędzie pierścieni wierzchołkami innych (lub tych samych) pierścieni leżącymi na nich.
 * Różnica wielokątów zostawia takie styki tam, gdzie rzut schodów dotyka obrysu wewnętrznego (np. o 1 mm);
 * bez wspólnych wierzchołków triangulacja miałaby krawędź przechodzącą przez wierzchołek, a boki płyty —
 * inaczej podzielone (siatka niezamknięta). Po podziale każda krawędź boku jest krawędzią wierzchu i spodu.
 */
function wstawStyki(pierscienie: readonly (readonly Punkt[])[]): Punkt[][] {
  const wszystkie = pierscienie.flat();
  return pierscienie.map((r) =>
    r.flatMap((p, i) => {
      const q = r[(i + 1) % r.length] as Punkt;
      const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
      const dl2 = dx * dx + dy * dy;
      const na = wszystkie
        .map((v) => ({ v, t: ((v[0] - p[0]) * dx + (v[1] - p[1]) * dy) / dl2 }))
        .filter(
          ({ v, t }) =>
            t > 1e-9 &&
            t < 1 - 1e-9 &&
            Math.abs((v[0] - p[0]) * dy - (v[1] - p[1]) * dx) < 1e-6 * Math.sqrt(dl2),
        )
        .sort((x, y) => x.t - y.t)
        .map(({ v }) => v);
      return [p, ...na];
    }),
  );
}

/**
 * Płyta stropu nad obszarem `wewn` (obrys wewnętrzny) bez `otwory` (rzut schodów) od `z0` do `z1`, część
 * `stropy`. Bez otworów to wielokąt `wewn` (dokładnie jak dotąd); z otworami — różnica wielokątów (mm
 * całkowite): wierzch i spód z dziurami, ściany boczne także wokół otworów. Każdy obszar to zamknięta bryła.
 */
function plyta(bld: BudowniczySiatki, obszary: Obszar, z0: Mm, z1: Mm): void {
  const kolor = KOLORY_LINIOWE.strop;
  for (const [kontur, ...dziury] of obszary) {
    if (!kontur) continue;
    // Obrys przeciwnie do zegara, otwory zgodnie: prawa strona krawędzi jest na zewnątrz bryły.
    const pierscienie = wstawStyki(
      [kontur, ...dziury].map((r, k) =>
        poleZeZnakiem(r) > 0 === (k === 0) ? r : [...r].reverse(),
      ),
    );
    for (const pierscien of pierscienie) {
      const n = pierscien.length;
      for (let i = 0; i < n; i++) {
        const p = pierscien[i] as Punkt;
        const q = pierscien[(i + 1) % n] as Punkt;
        const nizej = (r: Punkt): V3 => [r[0], r[1], z0];
        const wyzej = (r: Punkt): V3 => [r[0], r[1], z1];
        bld.czworokat('stropy', nizej(p), nizej(q), wyzej(q), wyzej(p), kolor, [
          q[1] - p[1],
          p[0] - q[0],
          0,
        ]);
      }
    }
    const { punkty, trojkaty } = triangulacja(pierscienie[0] as Wielokat, pierscienie.slice(1));
    for (const [i, j, k] of trojkaty) {
      const [a, b, c] = [punkty[i], punkty[j], punkty[k]] as [Punkt, Punkt, Punkt];
      bld.trojkat('stropy', [a[0], a[1], z1], [b[0], b[1], z1], [c[0], c[1], z1], kolor, [0, 0, 1]);
      bld.trojkat(
        'stropy',
        [a[0], a[1], z0],
        [b[0], b[1], z0],
        [c[0], c[1], z0],
        kolor,
        [0, 0, -1],
      );
    }
  }
}

/**
 * Stropy domu: płyty w obrysie wewnętrznym (linia wewnętrzna grubości `wallThickness`) od spodu
 * stropu o `slab`, z otworami na schody kondygnacji pod stropem (rzut schodów, E13-03d). Każda płyta to
 * zamknięta bryła (część `stropy`), w całości wewnątrz ścian. Wąskie skrzydło bez linii wewnętrznej
 * (bryła pełna) nie ma stropów.
 */
export function dodajStropy(bld: BudowniczySiatki, dom: Dom, doIndeksu?: number): void {
  const wewn = liniaWewnetrzna(obrysLokalny(dom), dom.wallThickness);
  if (!wewn) return;
  for (const s of stropyDomu(dom, doIndeksu)) {
    const i = dom.floors.findIndex((f) => f.id === s.kondygnacja);
    plyta(bld, obszarStropu(dom, i, wewn), s.od, s.do);
  }
}

/** Czy pierścienie obszarów stykają się: wspólny wierzchołek albo wierzchołek na cudzej krawędzi. */
function maStyki(obszary: Obszar): boolean {
  return obszary.some((pierscienie) => {
    const wierzcholki = pierscienie.flat().map((p) => `${p[0]},${p[1]}`);
    return (
      new Set(wierzcholki).size !== wierzcholki.length ||
      wstawStyki(pierscienie).flat().length !== wierzcholki.length
    );
  });
}

/** Największe poszerzenie otworu (mm) przy usuwaniu styków z obrysem — rzut otworu różni się wtedy o ≤ tyle. */
const MAKS_POSZERZENIE_OTWORU: Mm = 6;

/**
 * Obrys wewnętrzny minus rzut schodów. Rzut schodów dotykający obrysu (po zaokrągleniu do mm — o 1 mm albo
 * w jednym punkcie) dawałby pierścień stykający się ze sobą: krawędź boku wspólna dla czterech ścian (siatka
 * niezamknięta). Wtedy otwór poszerzamy o 1, 2, … mm, aż styk zniknie (najwyżej `MAKS_POSZERZENIE_OTWORU`).
 */
function obszarBezStykow(wewn: Wielokat, otwory: readonly Wielokat[]): Obszar {
  let obszary = roznicaWielokatow(wewn, otwory);
  for (let d = 1; d <= MAKS_POSZERZENIE_OTWORU && maStyki(obszary); d++) {
    obszary = roznicaWielokatow(
      wewn,
      otwory.map((o) => odsunWielokat(o, d)),
    );
  }
  return obszary;
}

/** Pamięć obszarów stropów: kondygnacja (referencja — Immer) → obrys wewnętrzny (klucz) i obszary. */
const OBSZARY_STROPOW = new WeakMap<object, { klucz: string; obszary: Obszar }>();

/**
 * Obszary płyty stropu nad kondygnacją `i`: obrys wewnętrzny minus rzut schodów (Clipper). Wynik zależy
 * tylko od kondygnacji (schody, wysokości) i obrysu wewnętrznego, więc jest pamiętany per kondygnacja —
 * przebudowa siatki domu (zmiana widoku „Pokaż do”, poziomu, środka sceny) nie woła Clippera ponownie.
 * `przytnijDom` zachowuje referencje kondygnacji, więc widok przycięty trafia w tę samą pamięć.
 */
function obszarStropu(dom: Dom, i: number, wewn: Wielokat): Obszar {
  const f = dom.floors[i];
  if (!f) return [[wewn]];
  const klucz = JSON.stringify(wewn);
  const w = OBSZARY_STROPOW.get(f);
  if (w?.klucz === klucz) return w.obszary;
  const otwory = otworyStropu(dom, i);
  const obszary = otwory.length > 0 ? obszarBezStykow(wewn, otwory) : [[wewn]];
  OBSZARY_STROPOW.set(f, { klucz, obszary });
  return obszary;
}

/** Stopień schodów w mm nad terenem: wierzch stopnia `nr` = poziom posadzki + suma podniesień 1…nr. */
export interface BryłaStopnia {
  schody: string;
  nr: number;
  wielokat: Wielokat;
  od: Mm;
  do: Mm;
}

/**
 * Bryły stopni schodów domu (E13-03d): każdy stopień to pełny graniastosłup od posadzki kondygnacji do
 * wierzchu stopnia (`geometriaSchodow`, wysokość kondygnacji + strop dzielona na podniesienia), ucięty do
 * terenu i do wysokości ścian. Spocznik i stopnie zabiegowe są stopniami jak inne. Tylko kondygnacje niższe
 * od `doIndeksu` (jeśli podano) i ta kondygnacja (schody wybranej kondygnacji prowadzą ponad jej wierzch).
 */
export function stopnieSchodow(dom: Dom, doIndeksu?: number): BryłaStopnia[] {
  const poziomy = poziomyKondygnacji(dom.floors);
  return dom.floors.flatMap((f, i) => {
    if (doIndeksu !== undefined && i > doIndeksu) return [];
    const poziom = poziomy[i] ?? 0;
    return f.stairs.flatMap((s) => {
      const g = geometriaSchodow(s, f.height + f.slab);
      let wysokosc = poziom;
      return g.stopnie.flatMap((st): BryłaStopnia[] => {
        wysokosc += g.podniesieniaMm[st.nr - 1] ?? 0;
        const od = Math.max(0, poziom);
        const doH = Math.min(wysokosc, dom.height);
        return doH - od > 0
          ? [{ schody: s.id, nr: st.nr, wielokat: st.wielokat, od, do: doH }]
          : [];
      });
    });
  });
}

/** Schody domu jako pełne bryły stopni (część `schody`); zwraca liczbę stopni. */
export function dodajSchody(bld: BudowniczySiatki, dom: Dom, doIndeksu?: number): number {
  const kolor = KOLORY_LINIOWE.strop;
  const stopnie = stopnieSchodow(dom, doIndeksu);
  for (const st of stopnie) {
    graniastoslup(bld, 'schody', kolor, st.wielokat, st.od, st.do, { gora: true });
    wieko(bld, 'schody', kolor, st.wielokat, st.od, false);
  }
  return stopnie.length;
}

/** Pierwszy dom projektu z więcej niż jedną kondygnacją i kondygnacje, do których można pokazać. */
export interface OpcjePrzelacznikaKondygnacji {
  domId: string;
  /** Kondygnacje do wyboru od dołu: parter i piętra. */
  kondygnacje: { id: string; nazwa: string }[];
}

/** Przełącznik „Pokaż do kondygnacji”: null, gdy nie ma domu z więcej niż jedną kondygnacją. */
export function opcjePrzelacznika(
  obiekty: readonly { type: string }[],
): OpcjePrzelacznikaKondygnacji | null {
  const dom = obiekty.find((o): o is Dom => o.type === 'house' && (o as Dom).floors.length > 1);
  if (!dom) return null;
  return {
    domId: dom.id,
    kondygnacje: dom.floors
      .filter((f) => RANGA_KONDYGNACJI[f.kind] >= RANGA_KONDYGNACJI.ground && f.kind !== 'attic')
      .map((f) => ({ id: f.id, nazwa: f.name })),
  };
}

/** Wybrana kondygnacja, o ile istnieje w przełączniku (po zmianie projektu nieznane id → null). */
export function wybranaKondygnacja(
  obiekty: readonly { type: string }[],
  wybrana: string | null,
): string | null {
  if (wybrana === null) return null;
  const opcje = opcjePrzelacznika(obiekty);
  return opcje?.kondygnacje.some((k) => k.id === wybrana) ? wybrana : null;
}

/** Jak scena rysuje obiekt przy wybranej kondygnacji. */
export interface WidokObiektu {
  /** Ściana działowa wyższej kondygnacji niż wybrana nie jest rysowana. */
  ukryty: boolean;
  poziom: Mm;
  doKondygnacji: string | null;
}

const BRAK_WIDOKU: WidokObiektu = { ukryty: false, poziom: 0, doKondygnacji: null };

const czyDom = (o: { type: string }): o is Dom => o.type === 'house';

/**
 * Widok obiektów przy kondygnacji `doKondygnacji` (id albo null — wszystkie): dom dostaje id do
 * przycięcia, ściana działowa poziom swojej kondygnacji (z `kondygnacjaSciany`) i ukrycie, gdy
 * leży wyżej niż wybrana w tym samym domu. Obiekty bez wpisu rysujemy jak zawsze.
 */
export function widokiObiektow(
  obiekty: readonly (Dom | { type: string; id: string })[],
  doKondygnacji: string | null,
): Map<string, WidokObiektu> {
  const wynik = new Map<string, WidokObiektu>();
  const domy = obiekty.filter(czyDom);
  for (const dom of domy) {
    const i = indeksPrzyciecia(dom, doKondygnacji);
    if (i !== null) wynik.set(dom.id, { ...BRAK_WIDOKU, doKondygnacji });
  }
  for (const o of obiekty) {
    if (o.type !== 'partition') continue;
    const sciana = o as ObiektTypu<'partition'>;
    const floorId = kondygnacjaSciany(sciana, obiekty);
    const wlasciciel =
      floorId === null ? undefined : domy.find((d) => d.floors.some((f) => f.id === floorId));
    if (!wlasciciel || floorId === null) continue;
    const poziom = poziomKondygnacji(wlasciciel, floorId) ?? 0;
    const przyciecie = indeksPrzyciecia(wlasciciel, doKondygnacji);
    const ukryty =
      przyciecie !== null && wlasciciel.floors.findIndex((f) => f.id === floorId) > przyciecie;
    wynik.set(o.id, { ukryty, poziom, doKondygnacji: null });
  }
  return wynik;
}

/** Widok jednego obiektu (brak wpisu — bez zmian). */
export const widokObiektu = (widoki: ReadonlyMap<string, WidokObiektu>, id: string): WidokObiektu =>
  widoki.get(id) ?? BRAK_WIDOKU;
