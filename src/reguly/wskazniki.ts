import { boki, pole } from '@/geometria/wielokat';
import { wysokoscCalkowita } from '@/projekt/dach';
import {
  jestBudynkiem,
  KATEGORIA,
  poleRzutu,
  powierzchniaZabudowy,
  rzutObiektu,
  type Budynek,
} from '@/projekt/obiekty';
import { normalnaDoWnetrza, odlegloscDoPokazania } from '@/projekt/odleglosci';
import type { PlanMiejscowy, Projekt } from '@/projekt/schemat';
import { TOLERANCJA_OBLICZEN, type Mm, type SetneStopnia } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Wskaźniki zabudowy projektu i porównanie z ustaleniami MPZP/WZ wpisanymi w projekcie
 * (E4-08, ADR-030). Progi pochodzą wyłącznie z `site.rules.local` — nie z WT.
 * Udziały i intensywność w setnych procenta (30 % = 3000, intensywność 0,6 = 6000).
 */

/** Setne części procenta: 1 % = 100, wskaźnik 1,0 = 10 000. */
export type SetneProcenta = number;
const CALOSC: SetneProcenta = 10_000;

export const UWAGI = {
  zabudowa:
    'Suma rzutów budynków i zadaszeń po obrysie ścian, bez okapów (ADR-014) — do weryfikacji z definicją w MPZP/WZ.',
  biologicznieCzynna:
    'Założenie: działka minus zabudowa, nawierzchnie (taras, podjazd, miejsce postojowe) i instalacje; nakładające się obiekty liczone podwójnie. Do weryfikacji z przepisami i MPZP — to nie jest definicja ustawowa.',
  intensywnosc:
    'Uproszczenie: model nie ma kondygnacji — przyjęto jedną kondygnację (rzut budynków). Wynik nie większy niż rzeczywisty, więc spełnienie maksimum wymaga sprawdzenia.',
  wysokosc: 'Od terenu (przyjęty płaski) do kalenicy z pokryciem.',
  liniaZabudowy: 'Odległość ścian budynku od boku granicy; okapy, balkony i schody pominięte.',
} as const;

export interface WskaznikBudynku {
  id: string;
  /** Wysokość całkowita (mm, w górę do pełnego mm). */
  wysokosc: Mm;
  katDachu: SetneStopnia;
}

export interface WskaznikiProjektu {
  /** Pola w mm². */
  poleDzialki: number;
  powierzchniaZabudowy: number;
  powierzchniaBiologicznieCzynna: number;
  /** Suma rzutów budynków × 1 kondygnacja (uproszczenie). */
  powierzchniaKondygnacji: number;
  /** Udziały w setnych procenta, zaokrąglone (do pokazania). */
  udzialZabudowy: SetneProcenta;
  udzialBiologicznieCzynnej: SetneProcenta;
  intensywnosc: SetneProcenta;
  budynki: WskaznikBudynku[];
}

const wliczaSieDoNieczynnej = (k: string) => k === 'nawierzchnia' || k === 'instalacja';

/** Wskaźniki liczone z projektu (bez porównania). */
export function wskaznikiProjektu(projekt: Projekt): WskaznikiProjektu {
  const poleDzialki = pole(projekt.site.boundary);
  const zabudowa = powierzchniaZabudowy(projekt);
  const utwardzone = projekt.objects
    .filter((o) => wliczaSieDoNieczynnej(KATEGORIA[o.type]))
    .reduce((s, o) => s + poleRzutu(o), 0);
  const budynki = projekt.objects.filter(jestBudynkiem);
  const kondygnacje = budynki.reduce((s, o) => s + poleRzutu(o), 0);
  const biologicznie = Math.max(0, poleDzialki - zabudowa - utwardzone);
  // Pokazywana wartość zaokrąglona w stronę niekorzystną (jak odlegloscDoPokazania): progi
  // maksymalne (zabudowa, intensywność) w górę, minimalne (biologicznie czynna) w dół — wtedy
  // wartość na ekranie nie przeczy statusowi liczonemu z dokładnego udziału (recenzja E4-08).
  const dokladny = (x: number) => (x * CALOSC) / poleDzialki;
  const wGore = (x: number) => Math.ceil(dokladny(x) - TOLERANCJA_OBLICZEN);
  const wDol = (x: number) => Math.floor(dokladny(x) + TOLERANCJA_OBLICZEN);
  return {
    poleDzialki,
    powierzchniaZabudowy: zabudowa,
    powierzchniaBiologicznieCzynna: biologicznie,
    powierzchniaKondygnacji: kondygnacje,
    udzialZabudowy: wGore(zabudowa),
    udzialBiologicznieCzynnej: wDol(biologicznie),
    intensywnosc: wGore(kondygnacje),
    budynki: budynki.map((o) => ({
      id: o.id,
      wysokosc: Math.ceil(wysokoscCalkowita(o) - TOLERANCJA_OBLICZEN),
      katDachu: o.roof.pitch,
    })),
  };
}

