import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Mesh,
  MeshPhysicalMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  type Material,
  type Texture,
} from 'three';
import { GradientEquirectTexture, WebGLPathTracer } from 'three-gpu-pathtracer';
import {
  kafelki,
  kafelkiDlaCzasu,
  materialFoto,
  natezenieNieba,
  type PamiecFotorealizmu,
} from '@/scena3d/fotorealizm';
import type { DoWorkera, PolecenieStart, ZWorkera } from './pathtracingDane';

/**
 * Worker zdjęcia fotorealistycznego (E9-07): tymczasowy `WebGLRenderer` na `OffscreenCanvas`, scena złożona z
 * danych (`DaneSceny`), BVH, kompilacja shadera i pętla próbek. Wszystko poza głównym wątkiem, więc „Anuluj”
 * (`worker.terminate()`) działa w każdej fazie, także w trakcie kompilacji shadera. Pętla: jeden kafelek obrazu,
 * czekanie na kartę (ogrodzenie GL odpytywane co kilka ms), flaga zakończenia sprawdzana przed każdym krokiem;
 * liczba kafelków dopasowuje się do czasu kroku (`kafelkiDlaCzasu`). Po zapisie albo błędzie zasoby są zwalniane
 * (uniformy z BVH, tekstury nieba, geometrie, materiały, renderer, kontekst) i worker zgłasza pamięć „po”.
 */

const ODSTEP_PODGLADU_MS = 600;

const scope = self as unknown as {
  postMessage(m: ZWorkera, przenies?: Transferable[]): void;
  onmessage: ((e: MessageEvent<DoWorkera>) => void) | null;
  close(): void;
};
const wyslij = (m: ZWorkera, przenies: Transferable[] = []) => scope.postMessage(m, przenies);
const czekaj = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));

function pamiecRenderera(r: WebGLRenderer): PamiecFotorealizmu {
  return { tekstury: r.info.memory.textures, geometrie: r.info.memory.geometries };
}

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
  _pathTracer?: { dispose(): void; material?: { dispose(): void } };
  _lowResPathTracer?: { dispose(): void };
  _generator?: { geometry?: BufferGeometry; bvh?: unknown };
};

let zakonczona = false;
let zapisz = false;

