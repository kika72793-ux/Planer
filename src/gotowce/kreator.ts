import { z } from 'zod';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Projekt } from '@/projekt/schemat';
import { miesciSieGdziekolwiek } from './dopasowanie';
import {
  GARAZE,
  RODZAJE_UKLADU,
  type KatalogGotowcow,
  type OpisUkladu,
  type RodzajUkladu,
} from './katalog';

/**
 * Kreator „od pytań” — logika doboru gotowych układów (E14-03a, ADR-043). Warstwa czysta.
 *
 * Dane pytań (`dane/scenariusze/kreator-domu.json`, E14-03b) mają schemat `KreatorSchemat`.
 * „Osoby → sypialnie” to podpowiedź, nie norma; budżet wynika WYŁĄCZNIE z kwoty i kosztu 1 m²
 * podanych przez użytkownika (żadnych cen w kodzie ani w danych). Odpowiedzi nigdzie nie są
 * zapisywane. Nie ma tu progów prawnych.
 */

export const MAKS_PYTAN = 6;
export const MAKS_PROPOZYCJI_KREATORA = 3;
const MM2_W_M2 = 1_000_000n;

const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Mm2 = z.int().positive();

/** Kryteria jednej opcji. `garaz: 'jest'` = w bryle albo osobny. Każde pole to osobne kryterium. */
export const KryteriaSchemat = z
  .strictObject({
    sypialnieMin: z.int().nonnegative().optional(),
    rodzaje: z.array(z.enum(RODZAJE_UKLADU)).min(1).optional(),
    garaz: z.enum([...GARAZE, 'jest']).optional(),
    gabinet: z.boolean().optional(),
    powMinMm2: Mm2.optional(),
    powMaxMm2: Mm2.optional(),
  })
  .refine(
    (k) => k.powMinMm2 === undefined || k.powMaxMm2 === undefined || k.powMinMm2 <= k.powMaxMm2,
    {
      message: 'powMinMm2 nie może być większe od powMaxMm2',
      path: ['powMinMm2'],
    },
  );
export type Kryteria = z.infer<typeof KryteriaSchemat>;

const OpcjaSchemat = z.strictObject({
  id: Id,
  etykieta: z.string().min(1).max(120),
  kryteria: KryteriaSchemat,
});

const unikalne = (ids: readonly string[]) => new Set(ids).size === ids.length;

const PytanieSchemat = z
  .strictObject({
    id: Id,
    tresc: z.string().min(1).max(200),
    pomoc: z.string().min(1).max(400).optional(),
    rodzaj: z.enum(['wybor', 'kwota']),
    opcje: z.array(OpcjaSchemat).min(2).max(8).optional(),
  })
  .superRefine((p, ctx) => {
    if (p.rodzaj === 'wybor' && p.opcje === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Pytanie wyboru wymaga opcji', path: ['opcje'] });
    }
    if (p.rodzaj === 'kwota' && p.opcje !== undefined) {
      ctx.addIssue({ code: 'custom', message: 'Pytanie o kwotę nie ma opcji', path: ['opcje'] });
    }
    if (p.opcje && !unikalne(p.opcje.map((o) => o.id))) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone id opcji', path: ['opcje'] });
    }
  });
export type Pytanie = z.infer<typeof PytanieSchemat>;

export const KreatorSchemat = z
  .strictObject({
    id: z.literal('kreator-domu'),
    wersja: z.string().regex(/^\d+\.\d+\.\d+$/),
    zweryfikowane: z.literal(false),
    pytania: z.array(PytanieSchemat).min(1).max(MAKS_PYTAN),
  })
  .superRefine((k, ctx) => {
    if (!unikalne(k.pytania.map((p) => p.id))) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone id pytania', path: ['pytania'] });
    }
    if (k.pytania.filter((p) => p.rodzaj === 'kwota').length > 1) {
      ctx.addIssue({
        code: 'custom',
        message: 'Najwyżej jedno pytanie o kwotę',
        path: ['pytania'],
      });
    }
  });