/**
 * Najmniejsza odległość rzutu budynku od prostej boku `bok`, mierzona w głąb działki (mm,
 * rzeczywista; ujemna — budynek po drugiej stronie prostej boku).
 */
export function odlegloscOdProstejBoku(
  o: Budynek,
  granica: Projekt['site']['boundary'],
  bok: number,
) {
  const odcinek = boki(granica)[bok];
  if (!odcinek) throw new Error(`Brak boku ${bok}`);
  const [a] = odcinek;
  const [nx, ny] = normalnaDoWnetrza(granica, odcinek);
  return Math.min(...rzutObiektu(o).map(([x, y]) => (x - a[0]) * nx + (y - a[1]) * ny));
}

export type StatusPorownania = 'spelnia' | 'nie-spelnia' | 'wymaga-sprawdzenia' | 'brak-danych';

export interface WynikPorownania {
  klucz:
    | 'zabudowa'
    | 'biologicznie-czynna'
    | 'intensywnosc'
    | 'wysokosc'
    | 'kat-dachu'
    | 'linia-zabudowy';
  status: StatusPorownania;
  /** Wartość projektu do pokazania; null — nie ma czego mierzyć (np. brak budynków). */
  wartosc: number | null;
  jednostka: 'setne-procenta' | 'mm' | 'setne-stopnia';
  min?: number;
  max?: number;
  obiektId?: string;
  /** Linia zabudowy: numer boku granicy. */
  bok?: number;
  /** Źródło progu: „MPZP uchwała … z RRRR-MM-DD”; null — bez planu. */
  zrodlo: string | null;
  uwaga?: string;
}

/** Status dla wartości rzeczywistej względem progów (z tolerancją obliczeń). */
function status(wartosc: number | null, min?: number, max?: number): StatusPorownania {
  if (min === undefined && max === undefined) return 'brak-danych';
  if (wartosc === null) return 'brak-danych';
  if (min !== undefined && wartosc < min - TOLERANCJA_OBLICZEN) return 'nie-spelnia';
  if (max !== undefined && wartosc > max + TOLERANCJA_OBLICZEN) return 'nie-spelnia';
  return 'spelnia';
}

/** Intensywność z modelu jest nie większa niż rzeczywista (jedna kondygnacja). */
function statusIntensywnosci(wartosc: number, min?: number, max?: number): StatusPorownania {
  if (min === undefined && max === undefined) return 'brak-danych';
  if (max !== undefined && wartosc > max + TOLERANCJA_OBLICZEN) return 'nie-spelnia';
  if (min !== undefined && wartosc < min - TOLERANCJA_OBLICZEN) return 'wymaga-sprawdzenia';
  return max === undefined ? 'spelnia' : 'wymaga-sprawdzenia';
}

export function opisZrodla(plan: PlanMiejscowy): string {
  const nr = plan.reference.trim();
  return [plan.kind, nr, plan.date ? `z ${plan.date}` : ''].filter((s) => s !== '').join(' ');
}

const zdefiniowane = (o: { min?: number | undefined; max?: number | undefined }) => {
  const w: { min?: number; max?: number } = {};
  if (o.min !== undefined) w.min = o.min;
  if (o.max !== undefined) w.max = o.max;
  return w;
};

