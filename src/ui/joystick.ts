/** Punkt na ekranie (px) — czysta funkcja, bez DOM i Reacta. */
export interface PunktEkranu {
  x: number;
  y: number;
}

/** Wychylenie: `[wbok, naprzod]`, każda składowa w −1…1, długość ≤ 1; w prawo i do przodu dodatnie. */
export type WychylenieJoysticka = readonly [number, number];

export const MARTWA_STREFA_JOYSTICKA = 0.1;

/**
 * Wychylenie joysticka z pozycji palca względem środka podstawy (ADR-024).
 *
 * Odległość palca / `promien` = siła. Siła poniżej `martwaStrefa` (ułamek promienia) daje
 * [0, 0] (drżenie palca nie rusza pieszego); powyżej rośnie liniowo od 0 do 1 (bez skoku
 * na granicy strefy), a od `promien` wzwyż jest nasycona na 1. Kierunek zachowany, długość
 * wektora ≤ 1 (ruch po skosie nie jest szybszy). Oś y ekranu rośnie w dół, więc ruch palca
 * w górę daje „naprzód” dodatni.
 */
export function wychylenieJoysticka(
  srodek: PunktEkranu,
  punkt: PunktEkranu,
  promien: number,
  martwaStrefa: number = MARTWA_STREFA_JOYSTICKA,
): WychylenieJoysticka {
  const dx = punkt.x - srodek.x;
  const dy = srodek.y - punkt.y;
  const odleglosc = Math.hypot(dx, dy);
  if (!(promien > 0) || !Number.isFinite(odleglosc) || odleglosc === 0) return [0, 0];
  const wzgledna = odleglosc / promien;
  if (wzgledna <= martwaStrefa) return [0, 0];
  const sila = Math.min(1, (wzgledna - martwaStrefa) / (1 - martwaStrefa));
  return [(dx / odleglosc) * sila, (dy / odleglosc) * sila];
}
