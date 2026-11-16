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
let proba: Promise<typeof Rysowanie | null> | null = null;
/** Ostatnie wczytanie się nie udało — wstępne wczytanie z renderu nie ponawia (bez pętli błędów). */
let nieudane = false;

export const KOMUNIKAT_BLEDU_RYSOWANIA =
  'Nie udało się wczytać narzędzia rysowania. Sprawdź połączenie i kliknij ponownie.';

/**
 * Jedna wspólna próba na raz. Błąd: pamięć obietnicy jest czyszczona (następne kliknięcie próbuje
 * od nowa), użytkownik dostaje komunikat (raz na próbę), a obietnica kończy się `null` — bez
 * nieobsłużonego odrzucenia.
 */
function wczytaj(naBlad?: (tekst: string) => void): Promise<typeof Rysowanie | null> {
  if (modul) return Promise.resolve(modul);
  if (!proba) {
    nieudane = false;
    const p: Promise<typeof Rysowanie | null> = import('@/widok2d/rysowanie').then(
      (m) => (modul = m),
      () => {
        if (proba === p) proba = null;
        nieudane = true;
        naBlad?.(KOMUNIKAT_BLEDU_RYSOWANIA);
        return null;
      },
    );
    proba = p;
  }
  return proba;
}

const wMomencie = (f: (m: typeof Rysowanie) => void, naBlad?: (tekst: string) => void) => {
  if (modul) return f(modul);
  void wczytaj(naBlad).then((m) => m && f(m));
};

const krok = (m: typeof Rysowanie, dokladnie: boolean) =>
  dokladnie ? m.KROK_PRZYCIAGANIA_DOKLADNY : m.KROK_PRZYCIAGANIA;

/** Tryb rysowania dla rzutu: kliknięcia i kursor z przyciąganiem do siatki 5 cm (Shift: 1 cm). */
export function trybRysowania(
  stan: StanRysowania,
  ustaw: (f: (s: StanRysowania | null) => StanRysowania | null) => void,
  naBlad?: (tekst: string) => void,
): TrybRysowania {
  if (!modul && !nieudane) void wczytaj(naBlad);
  return {
    punkty: stan.punkty,
    kursor: stan.kursor,
    naKlik: (p, dokladnie) =>
      wMomencie(
        (m) =>
          ustaw(
            (s) =>
              s && { ...s, punkty: m.dodajKlik(s.punkty, m.przyciagnij(p, krok(m, dokladnie))) },
          ),
        naBlad,
      ),
    naKursor: (p, dokladnie) =>
      // Ruch kursora nie ponawia nieudanego wczytania (ponawia je dopiero kliknięcie).
      (modul || !nieudane) &&
      wMomencie(
        (m) => ustaw((s) => s && { ...s, kursor: p && m.przyciagnij(p, krok(m, dokladnie)) }),
        naBlad,
      ),
  };
}
