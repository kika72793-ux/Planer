import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { opiszBledy, ProjektSchemat, WERSJA_SCHEMATU, type Projekt } from '@/projekt/schemat';
import type { BladMigracji, WynikMigracji } from './migracje';

/**
 * Część zapisu projektu bez migracji (E15-06): serializacja, walidacja i wczytanie tekstu. Migracje
 * (`migracje.ts`, ok. 6 kB) doczytują się dynamicznie tylko dla zapisu w starszej wersji schematu —
 * JS startowy ich nie zawiera. `plik.ts` dokłada wersję synchroniczną (`wczytajTekst`) ze statyczną migracją.
 */

export const ROZSZERZENIE = '.planer.json';

/** Większe pliki odrzucamy od razu — projekt działki ma kilkadziesiąt kB. */
export const MAKS_ROZMIAR_PLIKU = 20 * 1024 * 1024;

export interface BladWczytania {
  /**
   * `nowsza-wersja` — projekt poprawny, ale z nowszej wersji aplikacji; nie jest uszkodzony.
   * `niedostepne` — nie udało się doczytać modułu migracji (sieć, stara karta po wdrożeniu); projekt
   * może być poprawny — nie wolno go traktować jak uszkodzonego.
   */
  rodzaj: 'rozmiar' | 'json' | 'wersja' | 'nowsza-wersja' | 'niedostepne' | 'dane';
  komunikat: string;
  szczegoly: string[];
}

export interface WczytanyProjekt {
  projekt: Projekt;
  /** Wersje schematu, z których plik zmigrowano. Pusta — plik był aktualny. */
  migracje: number[];
}

/** Zapis projektu jako tekst JSON (czytelny, stabilny układ pól); `zwarty` — bez wcięć (autozapis, migawki). */
export function serializuj(projekt: Projekt, zwarty = false): string {
  return `${JSON.stringify(projekt, null, zwarty ? undefined : 2)}\n`;
}

/** Dzień w czasie lokalnym użytkownika (RRRR-MM-DD) — nie UTC: o 00:30 w Polsce data jest dzisiejsza. */
export function dzienLokalny(data: Date): string {
  // Szwedzki zapis daty to RRRR-MM-DD, liczony w strefie czasowej przeglądarki.
  return data.toLocaleDateString('sv-SE');
}

/** Nazwa pliku do pobrania, np. „dzialka-141201_1.0001.4769-2026-10-27.planer.json”. */
export function nazwaPliku(projekt: Projekt, data: Date = new Date()): string {
  const dzien = dzienLokalny(data);
  const dzialka = (projekt.site.parcelId ?? 'projekt').replace(/[^\w.-]+/g, '_');
  return `dzialka-${dzialka}-${dzien}${ROZSZERZENIE}`;
}

type Migruj = (dane: unknown) => Wynik<WynikMigracji, BladMigracji>;

function parsujTekst(tekst: string): Wynik<unknown, BladWczytania> {
  if (tekst.length > MAKS_ROZMIAR_PLIKU) {
    return porazka({
      rodzaj: 'rozmiar',
      komunikat: 'Plik jest za duży, by był projektem działki',
      szczegoly: [],
    });
  }
  try {
    return sukces(JSON.parse(tekst) as unknown);
  } catch (e) {
    return porazka({
      rodzaj: 'json',
      komunikat: 'Plik jest uszkodzony — to nie jest poprawny JSON',
      szczegoly: [e instanceof Error ? e.message : String(e)],
    });
  }
}

/** Migracja i walidacja sparsowanych danych. */
function przetworz(dane: unknown, migruj: Migruj): Wynik<WczytanyProjekt, BladWczytania> {
  const migracja = migruj(dane);
  if (!migracja.ok) {
    return porazka({
      rodzaj: migracja.blad.kod === 'nowsza-wersja' ? 'nowsza-wersja' : 'wersja',
      komunikat: migracja.blad.komunikat,
      szczegoly: [],
    });
  }
  const walidacja = ProjektSchemat.safeParse(migracja.wartosc.dane);
  if (!walidacja.success) {
    return porazka({
      rodzaj: 'dane',
      komunikat: 'Plik zawiera błędne dane projektu',
      szczegoly: opiszBledy(walidacja.error),
    });
  }
  return sukces({ projekt: walidacja.data, migracje: migracja.wartosc.zastosowane });
}

/**
 * Wczytuje projekt z tekstu: parsuje JSON, migruje do aktualnej wersji i waliduje (`migruj` podaje
 * wywołujący). Nigdy nie rzuca wyjątku — uszkodzony plik daje czytelny komunikat.
 */
export function wczytajTekstZ(
  tekst: string,
  migruj: Migruj,
): Wynik<WczytanyProjekt, BladWczytania> {
  const dane = parsujTekst(tekst);
  return dane.ok ? przetworz(dane.wartosc, migruj) : dane;
}

/** Źródło modułu migracji — warstwa czysta nie importuje dynamicznie, więc podaje je aplikacja. */
let zrodloMigracji: (() => Promise<{ migruj: Migruj }>) | null = null;

/** Ustawia sposób doczytania migracji, np. `() => import('@/zapis/migracje')` (start aplikacji, setup testów). */
export function ustawZrodloMigracji(zrodlo: (() => Promise<{ migruj: Migruj }>) | null): void {
  zrodloMigracji = zrodlo;
}

/**
 * Jak `wczytajTekst`, ale moduł migracji doczytuje się dopiero dla danych w innej wersji schematu niż
 * bieżąca — zapis aktualny (autozapis) wczytuje się bez niego. Wynik identyczny jak `wczytajTekst`.
 */
export async function wczytajTekstLeniwie(
  tekst: string,
): Promise<Wynik<WczytanyProjekt, BladWczytania>> {
  const dane = parsujTekst(tekst);
  if (!dane.ok) return dane;
  const aktualne =
    typeof dane.wartosc === 'object' &&
    dane.wartosc !== null &&
    !Array.isArray(dane.wartosc) &&
    (dane.wartosc as { schemaVersion?: unknown }).schemaVersion === WERSJA_SCHEMATU;
  if (aktualne)
    return przetworz(dane.wartosc, (d) =>
      sukces({ dane: d as WynikMigracji['dane'], zastosowane: [] }),
    );
  if (!zrodloMigracji) {
    throw new Error(
      'Źródło migracji nie jest ustawione (ustawZrodloMigracji w starcie aplikacji).',
    );
  }
  let migruj: Migruj;
  try {
    ({ migruj } = await zrodloMigracji());
  } catch {
    return porazka({
      rodzaj: 'niedostepne',
      komunikat:
        'Nie udało się wczytać modułu aktualizacji projektu (brak sieci albo nowa wersja aplikacji)',
      szczegoly: [],
    });
  }
  return przetworz(dane.wartosc, migruj);
}
