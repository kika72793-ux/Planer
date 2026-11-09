import { numerDnia } from './daty';
import type { Harmonogram } from './harmonogram';

/**
 * Przypomnienia (E16-02a, ADR-041): same dane „za X dni” / „po terminie” — tylko w aplikacji
 * (plakietka, „Na dziś”), bez push i serwera. Horyzont to wygoda, nie prawo.
 */

/** Ile dni przed startem planu przypominamy (wygoda, nie przepis). */
export const HORYZONT_PRZYPOMNIEN_DNI = 7;

export type RodzajPrzypomnienia = 'wlasne' | 'start-wkrotce' | 'po-terminie' | 'brak-dokumentu';

export interface Przypomnienie {
  rodzaj: RodzajPrzypomnienia;
  krokId: string;
  /**
   * `start-wkrotce`: dni do startu (0 = dziś); `po-terminie` i `wlasne`: dni od terminu
   * (0 = dziś); `brak-dokumentu`: dni do startu planu (ujemne — już po starcie), `null` bez planu.
   */
  dni: number | null;
  dokumentId?: string;
}

const KOLEJNOSC: Record<RodzajPrzypomnienia, number> = {
  'po-terminie': 0,
  'brak-dokumentu': 1,
  wlasne: 2,
  'start-wkrotce': 3,
};

export function przypomnienia(h: Harmonogram, dzis: string): Przypomnienie[] {
  const dzien = numerDnia(dzis);
  if (dzien === null) return [];
  const wynik: Przypomnienie[] = [];
  for (const s of h.kroki) {
    if (s.status !== 'todo' && s.status !== 'doing') continue;
    const rn = s.przypomnijDnia === null ? null : numerDnia(s.przypomnijDnia);
    if (rn !== null && rn <= dzien) wynik.push({ rodzaj: 'wlasne', krokId: s.id, dni: dzien - rn });
    const start = s.plan ? (numerDnia(s.plan.start) as number) : null;
    const koniec = s.plan ? (numerDnia(s.plan.koniec) as number) : null;
    if (s.status === 'todo' && start !== null) {
      const doStartu = start - dzien;
      if (doStartu >= 0 && doStartu <= HORYZONT_PRZYPOMNIEN_DNI) {
        wynik.push({ rodzaj: 'start-wkrotce', krokId: s.id, dni: doStartu });
      }
    }
    if (koniec !== null && koniec < dzien) {
      wynik.push({ rodzaj: 'po-terminie', krokId: s.id, dni: dzien - koniec });
    }
    const wCzasie = start !== null && start - dzien <= HORYZONT_PRZYPOMNIEN_DNI;
    if (wCzasie) {
      for (const b of s.blokery) {
        if (b.rodzaj === 'dokument') {
          wynik.push({
            rodzaj: 'brak-dokumentu',
            krokId: s.id,
            dni: start - dzien,
            dokumentId: b.dokumentId,
          });
        }
      }
    }
  }
  return wynik.sort(
    (a, b) => KOLEJNOSC[a.rodzaj] - KOLEJNOSC[b.rodzaj] || (a.dni ?? 0) - (b.dni ?? 0),
  );
}
