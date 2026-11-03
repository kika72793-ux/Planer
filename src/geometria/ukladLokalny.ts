import { cosSin } from './wielokat';
import type { Punkt } from './odcinki';
import type { SetneStopnia } from '@/wspolne/jednostki';

/**
 * Przekształcenie układ działki ↔ układ lokalny obiektu (ADR-004, ADR-039): lokalny punkt (0, 0)
 * leży w `pos`, obrót `rot` jest przeciwny do ruchu wskazówek zegara. Wynik jest zaokrąglany do
 * pełnych mm (błąd ≤ 0,71 mm na punkt; dla obrotów będących wielokrotnością 90° — zerowy), bo
 * dane projektu i obliczenia powierzchni pomieszczeń są na liczbach całkowitych.
 */

const calkowity = (x: number): number => Math.round(x) + 0;

/** Punkt z układu lokalnego obiektu w układ działki, zaokrąglony do mm. */
export function naUkladDzialki(p: Punkt, pos: Punkt, rot: SetneStopnia): Punkt {
  const [cos, sin] = cosSin(rot);
  return [calkowity(pos[0] + p[0] * cos - p[1] * sin), calkowity(pos[1] + p[0] * sin + p[1] * cos)];
}

/** Punkt z układu działki w układ lokalny obiektu, zaokrąglony do mm. */
export function naUkladLokalny(p: Punkt, pos: Punkt, rot: SetneStopnia): Punkt {
  const [cos, sin] = cosSin(rot);
  const dx = p[0] - pos[0];
  const dy = p[1] - pos[1];
  return [calkowity(dx * cos + dy * sin), calkowity(-dx * sin + dy * cos)];
}
