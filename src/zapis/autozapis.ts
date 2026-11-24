import { get, promisifyRequest, type UseStore } from 'idb-keyval';
import { utworzMagazynZamykany } from './magazynIdb';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Projekt } from '@/projekt/schemat';
import { serializuj, wczytajTekstLeniwie, type WczytanyProjekt } from './plikLekki';

/**
 * Autozapis i migawki w IndexedDB przeglądarki (ADR-006).
 *
 * - „bieżący” — ostatni stan projektu, nadpisywany przy każdej zmianie;
 * - migawki — kopie do przywrócenia (pierścień LIMIT_MIGAWEK), tworzone przed ryzykownymi
 *   akcjami (wczytanie pliku, migracja, import ULDK) i okresowo. Każda pod własnym kluczem
 *   `migawka:<id>` + indeks `migawki:indeks` (ADR-050 p. 5); dopisanie zapisuje jedną kopię,
 *   nie cały pierścień. Stary klucz `migawki` (tablica) scala i usuwa `scalStareMigawki` (E23-18).
 *
 * Projekty trzymamy jako tekst pliku `.planer.json`, więc przy odczycie przechodzą tę samą
 * migrację i walidację co plik — po aktualizacji aplikacji stary autozapis nadal się wczyta.
 * IndexedDB bywa niedostępne (tryb prywatny) — wtedy funkcje zwracają błąd, nie rzucają.
 */

export const LIMIT_MIGAWEK = 20;

export const KLUCZ_BIEZACY = 'biezacy';
/** Stary format (tablica wszystkich migawek) — przy starcie scalany do nowego i usuwany (E23-18). */
const KLUCZ_STARY = 'migawki';
const KLUCZ_INDEKSU = 'migawki:indeks';
const kluczMigawki = (id: string) => `migawka:${id}`;

interface WpisIndeksu extends OpisMigawki {
  /** Długość tekstu migawki (znaki) — informacja o rozmiarze (ADR-050). */
  rozmiar: number;
}

export type PowodMigawki =
  | 'reczna'
  | 'okresowa'
  | 'przed-wczytaniem'
  | 'przed-przywroceniem'
  | 'przed-migracja'
  | 'przed-importem'
  | 'przed-gotowcem'
  | 'przed-rysowaniem-granicy'
  | 'przed-planem-z-mapy'
  | 'przed-asystentem'
  | 'przed-importem-cen'
  | 'przed-wyczyszczeniem-historii'
  | 'przed-wyczyszczeniem-list'
  | 'przed-przywroceniem-wariantu'
  | 'uszkodzony-autozapis'
  | 'konflikt-kart';

export interface Migawka {
  id: string;
  zapisano: string;
  powod: PowodMigawki;
  tekst: string;
}

export type OpisMigawki = Omit<Migawka, 'tekst'>;

interface ZapisBiezacy {
  zapisano: string;
  /** Unikalny identyfikator zapisu — pozwala wykryć, że w międzyczasie pisała inna karta. */
  znacznik?: string;
  tekst: string;
}

let domyslnyMagazyn: UseStore | undefined;