/** Porównanie wskaźników projektu z ustaleniami MPZP/WZ tego projektu. */
export function porownajZPlanem(projekt: Projekt): WynikPorownania[] {
  const plan = projekt.site.rules.local;
  const zrodlo = plan ? opisZrodla(plan) : null;
  const w = wskaznikiProjektu(projekt);
  const udzial = (x: number) => (x * CALOSC) / w.poleDzialki;
  const wynik: WynikPorownania[] = [];

  const zabudowa = zdefiniowane({ max: plan?.maxCoverage });
  wynik.push({
    klucz: 'zabudowa',
    status: status(udzial(w.powierzchniaZabudowy), zabudowa.min, zabudowa.max),
    wartosc: w.udzialZabudowy,
    jednostka: 'setne-procenta',
    ...zabudowa,
    zrodlo,
    uwaga: UWAGI.zabudowa,
  });
  const pbc = zdefiniowane({ min: plan?.minBiological });
  wynik.push({
    klucz: 'biologicznie-czynna',
    status: status(udzial(w.powierzchniaBiologicznieCzynna), pbc.min, pbc.max),
    wartosc: w.udzialBiologicznieCzynnej,
    jednostka: 'setne-procenta',
    ...pbc,
    zrodlo,
    uwaga: UWAGI.biologicznieCzynna,
  });
  const intens = zdefiniowane({ min: plan?.minIntensity, max: plan?.maxIntensity });
  wynik.push({
    klucz: 'intensywnosc',
    status: statusIntensywnosci(udzial(w.powierzchniaKondygnacji), intens.min, intens.max),
    wartosc: w.intensywnosc,
    jednostka: 'setne-procenta',
    ...intens,
    zrodlo,
    uwaga: UWAGI.intensywnosc,
  });

  const wysokosc = zdefiniowane({ max: plan?.maxHeight });
  const kat = zdefiniowane({ min: plan?.minRoofPitch, max: plan?.maxRoofPitch });
  if (w.budynki.length === 0) {
    wynik.push({
      klucz: 'wysokosc',
      status: 'brak-danych',
      wartosc: null,
      jednostka: 'mm',
      ...wysokosc,
      zrodlo,
    });
    wynik.push({
      klucz: 'kat-dachu',
      status: 'brak-danych',
      wartosc: null,
      jednostka: 'setne-stopnia',
      ...kat,
      zrodlo,
    });
  }
  for (const b of w.budynki) {
    wynik.push({
      klucz: 'wysokosc',
      obiektId: b.id,
      status: status(b.wysokosc, wysokosc.min, wysokosc.max),
      wartosc: b.wysokosc,
      jednostka: 'mm',
      ...wysokosc,
      zrodlo,
      uwaga: UWAGI.wysokosc,
    });
  }
  for (const b of w.budynki) {
    wynik.push({
      klucz: 'kat-dachu',
      obiektId: b.id,
      status: status(b.katDachu, kat.min, kat.max),
      wartosc: b.katDachu,
      jednostka: 'setne-stopnia',
      ...kat,
      zrodlo,
    });
  }

  const budynki = projekt.objects.filter(jestBudynkiem);
  for (const linia of plan?.buildingLines ?? []) {
    let najblizszy: { id: string; d: number } | null = null;
    for (const b of budynki) {
      const d = odlegloscOdProstejBoku(b, projekt.site.boundary, linia.edge);
      if (!najblizszy || d < najblizszy.d) najblizszy = { id: b.id, d };
    }
    wynik.push({
      klucz: 'linia-zabudowy',
      bok: linia.edge,
      status: status(najblizszy?.d ?? null, linia.distance),
      wartosc: najblizszy ? odlegloscDoPokazania(najblizszy.d) : null,
      jednostka: 'mm',
      min: linia.distance,
      ...(najblizszy && { obiektId: najblizszy.id }),
      zrodlo,
      uwaga: UWAGI.liniaZabudowy,
    });
  }
  return wynik;
}

function parsujStalyPrzecinek(tekst: string, miejsca: number, opis: string): Wynik<number> {
  const t = tekst.trim().replace(/\s*%$/, '');
  const m = new RegExp(`^(\\d{1,7})(?:[.,](\\d{1,${miejsca}}))?$`).exec(t);
  if (!m) return porazka(`Podaj ${opis}`);
  const ulamek = (m[2] ?? '').padEnd(miejsca, '0');
  return sukces(Number(m[1]) * 10 ** miejsca + Number(ulamek));
}

/** „30”, „30,5”, „30,25 %” → setne procenta (3000, 3050, 3025); 0–100 %. */
export function parsujProcent(tekst: string): Wynik<SetneProcenta> {
  const w = parsujStalyPrzecinek(tekst, 2, 'procent, np. 30 albo 30,5');
  if (w.ok && w.wartosc > CALOSC) return porazka('Najwyżej 100 %');
  return w;
}

/** Intensywność „0,6” → 6000 (setne procenta); do 4 miejsc po przecinku. */
export function parsujIntensywnosc(tekst: string): Wynik<SetneProcenta> {
  const w = parsujStalyPrzecinek(tekst, 4, 'wskaźnik, np. 0,6');
  if (w.ok && w.wartosc > 100 * CALOSC) return porazka('Najwyżej 100');
  return w;
}

function formatujStalyPrzecinek(wartosc: number, miejsca: number): string {
  const calosc = Math.trunc(wartosc / 10 ** miejsca);
  const reszta = String(wartosc % 10 ** miejsca)
    .padStart(miejsca, '0')
    .replace(/0+$/, '');
  return reszta === '' ? String(calosc) : `${calosc},${reszta}`;
}

/** 3050 → „30,5 %”. */
export const formatujProcent = (w: SetneProcenta): string => `${formatujStalyPrzecinek(w, 2)} %`;

/** 6000 → „0,6”. */
export const formatujIntensywnosc = (w: SetneProcenta): string => formatujStalyPrzecinek(w, 4);
