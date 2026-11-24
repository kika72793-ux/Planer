import { UnsignedByteType } from 'three';
import type { Camera, Node, WebGPURenderer } from 'three/webgpu';
import {
  convertToTexture,
  diffuseColor,
  float,
  max,
  metalness,
  mrt,
  normalView,
  output,
  packNormalToRGB,
  roughness,
  sample,
  unpackRGBToNormal,
  vec4,
} from 'three/tsl';
import SSGINode from 'three/addons/tsl/display/SSGINode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';

/**
 * Światło odbite SSGI i odbicia w ekranie SSR (E9-03d, ADR-038) — tylko na poziomie Ultra. Osobny
 * moduł, doczytywany z `lancuch.ts` dopiero wtedy, gdy poziom je ma (poziom 1 i telefon go nie pobierają).
 *
 * Oba efekty potrzebują od sceny więcej niż kolor i głębię, więc przebieg sceny rysuje do trzech
 * buforów (MRT) — nadal jednym przebiegiem obiektów:
 * - `output` — kolor (HDR, jak dotąd),
 * - `normal` — normalna w przestrzeni widoku (RGB, 8 bitów) i szorstkość (A),
 * - `material` — kolor bazowy powierzchni (RGB, dla SSGI) i „odbijalność” (A, dla SSR).
 *
 * Bez akumulacji między klatkami: SSGI działa bez filtra czasowego (szum usuwa przestrzenny
 * `DenoiseNode`), SSR śledzi pojedynczy promień zwierciadlany i rozmywa go według szorstkości. Jedna
 * klatka jest więc od razu zbieżna — scena nadal rysuje się tylko na żądanie, bez doładowywania klatek.
 */

/** SSR: które powierzchnie odbijają i jak mocno. Długości w metrach sceny. */
export const PARAMETRY_SSR = {
  /** Szorstkość (0–1), poniżej której dielektryk (szkło) odbija w pełni. */
  gladka: 0.15,
  /** Szorstkość, od której dielektryk nie odbija wcale (trawa, tynk, kostka mają ≥ 0,65). */
  chropowata: 0.4,
  /** Siła odbicia dielektryka (szkło), 0–1; metal odbija wg swojej metaliczności. */
  silaSzkla: 0.6,
  /** Zasięg odbicia (m): najdalej tak daleko od płaszczyzny odbijającej leży odbijany punkt. */
  zasieg: 12,
  /** Tolerancja trafienia promienia w głębię (m). */
  grubosc: 0.5,
  /** Gęstość kroków marszu promienia (0–1). */
  jakosc: 0.35,
  /** Mnożnik jasności odbicia. */
  sila: 1,
  /** Skala rozdzielczości obliczeń SSR (0,5 = połowa; odbicia i tak są miękkie). */
  skala: 0.5,
} as const;

/** SSGI: światło odbite i okluzja. Długości w metrach sceny. */
export const PARAMETRY_SSGI = {
  warstwy: 2,
  kroki: 6,
  /** Zasięg próbkowania (m). */
  promien: 3,
  /** Grubość obiektów (m): światło może przechodzić za cieńszymi powierzchniami. */
  grubosc: 0.8,
  /** Siła światła odbitego (domyślnie biblioteka: 10 — dla naszej, jasnej sceny zdecydowanie za dużo). */
  gi: 3,
  /** Wykładnik okluzji (1 — jak w bibliotece). */
  ao: 1,
  /** Skala rozdzielczości obliczeń (0,5 = połowa; GI i okluzja są gładkie, a koszt spada 4×). */
  skala: 0.5,
} as const;

export interface WejsciaMrt {
  /** Normalne w przestrzeni widoku (rozpakowane), z próbkowaniem po UV. */
  normalne: Node<'vec3'>;
  /** Kolor bazowy powierzchni (liniowo). */
  albedo: Node<'vec3'>;
  /** Szorstkość 0–1. */
  szorstkosc: Node<'float'>;
  /** Odbijalność dla SSR: metaliczność albo siła szkła (0 — nie odbija). */
  odbijalnosc: Node<'float'>;
}

/** Odbijalność powierzchni (A bufora `material`): metal wg metaliczności, gładki dielektryk — `silaSzkla`. */
function odbijalnosc(): Node<'float'> {
  const gladkosc = float(1).sub(
    (roughness as unknown as Node<'float'>).smoothstep(
      PARAMETRY_SSR.gladka,
      PARAMETRY_SSR.chropowata,
    ),
  );
  return max(metalness as unknown as Node<'float'>, gladkosc.mul(PARAMETRY_SSR.silaSzkla));
}

type Przebieg = {
  setMRT(m: unknown): unknown;
  getTexture(nazwa: string): { type: number };
  getTextureNode(nazwa: string): Node<'vec4'>;
};

