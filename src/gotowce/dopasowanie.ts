import { przecieciaWielokatow } from '@/geometria/obszary';
import { odlegloscPunktow, punktPrzeciecia, type Punkt } from '@/geometria/odcinki';
import {
  boki,
  czyWielokatWWielokacie,
  orientacja,
  poleZeZnakiem,
  polozeniePunktu,
  prostokat,
} from '@/geometria/wielokat';
import { kolizjaWypuklych } from '@/geometria/wypukle';
import { zgodnoscWysokosci } from '@/projekt/kondygnacje';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import {
  jestBudynkiem,
  KATEGORIA,
  liniaOgrodzenia,
  maPolozenie,
  rzutObiektu,
} from '@/projekt/obiekty';
import { odlegloscDoPokazania, odlegloscOdBoku } from '@/projekt/odleglosci';
import {
  operacjaWstawUklad,
  przeksztalcGrupe,
  type Przeksztalcenie,
  type WstawienieUkladu,
} from '@/projekt/przeksztalcenia';
import type { Obiekt, Operacja, Projekt } from '@/projekt/schemat';
import { ostrzezeniaSchodow } from '@/wnetrza/schody';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { ocenProjekt, type WynikOceny } from '@/reguly/ocena';
import type { Zestaw } from '@/reguly/schemat';
import { porownajZPlanem, type WynikPorownania } from '@/reguly/wskazniki';
import type { InformacjaOZestawie } from '@/reguly/zestaw';
import { normalizujKat } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { obiektyUkladu } from './katalog';

/**
 * Ocena ustawienia gotowca na działce i propozycje ustawienia (E14-02b, ADR-043).
 *
 * Ocena liczona jest na projekcie podglądu: `wykonaj` na historii tymczasowej (ten sam silnik
 * operacji co zwykła zmiana), potem `ocenProjekt` i `porownajZPlanem`. W tym pliku NIE MA progów
 * prawnych — przepisy pochodzą wyłącznie z zestawu reguł (dane), a gdy zestaw jest pusty,
 * pokazujemy same zmierzone odległości. Stałe poniżej to parametry techniczne siatki wyszukiwania.
 */

/** Krok siatki położeń przy wyszukiwaniu propozycji (stała techniczna, nie przepis). */
export const KROK_SIATKI_MM = 500;
/** Krok siatki taniego testu dla kreatora (stała techniczna). */
export const KROK_SIATKI_TANI_MM = 1000;
export const MAKS_PROPOZYCJI = 4;
/** Ile najlepszych geometrycznie kandydatów na kierunek dostaje pełną ocenę (4 × 3 = 12). */
const KANDYDATOW_NA_KIERUNEK = 3;
const CWIERC_OBROTU = 9000;

export const KOMUNIKAT_BRAK_PRZEPISOW =
  'Brak zweryfikowanych przepisów o odległościach — sprawdź z projektantem. Poniżej same zmierzone odległości.';

export interface Kolizja {
  /** Id obiektu układu (po wstawieniu). */
  idUkladu: string;
  /** Id istniejącego obiektu, z którym koliduje. */
  idIstniejacego: string;
}

export interface OdlegloscBudynku {
  obiektId: string;
  /** Numer boku granicy (od 0). */
  bok: number;
  /** Najmniejsza odległość rzutu budynku od boku, mm (jak w rzucie — w dół). */
  odlegloscMm: number;
}

export interface OstrzezenieUstawienia {
  rodzaj: 'pomieszczenie-osierocone' | 'wysokosc-kondygnacji' | 'schody';
  obiektId: string;
  komunikat: string;
}

export interface OcenaRegul {
  zestaw: InformacjaOZestawie | null;
  liczbaRegul: number;
  /** Tylko wyniki dotyczące obiektów układu. */
  wyniki: WynikOceny[];
  /** Niepusty, gdy nie obowiązuje żadna reguła (zestaw pusty albo brak zestawu). */
  komunikat: string | null;
  bledyNadpisan: string[];
}

