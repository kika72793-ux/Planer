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
  type Texture,
} from 'three';
import type { MeshStandardNodeMaterial } from 'three/webgpu';
import {
  attribute,
  cameraViewMatrix,
  clamp,
  materialColor,
  materialEmissive,
  mix,
  normalize,
  normalView,
  pmremTexture,
  normalWorld,
  positionWorld,
  texture,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from 'three/tsl';
import { emisjaRodzaju, LICZBA_RODZAJOW, RODZAJE } from './powierzchnie';
import { generujTekstury, ROZMIAR_TEKSTURY } from './tekstury';
import { znacznik } from '@/scena3d/znaczniki';

/**
 * Materiał powierzchni (E9-01, przeniesiony na węzły TSL w E9-08): mapowanie trójpłaszczyznowe
 * (triplanar) we współrzędnych świata (metry ÷ skala rodzaju), więc bez UV i bez rozciągania na
 * dowolnie obróconych bryłach. Kolor wierzchołka zostaje barwą (mnożymy go przez szczegół),
 * dlatego zaznaczanie i instancje działają bez zmian. Jedna wspólna, leniwie tworzona
 * `DataArrayTexture` (warstwa = rodzaj).
 *
 * Tryb szczegółu: 0 — wygląd sprzed E9-01 (węzły usunięte, shader bez próbkowania tekstury),
 * 1 — szczegół jasności + roughness/metalness rodzaju, 2 — dodatkowo normalna. Zmiana trybu
 * przebudowuje węzły zarejestrowanych materiałów (jednorazowa rekompilacja shadera).
 */
export type TrybSzczegolu = 0 | 1 | 2;

/** Pusta warstwa (1×1×rodzaje) do czasu wygenerowania właściwej tekstury. */
function pustaTekstura(): DataArrayTexture {
  const t = new DataArrayTexture(
    new Uint8Array(4 * LICZBA_RODZAJOW).fill(128),
    1,
    1,
    LICZBA_RODZAJOW,
  );
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.needsUpdate = true;
  return t;
}

let tekstura: DataArrayTexture | null = null;
let zastepcza: DataArrayTexture | null = null;
let tryb: TrybSzczegolu = 0;
const materialy = new Set<MeshStandardNodeMaterial>();
/** Dodatkowy mnożnik koloru materiału (np. odcień drzewa, łaty trawy), niezależny od trybu szczegółu. */
const mnozniki = new WeakMap<MeshStandardNodeMaterial, () => W>();
/** Nakładka koloru (np. zdjęcie terenu, E11-03c): vec4 (rgb, waga) mieszany z kolorem powierzchni. */
const nakladki = new WeakMap<MeshStandardNodeMaterial, () => W>();

const parametry = uniformArray(
  RODZAJE.map((r) => new Vector4(r.roughness, r.metalness, r.skalaM, r.normalna)),
  'vec4',
);

/** Moc światła własnego rodzaju (x) — tylko rodzaje z `emisja` (świecące okna, lampa), reszta 0. */
const emisje = uniformArray(
  RODZAJE.map((r) => new Vector4(emisjaRodzaju(r), 0, 0, 0)),
  'vec4',
);

/**
 * Noc (E9-10): 0 — dzień, 1 — słońce pod horyzontem. Mnoży emisję rodzajów z `emisja`, więc w dzień nic
 * nie świeci. Ustawia ją `SwiatloNocne` (komponent sceny); jedna wartość dla wszystkich materiałów.
 */
export const SWIATLO_NOCNE = uniform(0);

/** Barwa światła własnego (liniowe RGB): ciepłe światło żarówki / LED 2700 K. */
export const BARWA_SWIATLA_NOCNEGO = [1, 0.5, 0.15] as const;

/**
 * Węzły TSL traktujemy luźno (`W`): typy `three/tsl` nie wyrażają mieszania skalarów i wektorów
 * w wyrażeniach, które w TSL są poprawne.
 */
type Arg = W | number | string | DataArrayTexture;
interface W {
  (...a: Arg[]): W;
  readonly add: W;
  readonly sub: W;
  readonly mul: W;
  readonly div: W;
  readonly pow: W;
  readonly abs: W;
  readonly floor: W;
  readonly toInt: W;
  readonly element: W;
  readonly depth: W;
  readonly x: W;
  readonly y: W;
  readonly z: W;
  readonly w: W;
  readonly r: W;
  readonly g: W;
  readonly b: W;
  readonly a: W;
  readonly rgb: W;
  readonly xyz: W;
  readonly xy: W;
  readonly xz: W;
  readonly zy: W;
}
const tsl = {
  attribute,
  texture,
  vec3,
  vec4,
  clamp,
  normalize,
  pmremTexture,
  mix,
} as unknown as Record<
  'attribute' | 'texture' | 'vec3' | 'vec4' | 'clamp' | 'normalize' | 'pmremTexture' | 'mix',
  W
>;
const wezelTsl = {
  normalWorld,
  normalView,
  positionWorld,
  materialColor,
  materialEmissive,
  cameraViewMatrix,
  parametry,
  emisje,
  swiatloNocne: SWIATLO_NOCNE,
} as unknown as Record<
  | 'normalWorld'
  | 'normalView'
  | 'positionWorld'
  | 'materialColor'
  | 'materialEmissive'
  | 'cameraViewMatrix'
  | 'parametry'
  | 'emisje'
  | 'swiatloNocne',
  W
>;

/** Węzły szczegółu dla trybu 1–2: kolor×, roughness, metalness, normalna (widoku). */
function wezly(t: TrybSzczegolu, bazowaTekstura: DataArrayTexture) {
  const pow = tsl.attribute('powierzchnia', 'float');
  const warstwa = pow.add(0.5).floor().toInt();
  const par = wezelTsl.parametry.element(warstwa);
  const skala = par.z;
  const w = wezelTsl.normalWorld.abs().pow(4);
  const tw = w.div(w.x.add(w.y).add(w.z).add(1e-5));
  const poz = wezelTsl.positionWorld;
  const probka = (uv: W): W => tsl.texture(bazowaTekstura, uv).depth(warstwa);
  const tx = probka(poz.zy.div(skala));
  const ty = probka(poz.xz.div(skala));
  const tz = probka(poz.xy.div(skala));
  const tm = tx.mul(tw.x).add(ty.mul(tw.y)).add(tz.mul(tw.z));
  const kolor = tsl.vec4(wezelTsl.materialColor.rgb.mul(tsl.clamp(tm.r.mul(2), 0, 2)), 1);
  const roughness = tsl.clamp(par.x.mul(tm.g.mul(0.8).add(0.6)), 0.04, 1);
  const metalness = par.y;
  let normalna: W | null = null;
  if (t === 2) {
    const v = tsl.vec3;
    const pol = (a: W) => a.sub(0.5);
    const pert = v(0, pol(tx.a), pol(tx.b))
      .mul(tw.x)
      .add(v(pol(ty.b), 0, pol(ty.a)).mul(tw.y))
      .add(v(pol(tz.b), pol(tz.a), 0).mul(tw.z));
    const pertWidok = wezelTsl.cameraViewMatrix.mul(tsl.vec4(pert, 0)).xyz;
    normalna = tsl.normalize(wezelTsl.normalView.sub(pertWidok.mul(par.w)));
  }
  return { kolor, roughness, metalness, normalna };
}

/**
 * Oświetlenie obrazem (E9-02) dostają tylko materiały zarejestrowane z `srodowisko: true`
 * (modele: szyby, blacha, metal), przez `material.envNode`, a nie `scene.environment`: tryb
 * PBR z mapą środowiska to ok. +50% czasu klatki na programowym GL, a teren zajmuje większość
 * pikseli i nie potrzebuje odbić (ambient daje mu światło półkuli).
 */
let wezelPmrem: W | null = null;
let teksturaSrodowiska: Texture | null = null;
const zSrodowiskiem = new Set<MeshStandardNodeMaterial>();
/** Materiały ze światłem własnym rodzajów nocą (modele budynków i ich zaznaczenie). */
const zSwieceniem = new Set<MeshStandardNodeMaterial>();

/**
 * Emisja materiału: własna emisja materiału (np. fiolet zaznaczenia) + światło własne rodzaju powierzchni
 * (indeks z atrybutu `powierzchnia`) × noc × ciepła barwa. Nie zależy od trybu szczegółu.
 */
function wezelSwiecenia(): W {
  const warstwa = tsl.attribute('powierzchnia', 'float').add(0.5).floor().toInt();
  const moc = wezelTsl.emisje.element(warstwa).x.mul(wezelTsl.swiatloNocne);
  return wezelTsl.materialEmissive.add(tsl.vec3(...BARWA_SWIATLA_NOCNEGO).mul(moc));
}

function zastosujSrodowisko(m: MeshStandardNodeMaterial): void {
  m.envNode = wezelPmrem as never;
  m.needsUpdate = true;
}

/**
 * Ustawia mapę PMREM nieba jako środowisko modeli (`null` — brak środowiska). Zmiana samej
 * tekstury nie rekompiluje shaderów; pierwsze ustawienie i wyłączenie — tak.
 */
export function ustawSrodowisko(tekstura: Texture | null): void {
  if (tekstura === teksturaSrodowiska) return;
  const bylo = wezelPmrem !== null;
  teksturaSrodowiska = tekstura;
  if (tekstura === null) {
    wezelPmrem = null;
  } else if (wezelPmrem === null) {
    wezelPmrem = tsl.pmremTexture(tekstura as never);
  } else {
    (wezelPmrem as unknown as { value: Texture }).value = tekstura;
  }
  if (bylo !== (wezelPmrem !== null)) for (const m of zSrodowiskiem) zastosujSrodowisko(m);
}

function przebuduj(m: MeshStandardNodeMaterial): void {
  const mnoznik = mnozniki.get(m);
  if (tryb === 0) {
    // Bez szczegółu kolor to nadal kolor wierzchołka; jedynie mnożnik (jeśli jest) zostaje.
    m.colorNode = mnoznik
      ? (tsl.vec4(wezelTsl.materialColor.rgb.mul(mnoznik()), 1) as never)
      : null;
    m.roughnessNode = null;
    m.metalnessNode = null;
    m.normalNode = null;
  } else {
    if (!zastepcza) zastepcza = pustaTekstura();
    const w = wezly(tryb, tekstura ?? zastepcza);
    m.colorNode = (mnoznik ? tsl.vec4(w.kolor.rgb.mul(mnoznik()), 1) : w.kolor) as never;
    m.roughnessNode = w.roughness as never;
    m.metalnessNode = w.metalness as never;
    m.normalNode = w.normalna as never;
  }
  const nakladka = nakladki.get(m);
  if (nakladka) {
    const baza = (m.colorNode ?? wezelTsl.materialColor) as unknown as W;
    const n = nakladka();
    m.colorNode = tsl.vec4(tsl.mix(baza.rgb, n.rgb, n.a), 1) as never;
  }
  m.emissiveNode = zSwieceniem.has(m) ? (wezelSwiecenia() as never) : null;
  m.needsUpdate = true;
}

/** Ustawia tryb szczegółu; teksturę generuje dopiero przy pierwszym trybie > 0. */
export function ustawSzczegol(nowy: TrybSzczegolu): void {
  if (nowy > 0 && !tekstura) {
    znacznik('tekstury-start');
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
    znacznik('tekstury-koniec');
  }
  if (nowy === tryb) return;
  tryb = nowy;
  for (const m of materialy) przebuduj(m);
}

/** Zwalnia teksturę GPU (przy zamknięciu sceny); kolejny tryb > 0 wygeneruje ją od nowa. */
export function zwolnijTekstury(): void {
  tekstura?.dispose();
  tekstura = null;
  zastepcza?.dispose();
  zastepcza = null;
  if (tryb !== 0) {
    tryb = 0;
    for (const m of materialy) przebuduj(m);
  }
}

/** Stały indeks rodzaju we wszystkich wierzchołkach (np. teren) — atrybut `powierzchnia`. */
export function dodajPowierzchnie(g: BufferGeometry, indeks: number): void {
  const n = g.getAttribute('position').count;
  g.setAttribute('powierzchnia', new BufferAttribute(new Float32Array(n).fill(indeks), 1));
}

/** Opcje rejestracji materiału w bibliotece powierzchni. */
export interface OpcjePowierzchni {
  /** Materiał dostaje oświetlenie obrazem z nieba (szyby, metal, zieleń). */
  srodowisko?: boolean;
  /**
   * Materiał pokazuje światło własne rodzajów powierzchni nocą (`emisja` w `RODZAJE`, uniform
   * `SWIATLO_NOCNE`; E9-10). Geometria musi mieć atrybut `powierzchnia`.
   */
  swiecenie?: boolean;
  /**
   * Mnożnik koloru (węzeł TSL vec3) nakładany na kolor powierzchni w każdym trybie szczegółu — np.
   * odcień drzewa z id obiektu albo makro szum koloru trawy (E9-04). Fabryka jest wołana przy
   * każdej przebudowie węzłów materiału.
   */
  mnoznik?: () => unknown;
  /**
   * Nakładka koloru (węzeł vec4: rgb i waga w `a`) mieszana z kolorem powierzchni po szczególe i mnożniku —
   * zdjęcie terenu (E11-03c). Bez niej materiał jak dotąd.
   */
  nakladka?: () => unknown;
}

/**
 * Rejestruje materiał węzłowy w bibliotece powierzchni: dostaje węzły zgodne z bieżącym trybem
 * szczegółu. Geometria musi mieć atrybut `powierzchnia`. Zwraca funkcję wyrejestrowującą (nie
 * zwalnia materiału) — komponent rejestruje w efekcie, a wyrejestrowuje w jego sprzątaniu, więc
 * podwójny montaż efektów (StrictMode) nie zostawia materiału w użyciu poza rejestrem.
 */
export function zarejestrujPowierzchnie(
  material: MeshStandardNodeMaterial,
  opcje: OpcjePowierzchni = {},
): () => void {
  materialy.add(material);
  if (opcje.mnoznik) mnozniki.set(material, opcje.mnoznik as () => W);
  if (opcje.nakladka) nakladki.set(material, opcje.nakladka as () => W);
  if (opcje.swiecenie) zSwieceniem.add(material);
  przebuduj(material);
  if (opcje.srodowisko) {
    zSrodowiskiem.add(material);
    if (wezelPmrem) zastosujSrodowisko(material);
  }
  return () => {
    materialy.delete(material);
    zSrodowiskiem.delete(material);
    zSwieceniem.delete(material);
    mnozniki.delete(material);
    nakladki.delete(material);
  };
}

/**
 * Rejestruje materiał na stałe (materiały modułowe) i zwraca ten sam materiał; jego `dispose`
 * wyrejestrowuje go przed zwolnieniem. Materiały komponentów — `zarejestrujPowierzchnie` w efekcie.
 */
export function zastosujPowierzchnie<M extends MeshStandardNodeMaterial>(
  material: M,
  opcje: OpcjePowierzchni = {},
): M {
  const wyrejestruj = zarejestrujPowierzchnie(material, opcje);
  const zwolnij = material.dispose.bind(material);
  material.dispose = () => {
    wyrejestruj();
    zwolnij();
  };
  return material;
}
