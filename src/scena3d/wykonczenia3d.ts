import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import type { Obszar } from '@/geometria/strefy';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { poleZeZnakiem, type Wielokat } from '@/geometria/wielokat';
import { kondygnacjaSciany, poziomyKondygnacji } from '@/projekt/kondygnacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { WYSOKOSC_DRZWI_WEWNETRZNYCH } from '@/projekt/scianyDzialowe';
import type { Mm } from '@/wspolne/jednostki';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { geometriaSchodow } from '@/wnetrza/schody';
import { rozstrzygnijWykonczenie, type WykonczenieWidoczne } from '@/wnetrza/wykonczenia';
import { DOMYSLNE_WYMIARY_OTWORU } from './budynki';
import { kolorLiniowy, type Rgb } from './materialy';
import { RODZAJE } from './grafika/powierzchnie';
import type { BudowniczySiatki, V3 } from './siatka';
import { triangulacja } from './wielokaty2d';

/**
 * Wykończenia pomieszczeń w 3D (E13-04c, ADR-039): posadzki, sufity i okładzina ścian od wnętrza,
 * per pokój z `pomieszczeniaKondygnacji`. Materiał i kolor z `rozstrzygnijWykonczenie` (nieznany
 * materiał → wygląd domyślny + ostrzeżenie); kolor to kolor wierzchołków, rodzaj PBR — atrybut
 * `powierzchnia`. Czyste (bez Reacta i WebGL); niczego nie zapisuje.
 *
 * Wszystko to **płaskie, jednostronne okładziny** (nie bryły): posadzka 10 mm nad posadzką
 * kondygnacji, sufit 10 mm pod spodem stropu, okładzina 5 mm przed licem ściany (otwory — okna
 * i drzwi — są wycięte). Nie są więc zamkniętymi powierzchniami i testy zamkniętości siatki domu
 * ich nie obejmują (siatka bez wykończeń — domyślna — jest taka jak przedtem).
 */

type Dom = ObiektTypu<'house'>;

/** Posadzka leży nad posadzką kondygnacji (nic nie leży w płaszczyźnie stropu/terenu). */
export const PODNIESIENIE_POSADZKI: Mm = 10;
/** Sufit leży pod spodem stropu. */
export const OBNIZENIE_SUFITU: Mm = 10;
/** Okładzina ściany stoi przed licem ściany. */
export const ODSTEP_OKLADZINY: Mm = 5;
/** Dopuszczalne odchylenie otworu od linii krawędzi pokoju (mm). */
const ODCHYLKA_MM = 2;

/** Odcinek otworu na linii lica (układ lokalny domu) i zakres wysokości od posadzki kondygnacji. */
interface OtworPionowy {
  od: Punkt;
  do: Punkt;
  z0: Mm;
  z1: Mm;
  /** Ściana działowa: połowa grubości — otwór leży na osi, lica są po obu stronach. */
  pol?: Mm;
}

interface ScianaDzialowaLokalna {
  punkty: Punkt[];
  grubosc: Mm;
  wysokosc: Mm;
}

/** Wspólne dla pokojów jednej kondygnacji. */
interface Kontekst {
  otwory: OtworPionowy[];
  sciany: ScianaDzialowaLokalna[];
}

/** Rodzaj, kolor (liniowe RGB) i indeks powierzchni jednej okładziny. */
export interface WygladOkladziny {
  kolor: Rgb;
  rodzaj: number;
}

export interface PokojWykonczony {
  klucz: string;
  nazwa: string;
  domId: string;
  kondygnacja: string;
  indeks: number;
  rodzajKondygnacji: Dom['floors'][number]['kind'];
  /** Poziom posadzki i wysokość w świetle (mm). */
  poziom: Mm;
  wysokosc: Mm;
  /** Obrys i otwory pokoju (mm, układ lokalny domu). */
  wielokat: Wielokat;
  otwory: Wielokat[];
  /** Obszary posadzki (bez rzutu schodów niższej kondygnacji) i sufitu (bez rzutu schodów w stropie). */
  posadzka: Obszar;
  sufit: Obszar;
  wykonczenia: {
    floor: WykonczenieWidoczne;
    wall: WykonczenieWidoczne;
    ceiling: WykonczenieWidoczne;
  };
  ostrzezenia: string[];
  kontekst: Kontekst;
}

export interface WykonczeniaDomu {
  domId: string;
  pokoje: PokojWykonczony[];
}

