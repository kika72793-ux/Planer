import type { Punkt } from '@/geometria/odcinki';
import {
  dodajKlik,
  KROK_PRZYCIAGANIA,
  KROK_PRZYCIAGANIA_DOKLADNY,
  przyciagnij,
} from '@/widok2d/rysowanie';
import type { TrybRysowania } from '@/widok2d/Rzut';

/**
 * Stan rysowania granicy i tryb dla rzutu — osobno od panelu (`PanelRysowania`, doczytywany
 * dopiero przy rysowaniu), bo `App` potrzebuje ich od początku (budżet JS startowego, E9-11b).
 */
export interface StanRysowania {
  punkty: Punkt[];
  kursor: Punkt | null;
}

const krok = (dokladnie: boolean) => (dokladnie ? KROK_PRZYCIAGANIA_DOKLADNY : KROK_PRZYCIAGANIA);

/** Tryb rysowania dla rzutu: kliknięcia i kursor z przyciąganiem do siatki 5 cm (Shift: 1 cm). */
export function trybRysowania(
  stan: StanRysowania,
  ustaw: (f: (s: StanRysowania | null) => StanRysowania | null) => void,
): TrybRysowania {
  return {
    punkty: stan.punkty,
    kursor: stan.kursor,
    naKlik: (p, dokladnie) =>
      ustaw((s) => s && { ...s, punkty: dodajKlik(s.punkty, przyciagnij(p, krok(dokladnie))) }),
    naKursor: (p, dokladnie) =>
      ustaw((s) => s && { ...s, kursor: p && przyciagnij(p, krok(dokladnie)) }),
  };
}