export type Kreator = z.infer<typeof KreatorSchemat>;

/** Źródło `kreator-domu.json`: `() => import('@dane/scenariusze/kreator-domu.json')`. */
export type ZrodloKreatora = () => Promise<{ default: unknown }>;

export async function wczytajKreator(zrodlo: ZrodloKreatora): Promise<Kreator> {
  return KreatorSchemat.parse((await zrodlo()).default);
}

export interface OdpowiedziKreatora {
  /** id pytania → id wybranej opcji; klucze czytane przez `wartoscRekordu`. */
  wybory?: Readonly<Record<string, string>>;
  /** Budżet użytkownika w groszach; bez stawki nie filtruje. */
  kwotaGr?: number;
  /** „Twój koszt 1 m²” (z oferty albo kosztorysu użytkownika) w groszach za m². */
  stawkaGrZaM2?: number;
}

const calkowiteNieujemne = (x: number | undefined): x is number =>
  x !== undefined && Number.isSafeInteger(x) && x >= 0;

/**
 * Największa powierzchnia (mm²) mieszcząca się w budżecie: ⌊kwotaGr · 10⁶ / stawkaGr⌋ na `BigInt`
 * (grosze i mm² bez błędów zmiennoprzecinkowych). Null, gdy brak kwoty albo stawki (> 0).
 * Wynik przycięty do największej liczby bezpiecznej (powierzchnia domu jest o rzędy mniejsza).
 */
export function powierzchniaMaksymalnaMm2(
  kwotaGr: number | undefined,
  stawkaGrZaM2: number | undefined,
): number | null {
  if (!calkowiteNieujemne(kwotaGr) || !calkowiteNieujemne(stawkaGrZaM2) || stawkaGrZaM2 === 0) {
    return null;
  }
  const mm2 = (BigInt(kwotaGr) * MM2_W_M2) / BigInt(stawkaGrZaM2);
  const max = BigInt(Number.MAX_SAFE_INTEGER);
  return Number(mm2 > max ? max : mm2);
}

export interface PropozycjaKreatora {
  id: string;
  /** Liczba spełnionych kryteriów i liczba wszystkich kryteriów. */
  punkty: number;
  kryteria: number;
  miesciSieNaDzialce: boolean | null;
  spelnia: string[];
  niespelnia: string[];
  /** Zawsze niepusty tekst do pokazania przy karcie. */
  dlaczego: string;
}

export interface WynikDoboru {
  /** ≤ 3, bez powtórzeń. */
  propozycje: PropozycjaKreatora[];
  /** Uwagi ogólne, np. „podaj koszt 1 m²…”. */
  uwagi: string[];
  /** Zastosowany limit powierzchni z budżetu (mm²) albo null. */
  powMaxMm2: number | null;
}

export const UWAGA_BEZ_STAWKI = 'Podaj koszt 1 m², żeby uwzględnić budżet.';
const UWAGA_PODPOWIEDZ_SYPIALNI =
  'Liczba sypialni z odpowiedzi o osobach to podpowiedź, nie norma.';

interface Kryterium {
  opis: string;
  spelnione: (u: OpisUkladu) => boolean;
}

const nazwaGarazu = {
  brak: 'bez garażu',
  'w-bryle': 'garaż w bryle',
  osobny: 'garaż osobny',
} as const;

const m2 = (mm2: number) => `${Math.round(mm2 / 10_000) / 100}`.replace('.', ',');

