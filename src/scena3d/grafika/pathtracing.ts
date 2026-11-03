import type { HemisphereLight, InstancedMesh, PerspectiveCamera } from 'three';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Matrix3,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  Scene,
  Vector3,
  WebGLRenderer,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import {
  kafelki,
  kolejnaLiczbaKafelkow,
  materialFoto,
  natezenieNieba,
  polacz,
  trojkatyWgRodzaju,
  zbierzTrojkaty,
  type InfoFotorealizmu,
  type PamiecFotorealizmu,
} from '@/scena3d/fotorealizm';
import { kadrZdjecia } from '@/scena3d/prezentacja';

/**
 * Zdjęcie fotorealistyczne (E9-07, część 1–3): śledzenie ścieżek promieni z `three-gpu-pathtracer`
 * (WebGL2). Osobny kawałek JS — ani start, ani `Scena3D` go nie zawierają; doczytuje się po „Rozpocznij”.
 *
 * Główny renderer sceny to `WebGPURenderer`, a śledzenie ścieżek działa na `WebGLRenderer`, więc na czas
 * zdjęcia powstaje OSOBNY, tymczasowy renderer z niewidocznym płótnem. Scena jest kopiowana:
 *  - modele i teren: trójkąty (po zastosowaniu macierzy świata, także każda instancja `InstancedMesh`)
 *    dzielone na rodzaje powierzchni (atrybut `powierzchnia`, `RODZAJE`) — jeden `MeshPhysicalMaterial` na
 *    rodzaj (szorstkość i metaliczność z tabeli, szyba przezroczysta), kolor z atrybutu `color`. Geometrii
 *    nie można współdzielić z głównym rendererem (kopie danych w rodzajach), ale nigdy nie trafiają one na GPU
 *    głównego renderera i są zwalniane razem z sesją;
 *  - bez tekstur (wzory trójpłaszczyznowe E9-01 są węzłami TSL, których `WebGLRenderer` nie wykona): kolor
 *    i szorstkość, bez normalnych i bez emisji nocnej; linie, podkłady i cienie rastrowe pomijane;
 *  - słońce (kierunek, kolor, natężenie) i światło półkuli z kopii sceny; niebo to gradient jako tło
 *    i oświetlenie obrazem (`GradientEquirectTexture`), bez tarczy słońca.
 * Próbki liczą się po kawałku w pętli `requestAnimationFrame` (liczba kafelków na klatkę dopasowuje się do
 * płynności interfejsu), a po zakończeniu lub anulowaniu renderer, cele, tekstury BVH i kontekst są zwalniane.
 */

/** Najwięcej trójkątów w kopii sceny (zabezpieczenie pamięci i czasu budowy BVH). */
export const MAKS_TROJKATOW = 4_000_000;
/** Co ile ms odświeżamy podgląd w panelu. */
const ODSTEP_PODGLADU_MS = 600;
/** Najdłuższy bok podglądu (px). */
const BOK_PODGLADU = 640;

const W_BIELI = '#ffffff';

export interface WejscieFotorealizmu {
  /** Scena główna (R3F): nie jest zmieniana. */
  scena: Object3D;
  kamera: PerspectiveCamera;
  szerokosc: number;
  wysokosc: number;
  /** Docelowa liczba próbek na piksel. */
  cel: number;
  toneMapping: number;
  ekspozycja: number;
  /** Płótno podglądu w panelu (opcjonalne). */
  podglad: HTMLCanvasElement | null;
  /** Wołane przy każdej zmianie fazy, liczby próbek i pamięci; nie częściej niż co klatkę. */
  naPostep: (info: InfoFotorealizmu) => void;
}

export interface SesjaFotorealizmu {
  /** Kończy próbkowanie, zwraca PNG i zwalnia wszystko. Odrzuca, gdy nie ma jeszcze żadnej próbki. */
  zatrzymajIZapisz(): Promise<Blob>;
  /** Przerywa i zwalnia wszystko (wolno wołać wielokrotnie). */
  anuluj(): void;
  /** Rozwiązuje się, gdy osiągnięto docelową liczbę próbek (pętla stoi, obraz czeka na zapis). */
  osiagnietoCel: Promise<void>;
}

// ---------------------------------------------------------------------------------------------
// Kopia sceny

interface Zbieracz {
  pozycje: Float32Array[];
  normalne: Float32Array[];
  kolory: Float32Array[];
}

