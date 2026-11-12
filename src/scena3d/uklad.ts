import { mmNaM, mNaMm, setneNaStopnie, type Mm, type SetneStopnia } from '@/wspolne/jednostki';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';

/**
 * Układ współrzędnych sceny (ADR-021). To jedyny plik warstwy, który zamienia mm na jednostki
 * sceny (1 jednostka = 1 m); reszta przelicza przez funkcje stąd.
 *
 * Działka: x — wschód, y — północ lokalna, wysokość h. Three.js: (x, y, z) = (x, h, −y)
 * w metrach, względem środka sceny. To obrót (bez lustra), więc obieg przeciwny do ruchu
 * wskazówek zegara w rzucie pozostaje taki sam, patrząc z góry.
 */

/** Wspólna „skrzynka” w płaszczyźnie rzutu, w metrach względem środka sceny. */
export interface ObwiedniaM {
  min: [number, number];
  max: [number, number];
}

/** Milimetry → jednostki sceny (metry). Jedyne miejsce zamiany jednostek. */
export function mmNaScene(mm: Mm): number {
  return mmNaM(mm);
}

/** Środek obwiedni granicy zaokrąglony do mm — początek układu sceny (całkowity, w mm). */
export function srodekSceny(granica: readonly Punkt[]): Punkt {
  const { min, max } = obwiednia(granica);
  return [Math.round((min[0] + max[0]) / 2), Math.round((min[1] + max[1]) / 2)];
}

/** Brak ujemnego zera (−0 psuje porównania `toEqual` i czytelność danych). */
const bezUjemnegoZera = (x: number): number => (x === 0 ? 0 : x);

/** Punkt rzutu (mm) → współrzędne (x, y) w metrach dla `Shape` (płaszczyzna rzutu). */
export function punktRzutuNaScene(p: Punkt, srodek: Punkt): [number, number] {
  return [mmNaScene(p[0] - srodek[0]), mmNaScene(p[1] - srodek[1])];
}

/** Punkt rzutu (mm) i wysokość h (mm) → (x, h, −y) w metrach względem środka sceny. */
export function punktNaScene(p: Punkt, srodek: Punkt, h: Mm = 0): [number, number, number] {
  return [mmNaScene(p[0] - srodek[0]), mmNaScene(h), bezUjemnegoZera(-mmNaScene(p[1] - srodek[1]))];
}

/** Odwrotność `punktNaScene` w płaszczyźnie rzutu: punkt sceny (x, z) w metrach → punkt rzutu (mm). */
export function punktZeSceny(x: number, z: number, srodek: Punkt): Punkt {
  return [mNaMm(x) + srodek[0], mNaMm(0 - z) + srodek[1]];
}

/** Obrót obiektu (setne stopnia, przeciwnie do zegara w rzucie) → `rotation.y` w radianach. */
export function katNaScene(rot: SetneStopnia): number {
  return (setneNaStopnie(rot) * Math.PI) / 180;
}

/**
 * Kierunek geograficzny o azymucie A (stopnie od północy, zgodnie z zegarem) w scenie.
 * `north` — kąt od lokalnego +y do północy (setne stopnia). W rzucie wektor to
 * (sin(north + A), cos(north + A)), w scenie (sin, 0, −cos).
 */
export function kierunekGeograficzny(
  north: SetneStopnia,
  azymutStopnie: number,
): [number, number, number] {
  const kat = ((setneNaStopnie(north) + azymutStopnie) * Math.PI) / 180;
  return [Math.sin(kat), 0, bezUjemnegoZera(-Math.cos(kat))];
}

/** Obwiednia granicy w metrach względem środka sceny. */
export function obwiedniaSceny(granica: readonly Punkt[], srodek: Punkt): ObwiedniaM {
  const { min, max } = obwiednia(granica);
  return {
    min: punktRzutuNaScene(min, srodek),
    max: punktRzutuNaScene(max, srodek),
  };
}
