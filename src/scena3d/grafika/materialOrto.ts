import { Vector2, type Texture } from 'three';
import { min as minTsl, smoothstep, texture, uniform, uv, vec4 } from 'three/tsl';
import { przejscieUv, type UkladMozaiki } from './ortofoto';

/**
 * Nakładka zdjęcia na materiał terenu (E11-03c): węzeł vec4 (rgb = kolor zdjęcia, a = waga 0–1). Waga maleje
 * gładko do 0 przy krawędzi mozaiki i poza nią (tam zostaje trawa). Kolor próbkowany z tekstury sRGB (liniowo
 * po dekodowaniu). Odbicie `wagaOrto` z `ortofoto.ts`.
 */
interface N {
  readonly x: N;
  readonly y: N;
  readonly rgb: N;
  readonly oneMinus: () => N;
  readonly div: (a: N) => N;
}
type Min = (a: N, b: N) => N;

export function nakladkaOrto(tekstura: Texture, plan: UkladMozaiki): () => unknown {
  const kraw = uniform(new Vector2(...przejscieUv(plan))) as unknown as N;
  return () => {
    const u = uv() as unknown as N;
    const min = minTsl as unknown as Min;
    const dx = min(u.x, u.x.oneMinus()).div(kraw.x);
    const dy = min(u.y, u.y.oneMinus()).div(kraw.y);
    const waga = (smoothstep as unknown as (a: number, b: number, x: N) => N)(0, 1, min(dx, dy));
    const kolor = (texture as unknown as (t: Texture, u: N) => N)(tekstura, u);
    return (vec4 as unknown as (rgb: N, a: N) => N)(kolor.rgb, waga);
  };
}
