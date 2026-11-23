import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Budzet } from './budzet';
import { odchylenieBp } from './budzet';
import { schematZrodlaTezy } from './warianty';

/**
 * Wskaźniki kosztów zł/m² do porównania (E22-07a, ADR-051 p. 7). Wskaźnik istnieje tylko ze
 * źródłem (opis, `https`, data dostępu) i datą; dane produkcyjne są puste do decyzji o źródle
 * (E22-07b), a bez wskaźnika porównania nie ma. Wszystko na liczbach całkowitych: grosze,
 * mm², punkty bazowe (połowa w górę). Wynik jest orientacyjny.
 */

/** Wskaźnik starszy niż tyle miesięcy nie służy do porównania. */
export const MAKS_WIEK_WSKAZNIKA_MIESIECY = 24;

export const BRAK_WSKAZNIKA = 'brak wskaźnika ze źródłem';

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
const wersja = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);

export const PODSTAWY_WSKAZNIKA = ['uzytkowa', 'zabudowy'] as const;
export type PodstawaWskaznika = (typeof PODSTAWY_WSKAZNIKA)[number];

export const schematWskaznika = z.strictObject({
  id,
  stan: id,
  /** Grosze na metr kwadratowy podstawy. */
  grNaM2: z.int().min(1).max(Number.MAX_SAFE_INTEGER),
  podstawa: z.enum(PODSTAWY_WSKAZNIKA),
  region: tekst.optional(),
  data: z.iso.date(),
  zrodlo: schematZrodlaTezy,
});

export const schematWskaznikow = z.strictObject({
  wersja,
  wskazniki: z.array(schematWskaznika),
  doUzupelnienia: z.array(z.strictObject({ klucz: id, opis: tekst })),
});

export const schematStanuBudowy = z.strictObject({
  id,
  nazwa: tekst,
  etapy: z.array(id).min(1),
});

export const schematStanowBudowy = z.strictObject({
  wersja,
  status: z.literal('do-recenzji'),
  opis: tekst,
  stany: z.array(schematStanuBudowy).min(1),
});

export type Wskaznik = z.infer<typeof schematWskaznika>;
export type DaneWskaznikow = z.infer<typeof schematWskaznikow>;
export type StanBudowy = z.infer<typeof schematStanuBudowy>;
export type DaneStanowBudowy = z.infer<typeof schematStanowBudowy>;

/**
 * Spójność: unikalne id wskaźników i stanów, wskaźnik wskazuje istniejący stan, stany nie dzielą
 * etapów, a etapy istnieją w procesie (gdy podano `etapyProcesu`).
 */
export function bledyWskaznikow(
  wskazniki: DaneWskaznikow,
  stany: DaneStanowBudowy,
  etapyProcesu?: readonly string[],
): string[] {
  const bledy: string[] = [];
  const znaneStany = new Set<string>();
  const etapStanu = new Map<string, string>();
  for (const s of stany.stany) {
    if (znaneStany.has(s.id)) bledy.push(`Powtórzony stan „${s.id}”.`);
    znaneStany.add(s.id);
    for (const e of s.etapy) {
      const inny = etapStanu.get(e);
      if (inny !== undefined)
        bledy.push(`Etap „${e}” jest w stanach „${inny}” i „${s.id}” (mają być rozłączne).`);
      etapStanu.set(e, s.id);
      if (etapyProcesu && !etapyProcesu.includes(e))
        bledy.push(`Stan „${s.id}”: nieznany etap procesu „${e}”.`);
    }
  }
  const ids = new Set<string>();
  for (const w of wskazniki.wskazniki) {
    if (ids.has(w.id)) bledy.push(`Powtórzony wskaźnik „${w.id}”.`);
    ids.add(w.id);
    if (!znaneStany.has(w.stan)) bledy.push(`Wskaźnik „${w.id}”: nieznany stan „${w.stan}”.`);
  }
  return bledy;
}

function odczyt(surowe: unknown): unknown {
  return typeof surowe === 'object' && surowe !== null && 'default' in surowe
    ? (surowe as { default: unknown }).default
    : surowe;
}

async function pobierz(zrodlo: () => Promise<unknown>, nazwa: string) {
  try {
    return sukces(odczyt(await zrodlo()));
  } catch {
    return porazka([`Nie udało się wczytać: ${nazwa}.`]);
  }
}

const opisBledow = (e: z.ZodError, nazwa: string) =>
  e.issues.map((i) => `${i.path.join('.') || `(${nazwa})`}: ${i.message}`);

/**
 * Wczytanie obu plików ze wstrzykniętych źródeł (np. `() => import('@dane/ceny/wskazniki.json')`).
 * Wskaźnik bez `zrodlo.url` https i daty odrzuca schemat — cały plik jest wtedy błędny.
 */
export async function wczytajWskazniki(
  zrodloWskaznikow: () => Promise<unknown>,
  zrodloStanow: () => Promise<unknown>,
  etapyProcesu?: readonly string[],
): Promise<Wynik<{ wskazniki: DaneWskaznikow; stany: DaneStanowBudowy }, string[]>> {
  const a = await pobierz(zrodloWskaznikow, 'wskaźniki');
  if (!a.ok) return a;
  const b = await pobierz(zrodloStanow, 'stany budowy');
  if (!b.ok) return b;
  const w = schematWskaznikow.safeParse(a.wartosc);
  if (!w.success) return porazka(opisBledow(w.error, 'wskaźniki'));
  const s = schematStanowBudowy.safeParse(b.wartosc);
  if (!s.success) return porazka(opisBledow(s.error, 'stany budowy'));
  const bledy = bledyWskaznikow(w.data, s.data, etapyProcesu);
  return bledy.length > 0 ? porazka(bledy) : sukces({ wskazniki: w.data, stany: s.data });
}

