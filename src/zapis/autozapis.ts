import { createStore, del, get, promisifyRequest, set, update, type UseStore } from 'idb-keyval';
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

const znacznikZapisu = (z: ZapisBiezacy) => z.znacznik ?? z.zapisano;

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

/**
 * Zapisuje bieżący projekt.
 *
 * `znanyZnacznik` to znacznik ostatniego zapisu, który ta karta zna (wczytała albo zapisała;
 * `null` — w pamięci nic nie było). Jeśli w pamięci jest inny zapis — np. z drugiej karty —
 * jego kopia trafia do migawek.
 *
 * Odczyt, kopia i zapis to **jedna transakcja**: albo wszystko, albo nic (np. przy braku
 * miejsca na kopię nic nie zostaje nadpisane). Transakcja startuje od razu, więc zapis
 * wywołany przy zamykaniu strony zdąży się wykonać. Kolejne wywołania wykonują się
 * w kolejności (IndexedDB szereguje transakcje), dlatego wywołujący może od razu uznać
 * `nowyZnacznik` za znany.
 */
export async function zapiszBiezacy(
  projekt: Projekt,
  znanyZnacznik: string | null,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
  nowyZnacznik: string = utworzZnacznik(czas),
): Promise<Wynik<string>> {
  const zapis = nowyZapis(serializuj(projekt), czas, nowyZnacznik);
  let konflikt = false;
  try {
    await magazyn('readwrite', async (sklep) => {
      const obecny = await promisifyRequest<ZapisBiezacy | undefined>(sklep.get(KLUCZ_BIEZACY));
      if (obecny && znacznikZapisu(obecny) !== znanyZnacznik) {
        konflikt = true;
        const migawki =
          (await promisifyRequest<Migawka[] | undefined>(sklep.get(KLUCZ_MIGAWKI))) ?? [];
        const kopia = nowaMigawka(obecny.tekst, 'konflikt-kart', czas);
        sklep.put([...migawki, kopia].slice(-LIMIT_MIGAWEK), KLUCZ_MIGAWKI);
      }
      sklep.put(zapis, KLUCZ_BIEZACY);
      await promisifyRequest(sklep.transaction);
    });
    return sukces(zapis.znacznik);
  } catch (e) {
    const powod = e instanceof Error || e instanceof DOMException ? e.message : String(e);
    return porazka(
      konflikt
        ? `Nie zapisano, by nie nadpisać zmian z innej karty: ${powod}`
        : `Pamięć przeglądarki jest niedostępna: ${powod}`,
    );
  }
}

/**
 * Zapis awaryjny przy zamykaniu strony. Przeglądarki przerywają niezatwierdzone transakcje
 * IndexedDB przy przeładowaniu lub zamknięciu karty, a `localStorage` zapisuje synchronicznie —
 * dlatego ostatnia zmiana trafia tam, a przy następnym starcie jest uzgadniana z IndexedDB.
 * Każda karta ma własny klucz, żeby karty nie kasowały sobie nawzajem wpisów.
 */
export type PamiecAwaryjna = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;

const PREFIKS_AWARYJNY = 'planer-dzialki:awaryjny:';

interface WpisAwaryjny {
  /** Znacznik zapisu, który karta znała przed tą zmianą. */
  znany: string | null;
  zapis: ZapisBiezacy & { znacznik: string };
}

