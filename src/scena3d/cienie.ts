import type { Light, LightShadow, Object3D } from 'three';

type SwiatloZCieniem = Light & { shadow?: LightShadow };

/**
 * Czy klatka rysowana teraz liczy mapę cieni (ADR-025): mapa włączona, jest światło rzucające
 * cień (jest wśród dzieci sceny — `Swiatla`) i renderer odświeży mapę (`autoUpdate` albo
 * `needsUpdate`). Odczyt przed rysowaniem: three zeruje `needsUpdate` dopiero po przebiegu cieni.
 */
export function cienieWKlatce(
  mapa: { enabled: boolean; autoUpdate: boolean; needsUpdate: boolean },
  scena: Pick<Object3D, 'children'>,
): boolean {
  if (!mapa.enabled || !(mapa.autoUpdate || mapa.needsUpdate)) return false;
  return scena.children.some((o) => (o as Light).isLight === true && (o as Light).castShadow);
}

/**
 * Stan odświeżania cieni dla `cienieWKlatce`. `WebGPURenderer` (E9-08) nie ma
 * `shadowMap.autoUpdate/needsUpdate` — odświeżanie steruje `light.shadow`, więc czytamy je
 * z pierwszego światła rzucającego cień.
 */
export function stanCieni(
  mapa: { enabled: boolean },
  scena: Pick<Object3D, 'children'>,
): { enabled: boolean; autoUpdate: boolean; needsUpdate: boolean } {
  const s = scena.children.find((o) => (o as Light).isLight === true && (o as Light).castShadow) as
    SwiatloZCieniem | undefined;
  return {
    enabled: mapa.enabled,
    autoUpdate: s?.shadow?.autoUpdate ?? false,
    needsUpdate: s?.shadow?.needsUpdate ?? false,
  };
}
