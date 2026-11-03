import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import {
  liniaWewnetrzna,
  polozeniePunktu,
  poleZeZnakiem,
  type Wielokat,
} from '@/geometria/wielokat';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { obrysLokalny } from '@/projekt/obrys';
import type { Dom, Pomieszczenie, Projekt } from '@/projekt/schemat';
import { pasSciany } from '@/projekt/scianyDzialowe';

/**
 * Pomieszczenia kondygnacji (ADR-039) — dane pochodne: obrys domu odsunięty do wnętrza o
 * `wallThickness` minus pasy ścian działowych tej kondygnacji (drzwi traktowane jak ściana —
 * dzielą pomieszczenia). Układ lokalny domu, mm całkowite. Spójna składowa = pomieszczenie.
 *
 * Dokładność: pasy ścian ukośnych względem domu są zaokrąglane do mm (≤ 0,71 mm na narożnik),
 * więc pola takich pomieszczeń różnią się od idealnych o rząd ±1 mm × długość brzegu; dla ścian
 * równoległych do osi domu pola są dokładne.
 */

/**
 * Najmniejsze pole składowej uznawanej za pomieszczenie (mm²) — stała techniczna, nie przepis:
 * szczeliny między ścianami (0,1 m²) pomijamy.
 */
export const MIN_POLE_POMIESZCZENIA = 100_000;

/** Nazwy funkcji pomieszczeń (nazwa pochodna, gdy użytkownik nie nadał własnej). */
export const NAZWY_FUNKCJI: Readonly<Record<NonNullable<Pomieszczenie['use']>, string>> = {
  living: 'Pokój dzienny',
  bedroom: 'Sypialnia',
  kitchen: 'Kuchnia',
  bathroom: 'Łazienka',
  wc: 'WC',
  hall: 'Przedpokój',
  corridor: 'Korytarz',
  utility: 'Pomieszczenie gospodarcze',
  storage: 'Schowek',
  office: 'Gabinet',
  garage: 'Garaż',
  other: 'Inne',
};

export interface PomieszczenieKondygnacji {
  /**
   * Stabilny klucz: `id` nadpisania, a bez nadpisania `auto-N` (N — pozycja od największego
   * pola; zmienia się, gdy zmienia się kolejność pól).
   */
  klucz: string;
  /** Obrys zewnętrzny, obieg przeciwny do ruchu wskazówek zegara (mm, układ lokalny domu). */
  wielokat: Wielokat;
  /** Otwory (pomieszczenia lub słupy wewnątrz), mm. */
  otwory: Wielokat[];
  /** Pole netto (obrys minus otwory), mm², całkowite, w dół. */
  poleMm2: number;
  nadpisanie?: Pomieszczenie;
  nazwa: string;
}

export interface OsieroconeNadpisanie {
  nadpisanie: Pomieszczenie;
  powod: 'poza-pomieszczeniem' | 'zdublowane';
}

export interface PomieszczeniaKondygnacji {
  pomieszczenia: PomieszczenieKondygnacji[];
  osierocone: OsieroconeNadpisanie[];
}

const PUSTE: PomieszczeniaKondygnacji = { pomieszczenia: [], osierocone: [] };

const cache = new WeakMap<Projekt, Map<string, PomieszczeniaKondygnacji>>();

function poleNetto(obrys: Wielokat, otwory: readonly Wielokat[]): number {
  const mm2 =
    Math.abs(poleZeZnakiem(obrys)) - otwory.reduce((s, o) => s + Math.abs(poleZeZnakiem(o)), 0);
  return Math.floor(mm2);
}

/** Pas ściany działowej (łamana w układzie lokalnym) jako prostokąty odcinków z pełnymi narożnikami. */
function pasyLamanej(punkty: readonly Punkt[], grubosc: number): Wielokat[] {
  const pol = grubosc / 2;
  const pasy: Wielokat[] = [];
  for (let i = 0; i + 1 < punkty.length; i++) {
    const p = punkty[i] as Punkt;
    const q = punkty[i + 1] as Punkt;
    const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (dl === 0) continue;
    const u: Punkt = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
    const zapasPoczatku = i > 0 ? pol : 0;
    const zapasKonca = i + 2 < punkty.length ? pol : 0;
    pasy.push(
      pasSciany(
        [p[0] - u[0] * zapasPoczatku, p[1] - u[1] * zapasPoczatku],
        [q[0] + u[0] * zapasKonca, q[1] + u[1] * zapasKonca],
        grubosc,
      ),
    );
  }
  return pasy;
}