/**
 * Koszt stanu: suma planów etapów stanu (`'plan'`, domyślnie) albo wydatków (`'wydatki'`).
 * `null` — nieznany stan, żaden etap stanu nie ma danych albo suma poza ±(2⁵³ − 1).
 */
export function kosztStanu(
  budzet: Pick<Budzet, 'etapy'>,
  stany: Pick<DaneStanowBudowy, 'stany'>,
  stan: string,
  podstawa: 'plan' | 'wydatki' = 'plan',
): number | null {
  const s = stany.stany.find((x) => x.id === stan);
  if (!s) return null;
  let suma = 0n;
  let jest = false;
  for (const e of budzet.etapy) {
    if (!s.etapy.includes(e.etap)) continue;
    const kwota = podstawa === 'plan' ? (e.plan?.kwotaGr ?? null) : e.wydatkiGr;
    if (kwota === null) continue;
    jest = true;
    suma += BigInt(kwota);
  }
  if (!jest || suma > BigInt(Number.MAX_SAFE_INTEGER) || suma < -BigInt(Number.MAX_SAFE_INTEGER))
    return null;
  return Number(suma);
}

export type PrzyczynaBrakuPorownania = 'brak-wskaznika' | 'brak-powierzchni' | 'wskaznik-stary';

export interface PorownanieZeWskaznikiem {
  /** Koszt − oczekiwany koszt wg wskaźnika, w punktach bazowych oczekiwanego (połowa w górę). */
  odchylenieBp: number;
  oczekiwanyGr: number;
  opis: string;
}

/** Najstarsza dopuszczalna data wskaźnika względem `dzien` (RRRR-MM-DD): `dzien` − 24 miesiące. */
function granicaWieku(dzien: string): string {
  const rok = Number(dzien.slice(0, 4)) - MAKS_WIEK_WSKAZNIKA_MIESIECY / 12;
  return `${String(rok).padStart(4, '0')}${dzien.slice(4)}`;
}

/** Oczekiwany koszt: `grNaM2 · mm² / 10⁶`, połowa w górę, na `bigint`. */
export function oczekiwanyKoszt(grNaM2: number, powierzchniaMm2: number): number | null {
  const x = (2n * BigInt(grNaM2) * BigInt(powierzchniaMm2) + 1_000_000n) / 2_000_000n;
  return x > BigInt(Number.MAX_SAFE_INTEGER) ? null : Number(x);
}

const PRZYCZYNY: Record<PrzyczynaBrakuPorownania, string> = {
  'brak-wskaznika': BRAK_WSKAZNIKA,
  'brak-powierzchni': 'brak powierzchni podstawy wskaźnika',
  'wskaznik-stary': `wskaźnik starszy niż ${MAKS_WIEK_WSKAZNIKA_MIESIECY} miesiące`,
};

/** Przyczyna braku porównania albo `null`, gdy porównanie jest możliwe. */
export function przyczynaBrakuPorownania(
  powierzchniaMm2: number | null,
  wskaznik: Wskaznik | null | undefined,
  dzien: string,
): { przyczyna: PrzyczynaBrakuPorownania; opis: string } | null {
  const brak = (przyczyna: PrzyczynaBrakuPorownania) => ({ przyczyna, opis: PRZYCZYNY[przyczyna] });
  if (!wskaznik) return brak('brak-wskaznika');
  if (powierzchniaMm2 === null || !Number.isSafeInteger(powierzchniaMm2) || powierzchniaMm2 <= 0)
    return brak('brak-powierzchni');
  if (wskaznik.data < granicaWieku(dzien)) return brak('wskaznik-stary');
  return null;
}

/**
 * Porównanie kosztu stanu ze wskaźnikiem. `null` — brak wskaźnika, brak powierzchni podstawy albo
 * wskaźnik starszy niż 24 miesiące względem `dzien` (przyczyna: `przyczynaBrakuPorownania`).
 * Wynik orientacyjny; opis zawiera źródło i datę wskaźnika.
 */
export function porownajZeWskaznikiem(
  kosztGr: number,
  powierzchniaMm2: number | null,
  wskaznik: Wskaznik | null | undefined,
  dzien: string,
): PorownanieZeWskaznikiem | null {
  if (przyczynaBrakuPorownania(powierzchniaMm2, wskaznik, dzien) !== null) return null;
  const w = wskaznik as Wskaznik;
  const oczekiwanyGr = oczekiwanyKoszt(w.grNaM2, powierzchniaMm2 as number);
  if (oczekiwanyGr === null || oczekiwanyGr <= 0) return null;
  const bp = odchylenieBp(kosztGr - oczekiwanyGr, oczekiwanyGr);
  if (bp === null) return null;
  return {
    odchylenieBp: bp,
    oczekiwanyGr,
    opis: `orientacyjnie, wg wskaźnika z ${w.data} (${w.zrodlo.opis})`,
  };
}