/** Indeks rodzaju PBR po nazwie z katalogu; nieznana nazwa → neutralna (0). */
export function indeksRodzajuKatalogu(rodzaj: string): number {
  return Math.max(
    0,
    RODZAJE.findIndex((r) => r.nazwa === rodzaj),
  );
}

export function wygladOkladziny(w: WykonczenieWidoczne): WygladOkladziny {
  return { kolor: kolorLiniowy(w.kolor), rodzaj: indeksRodzajuKatalogu(w.rodzaj) };
}

// --- Dane pokojów ----------------------------------------------------------------------------

function otworyZewnetrzne(dom: Dom, floorId: string): OtworPionowy[] {
  const obrys = obrysLokalny(dom);
  const wynik: OtworPionowy[] = [];
  for (const s of dom.walls) {
    const a = obrys[s.side] as Punkt;
    const b = obrys[(s.side + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (dl === 0) continue;
    const u: Punkt = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
    // Lico wewnętrzne: bok obrysu przesunięty do wnętrza o grubość ściany.
    const n: Punkt = [-u[1] * dom.wallThickness, u[0] * dom.wallThickness];
    const na = (t: number): Punkt => [a[0] + u[0] * t + n[0], a[1] + u[1] * t + n[1]];
    for (const o of s.openings) {
      if (o.floor !== floorId) continue;
      const wym = DOMYSLNE_WYMIARY_OTWORU[o.kind];
      const z0 = o.sill ?? wym.sill;
      wynik.push({ od: na(o.at), do: na(o.at + o.width), z0, z1: z0 + (o.height ?? wym.height) });
    }
  }
  return wynik;
}

function scianyDzialowe(
  obiekty: readonly Obiekt[],
  dom: Dom,
  floorId: string,
): { otwory: OtworPionowy[]; sciany: ScianaDzialowaLokalna[] } {
  const otwory: OtworPionowy[] = [];
  const sciany: ScianaDzialowaLokalna[] = [];
  for (const o of obiekty) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, obiekty) !== floorId) continue;
    const pts = o.points.map((p) => naUkladLokalny(p, dom.pos, dom.rot));
    sciany.push({ punkty: pts, grubosc: o.thickness, wysokosc: o.height });
    for (const d of o.doors) {
      let poczatek = 0;
      for (let i = 0; i + 1 < pts.length; i++) {
        const p = pts[i] as Punkt;
        const q = pts[i + 1] as Punkt;
        const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (dl === 0) continue;
        if (d.at + d.width / 2 <= poczatek + dl || i + 2 === pts.length) {
          const u: Punkt = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
          const t0 = d.at - poczatek;
          otwory.push({
            od: [p[0] + u[0] * t0, p[1] + u[1] * t0],
            do: [p[0] + u[0] * (t0 + d.width), p[1] + u[1] * (t0 + d.width)],
            z0: 0,
            z1: WYSOKOSC_DRZWI_WEWNETRZNYCH,
            pol: o.thickness / 2,
          });
          break;
        }
        poczatek += dl;
      }
    }
  }
  return { otwory, sciany };
}

function oblicz(dom: Dom, obiekty: readonly Obiekt[]): WykonczeniaDomu {
  // Pomieszczenia czytają tylko `objects`; własna „migawka” daje im pamięć podręczną per wersja.
  const projekt = { objects: obiekty } as unknown as Projekt;
  const poziomy = poziomyKondygnacji(dom.floors);
  const pokoje: PokojWykonczony[] = [];
  dom.floors.forEach((f, indeks) => {
    const lista = pomieszczeniaKondygnacji(projekt, dom.id, f.id).pomieszczenia;
    if (lista.length === 0) return;
    const dzialowe = scianyDzialowe(obiekty, dom, f.id);
    const kontekst: Kontekst = {
      otwory: [...otworyZewnetrzne(dom, f.id), ...dzialowe.otwory],
      sciany: dzialowe.sciany,
    };
    const otworyStropu = f.stairs.map((s) => geometriaSchodow(s, f.height + f.slab).otwor);
    const nizsza = dom.floors[indeks - 1];
    const otworyPosadzki = nizsza
      ? nizsza.stairs.map((s) => geometriaSchodow(s, nizsza.height + nizsza.slab).otwor)
      : [];
    for (const p of lista) {
      const w = p.nadpisanie;
      const wykonczenia = {
        floor: rozstrzygnijWykonczenie(w?.floorFinish, 'floor', w?.use),
        wall: rozstrzygnijWykonczenie(w?.wallFinish, 'wall', w?.use),
        ceiling: rozstrzygnijWykonczenie(w?.ceilingFinish, 'ceiling', w?.use),
      };
      pokoje.push({
        klucz: p.klucz,
        nazwa: p.nazwa,
        domId: dom.id,
        kondygnacja: f.id,
        indeks,
        rodzajKondygnacji: f.kind,
        poziom: poziomy[indeks] ?? 0,
        wysokosc: f.height,
        wielokat: p.wielokat,
        otwory: p.otwory,
        posadzka: obszarZOtworami(p.wielokat, p.otwory, otworyPosadzki),
        sufit: obszarZOtworami(p.wielokat, p.otwory, otworyStropu),
        wykonczenia,
        ostrzezenia: Object.values(wykonczenia).flatMap((x) =>
          x.ostrzezenie ? [x.ostrzezenie] : [],
        ),
        kontekst,
      });
    }
  });
  return { domId: dom.id, pokoje };
}

