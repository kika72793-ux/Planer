import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import type { Mebel, Projekt } from '@/projekt/schemat';
import type { OstrzezenieMebla } from '@/wnetrza/kolizjeMebli';

/**
 * Meble w rzucie 2D (E15-02c, ADR-040). Lekka część (w JS startowym): typy i warunek wczytania;
 * katalog, geometria i rysunek są w osobnych kawałkach (`mebleWidoku.ts`, `WarstwaMebli.tsx`).
 */

/** Zaznaczony mebel: dom, kondygnacja i id mebla. */
export interface KluczMebla {
  domId: string;
  floorId: string;
  id: string;
}

/** Element symbolu mebla w rzucie (układ działki, mm); `gorny` — rysowany linią przerywaną. */
export interface ElementSymbolu {
  wielokat: Wielokat;
  gorny: boolean;
}

/** Mebel do narysowania w układzie działki (mm). */
export interface MebelWidoku {
  klucz: KluczMebla;
  mebel: Mebel;
  nazwa: string;
  /** Obrys rzutu (prostokąt mebla). */
  obrys: Wielokat;
  /** Symbol z bryły katalogu; pusty przed wczytaniem katalogu (rysujemy sam prostokąt). */
  elementy: ElementSymbolu[];
  /** Przód mebla (bok o głębokości `size[1]`). */
  front: [Punkt, Punkt];
  /** Strefy dostępu (ergonomia, nie przepis); puste bez katalogu lub ergonomii. */
  strefy: Wielokat[];
  /** Ostrzeżenia mebla bez wskazówek (kolizje, strefa, nieznany `catalogId`). */
  ostrzezenia: OstrzezenieMebla[];
  /** Środek rzutu (układ działki). */
  srodek: Punkt;
}

/** Przyciąganie mebla do ścian i sąsiadów: promień w mm (niezależny od powiększenia). */
export const TOLERANCJA_PRZYCIAGANIA_MEBLA_MM = 150;

/** Czy projekt ma jakiekolwiek meble — wtedy (i tylko wtedy) rzut doczytuje ich rysunek. */
export function maMeble(projekt: Projekt): boolean {
  return projekt.objects.some(
    (o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0),
  );
}
