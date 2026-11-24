import { wczytajScenariusz, type Scenariusz } from '@/asystent/scenariusz';
import type { Wynik } from '@/wspolne/wynik';
import { kreatorDomu } from './daneKreatora';

/**
 * Źródło scenariusza asystenta (E12-01d, ADR-046) — tylko w leniwym kawałku asystenta. Plik danych
 * jest wczytywany dynamicznie (razem z liczbą pytań kreatora do sprawdzenia „≤ 10 ekranów”) i
 * zapamiętany do końca sesji; błąd pobrania (brak sieci) nie jest zapamiętywany. W buildzie e2e test
 * może podstawić własny scenariusz przez `window.__PLANER_SCENARIUSZ_ASYSTENTA__`.
 */
let scenariusz: Promise<Wynik<Scenariusz, string[]>> | null = null;

function zrodlo(): Promise<unknown> {
  if (import.meta.env.MODE === 'e2e') {
    const p = (window as unknown as { __PLANER_SCENARIUSZ_ASYSTENTA__?: unknown })
      .__PLANER_SCENARIUSZ_ASYSTENTA__;
    if (p !== undefined) return Promise.resolve(p);
  }
  // moduł JSON ma nazwane eksporty pól obok `default` — scenariusz to sam `default`
  return import('@dane/scenariusze/asystent.json').then((m) => m.default);
}

export function scenariuszAsystenta(): Promise<Wynik<Scenariusz, string[]>> {
  scenariusz ??= kreatorDomu()
    .then((k) => wczytajScenariusz(zrodlo, { pytaniaKreatora: k.pytania.length }))
    .then((w) => {
      if (!w.ok && w.blad.length === 1 && w.blad[0]?.startsWith('nie udało się wczytać')) {
        scenariusz = null; // błąd pobrania — ponowienie możliwe
      }
      return w;
    })
    .catch((blad: unknown) => {
      scenariusz = null;
      throw blad;
    });
  return scenariusz;
}
