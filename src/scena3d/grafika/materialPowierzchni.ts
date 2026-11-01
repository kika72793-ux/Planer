import {
  BufferAttribute,
  type BufferGeometry,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
  Vector4,
  type MeshStandardMaterial,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import { LICZBA_RODZAJOW, RODZAJE } from './powierzchnie';
import { generujTekstury, ROZMIAR_TEKSTURY } from './tekstury';

/**
 * Materiał powierzchni (E9-01): mapowanie trójpłaszczyznowe (triplanar) we współrzędnych świata
 * (metry ÷ skala rodzaju), więc bez UV i bez rozciągania na dowolnie obróconych bryłach.
 * Kolor wierzchołka zostaje barwą (mnożymy go przez szczegół), dlatego zaznaczanie i instancje
 * działają bez zmian. Jedna wspólna, leniwie tworzona `DataArrayTexture` (warstwa = rodzaj).
 *
 * Tryb szczegółu (uniform `uSzczegol`, bez rekompilacji shadera): 0 — wygląd sprzed E9-01
 * (shader nie sięga po teksturę), 1 — szczegół jasności + roughness/metalness rodzaju,
 * 2 — dodatkowo normalna.
 */
export type TrybSzczegolu = 0 | 1 | 2;

interface UniformyPowierzchni {
  uTekstury: { value: Texture | null };
  uSzczegol: { value: number };
  uParametry: { value: Vector4[] };
}

export const UNIFORMY_POWIERZCHNI: UniformyPowierzchni = {
  uTekstury: { value: null },
  uSzczegol: { value: 0 },
  uParametry: {
    value: RODZAJE.map((r) => new Vector4(r.roughness, r.metalness, r.skalaM, r.normalna)),
  },
};

let tekstura: DataArrayTexture | null = null;

/** Ustawia tryb szczegółu; teksturę generuje dopiero przy pierwszym trybie > 0. */
export function ustawSzczegol(tryb: TrybSzczegolu): void {
  if (tryb > 0 && !tekstura) {
    tekstura = new DataArrayTexture(
      generujTekstury(1, ROZMIAR_TEKSTURY),
      ROZMIAR_TEKSTURY,
      ROZMIAR_TEKSTURY,
      LICZBA_RODZAJOW,
    );
    tekstura.format = RGBAFormat;
    tekstura.type = UnsignedByteType;
    tekstura.wrapS = tekstura.wrapT = RepeatWrapping;
    tekstura.magFilter = LinearFilter;
    tekstura.minFilter = LinearMipmapLinearFilter;
    tekstura.generateMipmaps = true;
    tekstura.needsUpdate = true;
    UNIFORMY_POWIERZCHNI.uTekstury.value = tekstura;
  }
  UNIFORMY_POWIERZCHNI.uSzczegol.value = tryb;
}

/** Zwalnia teksturę GPU (przy zamknięciu sceny); kolejny tryb > 0 wygeneruje ją od nowa. */
export function zwolnijTekstury(): void {
  tekstura?.dispose();
  tekstura = null;
  UNIFORMY_POWIERZCHNI.uTekstury.value = null;
  UNIFORMY_POWIERZCHNI.uSzczegol.value = 0;
}

/** Stały indeks rodzaju we wszystkich wierzchołkach (np. teren) — atrybut `powierzchnia`. */
export function dodajPowierzchnie(g: BufferGeometry, indeks: number): void {
  const n = g.getAttribute('position').count;
  g.setAttribute('powierzchnia', new BufferAttribute(new Float32Array(n).fill(indeks), 1));
}

const NAGLOWEK_VERT = /* glsl */ `
attribute float powierzchnia;
varying float vPow;
varying vec3 vSwiat;
varying vec3 vNSwiat;
`;

const WIERZCHOLEK = /* glsl */ `
#include <begin_vertex>
vec4 wpPow = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  wpPow = instanceMatrix * wpPow;
#endif
wpPow = modelMatrix * wpPow;
vSwiat = wpPow.xyz;
vNSwiat = normalize(mat3(modelMatrix) * objectNormal);
vPow = powierzchnia;
`;

const NAGLOWEK_FRAG = /* glsl */ `
uniform sampler2DArray uTekstury;
uniform float uSzczegol;
uniform vec4 uParametry[${LICZBA_RODZAJOW}];
varying float vPow;
varying vec3 vSwiat;
varying vec3 vNSwiat;
`;

const KOLOR = /* glsl */ `
#include <color_fragment>
vec4 parPow = uParametry[int(vPow + 0.5)];
vec4 txPow = vec4(0.5);
vec4 tx0 = vec4(0.5); vec4 ty0 = vec4(0.5); vec4 tz0 = vec4(0.5);
vec3 twPow = vec3(0.0, 1.0, 0.0);
if (uSzczegol > 0.5) {
  twPow = pow(abs(vNSwiat), vec3(4.0));
  twPow /= (twPow.x + twPow.y + twPow.z + 1e-5);
  float wPow = floor(vPow + 0.5);
  tx0 = texture(uTekstury, vec3(vSwiat.zy / parPow.z, wPow));
  ty0 = texture(uTekstury, vec3(vSwiat.xz / parPow.z, wPow));
  tz0 = texture(uTekstury, vec3(vSwiat.xy / parPow.z, wPow));
  txPow = tx0 * twPow.x + ty0 * twPow.y + tz0 * twPow.z;
  diffuseColor.rgb *= clamp(txPow.r * 2.0, 0.0, 2.0);
}
`;

const SZORSTKOSC = /* glsl */ `
#include <roughnessmap_fragment>
if (uSzczegol > 0.5) roughnessFactor = clamp(parPow.x * (0.6 + 0.8 * txPow.g), 0.04, 1.0);
`;

const METALICZNOSC = /* glsl */ `
#include <metalnessmap_fragment>
if (uSzczegol > 0.5) metalnessFactor = parPow.y;
`;

const NORMALNA = /* glsl */ `
#include <normal_fragment_maps>
if (uSzczegol > 1.5 && parPow.w > 0.0) {
  vec3 pertPow = vec3(0.0, tx0.a - 0.5, tx0.b - 0.5) * twPow.x
          + vec3(ty0.b - 0.5, 0.0, ty0.a - 0.5) * twPow.y
          + vec3(tz0.b - 0.5, tz0.a - 0.5, 0.0) * twPow.z;
  normal = normalize(normal - mat3(viewMatrix) * pertPow * parPow.w);
}
`;

/**
 * Podpina shader powierzchni pod materiał (wspólne uniformy). Materiał musi mieć atrybut
 * `powierzchnia` w geometrii. Zwraca ten sam materiał.
 */
export function zastosujPowierzchnie<M extends MeshStandardMaterial>(material: M): M {
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, UNIFORMY_POWIERZCHNI);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${NAGLOWEK_VERT}`)
      .replace('#include <begin_vertex>', WIERZCHOLEK);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${NAGLOWEK_FRAG}`)
      .replace('#include <color_fragment>', KOLOR)
      .replace('#include <roughnessmap_fragment>', SZORSTKOSC)
      .replace('#include <metalnessmap_fragment>', METALICZNOSC)
      .replace('#include <normal_fragment_maps>', NORMALNA);
  };
  material.customProgramCacheKey = () => 'powierzchnie-e9-01';
  return material;
}
