import type { Punkt } from '@/geometria/odcinki';
import type * as Rysowanie from '@/widok2d/rysowanie';
import type { TrybRysowania } from '@/widok2d/Rzut';

/**
 * Stan rysowania granicy i tryb dla rzutu — osobno od panelu (`PanelRysowania`, doczytywany
 * dopiero przy rysowaniu), bo `App` potrzebuje ich od początku (budżet JS startowego, E9-11b).
 */
export interface StanRysowania {
  punkty: Punkt[];
  kursor: Punkt | null;
}

/**
 * Logika rysowania (`widok2d/rysowanie`) doczytuje się dopiero przy rysowaniu granicy (budżet JS
 * startowego, E18-00a): `trybRysowania` jest wołane od pierwszego kroku trybu, więc moduł jest
 * gotowy, zanim użytkownik kliknie; wcześniejsze zdarzenia czekają na niego w kolejności.
 */
let modul: typeof Rysowanie | null = null;
let wczytany: Promise<unknown> | null = null;
const wMomencie = (f: (m: typeof Rysowanie) => void) => {
  if (modul) return f(modul);
  wczytany ??= import('@/widok2d/rysowanie').then((m) => (modul = m));
  void wczytany.then(() => modul && f(modul));
};

const krok = (m: typeof Rysowanie, dokladnie: boolean) =>
  dokladnie ? m.KROK_PRZYCIAGANIA_DOKLADNY : m.KROK_PRZYCIAGANIA;

/** Tryb rysowania dla rzutu: kliknięcia i kursor z przyciąganiem do siatki 5 cm (Shift: 1 cm). */
export function trybRysowania(
  stan: StanRysowania,
  ustaw: (f: (s: StanRysowania | null) => StanRysowania | null) => void,
): TrybRysowania {
  if (!modul) wMomencie(() => undefined);
  return {
    punkty: stan.punkty,
    kursor: stan.kursor,
    naKlik: (p, dokladnie) =>
      wMomencie((m) =>
        ustaw(
          (s) => s && { ...s, punkty: m.dodajKlik(s.punkty, m.przyciagnij(p, krok(m, dokladnie))) },
        ),
      ),
    naKursor: (p, dokladnie) =>
      wMomencie((m) =>
        ustaw((s) => s && { ...s, kursor: p && m.przyciagnij(p, krok(m, dokladnie)) }),
      ),
  };
}