/** Obszar pokoju minus jego otwory i dodatkowe otwory (rzut schodów); bez dodatkowych — bez Clippera. */
function obszarZOtworami(
  wielokat: Wielokat,
  otwory: readonly Wielokat[],
  dodatkowe: readonly Wielokat[],
): Obszar {
  if (dodatkowe.length === 0) return [[wielokat, ...otwory]];
  return roznicaWielokatow(wielokat, [...otwory, ...dodatkowe]);
}

const pamiec = new WeakMap<Dom, { zaleznosci: readonly Obiekt[]; wynik: WykonczeniaDomu }>();

/**
 * Pokoje domu z wykończeniami. Pamięć podręczna per wersja domu: wynik zależy tylko od domu, ścian
 * działowych i domów (kondygnacja ściany bez `floor`), więc zmiana drzewa albo ogrodzenia go nie
 * przelicza (referencje niezmienionych obiektów zostają — Immer) i zwraca tę samą referencję.
 */
export function wykonczeniaDomu(dom: Dom, obiekty: readonly Obiekt[]): WykonczeniaDomu {
  const zaleznosci = obiekty.filter((o) => o.type === 'partition' || o.type === 'house');
  const w = pamiec.get(dom);
  if (
    w &&
    w.zaleznosci.length === zaleznosci.length &&
    w.zaleznosci.every((o, i) => o === zaleznosci[i])
  ) {
    return w.wynik;
  }
  const wynik = oblicz(dom, obiekty);
  pamiec.set(dom, { zaleznosci, wynik });
  return wynik;
}

// --- Geometria -------------------------------------------------------------------------------

function poziomo(
  bld: BudowniczySiatki,
  czesc: 'posadzki' | 'sufity',
  obszar: Obszar,
  z: Mm,
  gora: boolean,
  wyglad: WygladOkladziny,
): void {
  for (const [kontur, ...dziury] of obszar) {
    if (!kontur) continue;
    const { punkty, trojkaty } = triangulacja(kontur, dziury);
    for (const [i, j, k] of trojkaty) {
      const [a, b, c] = [punkty[i], punkty[j], punkty[k]] as [Punkt, Punkt, Punkt];
      bld.trojkat(
        czesc,
        [a[0], a[1], z],
        [b[0], b[1], z],
        [c[0], c[1], z],
        wyglad.kolor,
        [0, 0, gora ? 1 : -1],
        wyglad.rodzaj,
      );
    }
  }
}

/** Odległość punktu od odcinka. */
function odlegloscOdOdcinka(p: Punkt, a: Punkt, b: Punkt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl2 = dx * dx + dy * dy;
  const t =
    dl2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / dl2));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/** Wysokość lica: krawędź na pasie ściany działowej ma jej wysokość (nie więcej niż kondygnacja). */
function wysokoscKrawedzi(a: Punkt, b: Punkt, k: Kontekst, wysokosc: Mm): Mm {
  const srodek: Punkt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  let wynik = wysokosc;
  for (const s of k.sciany) {
    for (let i = 0; i + 1 < s.punkty.length; i++) {
      const d = odlegloscOdOdcinka(srodek, s.punkty[i] as Punkt, s.punkty[i + 1] as Punkt);
      if (d <= s.grubosc / 2 + ODCHYLKA_MM) wynik = Math.min(wynik, s.wysokosc);
    }
  }
  return wynik;
}