export interface OcenaUstawienia {
  /** Rzuty wszystkich obiektów układu z położeniem leżą w granicy działki (brzeg dozwolony). */
  miesciSie: boolean;
  /** Id obiektów układu wystających poza granicę. */
  poza: string[];
  kolizje: Kolizja[];
  odleglosci: OdlegloscBudynku[];
  /** Najmniejsza z `odleglosci`; null, gdy układ nie ma budynków. */
  najmniejszaOdlegloscMm: number | null;
  /** Wyniki `porownajZPlanem` dla linii zabudowy. */
  linieZabudowy: WynikPorownania[];
  /** Pozostałe wskaźniki MPZP/WZ (dane wpisane przez użytkownika). */
  wskazniki: WynikPorownania[];
  reguly: OcenaRegul;
  ostrzezenia: OstrzezenieUstawienia[];
  /** Liczby statusów z reguł, linii zabudowy i wskaźników. */
  nieSpelnia: number;
  wymagaSprawdzenia: number;
  /** Id obiektów dodanych przez operację. */
  idUkladu: string[];
}

// ---------------------------------------------------------------------------------------------
// Geometria pomocnicza
// ---------------------------------------------------------------------------------------------

type Wielobok = readonly Punkt[];

const wypukly = (w: Wielobok): boolean => {
  let znak = 0;
  const n = w.length;
  for (let i = 0; i < n; i++) {
    const a = w[i] as Punkt;
    const b = w[(i + 1) % n] as Punkt;
    const c = w[(i + 2) % n] as Punkt;
    const k = Math.sign((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]));
    if (k === 0) continue;
    if (znak !== 0 && k !== znak) return false;
    znak = k;
  }
  return true;
};

const przesun = (w: Wielobok, dx: number, dy: number): Punkt[] =>
  w.map(([x, y]): Punkt => [x + dx, y + dy]);

const obwiednia = (wielokaty: readonly Wielobok[]) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const w of wielokaty)
    for (const [x, y] of w) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  return { minX, minY, maxX, maxY };
};

/** Wnętrza dwóch wielokątów się przenikają (styk krawędzią lub wierzchołkiem — nie). */
function wielokatyKoliduja(
  a: Wielobok,
  aWypukly: boolean,
  b: Wielobok,
  bWypukly: boolean,
): boolean {
  if (aWypukly && bWypukly) return kolizjaWypuklych(a, b).koliduje;
  return przecieciaWielokatow(a, b).some((c) => Math.abs(poleZeZnakiem(c)) > 0);
}

/** Czy odcinek ab wchodzi we wnętrze wielokąta (ogrodzenie przez budynek). */
function odcinekWchodziWWielokat(a: Punkt, b: Punkt, w: Wielobok): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dl2 = dx * dx + dy * dy;
  if (dl2 === 0) return false;
  const t = [0, 1];
  for (const [c, d] of boki(w)) {
    const p = punktPrzeciecia(a, b, c, d);
    if (p) t.push(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / dl2);
  }
  t.sort((x, y) => x - y);
  for (let i = 1; i < t.length; i++) {
    const u = ((t[i - 1] as number) + (t[i] as number)) / 2;
    if (u > 0 && u < 1 && polozeniePunktu([a[0] + dx * u, a[1] + dy * u], w) === 'wewnatrz')
      return true;
  }
  return false;
}

/** Czworokąt o bokach równoległych do osi — jest równy swojej obwiedni. */
const osiowy = (w: Wielobok): boolean =>
  w.length === 4 &&
  w.every((p, i) => {
    const q = w[(i + 1) % 4] as Punkt;
    return p[0] === q[0] || p[1] === q[1];
  });

interface Przeszkoda {
  osiowy?: boolean;
  id: string;
  wielokat?: Wielobok;
  wypukly?: boolean;
  linia?: readonly Punkt[];
  bbox: ReturnType<typeof obwiednia>;
}