function kryteriaZ(k: Kryteria): Kryterium[] {
  const wynik: Kryterium[] = [];
  if (k.sypialnieMin !== undefined) {
    const min = k.sypialnieMin;
    const slowo = min === 1 ? 'sypialnia' : min < 5 ? 'sypialnie' : 'sypialni';
    wynik.push({ opis: `co najmniej ${min} ${slowo}`, spelnione: (u) => u.sypialnie >= min });
  }
  if (k.rodzaje !== undefined) {
    const rodzaje: readonly RodzajUkladu[] = k.rodzaje;
    wynik.push({
      opis: `rodzaj: ${rodzaje.join(' lub ')}`,
      spelnione: (u) => rodzaje.includes(u.rodzaj),
    });
  }
  if (k.garaz !== undefined) {
    const g = k.garaz;
    wynik.push({
      opis: g === 'jest' ? 'z garażem' : nazwaGarazu[g],
      spelnione: (u) => (g === 'jest' ? u.garaz !== 'brak' : u.garaz === g),
    });
  }
  if (k.gabinet !== undefined) {
    const g = k.gabinet;
    wynik.push({ opis: g ? 'z gabinetem' : 'bez gabinetu', spelnione: (u) => u.gabinet === g });
  }
  if (k.powMinMm2 !== undefined) {
    const min = k.powMinMm2;
    wynik.push({
      opis: `powierzchnia co najmniej ${m2(min)} m²`,
      spelnione: (u) => u.powierzchniaMm2 >= min,
    });
  }
  if (k.powMaxMm2 !== undefined) {
    const max = k.powMaxMm2;
    wynik.push({
      opis: `powierzchnia najwyżej ${m2(max)} m²`,
      spelnione: (u) => u.powierzchniaMm2 <= max,
    });
  }
  return wynik;
}

/** Cel metrażu do rozstrzygania remisów: środek przedziału, a przy jednej granicy — ona sama. */
function celMetrazu(kryteria: readonly Kryteria[], powMaxBudzet: number | null): number | null {
  const min = Math.max(0, ...kryteria.map((k) => k.powMinMm2 ?? 0));
  const maksy = [...kryteria.flatMap((k) => (k.powMaxMm2 === undefined ? [] : [k.powMaxMm2]))];
  if (powMaxBudzet !== null) maksy.push(powMaxBudzet);
  const max = maksy.length ? Math.min(...maksy) : null;
  if (min > 0 && max !== null) return (min + max) / 2;
  if (min > 0) return min;
  return max;
}

interface Oceniony {
  opis: OpisUkladu;
  punkty: number;
  spelnia: string[];
  niespelnia: string[];
  miesciSie: boolean | null;
  odleglosc: number;
}

/**
 * Dobór do 3 układów z katalogu. Kryteria: z wybranych opcji (każde pole kryteriów osobno) i z
 * budżetu (limit powierzchni, tylko przy podanej kwocie i koszcie 1 m²). Działka (gdy jest —
 * `miesciSieGdziekolwiek` na obwiedni układu) rozstrzyga przed punktami: układ, który się nie mieści,
 * wypada za mieszczące się. Kolejność: mieści się, punkty (liczba spełnionych kryteriów) malejąco,
 * odległość metrażu od celu (środek przedziału), potem różnorodność rodzaju w remisie, potem id.
 * Gdy nic nie spełnia wszystkiego, wynik to trzy najbliższe, z listą „nie spełnia”.
 * Deterministyczne; odpowiedzi nie są nigdzie zapisywane.
 */
