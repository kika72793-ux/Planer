import { odczytajPomoc, type PlikPomocy } from '@/asystent/pomoc';
import type { Wynik } from '@/wspolne/wynik';

/**
 * Źródło pomocy paneli (E12-03c, ADR-046) — tylko w leniwym kawałku pomocy. Pliki
 * danych wczytywane dynamicznie, zapamiętane do końca sesji; błąd pobrania (brak sieci) nie jest
 * zapamiętywany.
 */
function pamietaj<T>(wczytaj: () => Promise<Wynik<T, string[]>>) {
  let obietnica: Promise<Wynik<T, string[]>> | null = null;
  return (): Promise<Wynik<T, string[]>> => {
    const p = (obietnica ??= wczytaj().catch((blad: unknown) => {
      obietnica = null;
      throw blad;
    }));
    return p;
  };
}

export const pomocPaneli = pamietaj<PlikPomocy>(async () =>
  odczytajPomoc((await import('@dane/scenariusze/pomoc-paneli.json')).default),
);