/** Przeszkody: obiekty z położeniem i ogrodzenia; ściany działowe (wnętrze) pomijamy. */
function przeszkody(obiekty: readonly Obiekt[]): Przeszkoda[] {
  const wynik: Przeszkoda[] = [];
  for (const o of obiekty) {
    if (KATEGORIA[o.type] === 'wnetrze') continue;
    if (maPolozenie(o)) {
      const w = rzutObiektu(o);
      wynik.push({
        id: o.id,
        wielokat: w,
        wypukly: wypukly(w),
        osiowy: osiowy(w),
        bbox: obwiednia([w]),
      });
    } else {
      const l = liniaOgrodzenia(o);
      wynik.push({ id: o.id, linia: l, bbox: obwiednia([l]) });
    }
  }
  return wynik;
}

function koliduje(
  w: Wielobok,
  wWypukly: boolean,
  bbox: ReturnType<typeof obwiednia>,
  p: Przeszkoda,
) {
  const luz = p.linia ? 1 : 0;
  const b = {
    minX: p.bbox.minX - luz,
    minY: p.bbox.minY - luz,
    maxX: p.bbox.maxX + luz,
    maxY: p.bbox.maxY + luz,
  };
  if (!(bbox.minX < b.maxX && b.minX < bbox.maxX && bbox.minY < b.maxY && b.minY < bbox.maxY))
    return false;
  // Dwa prostokąty osiowe: bryły się przenikają dokładnie wtedy, gdy obwiednie nachodzą (bez styku).
  if (p.wielokat && p.osiowy && osiowy(w)) {
    const o = obwiednia([w]);
    return (
      o.minX < p.bbox.maxX && p.bbox.minX < o.maxX && o.minY < p.bbox.maxY && p.bbox.minY < o.maxY
    );
  }
  if (p.wielokat) return wielokatyKoliduja(w, wWypukly, p.wielokat, p.wypukly === true);
  const l = p.linia as readonly Punkt[];
  for (let i = 1; i < l.length; i++)
    if (odcinekWchodziWWielokat(l[i - 1] as Punkt, l[i] as Punkt, w)) return true;
  return false;
}

/** Wielokąt `w` w całości w granicy (brzeg dozwolony); `wypuklaGranica` — szybka droga. */
function wGranicy(w: Wielobok, granica: Wielobok, wypuklaGranica: boolean): boolean {
  if (w.some((p) => polozeniePunktu(p, granica) === 'na-zewnatrz')) return false;
  return wypuklaGranica || czyWielokatWWielokacie(w, granica);
}

/** Kwadrat odległości punktu od odcinka. */
function odlPunktOdcinek2(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const ex = bx - ax;
  const ey = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
  const x = px - ax - t * ex;
  const y = py - ay - t * ey;
  return x * x + y * y;
}

/**
 * Najmniejsza odległość wielokąta (przesuniętego o dx, dy) od boku ac; wielokąt leży w granicy,
 * więc nie przecina boku i wystarcza minimum odległości wierzchołków od odcinków.
 */
function odlegloscWielokataOdBoku(w: Wielobok, dx: number, dy: number, a: Punkt, c: Punkt): number {
  let min = Infinity;
  const n = w.length;
  for (let i = 0; i < n; i++) {
    const [px, py] = w[i] as Punkt;
    const [qx, qy] = w[(i + 1) % n] as Punkt;
    min = Math.min(
      min,
      odlPunktOdcinek2(px + dx, py + dy, a[0], a[1], c[0], c[1]),
      odlPunktOdcinek2(a[0], a[1], px + dx, py + dy, qx + dx, qy + dy),
      odlPunktOdcinek2(c[0], c[1], px + dx, py + dy, qx + dx, qy + dy),
    );
  }
  return Math.sqrt(min);
}

// ---------------------------------------------------------------------------------------------
// Ocena ustawienia
// ---------------------------------------------------------------------------------------------

function idDodanych(op: Operacja): { dodane: Set<string>; usuniete: Set<string> } {
  const ops: readonly Operacja[] = op.type === 'batch' ? op.ops : [op];
  const dodane = new Set<string>();
  const usuniete = new Set<string>();
  for (const o of ops) {
    if (o.type === 'addObject') dodane.add(o.object.id);
    else if (o.type === 'removeObject') usuniete.add(o.id);
  }
  return { dodane, usuniete };
}

