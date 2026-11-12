import { wczytajKreator, type Kreator } from '@/gotowce/kreator';

/**
 * Źródło pytań kreatora (E14-03c, ADR-043) — tylko w leniwym kawałku kreatora. Plik danych jest
 * wczytywany dynamicznie i zapamiętany do końca sesji; błąd pobrania (brak sieci) nie jest
 * zapamiętywany, więc ponowienie działa.
 */
let kreator: Promise<Kreator> | null = null;

export function kreatorDomu(): Promise<Kreator> {
  kreator ??= wczytajKreator(() => import('@dane/scenariusze/kreator-domu.json')).catch(
    (blad: unknown) => {
      kreator = null;
      throw blad;
    },
  );
  return kreator;
}