/** Prostokąt otworu w układzie krawędzi: parametr wzdłuż krawędzi i wysokość nad posadzką. */
interface PrzedzialOtworu {
  t0: number;
  t1: number;
  z0: Mm;
  z1: Mm;
}

function otworyNaKrawedzi(a: Punkt, b: Punkt, otwory: readonly OtworPionowy[]): PrzedzialOtworu[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl = Math.hypot(dx, dy);
  if (dl === 0) return [];
  const u: Punkt = [dx / dl, dy / dl];
  const rzut = (p: Punkt) => (p[0] - a[0]) * u[0] + (p[1] - a[1]) * u[1];
  const poprzecznie = (p: Punkt) => Math.abs((p[0] - a[0]) * u[1] - (p[1] - a[1]) * u[0]);
  const wynik: PrzedzialOtworu[] = [];
  for (const o of otwory) {
    const warianty: [Punkt, Punkt][] = [[o.od, o.do]];
    if (o.pol !== undefined) {
      const ox = o.do[0] - o.od[0];
      const oy = o.do[1] - o.od[1];
      const ol = Math.hypot(ox, oy);
      const n: Punkt = [(-oy / ol) * o.pol, (ox / ol) * o.pol];
      warianty.length = 0;
      for (const z of [1, -1]) {
        warianty.push([
          [o.od[0] + n[0] * z, o.od[1] + n[1] * z],
          [o.do[0] + n[0] * z, o.do[1] + n[1] * z],
        ]);
      }
    }
    for (const [p, q] of warianty) {
      if (poprzecznie(p) > ODCHYLKA_MM || poprzecznie(q) > ODCHYLKA_MM) continue;
      const [r0, r1] = [rzut(p), rzut(q)].sort((x, y) => x - y) as [number, number];
      const t0 = Math.max(0, r0);
      const t1 = Math.min(dl, r1);
      if (t1 - t0 > 0.5) wynik.push({ t0, t1, z0: o.z0, z1: o.z1 });
    }
  }
  return wynik;
}

/**
 * Okładzina jednego lica (krawędź `a` → `b`, pokój po lewej) od `zA` do `zB` (mm nad terenem), przesunięta
 * do wnętrza; otwory (okna, drzwi) wycięte — kolumny między kolejnymi krawędziami otworów, w każdej wolne
 * przedziały wysokości.
 */
function okladzina(
  bld: BudowniczySiatki,
  a: Punkt,
  b: Punkt,
  zA: Mm,
  zB: Mm,
  poziom: Mm,
  otwory: readonly PrzedzialOtworu[],
  wyglad: WygladOkladziny,
): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl = Math.hypot(dx, dy);
  if (dl === 0 || zB - zA <= 0) return;
  const u: Punkt = [dx / dl, dy / dl];
  const n: Punkt = [-u[1], u[0]];
  const na = (t: number, z: Mm): V3 => [
    a[0] + u[0] * t + n[0] * ODSTEP_OKLADZINY,
    a[1] + u[1] * t + n[1] * ODSTEP_OKLADZINY,
    z,
  ];
  const granice = [...new Set([0, dl, ...otwory.flatMap((o) => [o.t0, o.t1])])].sort(
    (x, y) => x - y,
  );
  for (let i = 0; i + 1 < granice.length; i++) {
    const t0 = granice[i] as number;
    const t1 = granice[i + 1] as number;
    if (t1 - t0 < 0.5) continue;
    const srodek = (t0 + t1) / 2;
    const zablokowane = otwory
      .filter((o) => o.t0 <= srodek && srodek <= o.t1)
      .map((o): [number, number] => [poziom + o.z0, poziom + o.z1])
      .sort((x, y) => x[0] - y[0]);
    let z = zA;
    const wolne: [number, number][] = [];
    for (const [od, doZ] of zablokowane) {
      if (od > z) wolne.push([z, Math.min(od, zB)]);
      z = Math.max(z, doZ);
    }
    if (z < zB) wolne.push([z, zB]);
    for (const [w0, w1] of wolne) {
      if (w1 - w0 < 0.5) continue;
      bld.czworokat(
        'okladziny',
        na(t0, w0),
        na(t1, w0),
        na(t1, w1),
        na(t0, w1),
        wyglad.kolor,
        [n[0], n[1], 0],
        wyglad.rodzaj,
      );
    }
  }
}