function ostrzezeniaUkladu(podglad: Projekt, ids: ReadonlySet<string>): OstrzezenieUstawienia[] {
  const wynik: OstrzezenieUstawienia[] = [];
  for (const o of podglad.objects) {
    if (o.type !== 'house' || !ids.has(o.id)) continue;
    for (const f of o.floors) {
      for (const s of pomieszczeniaKondygnacji(podglad, o.id, f.id).osierocone) {
        wynik.push({
          rodzaj: 'pomieszczenie-osierocone',
          obiektId: o.id,
          komunikat: `Pomieszczenie „${s.nadpisanie.name ?? s.nadpisanie.id}” (${f.name}) nie pasuje do żadnego wnętrza`,
        });
      }
      for (const s of f.stairs) {
        for (const x of ostrzezeniaSchodow(podglad, o.id, f.id, s.id)) {
          wynik.push({ rodzaj: 'schody', obiektId: o.id, komunikat: `${f.name}: ${x.komunikat}` });
        }
      }
    }
    const z = zgodnoscWysokosci(o);
    if (!z.zgodna) {
      wynik.push({
        rodzaj: 'wysokosc-kondygnacji',
        obiektId: o.id,
        komunikat: `Wysokość ścian ${o.height} mm różni się od sumy kondygnacji ${z.sumaKondygnacji} mm`,
      });
    }
  }
  return wynik;
}

/**
 * Ocena ustawienia: stosuje `op` (np. z `operacjaWstawUklad`) na kopii projektu i mierzy wynik.
 * Porażka, gdy operacja jest niepoprawna (np. przekracza limity) — komunikat z przyczyną.
 */
export function ocenUstawienie(
  projekt: Projekt,
  op: Operacja,
  zestaw: Zestaw | null,
  dzien: string,
): Wynik<OcenaUstawienia, string> {
  const zmiana = wykonaj(nowaHistoria(projekt), op);
  if (!zmiana.ok) return porazka(zmiana.blad.komunikaty.join('; '));
  const podglad = zmiana.wartosc.projekt;
  const { dodane } = idDodanych(op);
  const uklad = podglad.objects.filter((o) => dodane.has(o.id));
  const pozostale = podglad.objects.filter((o) => !dodane.has(o.id));
  const granica = podglad.site.boundary;
  const wypuklaGranica = wypukly(granica);

  const polozone = uklad.filter(maPolozenie).filter((o) => KATEGORIA[o.type] !== 'wnetrze');
  const poza = polozone
    .filter((o) => !wGranicy(rzutObiektu(o), granica, wypuklaGranica))
    .map((o) => o.id);

  const inne = przeszkody(pozostale);
  const kolizje: Kolizja[] = [];
  for (const o of polozone) {
    const w = rzutObiektu(o);
    const wyp = wypukly(w);
    const bb = obwiednia([w]);
    for (const p of inne) {
      if (koliduje(w, wyp, bb, p)) kolizje.push({ idUkladu: o.id, idIstniejacego: p.id });
    }
  }

  const odleglosci: OdlegloscBudynku[] = [];
  for (const o of polozone.filter(jestBudynkiem)) {
    for (let bok = 0; bok < granica.length; bok++) {
      const d = odlegloscOdBoku(o, granica, bok);
      if (d)
        odleglosci.push({ obiektId: o.id, bok, odlegloscMm: odlegloscDoPokazania(d.odleglosc) });
    }
  }
  const najmniejszaOdlegloscMm = odleglosci.length
    ? Math.min(...odleglosci.map((x) => x.odlegloscMm))
    : null;

  const porownania = porownajZPlanem(podglad);
  const linieZabudowy = porownania.filter((w) => w.klucz === 'linia-zabudowy');
  const wskazniki = porownania.filter((w) => w.klucz !== 'linia-zabudowy');

  let reguly: OcenaRegul = {
    zestaw: null,
    liczbaRegul: 0,
    wyniki: [],
    komunikat: KOMUNIKAT_BRAK_PRZEPISOW,
    bledyNadpisan: [],
  };
  if (zestaw) {
    const o = ocenProjekt(podglad, zestaw, dzien);
    reguly = {
      zestaw: o.zestaw,
      liczbaRegul: o.liczbaRegul,
      wyniki: o.wyniki.filter(
        (w) =>
          (w.obiektId !== null && dodane.has(w.obiektId)) ||
          (w.obiektDrugiId !== undefined && dodane.has(w.obiektDrugiId)),
      ),
      komunikat: o.liczbaRegul === 0 ? KOMUNIKAT_BRAK_PRZEPISOW : null,
      bledyNadpisan: o.bledyNadpisan,
    };
  }
  const statusy = [
    ...reguly.wyniki.map((w) => w.status),
    ...linieZabudowy.map((w) => w.status),
    ...wskazniki.map((w) => w.status),
  ];
  return sukces({
    miesciSie: poza.length === 0,
    poza,
    kolizje,
    odleglosci,
    najmniejszaOdlegloscMm,
    linieZabudowy,
    wskazniki,
    reguly,
    ostrzezenia: ostrzezeniaUkladu(podglad, dodane),
    nieSpelnia: statusy.filter((s) => s === 'nie-spelnia').length,
    wymagaSprawdzenia: statusy.filter((s) => s === 'wymaga-sprawdzenia').length,
    idUkladu: uklad.map((o) => o.id),
  });
}