export function pamiecAwaryjna(): PamiecAwaryjna | undefined {
  try {
    return globalThis.localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Zapisuje zmianę synchronicznie; zwraca false, gdy pamięć jest niedostępna lub pełna. */
export function zapiszAwaryjnie(
  projekt: Projekt,
  znanyZnacznik: string | null,
  idKarty: string,
  czas: Date,
  nowyZnacznik: string,
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
): boolean {
  if (!pamiec) return false;
  const wpis: WpisAwaryjny = {
    znany: znanyZnacznik,
    zapis: nowyZapis(serializuj(projekt), czas, nowyZnacznik),
  };
  try {
    pamiec.setItem(PREFIKS_AWARYJNY + idKarty, JSON.stringify(wpis));
    return true;
  } catch {
    return false;
  }
}

/**
 * Usuwa wpis awaryjny karty po udanym zapisie do IndexedDB. Z `znacznik` — tylko, gdy wpis
 * dotyczy właśnie tego zapisu (nowszego wpisu z chwili zamykania strony nie wolno skasować).
 */
export function usunAwaryjny(
  idKarty: string,
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
  znacznik?: string,
): void {
  try {
    const klucz = PREFIKS_AWARYJNY + idKarty;
    if (znacznik !== undefined) {
      const wpis: unknown = JSON.parse(pamiec?.getItem(klucz) ?? 'null');
      if (!czyWpisAwaryjny(wpis) || wpis.zapis.znacznik !== znacznik) return;
    }
    pamiec?.removeItem(klucz);
  } catch {
    // Pamięć niedostępna albo wpis nieczytelny — zostaje do uzgodnienia przy starcie.
  }
}

function czyWpisAwaryjny(x: unknown): x is WpisAwaryjny {
  if (typeof x !== 'object' || x === null) return false;
  const w = x as Partial<WpisAwaryjny>;
  return (
    (w.znany === null || typeof w.znany === 'string') &&
    typeof w.zapis?.znacznik === 'string' &&
    typeof w.zapis.tekst === 'string' &&
    typeof w.zapis.zapisano === 'string'
  );
}

/**
 * Uzgadnia wpisy awaryjne z zapisem w IndexedDB (od najstarszego):
 * - wpis już zapisany w IndexedDB → usuwamy;
 * - wpis jest następcą zapisu z IndexedDB → wgrywamy go do IndexedDB;
 * - w międzyczasie pisała inna karta → kopia wpisu do migawek.
 * Wpis usuwamy dopiero, gdy jego treść jest bezpieczna w IndexedDB.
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
    const znacznik = biezacy ? znacznikZapisu(biezacy) : null;
    if (znacznik !== wpis.zapis.znacznik) {
      if (znacznik === wpis.znany) {
        const zapis = await bezpiecznie(() => set(KLUCZ_BIEZACY, wpis.zapis, magazyn));
        if (!zapis.ok) return zapis;
        biezacy = wpis.zapis;
      } else {
        const kopia = await utworzMigawke(wpis.zapis.tekst, 'konflikt-kart', czas, magazyn);
        if (!kopia.ok) return kopia;
      }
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
 * Błąd oznacza, że **nie wolno nadpisywać** autozapisu (odczyt albo kopia się nie udały) —
 * aplikacja nie powinna wtedy uruchamiać autozapisu.
 */
export async function wczytajBiezacy(
  magazyn: UseStore = magazynAutozapisu(),
  czas: Date = new Date(),
  pamiec: PamiecAwaryjna | undefined = pamiecAwaryjna(),
): Promise<Wynik<StanAutozapisu, BladAutozapisu>> {
  const odczyt = await bezpiecznie(() => get<ZapisBiezacy>(KLUCZ_BIEZACY, magazyn));
  if (!odczyt.ok) return porazka({ komunikat: odczyt.blad });
  const uzgodniony = await uzgodnijAwaryjne(odczyt.wartosc, magazyn, czas, pamiec);
  if (!uzgodniony.ok) return porazka({ komunikat: uzgodniony.blad });
  const obecny = uzgodniony.wartosc;
  if (!obecny) return sukces({ wczytany: null, znacznik: null, komunikat: null });
  const { tekst } = obecny;
  const wynik = wczytajTekst(tekst);

  if (!wynik.ok) {
    const kopia = await utworzMigawke(tekst, 'uszkodzony-autozapis', czas, magazyn);
    if (!kopia.ok) {
      return porazka({
        komunikat: `Autozapis jest uszkodzony, a jego kopii nie udało się zachować (${kopia.blad})`,
      });
    }
    const usuniecie = await bezpiecznie(() => del(KLUCZ_BIEZACY, magazyn));
    if (!usuniecie.ok) return porazka({ komunikat: usuniecie.blad });
    return sukces({
      wczytany: null,
      znacznik: null,
      komunikat: `Autozapis był uszkodzony (${wynik.blad.komunikat}). Jego kopia jest w historii wersji.`,
    });
  }

  if (wynik.wartosc.migracje.length > 0) {
    const kopia = await utworzMigawke(tekst, 'przed-migracja', czas, magazyn);
    if (!kopia.ok) {
      return porazka({
        komunikat: `Nie udało się zachować kopii projektu przed aktualizacją (${kopia.blad})`,
      });
    }
    const zapis = nowyZapis(serializuj(wynik.wartosc.projekt), czas);
    const nowy = await bezpiecznie(() => set(KLUCZ_BIEZACY, zapis, magazyn));
    if (!nowy.ok) return porazka({ komunikat: nowy.blad });
    return sukces({
      wczytany: wynik.wartosc,
      znacznik: zapis.znacznik,
      komunikat:
        'Projekt zaktualizowano do nowej wersji aplikacji. Kopia sprzed aktualizacji jest w historii wersji.',
    });
  }

  return sukces({
    wczytany: wynik.wartosc,
    znacznik: znacznikZapisu(obecny),
    komunikat: null,
  });
}

/** Tworzy migawkę; najstarsze ponad LIMIT_MIGAWEK są usuwane. */
export function utworzMigawke(
  projekt: Projekt | string,
  powod: PowodMigawki,
  czas: Date = new Date(),
  magazyn: UseStore = magazynAutozapisu(),
): Promise<Wynik<OpisMigawki>> {
  const migawka = nowaMigawka(
    typeof projekt === 'string' ? projekt : serializuj(projekt),
    powod,
    czas,
  );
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
