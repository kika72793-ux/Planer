import type { Light, Object3D, WebGLRenderer } from 'three';

/**
 * Czy klatka rysowana teraz liczy mapę cieni (ADR-025): mapa włączona, jest światło rzucające
 * cień (jest wśród dzieci sceny — `Swiatla`) i renderer odświeży mapę (`autoUpdate` albo
 * `needsUpdate`). Odczyt przed rysowaniem: three zeruje `needsUpdate` dopiero po przebiegu cieni.
 */
export function cienieWKlatce(
  mapa: Pick<WebGLRenderer['shadowMap'], 'enabled' | 'autoUpdate' | 'needsUpdate'>,
  scena: Pick<Object3D, 'children'>,
): boolean {
  if (!mapa.enabled || !(mapa.autoUpdate || mapa.needsUpdate)) return false;
  return scena.children.some((o) => (o as Light).isLight === true && (o as Light).castShadow);
}