/** Magazyn IndexedDB; w testach można podać własny. */
export function magazynAutozapisu(): UseStore {
  domyslnyMagazyn ??= utworzMagazynZamykany('planer-dzialki', 'autozapis');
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

const znacznikZapisu = (z: ZapisBiezacy | undefined) => (z ? (z.znacznik ?? z.zapisano) : null);

/** Nowy, unikalny znacznik zapisu. */
export function utworzZnacznik(czas: Date = new Date()): string {
  return `${czas.toISOString()}#${Math.random().toString(36).slice(2, 10)}`;
}

function nowyZapis(
  tekst: string,
  czas: Date,
  znacznik = utworzZnacznik(czas),
): ZapisBiezacy & { znacznik: string } {
  return { zapisano: czas.toISOString(), znacznik, tekst };
}

function nowaMigawka(tekst: string, powod: PowodMigawki, czas: Date): Migawka {
  return {
    id: `${czas.getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    zapisano: czas.toISOString(),
    powod,
    tekst,
  };
}

/** Najwięcej migawek „z innej karty” — naprzemienna praca w dwóch kartach nie wypiera innych kopii. */
export const LIMIT_MIGAWEK_KONFLIKTU = 5;

/**
 * Indeks po dopisaniu `nowy` (od najstarszego). Nadmiarowe migawki „konflikt-kart” wypierają
 * najstarszą migawkę tego samego rodzaju.
 */
function dopiszDoIndeksu(indeks: WpisIndeksu[], nowy: WpisIndeksu): WpisIndeksu[] {
  let wynik = [...indeks, nowy];
  if (nowy.powod === 'konflikt-kart') {
    // Zostawiamy LIMIT_MIGAWEK_KONFLIKTU najnowszych — także gdy w pamięci było ich więcej
    // (dane sprzed wprowadzenia limitu).
    const nadmiar = new Set(
      wynik.filter((m) => m.powod === 'konflikt-kart').slice(0, -LIMIT_MIGAWEK_KONFLIKTU),
    );
    wynik = wynik.filter((m) => !nadmiar.has(m));
  }
  return wynik.slice(-LIMIT_MIGAWEK);
}

const wpisIndeksu = ({ tekst, ...opis }: Migawka): WpisIndeksu => ({
  ...opis,
  rozmiar: tekst.length,
});

const bezRozmiaru = ({ rozmiar: _, ...opis }: WpisIndeksu): OpisMigawki => opis;

/** Indeks migawek (nowy format); brak klucza — pusty. */
async function wczytajIndeks(sklep: Sklep): Promise<{ indeks: WpisIndeksu[] }> {
  const indeks = await promisifyRequest<WpisIndeksu[] | undefined>(sklep.get(KLUCZ_INDEKSU));
  return { indeks: indeks ?? [] };
}

const opisBledu = (e: unknown) =>
  e instanceof Error || e instanceof DOMException ? e.message : String(e);

type Sklep = IDBObjectStore;

/** Transakcja readwrite z odczytem bieżącego zapisu; wszystko albo nic. */
async function wTransakcji<T>(
  magazyn: UseStore,
  dzialanie: (sklep: Sklep, obecny: ZapisBiezacy | undefined) => Promise<T> | T,
): Promise<T> {
  return magazyn('readwrite', async (sklep) => {
    const obecny = await promisifyRequest<ZapisBiezacy | undefined>(sklep.get(KLUCZ_BIEZACY));
    try {
      const wynik = await dzialanie(sklep, obecny);
      await promisifyRequest(sklep.transaction);
      return wynik;
    } catch (e) {
      // Wyjątek w trakcie — nie zatwierdzamy częściowych zapisów (wszystko albo nic).
      try {
        sklep.transaction.abort();
      } catch {
        // Transakcja już zakończona.
      }
      throw e;
    }
  });
}

/** Dopisuje migawkę: nowy klucz + indeks, usuwa najstarsze ponad limit. Duplikat ostatniej — bez zapisu. */
async function dodajMigawkeWTransakcji(sklep: Sklep, migawka: Migawka): Promise<void> {
  const { indeks } = await wczytajIndeks(sklep);
  const ostatni = indeks.at(-1);
  if (ostatni) {
    const kopia = await promisifyRequest<Migawka | undefined>(sklep.get(kluczMigawki(ostatni.id)));
    if (kopia?.tekst === migawka.tekst) return;
  }
  const nowy = dopiszDoIndeksu(indeks, wpisIndeksu(migawka));
  const zostaja = new Set(nowy.map((w) => w.id));
  sklep.put(migawka, kluczMigawki(migawka.id));
  sklep.put(nowy, KLUCZ_INDEKSU);
  for (const w of indeks) if (!zostaja.has(w.id)) sklep.delete(kluczMigawki(w.id));
}

/**
 * Scala migawki ze starego klucza `migawki` (tablica; także dopisane przez stary kod po wycofaniu
 * wdrożenia) z indeksem nowego formatu i dopiero w tej samej transakcji usuwa stary klucz (E23-18).
 * Migawki o znanym `id` są pomijane (już przepisane); całość układa się po czasie i podlega tym samym
 * limitom pierścienia co zwykłe dopisywanie. Błąd transakcji — stary klucz zostaje (próba przy
 * następnym starcie). Zwraca liczbę dołączonych migawek (0 — nic do zrobienia).
 */
export async function scalStareMigawki(
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<number>> {
  return bezpiecznie(async () => {
    // Zwykły start: stary klucz nie istnieje — tylko odczyt, bez transakcji zapisu.
    const jest = await magazyn('readonly', (sklep) =>
      promisifyRequest<number>(sklep.count(KLUCZ_STARY)),
    );
    if (jest === 0) return 0;
    return scalWTransakcji(magazyn);
  });
}

function scalWTransakcji(magazyn: UseStore): Promise<number> {
  return magazyn('readwrite', async (sklep) => {
    const stare = await promisifyRequest<Migawka[] | undefined>(sklep.get(KLUCZ_STARY));
    if (stare === undefined) return 0;
    try {
      const { indeks } = await wczytajIndeks(sklep);
      const znane = new Set(indeks.map((w) => w.id));
      const nowe = (Array.isArray(stare) ? stare : []).filter(
        (m) => typeof m?.id === 'string' && typeof m.tekst === 'string' && !znane.has(m.id),
      );
      let wynik: WpisIndeksu[] = [];
      const poCzasie = [...indeks, ...nowe.map(wpisIndeksu)].sort((a, b) =>
        a.zapisano.localeCompare(b.zapisano),
      );
      for (const w of poCzasie) wynik = dopiszDoIndeksu(wynik, w);
      const zostaja = new Set(wynik.map((w) => w.id));
      for (const m of nowe) if (zostaja.has(m.id)) sklep.put(m, kluczMigawki(m.id));
      for (const w of indeks) if (!zostaja.has(w.id)) sklep.delete(kluczMigawki(w.id));
      sklep.put(wynik, KLUCZ_INDEKSU);
      sklep.delete(KLUCZ_STARY);
      await promisifyRequest(sklep.transaction);
      return nowe.length;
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

/**
 * Zmienia bieżący zapis (`nowy`; `null` — usuwa), **tylko jeśli** w pamięci nadal jest zapis
 * o znaczniku `oczekiwany` — inaczej nic nie zmienia i zwraca 'zmieniony' (pisała inna karta).
 * Opcjonalne migawki są dopisywane w tej samej transakcji.
 */
async function zmienJesliBezZmian(
  magazyn: UseStore,
  oczekiwany: string | null,
  nowy: ZapisBiezacy | null,
  migawki: Migawka[] = [],
): Promise<Wynik<'zapisano' | 'zmieniony'>> {
  try {
    return sukces(
      await wTransakcji(magazyn, async (sklep, obecny) => {
        if (znacznikZapisu(obecny) !== oczekiwany) return 'zmieniony' as const;
        for (const m of migawki) await dodajMigawkeWTransakcji(sklep, m);
        if (nowy) sklep.put(nowy, KLUCZ_BIEZACY);
        else sklep.delete(KLUCZ_BIEZACY);
        return 'zapisano' as const;
      }),
    );
  } catch (e) {
    return porazka(`Pamięć przeglądarki jest niedostępna: ${opisBledu(e)}`);
  }
}

export interface WynikZapisu {
  znacznik: string;
  /** W pamięci był zapis innej karty — jego kopia trafiła do migawek. */
  konflikt: boolean;
}

/**
 * Zapisuje bieżący projekt.
 *
 * `znane` to znaczniki zapisów, które mogą być w pamięci, jeśli nikt inny nie pisał: ostatnio
 * wysłany, ostatnio potwierdzony i wysłane w toku (poprzedni zapis tej karty mógł się nie
 * udać); `null` — w pamięci nic nie było. Jeśli w pamięci jest inny zapis — np. z drugiej
 * karty — jego kopia trafia do migawek.
 *
 * Odczyt, kopia i zapis to **jedna transakcja**: albo wszystko, albo nic (np. przy braku
 * miejsca na kopię nic nie zostaje nadpisane). Kolejne wywołania wykonują się w kolejności
 * (IndexedDB szereguje transakcje), dlatego wywołujący może od razu uznać `nowyZnacznik`
 * za znany.
 */
export async function zapiszBiezacy(
  projekt: Projekt,
  znane: string | null | readonly (string | null)[],
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
  nowyZnacznik: string = utworzZnacznik(czas),
): Promise<Wynik<WynikZapisu>> {
  const zapis = nowyZapis(serializuj(projekt, true), czas, nowyZnacznik);
  const lista: readonly (string | null)[] = Array.isArray(znane) ? znane : [znane];
  let konflikt = false;
  try {
    await wTransakcji(magazyn, async (sklep, obecny) => {
      if (obecny && !lista.includes(znacznikZapisu(obecny)) && obecny.tekst !== zapis.tekst) {
        konflikt = true;
        await dodajMigawkeWTransakcji(sklep, nowaMigawka(obecny.tekst, 'konflikt-kart', czas));
      }
      sklep.put(zapis, KLUCZ_BIEZACY);
    });
    return sukces({ znacznik: zapis.znacznik, konflikt });
  } catch (e) {
    return porazka(
      konflikt
        ? `Nie zapisano, by nie nadpisać zmian z innej karty: ${opisBledu(e)}`
        : `Pamięć przeglądarki jest niedostępna: ${opisBledu(e)}`,
    );
  }
}

/**
 * Zapis awaryjny przy zamykaniu strony. Przeglądarki przerywają niezatwierdzone transakcje
 * IndexedDB przy przeładowaniu lub zamknięciu karty, a `localStorage` zapisuje synchronicznie —
 * dlatego ostatni stan trafia tam, a przy następnym starcie jest uzgadniany z IndexedDB.
 * Każda karta ma własny klucz, żeby karty nie kasowały sobie nawzajem wpisów.
 */
export type PamiecAwaryjna = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

const PREFIKS_AWARYJNY = 'planer-dzialki:awaryjny:';

interface WpisAwaryjny {
  /**
   * Znaczniki, które mogą być w IndexedDB, jeśli wpis jest najnowszym stanem tej karty:
   * ostatni potwierdzony zapis i zapisy wysłane, ale niepotwierdzone (mogły zostać przerwane).
   */
  znane: (string | null)[];
  zapis: ZapisBiezacy & { znacznik: string };
}

export function pamiecAwaryjna(): PamiecAwaryjna | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Zapisuje stan synchronicznie; zwraca false, gdy pamięć jest niedostępna lub pełna. */
export function zapiszAwaryjnie(
  projekt: Projekt,
  znane: (string | null)[],
  idKarty: string,
  czas: Date,
  nowyZnacznik: string,
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
): boolean {
  if (!pamiec) return false;
  const wpis: WpisAwaryjny = {
    znane,
    zapis: nowyZapis(serializuj(projekt, true), czas, nowyZnacznik),
  };
  try {
    pamiec.setItem(PREFIKS_AWARYJNY + idKarty, JSON.stringify(wpis));
    return true;
  } catch {
    return false;
  }
}

function czyWpisAwaryjny(x: unknown): x is WpisAwaryjny {
  if (typeof x !== 'object' || x === null) return false;
  const w = x as Partial<WpisAwaryjny>;
  return (
    Array.isArray(w.znane) &&
    w.znane.every((z) => z === null || typeof z === 'string') &&
    typeof w.zapis?.znacznik === 'string' &&
    typeof w.zapis.tekst === 'string' &&
    typeof w.zapis.zapisano === 'string'
  );
}

/** Usuwa wpis awaryjny karty — gdy jego stan jest już bezpiecznie w IndexedDB. */
export function usunAwaryjny(
  idKarty: string,
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
): void {
  try {
    pamiec?.removeItem(PREFIKS_AWARYJNY + idKarty);
  } catch {
    // Pamięć niedostępna — wpis zostaje do uzgodnienia przy starcie.
  }
}

const KOMUNIKAT_INNA_KARTA =
  'Projekt jest właśnie zapisywany w innej karcie przeglądarki — odśwież stronę';

/**
 * Uzgadnia wpisy awaryjne z zapisem w IndexedDB (od najstarszego):
 * - wpis już zapisany w IndexedDB → usuwamy;
 * - w IndexedDB jest jeden z jego poprzedników → wgrywamy wpis;
 * - w międzyczasie pisała inna karta → kopia wpisu do migawek;
 * - wpis z nowszej wersji aplikacji → przerywamy, niczego nie zmieniając;
 * - wpis uszkodzony → kopia do migawek.
 * Każda zmiana IndexedDB jest warunkowa (zapis w pamięci się nie zmienił), a wpis usuwamy
 * dopiero, gdy jego treść jest bezpieczna w IndexedDB.
 */
async function uzgodnijAwaryjne(
  obecny: ZapisBiezacy | undefined,
  magazyn: UseStore,
  czas: Date,
  pamiec: PamiecAwaryjna | undefined,
): Promise<Wynik<ZapisBiezacy | undefined>> {
  if (!pamiec) return sukces(obecny);
  const wpisy: { klucz: string; wpis: WpisAwaryjny }[] = [];
  const odrzucone: string[] = [];
  try {
    for (let i = 0; i < pamiec.length; i++) {
      const klucz = pamiec.key(i);
      if (!klucz?.startsWith(PREFIKS_AWARYJNY)) continue;
      let dane: unknown;
      try {
        dane = JSON.parse(pamiec.getItem(klucz) ?? '');
      } catch {
        dane = null;
      }
      if (czyWpisAwaryjny(dane)) wpisy.push({ klucz, wpis: dane });
      else odrzucone.push(klucz);
    }
    // Śmieci pod naszym prefiksem (np. ucięty zapis) — usuwamy, bez wpływu na projekt.
    for (const klucz of odrzucone) pamiec.removeItem(klucz);
  } catch {
    return sukces(obecny);
  }
  wpisy.sort((a, b) => a.wpis.zapis.zapisano.localeCompare(b.wpis.zapis.zapisano));

  let biezacy = obecny;
  for (const { klucz, wpis } of wpisy) {
    const znacznik = znacznikZapisu(biezacy);
    if (znacznik !== wpis.zapis.znacznik) {
      const wczytanie = await wczytajTekstLeniwie(wpis.zapis.tekst);
      if (
        !wczytanie.ok &&
        (wczytanie.blad.rodzaj === 'nowsza-wersja' || wczytanie.blad.rodzaj === 'niedostepne')
      ) {
        return porazka(wczytanie.blad.komunikat);
      }
      const nastepca = wczytanie.ok && wpis.znane.includes(znacznik);
      const migawka = nastepca
        ? []
        : [
            nowaMigawka(
              wpis.zapis.tekst,
              wczytanie.ok ? 'konflikt-kart' : 'uszkodzony-autozapis',
              czas,
            ),
          ];
      const zmiana = await zmienJesliBezZmian(
        magazyn,
        znacznik,
        nastepca ? wpis.zapis : (biezacy ?? null),
        migawka,
      );
      if (!zmiana.ok) return zmiana;
      if (zmiana.wartosc === 'zmieniony') return porazka(KOMUNIKAT_INNA_KARTA);
      if (nastepca) biezacy = wpis.zapis;
    }
    usunAwaryjny(klucz.slice(PREFIKS_AWARYJNY.length), pamiec);
  }
  return sukces(biezacy);
}

export interface StanAutozapisu {
  /** Projekt z autozapisu albo null, gdy go nie było (lub był uszkodzony). */
  wczytany: WczytanyProjekt | null;
  /** Znacznik zapisu w pamięci po wczytaniu — do przekazania w zapiszBiezacy. */
  znacznik: string | null;
  /** Komunikat dla użytkownika (np. o migracji lub uszkodzeniu) albo null. */
  komunikat: string | null;
}

export interface BladAutozapisu {
  komunikat: string;
}

/**
 * Wczytuje autozapis na starcie. Tekst, który wymagał migracji albo jest uszkodzony, najpierw
 * trafia do migawek, a potem jest porządkowany (zmigrowany zapisany w nowym formacie,
 * uszkodzony usunięty) — kolejne starty nie mnożą migawek.
 *
 * Błąd oznacza, że **nie wolno nadpisywać** autozapisu (odczyt albo kopia się nie udały,
 * projekt jest z nowszej wersji aplikacji, inna karta właśnie zapisuje) — aplikacja nie
 * powinna wtedy uruchamiać autozapisu.
 */
export async function wczytajBiezacy(
  magazyn: UseStore = magazynAutozapisu(),
  czas: Date = new Date(),
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
): Promise<Wynik<StanAutozapisu, BladAutozapisu>> {
  // Stary klucz `migawki` → nowy format, zanim cokolwiek się zapisze (E23-18); błąd nie blokuje startu.
  await scalStareMigawki(magazyn);
  const odczyt = await bezpiecznie(() => get<ZapisBiezacy>(KLUCZ_BIEZACY, magazyn));
  if (!odczyt.ok) return porazka({ komunikat: odczyt.blad });
  const uzgodniony = await uzgodnijAwaryjne(odczyt.wartosc, magazyn, czas, pamiec);
  if (!uzgodniony.ok) return porazka({ komunikat: uzgodniony.blad });
  const obecny = uzgodniony.wartosc;
  if (!obecny) return sukces({ wczytany: null, znacznik: null, komunikat: null });
  const znacznik = znacznikZapisu(obecny);
  const wynik = await wczytajTekstLeniwie(obecny.tekst);

  if (!wynik.ok) {
    if (wynik.blad.rodzaj === 'nowsza-wersja' || wynik.blad.rodzaj === 'niedostepne') {
      // Projekt jest poprawny — tylko ta wersja aplikacji go nie zna albo nie doczytała migracji.
      // Niczego nie ruszamy.
      return porazka({ komunikat: wynik.blad.komunikat });
    }
    const usuniecie = await zmienJesliBezZmian(magazyn, znacznik, null, [
      nowaMigawka(obecny.tekst, 'uszkodzony-autozapis', czas),
    ]);
    if (!usuniecie.ok) {
      return porazka({
        komunikat: `Autozapis jest uszkodzony, a jego kopii nie udało się zachować (${usuniecie.blad})`,
      });
    }
    if (usuniecie.wartosc === 'zmieniony') return porazka({ komunikat: KOMUNIKAT_INNA_KARTA });
    return sukces({
      wczytany: null,
      znacznik: null,
      komunikat: `Autozapis był uszkodzony (${wynik.blad.komunikat}). Jego kopia jest w historii wersji.`,
    });
  }

  if (wynik.wartosc.migracje.length > 0) {
    const zapis = nowyZapis(serializuj(wynik.wartosc.projekt, true), czas);
    const zmiana = await zmienJesliBezZmian(magazyn, znacznik, zapis, [
      nowaMigawka(obecny.tekst, 'przed-migracja', czas),
    ]);
    if (!zmiana.ok) {
      return porazka({
        komunikat: `Nie udało się zachować kopii projektu przed aktualizacją (${zmiana.blad})`,
      });
    }
    if (zmiana.wartosc === 'zmieniony') return porazka({ komunikat: KOMUNIKAT_INNA_KARTA });
    return sukces({
      wczytany: wynik.wartosc,
      znacznik: zapis.znacznik,
      komunikat:
        'Projekt zaktualizowano do nowej wersji aplikacji. Kopia sprzed aktualizacji jest w historii wersji.',
    });
  }

  return sukces({ wczytany: wynik.wartosc, znacznik, komunikat: null });
}

/** Tworzy migawkę; najstarsze ponad LIMIT_MIGAWEK są usuwane. */
export function utworzMigawke(
  projekt: Projekt | string,
  powod: PowodMigawki,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisMigawki>> {
  const migawka = nowaMigawka(
    typeof projekt === 'string' ? projekt : serializuj(projekt, true),
    powod,
    czas,
  );
  return bezpiecznie(async () => {
    await wTransakcji(magazyn, (sklep) => dodajMigawkeWTransakcji(sklep, migawka));
    return bezRozmiaru(wpisIndeksu(migawka));
  });
}

/** Migawki od najnowszej. */
export async function listaMigawek(
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisMigawki[]>> {
  return bezpiecznie(async () => {
    const { indeks } = await magazyn('readonly', wczytajIndeks);
    return indeks.map(bezRozmiaru).reverse();
  });
}

/** Odczytuje projekt z migawki (z migracją i walidacją). Nie zmienia bieżącego projektu. */
export async function wczytajMigawke(
  id: string,
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<WczytanyProjekt>> {
  const odczyt = await bezpiecznie(() =>
    magazyn('readonly', async (sklep) => {
      const { indeks } = await wczytajIndeks(sklep);
      return indeks.some((w) => w.id === id)
        ? promisifyRequest<Migawka | undefined>(sklep.get(kluczMigawki(id)))
        : undefined;
    }),
  );
  if (!odczyt.ok) return odczyt;
  const migawka = odczyt.wartosc;
  if (!migawka) return porazka(`Nie ma migawki „${id}”`);
  const wynik = await wczytajTekstLeniwie(migawka.tekst);
  return wynik.ok ? wynik : porazka(`Migawka jest uszkodzona: ${wynik.blad.komunikat}`);
}
