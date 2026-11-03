import type { Node } from 'three/webgpu';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import type { ParametryGlebi } from '@/scena3d/prezentacja';

/**
 * Głębia ostrości zdjęcia (E9-05, DoF z `three/addons/tsl/display/DepthOfFieldNode.js`). Osobny
 * moduł, doczytywany z `grafika/zdjecie.ts` tylko wtedy, gdy zdjęcie ma opcję „Rozmycie tła” — ani JS
 * startowy, ani łańcuch efektów podglądu go nie zawierają. Węzeł bierze kolor sceny i głębię widoku
 * (`viewZ` z przebiegu sceny), rozmywa to, co leży przed i za płaszczyzną ostrości (bokeh z 64 + 16
 * próbek, w połowie rozdzielczości), i oddaje kolor z alfą 1.
 */

/** Węzeł głębi i uchwyt do zwolnienia jego celów renderowania. */
export interface WynikGlebi {
  kolor: Node<'vec4'>;
  dispose(): void;
}

/** Dokłada głębię ostrości do koloru sceny; `dispose` zwalnia cele renderowania i materiały węzła. */
export function dodajGlebie(
  kolor: Node<'vec4'>,
  viewZ: Node<'float'>,
  parametry: ParametryGlebi,
): WynikGlebi {
  const wezel = dof(kolor, viewZ, parametry.ostrosc, parametry.zakres, parametry.rozmycie);
  return { kolor: wezel as unknown as Node<'vec4'>, dispose: () => wezel.dispose() };
}
