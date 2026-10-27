import { createStore, get, set, update, type UseStore } from 'idb-keyval';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Projekt } from '@/projekt/schemat';
import { serializuj, wczytajTekst, type WczytanyProjekt } from './plik';

/**
 * Autozapis i migawki w IndexedDB przeglądarki (ADR-006).
 *
 * - „bieżący” — ostatni stan projektu, nadpisywany przy każdej zmianie;
 * - migawki — kopie do przywrócenia (pierścień LIMIT_MIGAWEK), tworzone przed ryzykownymi
 *   akcjami (wczytanie pliku, migracja, import ULDK) i okresowo.
 *
 * Projekty trzymamy jako tekst pliku `.planer.json`, więc przy odczycie przechodzą tę samą
 * migrację i walidację co plik — po aktualizacji aplikacji stary autozapis nadal się wczyta.
 * IndexedDB bywa niedostępne (tryb prywatny) — wtedy funkcje zwracają błąd, nie rzucają.
 */

export const LIMIT_MIGAWEK = 20;

const KLUCZ_BIEZACY = 'biezacy';
const KLUCZ_MIGAWKI = 'migawki';

export type PowodMigawki =
  | 'reczna'
  | 'okresowa'
  | 'przed-wczytaniem'
  | 'przed-przywroceniem'
  | 'przed-migracja'
  | 'przed-importem'
  | 'uszkodzony-autozapis';

export interface Migawka {
  id: string;
  zapisano: string;
  powod: PowodMigawki;
  tekst: string;
}

export type OpisMigawki = Omit<Migawka, 'tekst'>;

interface ZapisBiezacy {
  zapisano: string;
  tekst: string;
}

let domyslnyMagazyn: UseStore | undefined;

/** Magazyn IndexedDB; w testach można podać własny. */
export function magazynAutozapisu(): UseStore {
  domyslnyMagazyn ??= createStore('planer-dzialki', 'autozapis');
  return domyslnyMagazyn;
}

async function bezpiecznie<T>(akcja: () => Promise<T>): Promise<Wynik<T>> {
  try {
    return sukces(await akcja());
  } catch (e) {
    return porazka(
      `Pamięć przeglądarki jest niedostępna: ${e instanceof Error ? e.message : String(e)}`,
    );
  }
}

export function zapiszBiezacy(
  projekt: Projekt,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<void>> {
  const zapis: ZapisBiezacy = { zapisano: czas.toISOString(), tekst: serializuj(projekt) };
  return bezpiecznie(() => set(KLUCZ_BIEZACY, zapis, magazyn));
}

/**
 * Ostatni autozapis albo `null`, gdy go nie ma. Zanim następny autozapis nadpisze tekst,
 * który wymagał migracji albo jest uszkodzony, jego kopia trafia do migawek — nic nie ginie.
 */
export async function wczytajBiezacy(
  magazyn: UseStore = magazynAutozapisu(),
  czas: Date = new Date(),
): Promise<Wynik<WczytanyProjekt | null>> {
  const odczyt = await bezpiecznie(() => get<ZapisBiezacy>(KLUCZ_BIEZACY, magazyn));
  if (!odczyt.ok) return odczyt;
  if (!odczyt.wartosc) return sukces(null);
  const { tekst } = odczyt.wartosc;
  const wynik = wczytajTekst(tekst);
  if (!wynik.ok) {
    await utworzMigawke(tekst, 'uszkodzony-autozapis', czas, magazyn);
    return porazka(`Autozapis jest uszkodzony: ${wynik.blad.komunikat}`);
  }
  if (wynik.wartosc.migracje.length > 0) {
    await utworzMigawke(tekst, 'przed-migracja', czas, magazyn);
  }
  return wynik;
}

/** Tworzy migawkę; najstarsze ponad LIMIT_MIGAWEK są usuwane. */
export function utworzMigawke(
  projekt: Projekt | string,
  powod: PowodMigawki,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisMigawki>> {
  const migawka: Migawka = {
    id: `${czas.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    zapisano: czas.toISOString(),
    powod,
    tekst: typeof projekt === 'string' ? projekt : serializuj(projekt),
  };
  return bezpiecznie(async () => {
    await update<Migawka[]>(
      KLUCZ_MIGAWKI,
      (stare = []) => [...stare, migawka].slice(-LIMIT_MIGAWEK),
      magazyn,
    );
    const { tekst: _, ...opis } = migawka;
    return opis;
  });
}

/** Migawki od najnowszej. */
export async function listaMigawek(
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisMigawki[]>> {
  return bezpiecznie(async () => {
    const migawki = (await get<Migawka[]>(KLUCZ_MIGAWKI, magazyn)) ?? [];
    return migawki.map(({ tekst: _, ...opis }) => opis).reverse();
  });
}

/** Odczytuje projekt z migawki (z migracją i walidacją). Nie zmienia bieżącego projektu. */
export async function wczytajMigawke(
  id: string,
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<WczytanyProjekt>> {
  const odczyt = await bezpiecznie(() => get<Migawka[]>(KLUCZ_MIGAWKI, magazyn));
  if (!odczyt.ok) return odczyt;
  const migawka = (odczyt.wartosc ?? []).find((m) => m.id === id);
  if (!migawka) return porazka(`Nie ma migawki „${id}”`);
  const wynik = wczytajTekst(migawka.tekst);
  return wynik.ok ? wynik : porazka(`Migawka jest uszkodzona: ${wynik.blad.komunikat}`);
}