// ---------------------------------------------------------------------------------------------
// Kierunki i siatka
// ---------------------------------------------------------------------------------------------

type Site = Pick<Projekt['site'], 'boundary' | 'road'>;

/**
 * Kąt (setne stopnia), przy którym spód układu (y minimalne) przylega równolegle do boku przy
 * drodze (a bez drogi — do najdłuższego boku), a układ leży po stronie wnętrza działki.
 */
export function katBazowy(dzialka: Site): number {
  const bk = boki(dzialka.boundary);
  let i = dzialka.road?.edge ?? -1;
  if (!bk[i]) {
    i = 0;
    let max = -1;
    bk.forEach(([a, b], j) => {
      const d = odlegloscPunktow(a, b);
      if (d > max) {
        max = d;
        i = j;
      }
    });
  }
  const [a, b] = bk[i] as [Punkt, Punkt];
  const kat = Math.round((Math.atan2(b[1] - a[1], b[0] - a[0]) * 18000) / Math.PI);
  return normalizujKat(kat + (orientacja(dzialka.boundary) === 'zgodnie' ? 2 * CWIERC_OBROTU : 0));
}

/** Cztery kierunki ustawienia: kąt bazowy i kolejne ćwierć obroty. */
export const kierunkiUstawienia = (dzialka: Site): number[] =>
  [0, 1, 2, 3].map((k) => normalizujKat(katBazowy(dzialka) + k * CWIERC_OBROTU));

interface Polozenie {
  dx: number;
  dy: number;
}

/** Położenia siatki, przy których obwiednia `b` mieści się w obwiedni działki. */
function* siatka(
  b: ReturnType<typeof obwiednia>,
  g: ReturnType<typeof obwiednia>,
  krok: number,
): Generator<Polozenie> {
  const x0 = Math.round(g.minX - b.minX);
  const y0 = Math.round(g.minY - b.minY);
  const nx = Math.floor((g.maxX - g.minX - (b.maxX - b.minX)) / krok);
  const ny = Math.floor((g.maxY - g.minY - (b.maxY - b.minY)) / krok);
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= ny; j++) yield { dx: x0 + i * krok, dy: y0 + j * krok };
}

/**
 * Tani test dla kreatora: czy prostokąt `obwiednia` (szerokość, głębokość układu) mieści się
 * gdziekolwiek w granicy — siatka co 1000 mm, 4 kierunki (dla prostokąta dwa różne), bez reguł
 * i bez istniejących obiektów. Obwiednia układu „L” jest zapasem: może dać fałszywe „nie”.
 */
