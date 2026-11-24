import type { Projekt } from '@/projekt/schemat';
import { surowyAutozapis } from '@/zapis/surowyAutozapis';
import { dzienLokalny, nazwaPliku, ROZSZERZENIE, serializuj } from '@/zapis/plikLekki';

/**
 * Kopia projektu do pobrania dla ekranu granicy błędu (E23-05): najpierw bieżący projekt z magazynu
 * (ten sam tekst co „Zapisz plik”), a gdy go nie ma albo się nie serializuje — surowy tekst
 * autozapisu z IndexedDB bez parsowania. `null` — nie ma czego pobrać.
 */
export async function kopiaProjektu(zrodlo?: () => Projekt): Promise<File | null> {
  try {
    if (zrodlo) {
      const projekt = zrodlo();
      return new File([serializuj(projekt)], nazwaPliku(projekt), { type: 'application/json' });
    }
  } catch {
    // Przechodzimy do autozapisu.
  }
  const tekst = await surowyAutozapis();
  if (tekst === null) return null;
  return new File([tekst], `dzialka-projekt-${dzienLokalny(new Date())}${ROZSZERZENIE}`, {
    type: 'application/json',
  });
}