const wektor = new Vector3();

function wartosci(atrybut: BufferAttribute | undefined, rozmiar: number): Float32Array | null {
  if (!atrybut) return null;
  const n = atrybut.count;
  if (
    !(atrybut as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute
  ) {
    const tablica = atrybut.array;
    if (tablica instanceof Float32Array && atrybut.itemSize === rozmiar) return tablica;
  }
  const wynik = new Float32Array(n * rozmiar);
  for (let i = 0; i < n; i++) {
    wynik[i * rozmiar] = atrybut.getX(i);
    if (rozmiar > 1) wynik[i * rozmiar + 1] = atrybut.getY(i);
    if (rozmiar > 2) wynik[i * rozmiar + 2] = atrybut.getZ(i);
  }
  return wynik;
}

/** Atrybut `color` (3 lub 4 liczby) → RGBA; brak → biel; mnożone przez kolor materiału i kolor instancji. */
function koloryRgba(
  g: BufferGeometry,
  n: number,
  material: Material,
): { rgba: Float32Array; baza: Color } {
  const rgba = new Float32Array(n * 4).fill(1);
  const atrybut = g.getAttribute('color') as BufferAttribute | undefined;
  if (atrybut) {
    for (let i = 0; i < n; i++) {
      rgba[4 * i] = atrybut.getX(i);
      rgba[4 * i + 1] = atrybut.getY(i);
      rgba[4 * i + 2] = atrybut.getZ(i);
    }
  }
  const kolor = (material as { color?: Color }).color;
  return { rgba, baza: kolor instanceof Color ? kolor : new Color(1, 1, 1) };
}

function czyStandardowy(m: Material): boolean {
  const x = m as unknown as Record<string, unknown>;
  return x['isMeshStandardMaterial'] === true || x['isMeshStandardNodeMaterial'] === true;
}

/** Dodaje trójkąty jednego `Mesh` (każdą instancję osobno) do zbieraczy rodzajów. */
function dodajSiatke(
  mesh: Mesh,
  material: Material,
  zbieracze: Map<number, Zbieracz>,
  licznik: { trojkaty: number },
): void {
  const zrodlo = mesh.geometry;
  if (
    !zrodlo.getAttribute('position') ||
    (zrodlo as { isInstancedBufferGeometry?: boolean }).isInstancedBufferGeometry
  )
    return;
  const g = zrodlo.index ? zrodlo.toNonIndexed() : zrodlo;
  const n = g.getAttribute('position').count;
  const trojkaty = Math.floor(n / 3);
  const instancje = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh).count : 1;
  if (trojkaty === 0 || instancje === 0) return;
  if (licznik.trojkaty + trojkaty * instancje > MAKS_TROJKATOW) {
    console.warn('Fotorealizm: pominięto siatkę — za dużo trójkątów');
    return;
  }

  const pozycje = wartosci(g.getAttribute('position') as BufferAttribute, 3);
  if (!pozycje) return;
  let normalne = wartosci(g.getAttribute('normal') as BufferAttribute | undefined, 3);
  if (!normalne) {
    const kopia = g === zrodlo ? zrodlo.clone() : g;
    kopia.computeVertexNormals();
    normalne = wartosci(kopia.getAttribute('normal') as BufferAttribute, 3);
  }
  if (!normalne) return;
  const rodzaje = wartosci(g.getAttribute('powierzchnia') as BufferAttribute | undefined, 1);
  const { rgba, baza } = koloryRgba(g, n, material);
  const wgRodzaju = trojkatyWgRodzaju(rodzaje, trojkaty);

  const macierz = new Matrix4();
  const normalna = new Matrix3();
  const instancja = new Matrix4();
  const instancjaKolor = new Color();
  const zInstanc = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh) : null;
  for (let k = 0; k < instancje; k++) {
    macierz.copy(mesh.matrixWorld);
    if (zInstanc) {
      zInstanc.getMatrixAt(k, instancja);
      macierz.multiply(instancja);
      if (zInstanc.instanceColor) zInstanc.getColorAt(k, instancjaKolor);
      else instancjaKolor.setRGB(1, 1, 1);
    } else instancjaKolor.setRGB(1, 1, 1);
    normalna.getNormalMatrix(macierz);

    for (const [rodzaj, lista] of wgRodzaju) {
      const poz = zbierzTrojkaty(pozycje, 3, lista);
      const nor = zbierzTrojkaty(normalne, 3, lista);
      const kol = zbierzTrojkaty(rgba, 4, lista);
      for (let i = 0; i < poz.length; i += 3) {
        wektor.set(poz[i] ?? 0, poz[i + 1] ?? 0, poz[i + 2] ?? 0).applyMatrix4(macierz);
        poz[i] = wektor.x;
        poz[i + 1] = wektor.y;
        poz[i + 2] = wektor.z;
        wektor
          .set(nor[i] ?? 0, nor[i + 1] ?? 0, nor[i + 2] ?? 0)
          .applyMatrix3(normalna)
          .normalize();
        nor[i] = wektor.x;
        nor[i + 1] = wektor.y;
        nor[i + 2] = wektor.z;
      }
      for (let i = 0; i < kol.length; i += 4) {
        kol[i] = (kol[i] ?? 1) * baza.r * instancjaKolor.r;
        kol[i + 1] = (kol[i + 1] ?? 1) * baza.g * instancjaKolor.g;
        kol[i + 2] = (kol[i + 2] ?? 1) * baza.b * instancjaKolor.b;
      }
      let z = zbieracze.get(rodzaj);
      if (!z) {
        z = { pozycje: [], normalne: [], kolory: [] };
        zbieracze.set(rodzaj, z);
      }
      z.pozycje.push(poz);
      z.normalne.push(nor);
      z.kolory.push(kol);
    }
    licznik.trojkaty += trojkaty;
  }
  if (g !== zrodlo) g.dispose();
}

