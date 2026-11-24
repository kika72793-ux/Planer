import { get } from 'idb-keyval';
import { KLUCZ_BIEZACY, magazynAutozapisu } from './autozapis';

/**
 * Surowy tekst bieżącego autozapisu z IndexedDB, bez parsowania i migracji (granica błędu
 * aplikacji, E23-05: kopia do pliku nawet wtedy, gdy projekt się nie wczytuje). `null` — brak
 * zapisu albo pamięć niedostępna. Osobny plik: doczytywany dopiero po awarii.
 */
export async function surowyAutozapis(): Promise<string | null> {
  try {
    const zapis = await get<{ tekst: string }>(KLUCZ_BIEZACY, magazynAutozapisu());
    return typeof zapis?.tekst === 'string' ? zapis.tekst : null;
  } catch {
    return null;
  }
}
