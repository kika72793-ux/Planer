import type { PoleProtokolu, RodzajProtokolu } from '@/budowa/protokoly';
import { walidujProtokol } from '@/budowa/protokoly';
import type { Operacja, Projekt, Protokol } from '@/projekt/schemat';
import { operacjaPolaPunktu } from './listyUi';

/**
 * Logika formularza protokołów prób (E22-04c, ADR-051 p. 8). Bez Reacta; moduł leniwy.
 * Wartości to liczby całkowite w jednostce pola; wynik („pozytywny/negatywny”) wpisuje osoba
 * podpisująca — aplikacja niczego nie ocenia i nie podaje wymaganych wartości z norm.
 */

export const MAKS_PROTOKOLOW = 10;
export const MAKS_SIGNEDBY = 120;
export const MAKS_NOTATKI_PROTOKOLU = 500;

export const WYNIKI = [
  ['pass', 'Pozytywny'],
  ['fail', 'Negatywny'],
] as const;
export type Wynik = (typeof WYNIKI)[number][0];

const ETYKIETY_JEDNOSTEK: Readonly<Record<string, string>> = { stC: '°C' };

/** Jednostka do etykiety pola („stC” → „°C”). */
export const etykietaJednostki = (p: PoleProtokolu): string =>
  p.rodzaj === 'tak-nie' ? 'tak/nie' : (ETYKIETY_JEDNOSTEK[p.jednostka] ?? p.jednostka);

export interface ProtokolWFormularzu {
  rodzajId: string;
  on: string;
  /** Surowe teksty pól (klucz = id pola); pusty = bez wpisu. */
  pola: Readonly<Record<string, string>>;
  result: string;
  signedBy: string;
  notes: string;
}

export interface WynikFormularza {
  /** Błędy przy polach (klucz = id pola, `wynik`, `data`; `''` = ogólny). */
  bledy: Record<string, string>;
  protokol: Protokol | null;
}

const CALKOWITA = /^[-+]?\d{1,10}$/;

/** Walidacja formularza: błąd przy polu, bez operacji. `id` — nowy identyfikator protokołu. */
export function zbudujProtokol(
  rodzaj: RodzajProtokolu,
  f: ProtokolWFormularzu,
  id: string,
): WynikFormularza {
  const bledy: Record<string, string> = {};
  const values: Record<string, number> = {};
  for (const pole of rodzaj.pola) {
    const t = (f.pola[pole.id] ?? '').trim();
    if (t === '') continue;
    if (!CALKOWITA.test(t)) {
      bledy[pole.id] = `Wpisz liczbę całkowitą w ${etykietaJednostki(pole)} (bez ułamków).`;
      continue;
    }
    values[pole.id] = Number(t);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.on)) bledy.data = 'Podaj datę próby.';
  if (f.result !== 'pass' && f.result !== 'fail') {
    bledy.wynik = 'Wybierz wynik wpisany przez osobę podpisującą.';
  }
  if (Object.keys(bledy).length === 0) {
    const w = walidujProtokol(rodzaj, { kind: rodzaj.id, values });
    if (!w.ok) {
      for (const m of w.blad) {
        const pole = rodzaj.pola.find((p) => m.startsWith(`${p.nazwa}:`));
        bledy[pole?.id ?? ''] = m;
      }
    }
  }
  if (Object.keys(bledy).length > 0) return { bledy, protokol: null };
  const podpis = f.signedBy.trim();
  const notatka = f.notes.trim();
  return {
    bledy,
    protokol: {
      id,
      kind: rodzaj.id,
      on: f.on,
      values,
      result: f.result as Wynik,
      ...(podpis === '' ? {} : { signedBy: podpis }),
      ...(notatka === '' ? {} : { notes: notatka }),
    },
  };
}

/** Nowe id protokołu `pr-<rodzaj>-<8 znaków>`, różne od zajętych w projekcie. */
export function noweIdProtokolu(rodzajId: string, projekt: Pick<Projekt, 'checks'>): string {
  const zajete = new Set(
    Object.values(projekt.checks?.state ?? {}).flatMap((s) => s.protocols?.map((p) => p.id) ?? []),
  );
  const znaki = 'abcdefghijklmnopqrstuvwxyz0123456789';
  for (;;) {
    const los = crypto.getRandomValues(new Uint8Array(8));
    const id = `pr-${rodzajId}-${Array.from(los, (b) => znaki[b % znaki.length]).join('')}`.slice(
      0,
      64,
    );
    if (!zajete.has(id)) return id;
  }
}

/** Dodanie albo usunięcie protokołu: jedna `setCheckState` (jedno „Cofnij”). */
export function operacjaProtokolow(
  punktId: string,
  projekt: Pick<Projekt, 'checks'>,
  zmien: (stare: readonly Protokol[]) => Protokol[],
): Operacja | null {
  const stare = projekt.checks?.state[punktId]?.protocols ?? [];
  return operacjaPolaPunktu(punktId, projekt, { protocols: zmien(stare) });
}

/** Opis wartości protokołu: „Ciśnienie próby: 900 kPa; …”. */
export function opisWartosci(rodzaj: RodzajProtokolu | undefined, p: Protokol): string {
  return Object.entries(p.values)
    .map(([klucz, w]) => {
      const pole = rodzaj?.pola.find((x) => x.id === klucz);
      if (pole === undefined) return `${klucz}: ${w}`;
      return pole.rodzaj === 'tak-nie'
        ? `${pole.nazwa}: ${w === 1 ? 'tak' : 'nie'}`
        : `${pole.nazwa}: ${w} ${etykietaJednostki(pole)}`;
    })
    .join('; ');
}

/** Ostrzeżenie RODO przy PDF protokołu: wymienia podpisującego i notatkę; `null`, gdy ich nie ma. */
export function ostrzezeniePdfProtokolu(p: Pick<Protokol, 'signedBy' | 'notes'>): string | null {
  const czesci = [
    p.signedBy === undefined ? null : `osoby podpisującej („${p.signedBy}”)`,
    p.notes === undefined ? null : 'notatkę',
  ].filter((c): c is string => c !== null);
  return czesci.length === 0
    ? null
    : `PDF zawiera dane ${czesci.join(' i ')} — to dane osobowe. Przed udostępnieniem pliku pamiętaj o RODO.`;
}

export const OPIS_OKRESU_Z_PRZEPISOW = 'okres z przepisów — do potwierdzenia';