export interface KopiaSceny {
  scena: Scene;
  trojkaty: number;
  /** Elementy do zwolnienia po zdjęciu. */
  zwolnij: () => void;
  /** Kolor nieba (zenit) i gruntu z oświetlenia półkuli sceny. */
  niebo: { zenit: Color; grunt: Color; hemisfera: number; srodowisko: number };
}

/** Domyślne niebo, gdy scena nie ma światła półkuli. */
const NIEBO_DOMYSLNE = { zenit: '#dbeafe', grunt: '#6b7280', hemisfera: 0.5, srodowisko: 0.2 };

/**
 * Kopia sceny dla śledzenia ścieżek (patrz opis modułu). `srodowisko` — `scene.environmentIntensity`
 * głównej sceny (oświetlenie obrazem z nieba, E9-02).
 */
export function kopiaSceny(zrodlo: Object3D, srodowisko: number): KopiaSceny {
  zrodlo.updateWorldMatrix(true, true);
  const zbieracze = new Map<number, Zbieracz>();
  const licznik = { trojkaty: 0 };
  let slonce: DirectionalLight | null = null;
  let polkula: HemisphereLight | null = null;
  zrodlo.traverseVisible((o) => {
    if ((o as DirectionalLight).isDirectionalLight && !slonce) slonce = o as DirectionalLight;
    if ((o as HemisphereLight).isHemisphereLight && !polkula) polkula = o as HemisphereLight;
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const material = Array.isArray(mesh.material) ? undefined : mesh.material;
    if (!material || !czyStandardowy(material)) return;
    dodajSiatke(mesh, material, zbieracze, licznik);
  });

  const scena = new Scene();
  const geometrie: BufferGeometry[] = [];
  const materialy: Material[] = [];
  for (const [rodzaj, z] of zbieracze) {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(polacz(z.pozycje), 3));
    g.setAttribute('normal', new BufferAttribute(polacz(z.normalne), 3));
    g.setAttribute('color', new BufferAttribute(polacz(z.kolory), 4));
    const opis = materialFoto(rodzaj);
    const m = new MeshPhysicalMaterial({
      color: W_BIELI,
      vertexColors: true,
      roughness: opis.roughness,
      metalness: opis.metalness,
      opacity: opis.przezroczystosc,
      transparent: opis.przezroczystosc < 1,
      side: DoubleSide,
    });
    geometrie.push(g);
    materialy.push(m);
    scena.add(new Mesh(g, m));
  }

  const kopiaSlonca = new DirectionalLight('#ffffff', 2.2);
  const s = slonce as DirectionalLight | null;
  if (s) {
    kopiaSlonca.color.copy(s.color);
    kopiaSlonca.intensity = s.intensity;
    s.getWorldPosition(kopiaSlonca.position);
    s.target.getWorldPosition(kopiaSlonca.target.position);
  } else kopiaSlonca.position.set(30, 40, 30);
  kopiaSlonca.castShadow = false;
  scena.add(kopiaSlonca, kopiaSlonca.target);

  const p = polkula as HemisphereLight | null;
  const niebo = p
    ? {
        zenit: p.color.clone(),
        grunt: p.groundColor.clone(),
        hemisfera: p.intensity,
        srodowisko,
      }
    : {
        zenit: new Color(NIEBO_DOMYSLNE.zenit),
        grunt: new Color(NIEBO_DOMYSLNE.grunt),
        hemisfera: NIEBO_DOMYSLNE.hemisfera,
        srodowisko: NIEBO_DOMYSLNE.srodowisko,
      };

  scena.updateMatrixWorld(true);
  return {
    scena,
    trojkaty: licznik.trojkaty,
    niebo,
    zwolnij: () => {
      for (const g of geometrie) g.dispose();
      for (const m of materialy) m.dispose();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Sesja

function pamiecRenderera(r: WebGLRenderer): PamiecFotorealizmu {
  return { tekstury: r.info.memory.textures, geometrie: r.info.memory.geometries };
}

/** Kamera kopii: proporcje zdjęcia, pole widzenia dobrane tak, by kadr z ekranu mieścił się w całości. */
function kameraFoto(kamera: PerspectiveCamera, szer: number, wys: number): PerspectiveCamera {
  const k = kamera.clone();
  k.aspect = szer / wys;
  k.fov = kadrZdjecia(kamera.fov, kamera.aspect, szer / wys);
  k.updateProjectionMatrix();
  k.updateMatrixWorld(true);
  return k;
}

/** Zwalnia obiekty z `dispose`, ukryte w uniformach materiału śledzenia (BVH, atrybuty, tekstury, światła). */
function zwolnijUniformy(material: { uniforms?: Record<string, { value: unknown }> } | undefined) {
  if (!material?.uniforms) return;
  const zwolnij = (x: unknown) => {
    const w = x as { dispose?: () => void } | null | undefined;
    try {
      if (w && typeof w.dispose === 'function') w.dispose();
    } catch {
      // Zasób już zwolniony.
    }
  };
  for (const u of Object.values(material.uniforms)) {
    zwolnij(u.value);
    // Struktury (BVH, atrybuty, światła) trzymają tekstury w polach: zwalniamy też je.
    if (u.value && typeof u.value === 'object') {
      for (const pole of Object.values(u.value as Record<string, unknown>)) {
        if ((pole as { isTexture?: boolean } | null)?.isTexture) zwolnij(pole);
      }
    }
  }
}

type Prywatne = {
  _pathTracer?: { dispose(): void; material?: { dispose(): void; uniforms?: never } };
  _lowResPathTracer?: { dispose(): void };
  _generator?: { geometry?: BufferGeometry; bvh?: unknown };
};

/**
 * Rozpoczyna zdjęcie: tworzy tymczasowy renderer WebGL, kopiuje scenę, buduje BVH (w workerze, gdy się
 * da) i uruchamia pętlę próbek. Błąd na dowolnym etapie zwalnia to, co zdążyło powstać.
 */
export async function rozpocznijFotorealizm(w: WejscieFotorealizmu): Promise<SesjaFotorealizmu> {
  const plotno = document.createElement('canvas');
  plotno.width = w.szerokosc;
  plotno.height = w.wysokosc;
  let renderer: WebGLRenderer | null = null;
  let sladuj: WebGLPathTracer | null = null;
  let kopia: KopiaSceny | null = null;
  let niebo: GradientEquirectTexture | null = null;
  let tlo: GradientEquirectTexture | null = null;
  let robotnik: { dispose(): void } | null = null;
  let uchwyt = 0;
  let zakonczona = false;
  let po: InfoFotorealizmu['po'] = null;
  let faza: InfoFotorealizmu['faza'] = 'przygotowanie';
  const cel = w.cel;

  const info = (probki: number): InfoFotorealizmu => ({
    faza,
    probki,
    cel,
    szerokosc: w.szerokosc,
    wysokosc: w.wysokosc,
    pamiec: renderer && !zakonczona ? pamiecRenderera(renderer) : null,
    po,
  });

  const zwolnij = () => {
    if (zakonczona) return;
    zakonczona = true;
    cancelAnimationFrame(uchwyt);
    const prywatne = sladuj as unknown as Prywatne | null;
    try {
      if (prywatne?._pathTracer) {
        zwolnijUniformy(prywatne._pathTracer.material as never);
        prywatne._pathTracer.material?.dispose();
      }
      prywatne?._lowResPathTracer?.dispose();
      sladuj?.dispose();
      prywatne?._generator?.geometry?.dispose();
      if (prywatne?._generator) prywatne._generator.bvh = null;
    } catch (blad) {
      console.warn('Fotorealizm: błąd przy zwalnianiu śledzenia ścieżek', blad);
    }
    for (const t of [niebo, tlo] as (Texture | null)[]) t?.dispose();
    kopia?.zwolnij();
    robotnik?.dispose();
    let zwolniony = false;
    let pamiec: PamiecFotorealizmu = { tekstury: 0, geometrie: 0 };
    if (renderer) {
      pamiec = pamiecRenderera(renderer);
      renderer.dispose();
      renderer.forceContextLoss();
      zwolniony = renderer.getContext().isContextLost();
    }
    po = { pamiec, zwolniony };
    plotno.width = 0;
    plotno.height = 0;
    renderer = null;
    sladuj = null;
    w.naPostep({ ...info(0), faza: 'brak', cel, pamiec: null });
  };

  try {
    w.naPostep(info(0));
    renderer = new WebGLRenderer({
      canvas: plotno,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      throw new Error('Ta karta graficzna nie obsługuje zdjęcia fotorealistycznego');
    }
    renderer.setPixelRatio(1);
    renderer.setSize(w.szerokosc, w.wysokosc, false);
    renderer.toneMapping = w.toneMapping as WebGLRenderer['toneMapping'];
    renderer.toneMappingExposure = w.ekspozycja;

    // Kopia sceny: ciężka praca na głównym wątku, ale jednorazowa i bez GPU.
    kopia = kopiaSceny(w.scena, (w.scena as Scene).environmentIntensity ?? 0.2);
    if (kopia.trojkaty === 0) throw new Error('Scena jest pusta — nie ma czego fotografować');
    const { niebo: ni } = kopia;
    const gestoscNieba = natezenieNieba(ni.hemisfera, ni.srodowisko);
    niebo = new GradientEquirectTexture(64);
    niebo.topColor.copy(ni.zenit).multiplyScalar(gestoscNieba);
    niebo.bottomColor.copy(ni.grunt).multiplyScalar(gestoscNieba);
    niebo.update();
    tlo = new GradientEquirectTexture(64);
    tlo.topColor.copy(ni.zenit);
    tlo.bottomColor.copy(ni.zenit).lerp(ni.grunt, 0.35);
    tlo.update();
    kopia.scena.environment = niebo;
    kopia.scena.background = tlo;

    const kamera = kameraFoto(w.kamera, w.szerokosc, w.wysokosc);
    // `WebGLPathTracer` ostrzega o wycofaniu na rzecz wersji WebGPU; ta jest jedyną na WebGL.
    const ostrzez = console.warn;
    console.warn = (...argumenty: unknown[]) => {
      if (String(argumenty[0] ?? '').startsWith('WebGLPathTracer: This class has been deprecated'))
        return;
      ostrzez.apply(console, argumenty);
    };
    try {
      sladuj = new WebGLPathTracer(renderer);
    } finally {
      console.warn = ostrzez;
    }
    sladuj.renderDelay = 0;
    sladuj.minSamples = 0;
    sladuj.fadeDuration = 0;
    sladuj.dynamicLowRes = false;
    sladuj.rasterizeScene = false;
    sladuj.renderToCanvas = false;
    sladuj.bounces = 5;
    sladuj.filterGlossyFactor = 0.5;
    const rozmiarKafelkow = kafelki({ szerokosc: w.szerokosc, wysokosc: w.wysokosc });
    sladuj.tiles.set(rozmiarKafelkow, rozmiarKafelkow);

    // BVH w workerze (główny wątek zostaje wolny); bez workera — budowa na głównym wątku.
    try {
      const { GenerateMeshBVHWorker } = await import('three-mesh-bvh/worker');
      const worker = new GenerateMeshBVHWorker();
      robotnik = worker;
      sladuj.setBVHWorker(worker as never);
      await sladuj.setSceneAsync(kopia.scena, kamera);
    } catch (blad) {
      if (zakonczona) throw blad;
      console.warn(
        'Fotorealizm: budowa BVH w workerze nie powiodła się — budowa w głównym wątku',
        blad,
      );
      sladuj.setScene(kopia.scena, kamera);
    }
    if (zakonczona) throw new Error('Zdjęcie przerwano');
  } catch (blad) {
    zwolnij();
    throw blad instanceof Error ? blad : new Error(String(blad));
  }

  const trasa = sladuj as WebGLPathTracer & { isCompiling?: boolean };
  const renderowanie = renderer as WebGLRenderer;
  let osiagnieto: () => void = () => undefined;
  const osiagnietoCel = new Promise<void>((ok) => (osiagnieto = ok));
  let kroki = 1;
  const maksKafelkow = kafelki({ szerokosc: w.szerokosc, wysokosc: w.wysokosc }) ** 2;
  let ostatniaKlatka = 0;
  let ostatniPodglad = 0;
  let ostatnieProbki = -1;

  /** Rysuje bieżący obraz na płótnie 2D (renderer rysuje kwadrat z celem śledzenia; kopiujemy w tym samym zadaniu). */
  const narysujDo = (ctx: CanvasRenderingContext2D, szer: number, wys: number) => {
    trasa.pausePathTracing = true;
    trasa.renderToCanvas = true;
    try {
      trasa.renderSample();
    } finally {
      trasa.renderToCanvas = false;
      trasa.pausePathTracing = false;
    }
    ctx.fillStyle = W_BIELI;
    ctx.fillRect(0, 0, szer, wys);
    ctx.drawImage(renderowanie.domElement, 0, 0, szer, wys);
  };

  const podglad = () => {
    const p = w.podglad;
    if (!p) return;
    const skala = Math.min(1, BOK_PODGLADU / Math.max(w.szerokosc, w.wysokosc));
    const szer = Math.max(1, Math.round(w.szerokosc * skala));
    const wys = Math.max(1, Math.round(w.wysokosc * skala));
    if (p.width !== szer || p.height !== wys) {
      p.width = szer;
      p.height = wys;
    }
    const ctx = p.getContext('2d');
    if (ctx) narysujDo(ctx, szer, wys);
  };

  const klatka = (t: number) => {
    if (zakonczona) return;
    if (ostatniaKlatka > 0) kroki = kolejnaLiczbaKafelkow(kroki, t - ostatniaKlatka, maksKafelkow);
    ostatniaKlatka = t;
    if (trasa.isCompiling) {
      uchwyt = requestAnimationFrame(klatka);
      return;
    }
    faza = 'probkowanie';
    for (let i = 0; i < kroki; i++) trasa.renderSample();
    const probki = Math.floor(trasa.samples);
    if (probki !== ostatnieProbki) {
      ostatnieProbki = probki;
      w.naPostep(info(probki));
    }
    if (probki >= 1 && t - ostatniPodglad > ODSTEP_PODGLADU_MS) {
      ostatniPodglad = t;
      podglad();
    }
    if (probki >= cel) {
      podglad();
      osiagnieto();
      return;
    }
    uchwyt = requestAnimationFrame(klatka);
  };
  uchwyt = requestAnimationFrame(klatka);

  return {
    osiagnietoCel,
    anuluj: zwolnij,
    async zatrzymajIZapisz() {
      if (zakonczona) throw new Error('Zdjęcie zostało już zakończone');
      const probki = Math.floor(trasa.samples);
      if (probki < 1) throw new Error('Za wcześnie: jeszcze nie ma żadnej próbki');
      cancelAnimationFrame(uchwyt);
      faza = 'zapis';
      w.naPostep(info(probki));
      try {
        const wynik = document.createElement('canvas');
        wynik.width = w.szerokosc;
        wynik.height = w.wysokosc;
        const ctx = wynik.getContext('2d');
        if (!ctx) throw new Error('Brak kontekstu 2D do zapisu zdjęcia');
        narysujDo(ctx, w.szerokosc, w.wysokosc);
        const blob = await new Promise<Blob>((ok, blad) => {
          wynik.toBlob(
            (b) => (b ? ok(b) : blad(new Error('Nie udało się zapisać obrazu PNG'))),
            'image/png',
          );
        });
        wynik.width = 0;
        wynik.height = 0;
        return blob;
      } finally {
        zwolnij();
      }
    },
  };
}
