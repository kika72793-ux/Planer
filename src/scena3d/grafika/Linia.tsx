import { useEffect, useMemo } from 'react';
import { Line2NodeMaterial } from 'three/webgpu';
import { Line2 } from 'three/addons/lines/webgpu/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';

/**
 * Gruba linia o stałej szerokości w pikselach (E9-08): zamiennik `Line` z drei, który używa
 * `ShaderMaterial` (GLSL) — `WebGPURenderer` go nie obsługuje. Linia z `Line2NodeMaterial`.
 */
export function Linia({
  punkty,
  kolor,
  grubosc,
}: {
  punkty: readonly (readonly [number, number, number])[];
  kolor: string;
  /** Szerokość w pikselach. */
  grubosc: number;
}) {
  const linia = useMemo(() => {
    const g = new LineGeometry();
    g.setPositions(punkty.flatMap((p) => [p[0], p[1], p[2]]));
    const m = new Line2NodeMaterial({ color: kolor, linewidth: grubosc });
    const l = new Line2(g, m);
    l.computeLineDistances();
    return l;
  }, [punkty, kolor, grubosc]);
  useEffect(
    () => () => {
      linia.geometry.dispose();
      (linia.material as Line2NodeMaterial).dispose();
    },
    [linia],
  );
  return <primitive object={linia} />;
}