/** Włącza MRT w przebiegu sceny i zwraca węzły do odczytu normalnych, koloru bazowego i materiału. */
export function wlaczMrt(przebieg: Przebieg): WejsciaMrt {
  przebieg.setMRT(
    mrt({
      output,
      normal: vec4(packNormalToRGB(normalView), roughness),
      material: vec4(diffuseColor.rgb, odbijalnosc()),
    }),
  );
  // 8 bitów na kanał wystarcza (normalne, szorstkość, kolor bazowy) i oszczędza przepustowość pamięci.
  przebieg.getTexture('normal').type = UnsignedByteType;
  przebieg.getTexture('material').type = UnsignedByteType;
  const normal = przebieg.getTextureNode('normal');
  const material = przebieg.getTextureNode('material');
  const probkuj = normal as unknown as { sample(uv: Node<'vec2'>): Node<'vec4'> };
  return {
    normalne: sample((uv: Node<'vec2'>) =>
      unpackRGBToNormal(probkuj.sample(uv).rgb),
    ) as unknown as Node<'vec3'>,
    albedo: material.rgb,
    szorstkosc: normal.a,
    odbijalnosc: material.a,
  };
}

export interface WynikSsgi {
  /** Okluzja otoczenia po odszumieniu (1 — brak zasłonięcia). */
  zasloniecie: Node<'float'>;
  /** Światło odbite (liniowo, bez koloru bazowego) po odszumieniu. */
  swiatlo: Node<'vec3'>;
  doZwolnienia: { dispose(): void }[];
}

/** Czy backend potrafi SSGI (WebGPU potrzebuje formatu rg11b10ufloat jako celu rysowania). */
export function ssgiDostepne(renderer: WebGPURenderer): boolean {
  const backend = renderer.backend as { isWebGPUBackend?: boolean };
  return backend.isWebGPUBackend !== true || renderer.hasFeature('rg11b10ufloat-renderable');
}

/**
 * SSGI w połowie rozdzielczości (biblioteka nie ma `resolutionScale`): światło odbite jest gładkie,
 * a koszt (próbkowanie horyzontu + odszumianie) spada czterokrotnie. Bufory głębi i normalnych
 * zostają w pełnej rozdzielczości — wszystko inne w węźle liczy się w UV, więc wystarczy zmniejszyć
 * rozmiar, który węzeł dostaje od `updateBefore` (`setSize` z rozmiarem bufora rysowania).
 */
function zmniejszSsgi(ssgi: SSGINode, skala: number): void {
  const wezel = ssgi as unknown as { setSize(szerokosc: number, wysokosc: number): void };
  const pelny = wezel.setSize.bind(ssgi);
  wezel.setSize = (szerokosc, wysokosc) =>
    pelny(Math.max(1, Math.round(szerokosc * skala)), Math.max(1, Math.round(wysokosc * skala)));
}

export function zbudujSsgi(
  kolor: Node<'vec4'>,
  glebia: Node<'vec4'>,
  we: WejsciaMrt,
  kamera: Camera,
): WynikSsgi {
  const ssgi = new SSGINode(
    convertToTexture(kolor) as never,
    glebia as never,
    we.normalne as never,
    kamera as never,
  );
  zmniejszSsgi(ssgi, PARAMETRY_SSGI.skala);
  // Bez filtra czasowego (TRAA): szum usuwa przestrzenny denoise, więc jedna klatka jest zbieżna.
  ssgi.useTemporalFiltering = false;
  ssgi.sliceCount.value = PARAMETRY_SSGI.warstwy;
  ssgi.stepCount.value = PARAMETRY_SSGI.kroki;
  ssgi.radius.value = PARAMETRY_SSGI.promien;
  ssgi.thickness.value = PARAMETRY_SSGI.grubosc;
  ssgi.giIntensity.value = PARAMETRY_SSGI.gi;
  ssgi.aoIntensity.value = PARAMETRY_SSGI.ao;
  ssgi.useScreenSpaceSampling.value = false;
  const ao = denoise(ssgi.getAONode(), glebia, we.normalne, kamera);
  const gi = denoise(ssgi.getGINode(), glebia, we.normalne, kamera);
  return {
    zasloniecie: (ao as unknown as Node<'vec4'>).r,
    swiatlo: (gi as unknown as Node<'vec4'>).rgb,
    doZwolnienia: [ssgi, ao, gi],
  };
}

export interface WynikSsr {
  /** Dodawane do koloru sceny (liniowo). */
  odbicie: Node<'vec3'>;
  doZwolnienia: { dispose(): void }[];
}

export function zbudujSsr(
  kolor: Node<'vec4'>,
  glebia: Node<'vec4'>,
  we: WejsciaMrt,
  kamera: Camera,
): WynikSsr {
  const odbicia = ssr(kolor, glebia, we.normalne, {
    metalnessNode: we.odbijalnosc,
    roughnessNode: we.szorstkosc,
    camera: kamera,
  } as never);
  odbicia.resolutionScale = PARAMETRY_SSR.skala;
  odbicia.maxDistance.value = PARAMETRY_SSR.zasieg;
  odbicia.thickness.value = PARAMETRY_SSR.grubosc;
  odbicia.quality.value = PARAMETRY_SSR.jakosc;
  odbicia.intensity.value = PARAMETRY_SSR.sila;
  return {
    // Maska w pełnej rozdzielczości: wynik SSR jest liczony w połowie rozdzielczości i rozmywany, więc
    // bez niej odbicie „wylewałoby się” na sąsiadów odbijającego piksela (ramy okien, krawędzie szyb).
    odbicie: (odbicia.getTextureNode() as unknown as Node<'vec4'>).rgb.mul(
      we.odbijalnosc.greaterThan(0.02).select(1, 0),
    ),
    doZwolnienia: [odbicia],
  };
}
