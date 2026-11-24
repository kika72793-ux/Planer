import { CEL_DOTYKU_PX, gestyRozszerzone } from './gestyProgi';
import type { Punkt } from '@/geometria/odcinki';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { pole, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import { normalizujKat, obrocWokolSrodka, punktMebla, srodekMebla } from '@/projekt/meble';
import { ukladDomu } from '@/projekt/sciany';
import type { Dom, Mebel, Operacja, Projekt } from '@/projekt/schemat';
import {
  obwiedniaElementu,
  odstepErgonomii,
  wczytajErgonomieMebli,
  wczytajKatalogMebli,
  type ElementBryly,
  type ErgonomiaMebli,
  type KatalogMebli,
  type PozycjaMebla,
} from '@/wnetrza/katalogMebli';
import { ostrzezeniaMebli } from '@/wnetrza/kolizjeMebli';
import { przyciagnijMebel } from '@/wnetrza/przyciaganieMebli';
import { kondygnacjaDomu } from './kondygnacje2d';
import {
  TOLERANCJA_PRZYCIAGANIA_MEBLA_MM,
  type ElementSymbolu,
  type KluczMebla,
  type MebelWidoku,
} from './meble2d';

/**
 * Meble w rzucie 2D (E15-02c): model widoku (symbol z bryły katalogu, strefy dostępu,
 * ostrzeżenia), trafianie i gesty (przesuwanie z przyciąganiem, obrót). Doczytywany leniwie razem
 * z katalogiem, gdy projekt ma meble — nie wchodzi do JS startowego (ADR-040).
 */

export interface DaneMebli {
  katalog: KatalogMebli;
  ergonomia: ErgonomiaMebli;
}

/** Katalog i odstępy ergonomiczne — dynamiczne importy danych tylko z tego kawałka. */
export async function wczytajDaneMebli(): Promise<DaneMebli> {
  const [katalog, ergonomia] = await Promise.all([
    wczytajKatalogMebli(() => import('@dane/meble/katalog.json')),
    wczytajErgonomieMebli(() => import('@dane/meble/ergonomia.json')),
  ]);
  return { katalog, ergonomia };
}

/** Elementy bryły położone od tej wysokości (mm od posadzki) rysujemy linią przerywaną (wiszące). */
const WYSOKOSC_GORNA_MM = 1000;
/** Ostrzeżenia będące wskazówką, nie kolizją — nie czerwienią obrysu. */
const WSKAZOWKI = new Set(['pomieszczenie']);
const SEGMENTY_OKREGU = 16;

/** Podstawa elementu bryły w układzie mebla (u, v) skalowana do `size`. */
function podstawa(e: ElementBryly, ku: number, kv: number): Punkt[] {
  if (e.ksztalt === 'walec' && e.os === 'z') {
    const [a, b] = e.srodek;
    return Array.from({ length: SEGMENTY_OKREGU }, (_, i): Punkt => {
      const t = (2 * Math.PI * i) / SEGMENTY_OKREGU;
      return [(a + e.promien * Math.cos(t)) * ku, (b + e.promien * Math.sin(t)) * kv];
    });
  }
  const { min, max } = obwiedniaElementu(e);
  return [
    [min[0] * ku, min[1] * kv],
    [max[0] * ku, min[1] * kv],
    [max[0] * ku, max[1] * kv],
    [min[0] * ku, max[1] * kv],
  ];
}

function symbol(
  m: Mebel,
  poz: PozycjaMebla | undefined,
  naDzialke: (p: Punkt) => Punkt,
): ElementSymbolu[] {
  if (!poz) return [];
  const [ku, kv, kz] = [
    m.size[0] / poz.wymiary[0],
    m.size[1] / poz.wymiary[1],
    m.size[2] / poz.wymiary[2],
  ];
  return poz.bryla
    .filter((e) => e.wRzucie !== false)
    .map((e) => ({
      wielokat: podstawa(e, ku, kv).map((p) => naDzialke(punktMebla(m, p))),
      gorny: obwiedniaElementu(e).min[2] * kz >= WYSOKOSC_GORNA_MM,
    }));
}

/** Strefy dostępu mebla (przód, boki, tył) jako prostokąty w układzie działki. */
function strefy(
  m: Mebel,
  poz: PozycjaMebla | undefined,
  erg: ErgonomiaMebli | undefined,
  naDzialke: (p: Punkt) => Punkt,
): Wielokat[] {
  if (!poz?.strefy || !erg) return [];
  const [w, d] = [m.size[0], m.size[1]];
  const pas = (u0: number, v0: number, u1: number, v1: number): Wielokat =>
    (
      [
        [u0, v0],
        [u1, v0],
        [u1, v1],
        [u0, v1],
      ] as Punkt[]
    ).map((p) => naDzialke(punktMebla({ ...m, mirror: false }, p)));
  const wynik: Wielokat[] = [];
  const przod = odstepErgonomii(erg, poz.strefy.przod);
  const boki = odstepErgonomii(erg, poz.strefy.boki);
  const tyl = odstepErgonomii(erg, poz.strefy.tyl);
  if (przod) wynik.push(pas(0, d, w, d + przod));
  if (tyl) wynik.push(pas(0, -tyl, w, 0));
  if (boki) wynik.push(pas(-boki, 0, 0, d), pas(w, 0, w + boki, d));
  return wynik;
}

/** Projekt, w którym mebel o id `mebel.id` zastąpiono wersją z podglądu (do ostrzeżeń na żywo). */
function zPodgladem(projekt: Projekt, klucz: KluczMebla, mebel: Mebel): Projekt {
  return {
    ...projekt,
    objects: projekt.objects.map((o) =>
      o.type === 'house' && o.id === klucz.domId
        ? {
            ...o,
            floors: o.floors.map((f) =>
              f.id === klucz.floorId
                ? { ...f, furniture: f.furniture.map((x) => (x.id === mebel.id ? mebel : x)) }
                : f,
            ),
          }
        : o,
    ),
  };
}

/**
 * Meble aktywnej kondygnacji każdego domu. `dane` null — przed wczytaniem katalogu: same
 * prostokąty. `podglad` — mebel w trakcie przeciągania (zastępuje zapisany w modelu i w
 * ostrzeżeniach).
 */
export function mebleWidoku(
  projekt: Projekt,
  kondygnacja: string | null,
  dane: DaneMebli | null,
  podglad: { klucz: KluczMebla; mebel: Mebel } | null = null,
): MebelWidoku[] {
  const wynik: MebelWidoku[] = [];
  for (const dom of projekt.objects) {
    if (dom.type !== 'house') continue;
    const floorId = kondygnacjaDomu(dom, kondygnacja ?? '');
    const floor = dom.floors.find((f) => f.id === floorId);
    if (!floor || floor.furniture.length === 0) continue;
    const { naDzialke } = ukladDomu(dom);
    const pr = podglad && podglad.klucz.domId === dom.id ? podglad : null;
    const ostrz = dane
      ? ostrzezeniaMebli(
          pr ? zPodgladem(projekt, pr.klucz, pr.mebel) : projekt,
          dom.id,
          floor.id,
          dane.katalog,
          dane.ergonomia,
        )
      : [];
    for (const zapisany of floor.furniture) {
      const m = pr && pr.mebel.id === zapisany.id ? pr.mebel : zapisany;
      const poz = dane?.katalog.pozycje.find((p) => p.id === m.catalogId);
      const [d, w] = [m.size[1], m.size[0]];
      wynik.push({
        klucz: { domId: dom.id, floorId: floor.id, id: m.id },
        mebel: m,
        nazwa: poz?.nazwa ?? m.catalogId,
        obrys: (
          [
            [0, 0],
            [w, 0],
            [w, d],
            [0, d],
          ] as Punkt[]
        ).map((p) => naDzialke(punktMebla({ ...m, mirror: false }, p))),
        elementy: symbol(m, poz, naDzialke),
        front: [
          naDzialke(punktMebla({ ...m, mirror: false }, [0, d])),
          naDzialke(punktMebla({ ...m, mirror: false }, [w, d])),
        ],
        strefy: strefy(m, poz, dane?.ergonomia, naDzialke),
        ostrzezenia: ostrz.filter((o) => o.mebelId === m.id && !WSKAZOWKI.has(o.rodzaj)),
        srodek: naDzialke(srodekMebla(m)),
      });
    }
  }
  return wynik;
}

// --- Trafianie i gesty --------------------------------------------------------------------

/** Odsunięcie uchwytu obrotu od tylnej krawędzi (px) i promień jego trafienia (px). */
export const ODSUNIECIE_UCHWYTU_PX = 28;
export const PROMIEN_UCHWYTU_PX = 12;

/** Uchwyt obrotu mebla (układ działki): za środkiem tylnej krawędzi, na zewnątrz. */
export function polozenieUchwytu(w: MebelWidoku, odsuniecieMm: number): Punkt {
  const [a, b] = w.front;
  const przod: Punkt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const tyl: Punkt = [2 * w.srodek[0] - przod[0], 2 * w.srodek[1] - przod[1]];
  const d = Math.hypot(tyl[0] - w.srodek[0], tyl[1] - w.srodek[1]) || 1;
  return [
    tyl[0] + ((tyl[0] - w.srodek[0]) / d) * odsuniecieMm,
    tyl[1] + ((tyl[1] - w.srodek[1]) / d) * odsuniecieMm,
  ];
}

export type TrafienieMebla =
  { rodzaj: 'uchwyt'; klucz: KluczMebla } | { rodzaj: 'mebel'; klucz: KluczMebla };

/**
 * Co jest pod punktem (mm działki): uchwyt obrotu zaznaczonego mebla albo mebel (przy kilku —
 * najmniejszy rzut, żeby dywan nie zasłaniał stołu). `skala` — px na mm (wielkości uchwytu).
 */
export function trafienie(
  lista: readonly MebelWidoku[],
  zaznaczony: KluczMebla | null,
  swiat: Punkt,
  skala: number,
): TrafienieMebla | null {
  const wybrany = zaznaczony && lista.find((w) => w.klucz.id === zaznaczony.id);
  if (wybrany) {
    const u = polozenieUchwytu(wybrany, ODSUNIECIE_UCHWYTU_PX / skala);
    if (
      Math.hypot(u[0] - swiat[0], u[1] - swiat[1]) <=
      (gestyRozszerzone() ? CEL_DOTYKU_PX / 2 : PROMIEN_UCHWYTU_PX) / skala
    ) {
      return { rodzaj: 'uchwyt', klucz: wybrany.klucz };
    }
  }
  let najlepszy: MebelWidoku | null = null;
  for (const w of lista) {
    if (polozeniePunktu(swiat, w.obrys) === 'na-zewnatrz') continue;
    if (!najlepszy || pole(w.obrys) <= pole(najlepszy.obrys)) najlepszy = w;
  }
  return najlepszy ? { rodzaj: 'mebel', klucz: najlepszy.klucz } : null;
}

export type GestMebla =
  | { rodzaj: 'przesun'; klucz: KluczMebla; mebel: Mebel; dom: Dom; start: Punkt }
  | { rodzaj: 'obrot'; klucz: KluczMebla; mebel: Mebel; srodek: Punkt; katStart: number };

const katWskaznika = (srodek: Punkt, p: Punkt) =>
  (Math.atan2(p[1] - srodek[1], p[0] - srodek[0]) * 18_000) / Math.PI;

/** Początek gestu na trafionym meblu albo null (projekt zmienił się, mebla już nie ma). */
export function poczatekGestu(
  projekt: Projekt,
  lista: readonly MebelWidoku[],
  t: TrafienieMebla,
  swiat: Punkt,
): GestMebla | null {
  const dom = projekt.objects.find((o) => o.id === t.klucz.domId);
  const w = lista.find((x) => x.klucz.id === t.klucz.id);
  if (dom?.type !== 'house' || !w) return null;
  const zapisany = dom.floors
    .find((f) => f.id === t.klucz.floorId)
    ?.furniture.find((m) => m.id === t.klucz.id);
  if (!zapisany) return null;
  return t.rodzaj === 'uchwyt'
    ? {
        rodzaj: 'obrot',
        klucz: t.klucz,
        mebel: zapisany,
        srodek: w.srodek,
        katStart: katWskaznika(w.srodek, swiat),
      }
    : { rodzaj: 'przesun', klucz: t.klucz, mebel: zapisany, dom, start: swiat };
}

/** Krok siatki przesuwania mebla (mm): 5 cm, z Shiftem 1 cm. */
const KROK_SIATKI = 50;
const KROK_SIATKI_DOKLADNY = 10;
/** Krok obrotu (setne stopnia): 15°, z Shiftem 1°. */
const KROK_OBROTU = 1500;
const KROK_OBROTU_DOKLADNY = 100;

/**
 * Mebel w trakcie gestu dla położenia wskaźnika `swiat` (mm działki). Przesuwanie: siatka 5 cm
 * (Shift 1 cm), potem przyciąganie do ścian i sąsiadów (`przyciagnijMebel`, wyłączane Alt).
 * Obrót: wokół środka rzutu co 15° (Shift 1°).
 */
export function podgladGestu(
  projekt: Projekt,
  g: GestMebla,
  swiat: Punkt,
  shift: boolean,
  alt: boolean,
): Mebel {
  if (g.rodzaj === 'obrot') {
    const krok = shift ? KROK_OBROTU_DOKLADNY : KROK_OBROTU;
    const surowy = g.mebel.rot + katWskaznika(g.srodek, swiat) - g.katStart;
    return obrocWokolSrodka(g.mebel, Math.round(surowy / krok) * krok);
  }
  const a = naUkladLokalny(g.start, g.dom.pos, g.dom.rot);
  const b = naUkladLokalny(swiat, g.dom.pos, g.dom.rot);
  const krok = shift ? KROK_SIATKI_DOKLADNY : KROK_SIATKI;
  const pos: [number, number] = [
    Math.round((g.mebel.pos[0] + b[0] - a[0]) / krok) * krok + 0,
    Math.round((g.mebel.pos[1] + b[1] - a[1]) / krok) * krok + 0,
  ];
  const kandydat = { ...g.mebel, pos };
  if (alt) return kandydat;
  const p = przyciagnijMebel(
    { projekt, domId: g.klucz.domId, floorId: g.klucz.floorId },
    kandydat,
    TOLERANCJA_PRZYCIAGANIA_MEBLA_MM,
  );
  return { ...g.mebel, pos: p.pos, rot: p.rot };
}

/**
 * Operacja po puszczeniu: jedna `setFurniture` (ADR-015); null — bez zmiany albo projekt
 * zmienił się w trakcie gestu (mebel nie jest już tym samym obiektem).
 */
export function operacjaGestu(projekt: Projekt, g: GestMebla, mebel: Mebel): Operacja | null {
  const dom = projekt.objects.find((o) => o.id === g.klucz.domId);
  const aktualny =
    dom?.type === 'house'
      ? dom.floors.find((f) => f.id === g.klucz.floorId)?.furniture.find((m) => m.id === g.klucz.id)
      : undefined;
  if (!aktualny || aktualny !== g.mebel) return null;
  if (
    mebel.pos[0] === aktualny.pos[0] &&
    mebel.pos[1] === aktualny.pos[1] &&
    mebel.rot === aktualny.rot
  ) {
    return null;
  }
  return {
    type: 'setFurniture',
    objectId: g.klucz.domId,
    floorId: g.klucz.floorId,
    furniture: mebel,
  };
}

/** Obrót mebla o 90° wokół środka (klawisz R): jedna operacja `setFurniture`. */
export function operacjaObrotu90(projekt: Projekt, klucz: KluczMebla): Operacja | null {
  const dom = projekt.objects.find((o) => o.id === klucz.domId);
  const m =
    dom?.type === 'house'
      ? dom.floors.find((f) => f.id === klucz.floorId)?.furniture.find((x) => x.id === klucz.id)
      : undefined;
  if (!m) return null;
  return {
    type: 'setFurniture',
    objectId: klucz.domId,
    floorId: klucz.floorId,
    furniture: obrocWokolSrodka(m, normalizujKat(m.rot + 9000)),
  };
}

/** Klawisz zaznaczonego mebla: R (`obrot`) obraca o 90°, Delete usuwa mebel. */
export function operacjaKlawisza(
  projekt: Projekt,
  klucz: KluczMebla,
  obrot: boolean,
): Operacja | null {
  return obrot
    ? operacjaObrotu90(projekt, klucz)
    : { type: 'removeFurniture', objectId: klucz.domId, furnitureId: klucz.id };
}
