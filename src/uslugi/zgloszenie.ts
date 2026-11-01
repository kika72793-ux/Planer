import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/** Klient /api/zgloszenie (E5-05): błąd w przepisie → issue w repozytorium. Projektu nie wysyłamy. */
export interface Zgloszenie {
  regulaId?: string;
  zestaw: { id: string; wersja: string };
  opis: string;
  /** Honeypot — zawsze puste dla człowieka. */
  www?: string;
}

export const MIN_OPIS = 10;
export const MAKS_OPIS = 2000;
const BLAD = 'Nie udało się wysłać zgłoszenia — spróbuj później.';

export async function wyslijZgloszenie(
  z: Zgloszenie,
  pobierz: typeof fetch = (...a) => fetch(...a),
): Promise<Wynik<true, string>> {
  try {
    const r = await pobierz('/api/zgloszenie', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(z),
      credentials: 'omit',
    });
    if (r.ok) return sukces(true);
    if (r.status === 429) return porazka('Zbyt wiele zgłoszeń — spróbuj za jakiś czas.');
    if (r.status === 400) return porazka(`Opis musi mieć od ${MIN_OPIS} do ${MAKS_OPIS} znaków.`);
    return porazka(BLAD);
  } catch {
    return porazka(BLAD);
  }
}