/** Czy punkt leży ściśle w pomieszczeniu (wewnątrz obrysu, poza otworami i krawędziami). */
function czyWPomieszczeniu(p: Punkt, obrys: Wielokat, otwory: readonly Wielokat[]): boolean {
  return (
    polozeniePunktu(p, obrys) === 'wewnatrz' &&
    otwory.every((o) => polozeniePunktu(p, o) === 'na-zewnatrz')
  );
}

function wylicz(dom: Dom, floorId: string, projekt: Projekt): PomieszczeniaKondygnacji {
  const kondygnacja = dom.floors.find((f) => f.id === floorId);
  if (!kondygnacja) return PUSTE;
  const obrys = obrysLokalny(dom);
  const wnetrze = liniaWewnetrzna(obrys, dom.wallThickness);
  if (!wnetrze)
    return {
      pomieszczenia: [],
      osierocone: kondygnacja.rooms.map(osierocone('poza-pomieszczeniem')),
    };

  const pasy: Wielokat[] = [];
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    const lokalne = o.points.map((p) => naUkladLokalny(p, dom.pos, dom.rot));
    pasy.push(...pasyLamanej(lokalne, o.thickness));
  }

  const skladowe = roznicaWielokatow(wnetrze, pasy)
    .map(([zewn, ...otwory]) => {
      const obrysSkladowej = zewn as Wielokat;
      return { wielokat: obrysSkladowej, otwory, poleMm2: poleNetto(obrysSkladowej, otwory) };
    })
    .filter((s) => s.poleMm2 >= MIN_POLE_POMIESZCZENIA)
    .sort((a, b) => b.poleMm2 - a.poleMm2 || minXY(a.wielokat) - minXY(b.wielokat));

  const wynik: PomieszczeniaKondygnacji = { pomieszczenia: [], osierocone: [] };
  const przypisane = new Map<number, Pomieszczenie>();
  for (const n of kondygnacja.rooms) {
    const i = skladowe.findIndex((s) => czyWPomieszczeniu(n.at, s.wielokat, s.otwory));
    if (i < 0) wynik.osierocone.push({ nadpisanie: n, powod: 'poza-pomieszczeniem' });
    else if (przypisane.has(i)) wynik.osierocone.push({ nadpisanie: n, powod: 'zdublowane' });
    else przypisane.set(i, n);
  }
  skladowe.forEach((s, i) => {
    const nadpisanie = przypisane.get(i);
    const numer = i + 1;
    wynik.pomieszczenia.push({
      klucz: nadpisanie ? nadpisanie.id : `auto-${numer}`,
      ...s,
      ...(nadpisanie ? { nadpisanie } : {}),
      nazwa:
        nadpisanie?.name ??
        (nadpisanie?.use ? NAZWY_FUNKCJI[nadpisanie.use] : `Pomieszczenie ${numer}`),
    });
  });
  return wynik;
}

/** Porządek rozstrzygający równe pola: lewy dolny róg obwiedni (suma współrzędnych). */
function minXY(w: Wielokat): number {
  return Math.min(...w.map((p) => p[0])) * 1e6 + Math.min(...w.map((p) => p[1]));
}

function osierocone(powod: OsieroconeNadpisanie['powod']) {
  return (nadpisanie: Pomieszczenie): OsieroconeNadpisanie => ({ nadpisanie, powod });
}

/**
 * Pomieszczenia kondygnacji `floorId` domu `domId` wraz z osieroconymi nadpisaniami (punkt
 * `at` poza pomieszczeniami, na ścianie albo drugi w tym samym pokoju — wygrywa pierwszy
 * w tablicy). Pomieszczenia od największego pola. Pusty wynik, gdy brak domu / kondygnacji.
 * Pamięć podręczna per (projekt, dom, kondygnacja) — projekt jest niezmienny, każda
 * operacja daje nowy obiekt.
 */
export function pomieszczeniaKondygnacji(
  projekt: Projekt,
  domId: string,
  floorId: string,
): PomieszczeniaKondygnacji {
  const dom = projekt.objects.find((o) => o.id === domId);
  if (dom?.type !== 'house') return PUSTE;
  let wpisy = cache.get(projekt);
  if (!wpisy) {
    wpisy = new Map();
    cache.set(projekt, wpisy);
  }
  const klucz = `${domId}\u0000${floorId}`;
  let wynik = wpisy.get(klucz);
  if (!wynik) {
    wynik = wylicz(dom, floorId, projekt);
    wpisy.set(klucz, wynik);
  }
  return wynik;
}

/** Powierzchnia użytkowa orientacyjna: suma pól pomieszczeń kondygnacji (mm², w dół). */
export function sumaPolMm2(wynik: PomieszczeniaKondygnacji): number {
  return wynik.pomieszczenia.reduce((s, p) => s + p.poleMm2, 0);
}