async function uruchom(p: PolecenieStart): Promise<void> {
  const { szerokosc, wysokosc, cel } = p;
  const plotno = new OffscreenCanvas(szerokosc, wysokosc);
  let renderer: WebGLRenderer | null = null;
  let sladuj: WebGLPathTracer | null = null;
  const geometrie: BufferGeometry[] = [];
  const materialy: Material[] = [];
  const tekstury: Texture[] = [];

  /** Zwalnia wszystko i zgłasza pamięć po zwolnieniu. */
  const zwolnij = () => {
    if (zakonczona) return;
    zakonczona = true;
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
    for (const t of tekstury) t.dispose();
    for (const g of geometrie) g.dispose();
    for (const m of materialy) m.dispose();
    let zwolniony = false;
    let pamiec: PamiecFotorealizmu = { tekstury: 0, geometrie: 0 };
    if (renderer) {
      pamiec = pamiecRenderera(renderer);
      renderer.dispose();
      renderer.forceContextLoss();
      zwolniony = renderer.getContext().isContextLost();
    }
    wyslij({ typ: 'po', pamiec, zwolniony });
    scope.close();
  };

  try {
    wyslij({ typ: 'postep', faza: 'przygotowanie', probki: 0, pamiec: null });
    renderer = new WebGLRenderer({
      canvas: plotno as unknown as HTMLCanvasElement,
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!renderer.extensions.has('EXT_color_buffer_float')) {
      throw new Error('Ta karta graficzna nie obsługuje zdjęcia fotorealistycznego');
    }
    renderer.setPixelRatio(1);
    renderer.setSize(szerokosc, wysokosc, false);
    renderer.toneMapping = p.toneMapping as WebGLRenderer['toneMapping'];
    renderer.toneMappingExposure = p.ekspozycja;

    // Scena z danych: jeden materiał na rodzaj powierzchni.
    const scena = new Scene();
    for (const r of p.dane.rodzaje) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(r.pozycje, 3));
      g.setAttribute('normal', new BufferAttribute(r.normalne, 3));
      g.setAttribute('color', new BufferAttribute(r.kolory, 4));
      const opis = materialFoto(r.rodzaj);
      const m = new MeshPhysicalMaterial({
        color: '#ffffff',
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
    const { slonce, niebo: ni } = p.dane;
    const kopiaSlonca = new DirectionalLight(new Color().setRGB(...slonce.kolor), slonce.natezenie);
    kopiaSlonca.position.set(...slonce.pozycja);
    kopiaSlonca.target.position.set(...slonce.cel);
    scena.add(kopiaSlonca, kopiaSlonca.target);
    const zenit = new Color().setRGB(...ni.zenit);
    const grunt = new Color().setRGB(...ni.grunt);
    const gestosc = natezenieNieba(ni.hemisfera, ni.srodowisko);
    const niebo = new GradientEquirectTexture(64);
    niebo.topColor.copy(zenit).multiplyScalar(gestosc);
    niebo.bottomColor.copy(grunt).multiplyScalar(gestosc);
    niebo.update();
    const tlo = new GradientEquirectTexture(64);
    tlo.topColor.copy(zenit);
    tlo.bottomColor.copy(zenit).lerp(grunt, 0.35);
    tlo.update();
    tekstury.push(niebo, tlo);
    scena.environment = niebo;
    scena.background = tlo;
    scena.updateMatrixWorld(true);

    const kamera = new PerspectiveCamera(
      p.kamera.fov,
      p.kamera.aspect,
      p.kamera.blisko,
      p.kamera.daleko,
    );
    kamera.matrixWorld.fromArray(p.kamera.macierzSwiata);
    kamera.matrix.copy(kamera.matrixWorld);
    kamera.matrix.decompose(kamera.position, kamera.quaternion, kamera.scale);
    kamera.updateMatrixWorld(true);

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
    let kafelkiWOsi = kafelki({ szerokosc, wysokosc });
    sladuj.tiles.set(kafelkiWOsi, kafelkiWOsi);
    // BVH w tym workerze (synchronicznie — to nie jest wątek interfejsu).
    sladuj.setScene(scena, kamera);
    if (zakonczona) return;

    const sciezka = sladuj as WebGLPathTracer & { isCompiling?: boolean };
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const render = renderer;
    const bitmapa = () => {
      sciezka.pausePathTracing = true;
      sciezka.renderToCanvas = true;
      try {
        sciezka.renderSample();
      } finally {
        sciezka.renderToCanvas = false;
        sciezka.pausePathTracing = false;
      }
      return plotno.transferToImageBitmap();
    };
    const poKarcie = async () => {
      const ogrodzenie = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (!ogrodzenie) return;
      gl.flush();
      try {
        while (!zakonczona && gl.clientWaitSync(ogrodzenie, 0, 0) === gl.TIMEOUT_EXPIRED) {
          await czekaj(3);
        }
      } finally {
        try {
          gl.deleteSync(ogrodzenie);
        } catch {
          // Kontekst zwolniony.
        }
      }
    };

    wyslij({ typ: 'gotowa' });
    wyslij({ typ: 'postep', faza: 'probkowanie', probki: 0, pamiec: pamiecRenderera(render) });
    let ostatnieProbki = -1;
    let ostatniPodglad = 0;
    let cele = false;
    while (!zakonczona && !zapisz && !cele) {
      if (sciezka.isCompiling) {
        await czekaj(30);
        continue;
      }
      const t0 = performance.now();
      sciezka.renderSample();
      await poKarcie();
      if (zakonczona || zapisz) break;
      const teraz = performance.now();
      const nowe = kafelkiDlaCzasu(kafelkiWOsi, teraz - t0);
      if (nowe !== kafelkiWOsi) {
        kafelkiWOsi = nowe;
        sciezka.tiles.set(nowe, nowe);
      }
      const probki = Math.floor(sciezka.samples);
      if (probki !== ostatnieProbki) {
        ostatnieProbki = probki;
        wyslij({ typ: 'postep', faza: 'probkowanie', probki, pamiec: pamiecRenderera(render) });
      }
      if (probki >= 1 && teraz - ostatniPodglad > ODSTEP_PODGLADU_MS) {
        ostatniPodglad = teraz;
        const b = bitmapa();
        wyslij({ typ: 'podglad', bitmapa: b }, [b]);
      }
      if (probki >= cel) {
        cele = true;
        const b = bitmapa();
        wyslij({ typ: 'podglad', bitmapa: b }, [b]);
        wyslij({ typ: 'cel' });
      }
      await czekaj(0);
    }

    // Czekamy na polecenie zapisu (albo anulowanie przez `terminate`).
    while (!zakonczona && !zapisz) await czekaj(20);
    if (zakonczona) return;
    const b = bitmapa();
    const wynik = new OffscreenCanvas(szerokosc, wysokosc);
    const ctx = wynik.getContext('2d');
    if (!ctx) throw new Error('Brak kontekstu 2D do zapisu zdjęcia');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, szerokosc, wysokosc);
    ctx.drawImage(b, 0, 0);
    b.close();
    const blob = await wynik.convertToBlob({ type: 'image/png' });
    wyslij({ typ: 'png', blob });
    zwolnij();
  } catch (blad) {
    wyslij({ typ: 'blad', komunikat: blad instanceof Error ? blad.message : String(blad) });
    zwolnij();
  }
}

scope.onmessage = (e) => {
  if (e.data.typ === 'start') void uruchom(e.data);
  else zapisz = true;
};
