import { promisifyRequest, type UseStore } from 'idb-keyval';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Projekt } from '@/projekt/schemat';
import { magazynAutozapisu } from './autozapis';
import { bezHistorii } from './bezHistorii';
import { serializuj, wczytajTekstLeniwie, type WczytanyProjekt } from './plikLekki';

/**
 * Magazyn wariantów projektu (E22-11a, ADR-051 p. 5). Warianty żyją w przeglądarce, nie w pliku
 * projektu: ≤ LIMIT_WARIANTOW kopii **bez historii**, w tej samej bazie IndexedDB co migawki
 * (więc „Usuń wszystkie dane” je obejmuje). Każdy pod kluczem `wariant:<id>` + indeks
 * `warianty:indeks`; zapis, zmiana opisu i usunięcie to jedna transakcja (wszystko albo nic).
 * Wariant to tekst pliku `.planer.json`, więc przy odczycie przechodzi migrację i walidację jak plik.
 *
 * Moduł leniwy — nie wchodzi do startu. Przywrócenie wariantu (podmiana projektu) robi wywołujący
 * po `utworzMigawke(…, 'przed-przywroceniem-wariantu')`.
 */

export const LIMIT_WARIANTOW = 10;
export const MAKS_NAZWA_WARIANTU = 80;
export const MAKS_NOTATKA_WARIANTU = 500;

const KLUCZ_INDEKSU = 'warianty:indeks';
const kluczWariantu = (id: string) => `wariant:${id}`;

export type IdWariantu = string;

export interface OpisWariantuWejscie {
  name: string;
  note: string;
}

export interface OpisWariantu extends OpisWariantuWejscie {
  id: IdWariantu;
  zapisano: string;
}

interface WpisIndeksu extends OpisWariantu {
  /** Długość tekstu wariantu (znaki). */
  rozmiar: number;
}

interface ZapisWariantu extends OpisWariantu {
  tekst: string;
}

const opisBledu = (e: unknown) =>
  e instanceof Error || e instanceof DOMException ? e.message : String(e);

const niedostepna = (e: unknown) =>
  porazka(`Pamięć przeglądarki jest niedostępna: ${opisBledu(e)}`);

function sprawdzOpis(opis: OpisWariantuWejscie): string | null {
  const nazwa = opis.name.trim();
  if (nazwa.length < 1) return 'Podaj nazwę wariantu';
  if (nazwa.length > MAKS_NAZWA_WARIANTU)
    return `Nazwa wariantu może mieć najwyżej ${MAKS_NAZWA_WARIANTU} znaków`;
  if (opis.note.length > MAKS_NOTATKA_WARIANTU)
    return `Notatka może mieć najwyżej ${MAKS_NOTATKA_WARIANTU} znaków`;
  return null;
}

const oczyszczony = (opis: OpisWariantuWejscie): OpisWariantuWejscie => ({
  name: opis.name.trim(),
  note: opis.note,
});

const odczytajIndeks = async (sklep: IDBObjectStore): Promise<WpisIndeksu[]> =>
  (await promisifyRequest<WpisIndeksu[] | undefined>(sklep.get(KLUCZ_INDEKSU))) ?? [];

const bezRozmiaru = ({ rozmiar: _, ...opis }: WpisIndeksu): OpisWariantu => opis;

/** Transakcja readwrite; wyjątek w trakcie przerywa ją, więc nic nie zostaje zapisane częściowo. */
async function wTransakcji<T>(
  magazyn: UseStore,
  dzialanie: (sklep: IDBObjectStore) => Promise<T>,
): Promise<T> {
  return magazyn('readwrite', async (sklep) => {
    try {
      const wynik = await dzialanie(sklep);
      await promisifyRequest(sklep.transaction);
      return wynik;
    } catch (e) {
      try {
        sklep.transaction.abort();
      } catch {
        // Transakcja już zakończona.
      }
      throw e;
    }
  });
}