export function miesciSieGdziekolwiek(
  dzialka: Site,
  obwiednia_: readonly [number, number],
): boolean {
  const granica = dzialka.boundary;
  if (Math.abs(poleZeZnakiem(granica)) < obwiednia_[0] * obwiednia_[1]) return false;
  const wyp = wypukly(granica);
  const g = obwiednia([granica]);
  const widziane = new Set<number>();
  for (const kat of kierunkiUstawienia(dzialka)) {
    const k = kat % 18000;
    if (widziane.has(k)) continue;
    widziane.add(k);
    const w = prostokat([0, 0], [obwiednia_[0], obwiednia_[1]], kat);
    for (const { dx, dy } of siatka(obwiednia([w]), g, KROK_SIATKI_TANI_MM)) {
      if (wGranicy(przesun(w, dx, dy), granica, wyp)) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// Propozycje
// ---------------------------------------------------------------------------------------------

export interface Propozycja {
  przeksztalcenie: Przeksztalcenie;
  /** Obrót układu, setne stopnia. */
  kat: number;
  /** `pos` pierwszego budynku układu po przekształceniu. */
  pos: [number, number];
  najmniejszaOdlegloscMm: number;
  ocena: OcenaUstawienia;
}

export interface OpcjePropozycji {
  /** Odbicie układu (stan podglądu); domyślnie bez. */
  odbicie?: boolean;
  /** Id domu zastępowanego („Zastąp”). */
  zastap?: string;
  krokMm?: number;
}

export interface WynikPropozycji {
  propozycje: Propozycja[];
  /** Powód pustej listy; null, gdy są propozycje. */
  powod: string | null;
}

interface Kandydat {
  przeksztalcenie: Przeksztalcenie;
  indeksKierunku: number;
  naruszeniaLinii: number;
  minMm: number;
  drogaMm: number;
}

const porownajKandydatow = (a: Kandydat, b: Kandydat): number =>
  a.naruszeniaLinii - b.naruszeniaLinii ||
  b.minMm - a.minMm ||
  a.drogaMm - b.drogaMm ||
  a.przeksztalcenie.przesuniecie[0] - b.przeksztalcenie.przesuniecie[0] ||
  a.przeksztalcenie.przesuniecie[1] - b.przeksztalcenie.przesuniecie[1];

/**
 * Do 4 propozycji ustawienia (po jednej na kierunek): geometrycznie najlepsze położenie
 * w kierunku (najmniej naruszeń linii zabudowy, największa najmniejsza odległość od granicy,
 * potem bliżej drogi, potem mniejsze przesunięcie), z weryfikacją pełną oceną dla najwyżej
 * 3 kandydatów na kierunek. Kolejność wyniku: najmniej `nie-spelnia`, najmniej
 * `wymaga-sprawdzenia`, największa najmniejsza odległość, bliżej drogi, kolejność kierunków.
 * Deterministyczne.
 */
export function propozycjeUstawienia(
  projekt: Projekt,
  uklad: Projekt,
  zestaw: Zestaw | null,
  dzien: string,
  opcje: OpcjePropozycji = {},
): WynikPropozycji {
  const obiekty = obiektyUkladu(uklad);
  const granica = projekt.site.boundary;
  const wypuklaGranica = wypukly(granica);
  const g = obwiednia([granica]);
  const krok = opcje.krokMm ?? KROK_SIATKI_MM;
  const odbicie = opcje.odbicie === true;

  const bazowe = operacjaWstawUklad(
    obiekty,
    projekt.objects,
    { odbicie, obrot: 0, przesuniecie: [0, 0] },
    opcje.zastap,
  );
  if (!bazowe) return { propozycje: [], powod: 'Układ nie ma obiektów do wstawienia' };
  const usuwane = new Set(bazowe.usuwane?.ids ?? []);
  const inne = przeszkody(projekt.objects.filter((o) => !usuwane.has(o.id)));
  const linie = projekt.site.rules.local?.buildingLines ?? [];
  const droga = projekt.site.road?.edge;
  const krawedzie = boki(granica);

  const znak = orientacja(granica) === 'zgodnie' ? -1 : 1;
  const granicaProstokatna =
    granica.length === 4 &&
    osiowy(granica) &&
    Math.abs(poleZeZnakiem(granica)) === (g.maxX - g.minX) * (g.maxY - g.minY);
  const mieszczaSie = (wielokaty: readonly Wielobok[], dx: number, dy: number): boolean => {
    // Siatka daje obwiednie mieszczące się w obwiedni działki; dla działki-prostokąta to wystarcza.
    if (granicaProstokatna) return true;
    if (wypuklaGranica) {
      for (const [a, c] of krawedzie) {
        const ex = c[0] - a[0];
        const ey = c[1] - a[1];
        const tol = -1e-6 * Math.hypot(ex, ey);
        for (const w of wielokaty)
          for (const [x, y] of w)
            if (znak * (ex * (y + dy - a[1]) - ey * (x + dx - a[0])) < tol) return false;
      }
      return true;
    }
    return wielokaty.every((w) => wGranicy(przesun(w, dx, dy), granica, false));
  };

  let wGranicyLiczba = 0;
  const poKierunkach: Kandydat[][] = [];
  kierunkiUstawienia(projekt.site).forEach((kat, indeksKierunku) => {
    const przeks = przeksztalcGrupe(obiekty, { odbicie, obrot: kat, przesuniecie: [0, 0] });
    const polozone = przeks.filter(maPolozenie).filter((o) => KATEGORIA[o.type] !== 'wnetrze');
    const wielokaty = polozone.map((o) => rzutObiektu(o));
    const budynki = polozone.flatMap((o, i) =>
      jestBudynkiem(o) ? [wielokaty[i] as Wielobok] : [],
    );
    const wyp = wielokaty.map(wypukly);
    if (wielokaty.length === 0) {
      poKierunkach.push([]);
      return;
    }
    const b = obwiednia(wielokaty);
    const kandydaci: Kandydat[] = [];
    let ograniczajacy = 0;
    for (const { dx, dy } of siatka(b, g, krok)) {
      if (!mieszczaSie(wielokaty, dx, dy)) continue;
      wGranicyLiczba++;
      const bb = {
        minX: b.minX + dx,
        minY: b.minY + dy,
        maxX: b.maxX + dx,
        maxY: b.maxY + dy,
      };
      let zderzenie = false;
      for (const p of inne) {
        if (!(
          bb.minX < p.bbox.maxX &&
          p.bbox.minX < bb.maxX &&
          bb.minY < p.bbox.maxY &&
          p.bbox.minY < bb.maxY
        ))
          continue;
        if (wielokaty.some((w, i) => koliduje(przesun(w, dx, dy), wyp[i] as boolean, bb, p))) {
          zderzenie = true;
          break;
        }
      }
      if (zderzenie) continue;
      const naruszenia = linie.filter((l) => {
        const [a, c] = krawedzie[l.edge] ?? [];
        if (!a || !c) return false;
        return budynki.some(
          (w) => odlegloscOdProstej(przesun(w, dx, dy), granica, a, c) < l.distance,
        );
      }).length;
      // Odcięcie: częściowe minimum (po części boków) jest ograniczeniem górnym końcowego minimum,
      // więc gdy jest już gorsze niż najgorszy z trzech najlepszych, kandydat odpada (wynik dokładny).
      const najgorszy = kandydaci.length === KANDYDATOW_NA_KIERUNEK ? kandydaci.at(-1) : undefined;
      if (najgorszy && naruszenia > najgorszy.naruszeniaLinii) continue;
      const prog = najgorszy && naruszenia === najgorszy.naruszeniaLinii ? najgorszy.minMm : -1;
      const dBok: number[] = new Array<number>(krawedzie.length).fill(Infinity);
      let min = Infinity;
      let odpada = false;
      // Najpierw bok, który ograniczał poprzedniego kandydata (sąsiednie położenia mają ten sam).
      // Początek obiegu ustalony przed pętlą — zmiana `ograniczajacy` w środku pomijałaby boki (E14-04).
      const start = ograniczajacy;
      for (let n = 0; n < krawedzie.length; n++) {
        const i = (start + n) % krawedzie.length;
        const [a, c] = krawedzie[i] as [Punkt, Punkt];
        let d = Infinity;
        for (const w of budynki) d = Math.min(d, odlegloscWielokataOdBoku(w, dx, dy, a, c));
        dBok[i] = d;
        if (d < min) {
          min = d;
          ograniczajacy = i;
        }
        if (min !== Infinity && odlegloscDoPokazania(min) < prog) {
          odpada = true;
          break;
        }
      }
      if (odpada) continue;
      kandydaci.push({
        przeksztalcenie: { odbicie, obrot: kat, przesuniecie: [dx, dy] },
        indeksKierunku,
        naruszeniaLinii: naruszenia,
        minMm: odlegloscDoPokazania(min),
        drogaMm: droga === undefined ? 0 : odlegloscDoPokazania(dBok[droga] as number),
      });
      kandydaci.sort(porownajKandydatow);
      if (kandydaci.length > KANDYDATOW_NA_KIERUNEK) kandydaci.pop();
    }
    poKierunkach.push(kandydaci);
  });

  let ostatniBlad: string | null = null;
  const najlepsze: (Propozycja & { droga: number; kierunek: number })[] = [];
  for (const kandydaci of poKierunkach) {
    for (const k of kandydaci) {
      // Nie null: to samo wywołanie z innym przekształceniem już się powiodło (`bazowe`).
      const wst = operacjaWstawUklad(
        obiekty,
        projekt.objects,
        k.przeksztalcenie,
        opcje.zastap,
      ) as WstawienieUkladu;
      const ocena = ocenUstawienie(projekt, wst.op, zestaw, dzien);
      if (!ocena.ok) {
        ostatniBlad = ocena.blad;
        continue;
      }
      if (!ocena.wartosc.miesciSie || ocena.wartosc.kolizje.length > 0) continue;
      const pierwszy = przeksztalcGrupe(obiekty, k.przeksztalcenie).find(
        (o) => maPolozenie(o) && jestBudynkiem(o),
      );
      najlepsze.push({
        przeksztalcenie: k.przeksztalcenie,
        kat: k.przeksztalcenie.obrot,
        pos: pierwszy && maPolozenie(pierwszy) ? [pierwszy.pos[0], pierwszy.pos[1]] : [0, 0],
        najmniejszaOdlegloscMm: ocena.wartosc.najmniejszaOdlegloscMm ?? 0,
        ocena: ocena.wartosc,
        droga: k.drogaMm,
        kierunek: k.indeksKierunku,
      });
      break;
    }
  }
  najlepsze.sort(
    (a, b) =>
      a.ocena.nieSpelnia - b.ocena.nieSpelnia ||
      a.ocena.wymagaSprawdzenia - b.ocena.wymagaSprawdzenia ||
      b.najmniejszaOdlegloscMm - a.najmniejszaOdlegloscMm ||
      a.droga - b.droga ||
      a.kierunek - b.kierunek,
  );
  const propozycje = najlepsze
    .slice(0, MAKS_PROPOZYCJI)
    .map(({ droga: _d, kierunek: _k, ...p }) => p);
  if (propozycje.length > 0) return { propozycje, powod: null };
  if (ostatniBlad !== null) {
    return { propozycje, powod: `Nie da się wstawić układu w tym projekcie: ${ostatniBlad}` };
  }
  return {
    propozycje,
    powod:
      wGranicyLiczba === 0
        ? 'Układ nie mieści się na działce w żadnym z czterech ustawień — wybierz mniejszy układ albo większą działkę'
        : 'Wszystkie ustawienia mieszczące się na działce kolidują z istniejącymi obiektami',
  };
}

/** Najmniejsza odległość punktów wielokąta od prostej boku (w głąb działki; ujemna — po drugiej stronie). */
function odlegloscOdProstej(w: Wielobok, granica: Wielobok, a: Punkt, c: Punkt): number {
  const d = odlegloscPunktow(a, c);
  let nx = -(c[1] - a[1]) / d;
  let ny = (c[0] - a[0]) / d;
  if (orientacja(granica) === 'zgodnie') {
    nx = -nx;
    ny = -ny;
  }
  return Math.min(...w.map(([x, y]) => (x - a[0]) * nx + (y - a[1]) * ny));
}