/** Pierścienie pokoju z pokojem zawsze po lewej stronie krawędzi (obrys przeciwnie do zegara, otwory zgodnie). */
function pierscienie(p: PokojWykonczony): Wielokat[] {
  return [
    poleZeZnakiem(p.wielokat) > 0 ? p.wielokat : [...p.wielokat].reverse(),
    ...p.otwory.map((o) => (poleZeZnakiem(o) < 0 ? o : [...o].reverse())),
  ];
}

/**
 * Wykończenia domu w siatce (części `posadzki`, `sufity`, `okladziny`). `doIndeksu` — widok „Pokaż do”:
 * kondygnacje wyższe od wybranej nie istnieją, a wybrana nie ma sufitu (dach zdjęty, widać posadzkę).
 * Pod terenem (poziom < 0) nie rysujemy posadzki; poddasze (skosy) ma tylko posadzkę. Zwraca liczbę
 * pokojów narysowanych.
 */
export function dodajWykonczenia(
  bld: BudowniczySiatki,
  dom: Dom,
  w: WykonczeniaDomu,
  doIndeksu?: number,
): number {
  let liczba = 0;
  for (const p of w.pokoje) {
    if (doIndeksu !== undefined && p.indeks > doIndeksu) continue;
    const gora = p.poziom + p.wysokosc;
    const poda = wygladOkladziny(p.wykonczenia.floor);
    const sciana = wygladOkladziny(p.wykonczenia.wall);
    const sufit = wygladOkladziny(p.wykonczenia.ceiling);
    const poddasze = p.rodzajKondygnacji === 'attic';
    let narysowano = false;
    if (p.poziom >= 0) {
      poziomo(bld, 'posadzki', p.posadzka, p.poziom + PODNIESIENIE_POSADZKI, true, poda);
      narysowano = true;
    }
    if (
      !poddasze &&
      (doIndeksu === undefined || p.indeks < doIndeksu) &&
      gora > 0 &&
      gora <= dom.height
    ) {
      poziomo(bld, 'sufity', p.sufit, gora - OBNIZENIE_SUFITU, false, sufit);
      narysowano ||= gora > 0;
    }
    if (!poddasze) {
      const zA = Math.max(0, p.poziom + (p.poziom >= 0 ? PODNIESIENIE_POSADZKI : 0));
      for (const pierscien of pierscienie(p)) {
        for (let i = 0; i < pierscien.length; i++) {
          const a = pierscien[i] as Punkt;
          const b = pierscien[(i + 1) % pierscien.length] as Punkt;
          const zB = Math.min(
            gora,
            p.poziom + wysokoscKrawedzi(a, b, p.kontekst, p.wysokosc),
            dom.height,
          );
          okladzina(bld, a, b, zA, zB, p.poziom, otworyNaKrawedzi(a, b, p.kontekst.otwory), sciana);
        }
      }
      narysowano ||= gora > 0;
    }
    if (narysowano) liczba++;
  }
  return liczba;
}

// --- Opis do haka i testów -------------------------------------------------------------------

export interface OpisWykonczeniaPokoju {
  domId: string;
  kondygnacja: string;
  klucz: string;
  nazwa: string;
  /** Kolor podłogi `#rrggbb` (z projektu albo z katalogu), materiał (id pozycji katalogu albo null) i rodzaj PBR. */
  kolorPodlogi: string;
  podloga: { kolor: string; material: string | null; rodzaj: string };
  sciana: { kolor: string; material: string | null; rodzaj: string };
  sufit: { kolor: string; material: string | null; rodzaj: string };
  ostrzezenia: string[];
}

const opisPowierzchni = (w: WykonczenieWidoczne) => ({
  kolor: w.kolor,
  material: w.pozycja?.id ?? null,
  rodzaj: w.rodzaj,
});

/** Opis wykończeń pokojów (hak `__scena.wykonczenia`). */
export function opisWykonczen(wykonczenia: readonly WykonczeniaDomu[]): OpisWykonczeniaPokoju[] {
  return wykonczenia.flatMap((d) =>
    d.pokoje.map((p) => ({
      domId: p.domId,
      kondygnacja: p.kondygnacja,
      klucz: p.klucz,
      nazwa: p.nazwa,
      kolorPodlogi: p.wykonczenia.floor.kolor,
      podloga: opisPowierzchni(p.wykonczenia.floor),
      sciana: opisPowierzchni(p.wykonczenia.wall),
      sufit: opisPowierzchni(p.wykonczenia.ceiling),
      ostrzezenia: p.ostrzezenia,
    })),
  );
}
