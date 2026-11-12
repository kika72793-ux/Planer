import type { Kreator, OdpowiedziKreatora } from '@/gotowce/kreator';
import { parsujKwote } from '@/koszty/kwoty';
import { wartoscRekordu } from '@/wspolne/rekord';

/**
 * Stan i logika kroków kreatora „dobierz gotowy układ” (E14-03c). Czysta — bez Reacta. Stan jest
 * stanem widoku: odpowiedzi nie trafiają do projektu ani do localStorage (ADR-043).
 */

export interface StanKreatora {
  /** Indeks pytania; równy liczbie pytań — ekran wyniku. */
  krok: number;
  /** id pytania → id opcji; brak klucza = „Pomiń”. */
  wybory: Readonly<Record<string, string>>;
  /** Teksty pól budżetu (zł) — parsowane przy przejściu dalej. */
  kwota: string;
  stawka: string;
}

export const STAN_KREATORA_POCZATKOWY: StanKreatora = {
  krok: 0,
  wybory: {},
  kwota: '',
  stawka: '',
};

export interface BledyBudzetu {
  kwota?: string;
  stawka?: string;
}

/** Błędy pól budżetu (puste pole nie jest błędem — oznacza brak odpowiedzi). */
export function bledyBudzetu(stan: Pick<StanKreatora, 'kwota' | 'stawka'>): BledyBudzetu {
  const bledy: BledyBudzetu = {};
  for (const pole of ['kwota', 'stawka'] as const) {
    const tekst = stan[pole];
    if (tekst.trim() === '') continue;
    const w = parsujKwote(tekst);
    if (!w.ok) bledy[pole] = w.blad;
    // Koszt 1 m² = 0 nie pozwala policzyć powierzchni (dzielenie przez zero) — komunikat przy polu.
    else if (pole === 'stawka' && w.wartosc === 0) {
      bledy[pole] = 'Koszt 1 m² musi być większy od zera.';
    }
  }
  return bledy;
}

/** Wybór bez klucza (po „Pomiń”) albo z kluczem — bez dziedziczonych kluczy prototypu. */
export function wybranaOpcja(stan: Pick<StanKreatora, 'wybory'>, pytanieId: string) {
  return wartoscRekordu(stan.wybory, pytanieId);
}

export function ustawWybor(stan: StanKreatora, pytanieId: string, opcjaId: string): StanKreatora {
  return { ...stan, wybory: { ...stan.wybory, [pytanieId]: opcjaId } };
}

export function pominPytanie(stan: StanKreatora, pytanieId: string): StanKreatora {
  const wybory = Object.fromEntries(Object.entries(stan.wybory).filter(([k]) => k !== pytanieId));
  return { ...stan, wybory };
}

/** Pominięcie pytania o kwotę czyści oba pola budżetu. */
export function pominBudzet(stan: StanKreatora): StanKreatora {
  return { ...stan, kwota: '', stawka: '' };
}

/** Odpowiedzi dla `dobierzUklady`; pola z błędem albo puste są pomijane. */
export function odpowiedziZeStanu(stan: StanKreatora, kreator: Kreator): OdpowiedziKreatora {
  const wybory = Object.fromEntries(
    kreator.pytania.flatMap((p) => {
      const o = wybranaOpcja(stan, p.id);
      return o !== undefined && p.opcje?.some((x) => x.id === o) ? [[p.id, o] as const] : [];
    }),
  );
  const kwota = stan.kwota.trim() === '' ? null : parsujKwote(stan.kwota);
  const stawka = stan.stawka.trim() === '' ? null : parsujKwote(stan.stawka);
  return {
    wybory,
    ...(kwota?.ok ? { kwotaGr: kwota.wartosc } : {}),
    ...(stawka?.ok && stawka.wartosc > 0 ? { stawkaGrZaM2: stawka.wartosc } : {}),
  };
}

/** Tekst z `niespelnia` zastępowany osobną informacją przy karcie. */
export const NIE_MIESCI_SIE = 'nie mieści się na Twojej działce';
