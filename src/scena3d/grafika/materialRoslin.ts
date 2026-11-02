import { DoubleSide } from 'three';
import { MeshLambertNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute,
  clamp,
  fract,
  mix,
  positionGeometry,
  positionLocal,
  positionWorld,
  select,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  vec3,
  vec4,
  cameraPosition,
} from 'three/tsl';
import { zastosujPowierzchnie } from './materialPowierzchni';
import { AMPLITUDA_WIATRU, PARAMETRY_KORONY, type RodzajKorony } from './roslinnosc';

/**
 * Materiały roślinności (E9-04, węzły TSL): korona drzewa i krzewu z dwoma poziomami szczegółu
 * w jednym wywołaniu rysowania, indywidualnym kształtem z id obiektu i ruchem na wietrze.
 *
 * Atrybuty (geometria `InstancedMesh` korony, patrz `Instancje.tsx`):
 * - wierzchołek: `plat` (0 — rdzeń, 1… — płaty) i `srodekPlata` (układ jednostkowy);
 * - instancja: `instSkalaLod` (skala osi w metrach, w — LOD: 0 daleko, 1 blisko)
 *   i `instLosowe` (ziarna a, b, faza wiatru, odcień).
 * Pozycję liczymy względem pozycji już zinstancjonowanej: `positionLocal + skala · (pU − p)`, gdzie
 * `p` to wierzchołek jednostkowy, a `pU` ten sam wierzchołek po LOD i indywidualizacji płata.
 */

/**
 * Węzły TSL traktujemy luźno (jak w `materialPowierzchni.ts`): typy `three/tsl` nie wyrażają
 * mieszania skalarów i wektorów w wyrażeniach, które w TSL są poprawne.
 */
type Arg = W | number | string;
interface W {
  (...a: Arg[]): W;
  readonly add: W;
  readonly sub: W;
  readonly mul: W;
  readonly div: W;
  readonly greaterThan: W;
  readonly x: W;
  readonly y: W;
  readonly z: W;
  readonly w: W;
  readonly xyz: W;
  readonly xz: W;
  value: number;
}
interface Tsl {
  attribute: W;
  clamp: W;
  fract: W;
  mix: W;
  select: W;
  sin: W;
  smoothstep: W;
  transformNormalToView: W;
  uniform: W;
  vec3: W;
  vec4: W;
  positionGeometry: W;
  positionLocal: W;
  positionWorld: W;
  cameraPosition: W;
}
const t = {
  attribute,
  clamp,
  fract,
  mix,
  select,
  sin,
  smoothstep,
  transformNormalToView,
  uniform,
  vec3,
  vec4,
  positionGeometry,
  positionLocal,
  positionWorld,
  cameraPosition,
} as unknown as Tsl;

/** Wspólne wartości wiatru (uniformy): czas w sekundach i siła 0…1. Aktualizuje je `Wiatr.tsx`. */
export const WIATR = {
  czas: t.uniform(0),
  sila: t.uniform(0),
};

/**
 * Mnożnik koloru trawy terenu i kępek: łaty jaśniejsze (cieplejsze) i ciemniejsze (chłodniejsze)
 * o ok. ±10% w skali kilku metrów. Cztery `sin` (dwa zagnieżdżone) — pole jest liczone dla każdego
 * piksela terenu, a na renderowaniu programowym `sin` jest drogi.
 */
export function wariacjaTrawy(xz: W): W {
  const n = t
    .sin(xz.x.mul(0.21).add(t.sin(xz.y.mul(0.17)).mul(1.9)))
    .mul(t.sin(xz.y.mul(0.19).add(t.sin(xz.x.mul(0.13)).mul(1.6))));
  return t.vec3(n.mul(0.11).add(1), n.mul(0.08).add(1), n.mul(-0.07).add(1));
}

/** Wariacja trawy w pozycji świata (m); do `mnoznik` powierzchni terenu i kępek. */
export const makroTerenu = (): W => wariacjaTrawy(t.positionWorld.xz);

