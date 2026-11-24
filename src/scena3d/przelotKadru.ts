/**
 * Krótki przelot kamery do kadru „Obejrzyj w 3D” (E23-16). Czysty: bez Reacta i Three.js.
 *
 * Kamera zaczyna z boku i z góry (wzniesienie `WZNIESIENIE_START_STOPNIE` nad celem, azymut przesunięty
 * o `PRZESUNIECIE_AZYMUTU_STOPNIE`) i w `CZAS_PRZELOTU_KADRU_S` łagodnie schodzi po łuku do kadru od drogi
 * (promień poziomy od celu stały). Kończy zawsze dokładnie w kadrze z `ustawKadrOdDrogi`.
 */

/** Czas przelotu, s. */
export const CZAS_PRZELOTU_KADRU_S = 2.5;
/** Najwyższy poziom jakości (numer w `POZIOMY_JAKOSCI`), przy którym przelot jest włączony: 2 = „Średnia”. */
export const NAJNIZSZY_POZIOM_PRZELOTU = 2;
/** O ile stopni w poziomie kamera startuje obok kadru końcowego. */
export const PRZESUNIECIE_AZYMUTU_STOPNIE = 70;
/** Wzniesienie kamery startowej nad poziomem celu, stopnie. */
export const WZNIESIENIE_START_STOPNIE = 30;

type Wektor = readonly [number, number, number];

/** Czy w ogóle uruchamiać przelot: jakość co najmniej „Średnia” i brak `prefers-reduced-motion`. */
export function czyPrzelotKadru(poziom: number, ruchOgraniczony: boolean): boolean {
  return !ruchOgraniczony && poziom <= NAJNIZSZY_POZIOM_PRZELOTU;
}

/** Łagodne rozpędzenie i hamowanie (smoothstep), 0…1. */
export function wygladz(postep: number): number {
  const p = Math.min(1, Math.max(0, Number.isFinite(postep) ? postep : 1));
  return p * p * (3 - 2 * p);
}

/**
 * Pozycja kamery w przelocie: `postep` 0 — start z boku i z góry, 1 — dokładnie `koniec`. Cel się nie zmienia.
 * Promień poziomy (od celu) jest stały, azymut i wysokość zmieniają się płynnie.
 */
export function pozycjaPrzelotu(
  koniec: Wektor,
  cel: Wektor,
  postep: number,
): [number, number, number] {
  const p = wygladz(postep);
  if (p >= 1) return [koniec[0], koniec[1], koniec[2]];
  const dx = koniec[0] - cel[0];
  const dz = koniec[2] - cel[2];
  const promien = Math.hypot(dx, dz);
  const azymutKoniec = Math.atan2(dx, dz);
  const azymut = azymutKoniec + ((1 - p) * PRZESUNIECIE_AZYMUTU_STOPNIE * Math.PI) / 180;
  const wysokoscKoniec = koniec[1] - cel[1];
  const wysokoscStart = Math.max(
    wysokoscKoniec,
    promien * Math.tan((WZNIESIENIE_START_STOPNIE * Math.PI) / 180),
  );
  const wysokosc = wysokoscStart + (wysokoscKoniec - wysokoscStart) * p;
  return [
    cel[0] + promien * Math.sin(azymut),
    cel[1] + wysokosc,
    cel[2] + promien * Math.cos(azymut),
  ];
}

/** Licznik przelotów (hak testowy `__scena.przelotKadru`): rozpoczęte, zakończone lub przerwane. */
export const stanPrzelotuKadru = { rozpoczete: 0, zakonczone: 0 };