export function dobierzUklady(
  katalog: Pick<KatalogGotowcow, 'uklady'>,
  kreator: Kreator,
  odpowiedzi: OdpowiedziKreatora,
  projekt: Pick<Projekt, 'site'> | null,
): WynikDoboru {
  const uwagi: string[] = [];
  const wybrane: Kryteria[] = [];
  for (const p of kreator.pytania) {
    const opcjaId = wartoscRekordu(odpowiedzi.wybory, p.id);
    const opcja = opcjaId === undefined ? undefined : p.opcje?.find((o) => o.id === opcjaId);
    if (opcja) wybrane.push(opcja.kryteria);
  }
  const powMaxMm2 = powierzchniaMaksymalnaMm2(odpowiedzi.kwotaGr, odpowiedzi.stawkaGrZaM2);
  if (odpowiedzi.kwotaGr !== undefined && powMaxMm2 === null) uwagi.push(UWAGA_BEZ_STAWKI);
  if (wybrane.some((k) => k.sypialnieMin !== undefined)) uwagi.push(UWAGA_PODPOWIEDZ_SYPIALNI);

  const kryteria = wybrane.flatMap(kryteriaZ);
  if (powMaxMm2 !== null) {
    kryteria.push({
      opis: `mieści się w budżecie (powierzchnia najwyżej ${m2(powMaxMm2)} m²)`,
      spelnione: (u) => u.powierzchniaMm2 <= powMaxMm2,
    });
  }
  const cel = celMetrazu(wybrane, powMaxMm2);

  const oceniane: Oceniony[] = katalog.uklady.map((opis) => {
    const spelnia: string[] = [];
    const niespelnia: string[] = [];
    for (const k of kryteria) (k.spelnione(opis) ? spelnia : niespelnia).push(k.opis);
    const miesciSie = projekt ? miesciSieGdziekolwiek(projekt.site, opis.obwiedniaMm) : null;
    if (miesciSie === false) niespelnia.push('nie mieści się na Twojej działce');
    return {
      opis,
      punkty: spelnia.length,
      spelnia,
      niespelnia,
      miesciSie,
      odleglosc: cel === null ? 0 : Math.abs(opis.powierzchniaMm2 - cel),
    };
  });
  const porownaj = (a: Oceniony, b: Oceniony) =>
    Number(b.miesciSie !== false) - Number(a.miesciSie !== false) ||
    b.punkty - a.punkty ||
    a.odleglosc - b.odleglosc ||
    (a.opis.id < b.opis.id ? -1 : a.opis.id > b.opis.id ? 1 : 0);
  const reszta = [...oceniane].sort(porownaj);

  // Wybór zachłanny: w remisie (ten sam wskaźnik mieści się / punkty / odległość) kolejny rodzaj.
  const wybrani: Oceniony[] = [];
  const uzyteRodzaje = new Set<RodzajUkladu>();
  const remis = (a: Oceniony, b: Oceniony) =>
    (a.miesciSie !== false) === (b.miesciSie !== false) &&
    a.punkty === b.punkty &&
    a.odleglosc === b.odleglosc;
  while (wybrani.length < MAKS_PROPOZYCJI_KREATORA && reszta.length > 0) {
    const pierwszy = reszta[0] as Oceniony;
    const grupa = reszta.filter((x) => remis(x, pierwszy));
    const nowy = grupa.find((x) => !uzyteRodzaje.has(x.opis.rodzaj)) ?? pierwszy;
    uzyteRodzaje.add(nowy.opis.rodzaj);
    wybrani.push(nowy);
    reszta.splice(reszta.indexOf(nowy), 1);
  }

  const propozycje = wybrani.map((o): PropozycjaKreatora => {
    const wszystkie = kryteria.length;
    const wstep =
      wszystkie === 0
        ? 'Nie podano kryteriów — układ dobrany spośród różnych rodzajów.'
        : o.niespelnia.length === 0
          ? 'Spełnia wszystkie Twoje kryteria.'
          : `Spełnia ${o.punkty} z ${wszystkie} kryteriów.`;
    const czesci = [wstep];
    if (o.spelnia.length > 0) czesci.push(`Spełnia: ${o.spelnia.join('; ')}.`);
    if (o.niespelnia.length > 0) czesci.push(`Nie spełnia: ${o.niespelnia.join('; ')}.`);
    return {
      id: o.opis.id,
      punkty: o.punkty,
      kryteria: wszystkie,
      miesciSieNaDzialce: o.miesciSie,
      spelnia: o.spelnia,
      niespelnia: o.niespelnia,
      dlaczego: czesci.join(' '),
    };
  });
  return { propozycje, uwagi, powMaxMm2 };
}