function wezelPozycji(rodzaj: RodzajKorony, zWiatrem: boolean): W {
  const par = PARAMETRY_KORONY[rodzaj];
  const skalaLod = t.attribute('instSkalaLod', 'vec4');
  const los = t.attribute('instLosowe', 'vec4');
  const plat = t.attribute('plat', 'float');
  const srodekPlata = t.attribute('srodekPlata', 'vec3');
  const p = t.positionGeometry;
  const jestPlat = plat.greaterThan(0.5);
  // Skrót bez `sin` (hash11 Dave'a Hoskinsa): tani na procesorze i na GPU, wynik 0…1.
  const skrot = (n: W) => {
    const a = t.fract(n.mul(0.1031));
    const b = a.mul(a.add(33.33));
    return t.fract(b.mul(b.add(b)));
  };
  const h1 = skrot(los.x.mul(17.1).add(los.y.mul(31.7)).add(plat.mul(7.7)));
  const h2 = skrot(los.y.mul(26.5).add(los.x.mul(18.3)).add(plat.mul(3.9)));
  const skala = t.mix(par.sk[0], par.sk[1], h1);
  const przesuniecie = t.mix(par.pm[0], par.pm[1], h2);
  const platBlisko = srodekPlata.mul(przesuniecie).add(p.sub(srodekPlata).mul(skala));
  const rdzenBlisko = t.vec3(p.x.mul(par.rdzenXz), p.y.mul(par.rdzenY), p.z.mul(par.rdzenXz));
  const blisko = t.select(jestPlat, platBlisko, rdzenBlisko);
  // Daleko płaty zwijają się do punktu: trójkąty zerowe, rdzeń to siatka bazowa 1:1.
  const daleko = t.select(jestPlat, t.vec3(0, 0, 0), p);
  const pU = t.mix(daleko, blisko, skalaLod.w);
  let delta = skalaLod.xyz.mul(pU.sub(p));
  if (zWiatrem) {
    // Wysokość w koronie liczymy z pU: zwinięte płaty mają wspólny punkt, więc wspólny ruch.
    const wys = t.clamp(pU.y.mul(par.wA).add(par.wB), 0, 1);
    const amp = WIATR.sila.mul(skalaLod.y).mul(AMPLITUDA_WIATRU).mul(wys.mul(wys));
    const f1 = t.sin(WIATR.czas.mul(1.9).add(los.z));
    const f2 = t.sin(WIATR.czas.mul(1.4).add(los.z.mul(1.7)).add(1.3));
    delta = delta.add(t.vec3(f1.mul(amp), 0, f2.mul(amp).mul(0.7)));
  }
  return t.positionLocal.add(delta);
}

/** Odcień drzewa z `instLosowe.w`: od chłodniejszego i ciemniejszego do cieplejszego i jaśniejszego. */
const odcienKorony = (): W =>
  t.mix(t.vec3(0.88, 0.95, 0.84), t.vec3(1.1, 1.05, 0.92), t.attribute('instLosowe', 'vec4').w);

const materialy = new Map<RodzajKorony, MeshStandardNodeMaterial>();

/**
 * Materiał korony danego rodzaju (jeden na rodzaj, tworzony przy pierwszym użyciu): powierzchnie PBR
 * jak w `MATERIAL_MODELI` + pozycja z LOD, indywidualizacji i wiatru; cień bez wiatru
 * (`castShadowPositionNode` — mapa cieni jest statyczna i nie może zapamiętać chwilowego wychylenia).
 */
export function materialKorony(rodzaj: RodzajKorony): MeshStandardNodeMaterial {
  let m = materialy.get(rodzaj);
  if (m) return m;
  m = zastosujPowierzchnie(new MeshStandardNodeMaterial({ vertexColors: true }), {
    srodowisko: true,
    mnoznik: odcienKorony,
  });
  m.positionNode = wezelPozycji(rodzaj, true) as never;
  m.castShadowPositionNode = wezelPozycji(rodzaj, false) as never;
  materialy.set(rodzaj, m);
  return m;
}

/**
 * Współczynnik zanikania kępek trawy z odległością od kamery (1 blisko, 0 od `promien` metrów):
 * kępki kurczą się do ziemi, więc przy wymianie zestawu (ruch pieszego) nic nie „wyskakuje”.
 */
export function zanikTrawy(promien: number): W {
  const d = t.positionLocal.xz.sub(t.cameraPosition.xz);
  const odleglosc = d.x.mul(d.x).add(d.y.mul(d.y));
  // smoothstep wymaga rosnących krawędzi, więc odwracamy wynik.
  return t
    .smoothstep(promien * promien * 0.36, promien * promien, odleglosc)
    .mul(-1)
    .add(1);
}

const materialyTrawy = new Map<number, MeshLambertNodeMaterial>();

/**
 * Materiał kępek trawy (E9-04) dla promienia zanikania `promien` (m): kolor wierzchołka (nasada
 * ciemna, czubek jasny) × makro szum koloru terenu, dwustronny, tylko światło rozproszone (Lambert:
 * źdźbła nie mają odblasku, a ich cieniowanie jest tańsze od PBR — liczą się tysiące kępek), z normalną skierowaną w górę
 * (jak teren — kępki nie świecą inaczej niż podłoże), kołysanie na wietrze rosnące z wysokością
 * źdźbła i zanikanie z odległością od kamery (kępki kurczą się do ziemi).
 */
export function materialTrawy(promien: number): MeshLambertNodeMaterial {
  let m = materialyTrawy.get(promien);
  if (m) return m;
  m = new MeshLambertNodeMaterial({ vertexColors: true, side: DoubleSide });
  m.colorNode = t.vec4(wariacjaTrawy(t.positionWorld.xz), 1) as never;
  m.normalNode = t.transformNormalToView(t.vec3(0, 1, 0)) as never;
  const p = t.positionLocal;
  const wys = t.clamp(t.positionGeometry.y.mul(4), 0, 1);
  const ruch = WIATR.sila
    .mul(t.sin(WIATR.czas.mul(2.1).add(p.x.mul(0.9)).add(p.z.mul(0.7))))
    .mul(0.045)
    .mul(wys.mul(wys));
  m.positionNode = t.vec3(
    p.x.add(ruch),
    p.y.mul(zanikTrawy(promien)),
    p.z.add(ruch.mul(0.6)),
  ) as never;
  materialyTrawy.set(promien, m);
  return m;
}