function nowyId(czas: Date): IdWariantu {
  return `${czas.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Zapisuje wariant (projekt bez historii). Jedenasty jest odrzucany — nic nie jest usuwane po cichu. */
export async function zapiszWariant(
  projekt: Projekt,
  opis: OpisWariantuWejscie,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<IdWariantu>> {
  const blad = sprawdzOpis(opis);
  if (blad) return porazka(blad);
  const tekst = serializuj(bezHistorii(projekt), true);
  const zapis: ZapisWariantu = {
    id: nowyId(czas),
    zapisano: czas.toISOString(),
    ...oczyszczony(opis),
    tekst,
  };
  try {
    return await wTransakcji(magazyn, async (sklep) => {
      const indeks = await odczytajIndeks(sklep);
      if (indeks.length >= LIMIT_WARIANTOW) {
        return porazka(
          `Można mieć najwyżej ${LIMIT_WARIANTOW} wariantów — usuń jeden, aby zapisać nowy`,
        );
      }
      const { tekst: _, ...opisZapisu } = zapis;
      sklep.put(zapis, kluczWariantu(zapis.id));
      sklep.put([...indeks, { ...opisZapisu, rozmiar: tekst.length }], KLUCZ_INDEKSU);
      return sukces(zapis.id);
    });
  } catch (e) {
    return niedostepna(e);
  }
}

/** Warianty od najnowszego. */
export async function listaWariantow(
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisWariantu[]>> {
  try {
    const indeks = await magazyn('readonly', odczytajIndeks);
    return sukces(indeks.map(bezRozmiaru).reverse());
  } catch (e) {
    return niedostepna(e);
  }
}

/** Odczytuje wariant (migracja i walidacja jak plik). Nie zmienia bieżącego projektu. */
export async function wczytajWariant(
  id: IdWariantu,
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<WczytanyProjekt>> {
  let zapis: ZapisWariantu | undefined;
  try {
    zapis = await magazyn('readonly', async (sklep) =>
      (await odczytajIndeks(sklep)).some((w) => w.id === id)
        ? promisifyRequest<ZapisWariantu | undefined>(sklep.get(kluczWariantu(id)))
        : undefined,
    );
  } catch (e) {
    return niedostepna(e);
  }
  if (!zapis) return porazka(`Nie ma wariantu „${id}”`);
  const wynik = await wczytajTekstLeniwie(zapis.tekst);
  return wynik.ok ? wynik : porazka(`Wariant jest uszkodzony: ${wynik.blad.komunikat}`);
}

/** Usuwa wariant (klucz i wpis indeksu w jednej transakcji). */
export async function usunWariant(
  id: IdWariantu,
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<void>> {
  try {
    return await wTransakcji(magazyn, async (sklep) => {
      const indeks = await odczytajIndeks(sklep);
      if (!indeks.some((w) => w.id === id)) return porazka(`Nie ma wariantu „${id}”`);
      sklep.delete(kluczWariantu(id));
      sklep.put(
        indeks.filter((w) => w.id !== id),
        KLUCZ_INDEKSU,
      );
      return sukces(undefined);
    });
  } catch (e) {
    return niedostepna(e);
  }
}

/** Zmienia nazwę i notatkę wariantu; projekt w wariancie zostaje bez zmian. */
export async function zmienOpisWariantu(
  id: IdWariantu,
  opis: OpisWariantuWejscie,
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<void>> {
  const blad = sprawdzOpis(opis);
  if (blad) return porazka(blad);
  const nowy = oczyszczony(opis);
  try {
    return await wTransakcji(magazyn, async (sklep) => {
      const indeks = await odczytajIndeks(sklep);
      const zapis = indeks.some((w) => w.id === id)
        ? await promisifyRequest<ZapisWariantu | undefined>(sklep.get(kluczWariantu(id)))
        : undefined;
      if (!zapis) return porazka(`Nie ma wariantu „${id}”`);
      sklep.put({ ...zapis, ...nowy }, kluczWariantu(id));
      sklep.put(
        indeks.map((w) => (w.id === id ? { ...w, ...nowy } : w)),
        KLUCZ_INDEKSU,
      );
      return sukces(undefined);
    });
  } catch (e) {
    return niedostepna(e);
  }
}
