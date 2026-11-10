import type { Bloker, StatusKroku } from '@/budowa/blokery';
import type { Harmonogram, StanKroku } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import type { Budowa, KrokBudowy } from '@/projekt/schemat';

/**
 * Logika panelu „Plan budowy” (E16-02b, ADR-041) bez Reacta: wyłącznik, nazwy i ikony statusów,
 * opisy blokerów, zapis kroku i identyfikator wykonawcy.
 */

export const NAZWA_STATUSU: Readonly<Record<StatusKroku, string>> = {
  todo: 'do zrobienia',
  doing: 'w trakcie',
  done: 'zrobione',
  skipped: 'pominięte',
};

/** Ikona statusu (znak ozdobny — status zawsze jest też słowem). */
export const IKONA_STATUSU: Readonly<Record<StatusKroku, string>> = {
  todo: '○',
  doing: '◐',
  done: '●',
  skipped: '⊘',
};

export const STATUSY: readonly StatusKroku[] = ['todo', 'doing', 'done', 'skipped'];

/** Etykieta czasu typowego — szacunek, nie przepis (ADR-041). */
export const ETYKIETA_SZACUNKU = 'typowo — szacunek';

/** Id kroku → nazwa z procesu. */
export function nazwyKrokow(proces: Proces): Map<string, string> {
  return new Map(proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, k.nazwa] as const)));
}

/** Id kroku → id etapu. */
export function etapyKrokow(proces: Proces): Map<string, string> {
  return new Map(proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, e.id] as const)));
}

/** Opis blokera słowami (bez liczb prawnych: terminy ustawowe — „sprawdź w urzędzie”). */
export function opisBlokera(b: Bloker, nazwa: (id: string) => string): string {
  switch (b.rodzaj) {
    case 'zaleznosc':
      return `Czeka na krok: ${nazwa(b.krokId)}`;
    case 'procedura':
      return 'Najpierw wybierz procedurę dla domu (zgłoszenie, pozwolenie albo bez formalności)';
    case 'dokument':
      return `Brakuje dokumentu „${b.nazwa}” z kroku: ${nazwa(b.krokId)}`;
    case 'termin':
      return 'Termin ustawowy — sprawdź w urzędzie';
  }
}

/** Zapis kroku do edycji: istniejący albo nowy „do zrobienia”. */
export function zapisKroku(budowa: Budowa | undefined, krokId: string): KrokBudowy {
  return budowa?.steps[krokId] ?? { status: 'todo' };
}

/** Krok z dołożonymi albo usuniętymi (`undefined`) polami. */
export function zKrokiem(zapis: KrokBudowy, zmiany: Partial<KrokBudowy>): KrokBudowy {
  const wynik = Object.fromEntries(
    Object.entries({ ...zapis, ...zmiany }).filter(([, v]) => v !== undefined && v !== ''),
  );
  return wynik as unknown as KrokBudowy;
}

const ZNAKI = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Losowy sufiks identyfikatora (8 znaków): id nie wraca po usunięciu, więc cofnij/ponów go nie zderza. */
export function losowyId(prefiks: string, zajete: ReadonlySet<string> = new Set()): string {
  for (;;) {
    const bajty = new Uint8Array(8);
    globalThis.crypto.getRandomValues(bajty);
    const id = `${prefiks}-${Array.from(bajty, (b) => ZNAKI[b % ZNAKI.length]).join('')}`;
    if (!zajete.has(id)) return id;
  }
}

/** Identyfikator nowego wykonawcy: `wykonawca-<losowe>` (nie używa ponownie zwolnionych). */
export function noweIdWykonawcy(budowa: Pick<Budowa, 'contractors'>): string {
  return losowyId('wykonawca', new Set(budowa.contractors.map((w) => w.id)));
}

/** Krok harmonogramu po id. */
export const stanKroku = (h: Harmonogram, id: string): StanKroku | undefined =>
  h.kroki.find((k) => k.id === id);

/** Zakres dat „od — do” albo myślnik. */
export const opisZakresu = (od: string | null | undefined, doDnia: string | null | undefined) =>
  od || doDnia ? `${od ?? '…'} — ${doDnia ?? '…'}` : '—';
