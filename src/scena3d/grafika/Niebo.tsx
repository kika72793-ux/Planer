import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { Color, CubeCamera, HalfFloatType, Scene, type RenderTarget } from 'three';
import { CubeRenderTarget, PMREMGenerator, type WebGPURenderer } from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import { poziomJakosci } from '@/scena3d/jakosc';
import { kierunekGeograficzny } from '@/scena3d/uklad';
import type { SetneStopnia } from '@/wspolne/jednostki';
import { znacznik } from '@/scena3d/znaczniki';
import { ustawSrodowisko } from './materialPowierzchni';
import { kolorTla, parametrySwiatla, WYSOKOSC_NOCNEGO_TLA } from './niebo';

/** Odległość „słońca” w jednostkach `SkyMesh` (jego `sunfade` jest skalowany do 450 000). */
const ODLEGLOSC_SLONCA = 400_000;
/** Bok ściany mapy sześciennej tła (px): jedno próbkowanie na piksel, więc rozdzielczość jest tania. */
const ROZMIAR_NIEBA = 256;
/**
 * Bok ściany mapy, z której powstaje PMREM (px). Koszt filtrowania GGX rośnie z kwadratem boku
 * (programowy GL, pomiar E9-12: 256 px = ok. 1,6 s pierwszej klatki, 128 px = 0,85 s, 64 px = 0,5 s),
 * a niebo bez tarczy słońca i chmur to gładki gradient, więc odbiciom wystarcza mała mapa.
 * (Wcześniej: 512 było kilka razy wolniejsze od 256.)
 */
const ROZMIAR_SRODOWISKA = 64;

interface ZasobyNieba {
  niebo: SkyMesh;
  kulisy: Scene;
  generator: PMREMGenerator;
  /** Niebo jako zwykła mapa sześcienna: tło (jedno próbkowanie na piksel, tanie). */
  szescian: CubeRenderTarget;
  kamera: CubeCamera;
  /** Niebo w małej rozdzielczości: źródło PMREM (patrz `ROZMIAR_SRODOWISKA`). */
  szescianSrodowiska: CubeRenderTarget;
  kameraSrodowiska: CubeCamera;
  /** Mała mapa po PMREM: oświetlenie obrazem (odbicia). */
  cel: RenderTarget | null;
}

/**
 * Niebo fizyczne (E9-02): `SkyMesh` ze słońcem w kierunku wynikającym z daty, godziny i
 * położenia działki, wyrenderowane do mapy PMREM, która jest jednocześnie tłem
 * (`scene.background`) i oświetleniem obrazem (`scene.environment` — odbicia w szybach i metalu).
 * Bez pobierania HDRI. Przeliczane tylko przy zmianie kierunku słońca, północy albo poziomu
 * jakości (rysowanie na żądanie); `SkyMesh`, generator i cel PMREM są wspólne dla kolejnych
 * przeliczeń (zmienia się tylko uniform `sunPosition`), więc suwak godziny nie kompiluje shaderów.
 * Poziom bez nieba (`niebo: false`): płaskie tło o barwie zależnej od pory dnia, bez środowiska.
 */
export function Niebo({
  azymut,
  wysokosc,
  north,
  poziom,
}: {
  azymut: number;
  wysokosc: number;
  north: SetneStopnia;
  poziom: number;
}) {
  const pobierz = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const profil = poziomJakosci(poziom);
  const wlaczone = profil.niebo;
  const zasoby = useRef<ZasobyNieba | null>(null);

  // Zasoby nieba: tworzone przy włączeniu, zwalniane przy wyłączeniu i zamknięciu sceny.
  useEffect(() => {
    if (!wlaczone) return;
    const { gl } = pobierz();
    const niebo = new SkyMesh();
    niebo.scale.setScalar(450_000);
    niebo.frustumCulled = false;
    // Powtarzalność (zrzuty, wydajność): bez chmur (zależą od czasu) i bez tarczy słońca
    // (jej jasność w PMREM dawałaby punktowe „świetliki” w odbiciach; światło daje `directionalLight`).
    niebo.cloudCoverage.value = 0;
    niebo.showSunDisc.value = 0;
    const kulisy = new Scene();
    kulisy.add(niebo);
    const generator = new PMREMGenerator(gl as unknown as WebGPURenderer);
    const szescian = new CubeRenderTarget(ROZMIAR_NIEBA, { type: HalfFloatType });
    const kamera = new CubeCamera(0.1, 1000, szescian);
    const szescianSrodowiska = new CubeRenderTarget(ROZMIAR_SRODOWISKA, { type: HalfFloatType });
    const kameraSrodowiska = new CubeCamera(0.1, 1000, szescianSrodowiska);
    const z: ZasobyNieba = {
      niebo,
      kulisy,
      generator,
      szescian,
      kamera,
      szescianSrodowiska,
      kameraSrodowiska,
      cel: null,
    };
    zasoby.current = z;
    return () => {
      const { scene } = pobierz();
      scene.background = null;
      scene.environment = null;
      ustawSrodowisko(null);
      z.cel?.dispose();
      szescian.dispose();
      szescianSrodowiska.dispose();
      generator.dispose();
      niebo.geometry.dispose();
      niebo.material.dispose();
      zasoby.current = null;
    };
  }, [pobierz, wlaczone]);

  // Kierunek słońca → mapa PMREM (tło + środowisko) i natężenie środowiska.
  useEffect(() => {
    const { scene: scena, gl } = pobierz();
    scena.environmentIntensity = parametrySwiatla(wysokosc).srodowisko;
    const z = zasoby.current;
    if (!wlaczone || !z) {
      scena.environment = null;
      ustawSrodowisko(null);
      scena.background = new Color(kolorTla(wysokosc));
      invalidate();
      return;
    }
    const w = (wysokosc * Math.PI) / 180;
    const [kx, , kz] = kierunekGeograficzny(north, azymut);
    z.niebo.sunPosition.value.set(
      kx * Math.cos(w) * ODLEGLOSC_SLONCA,
      Math.sin(w) * ODLEGLOSC_SLONCA,
      kz * Math.cos(w) * ODLEGLOSC_SLONCA,
    );
    znacznik('niebo-start');
    z.kamera.update(gl as unknown as WebGPURenderer, z.kulisy);
    z.kameraSrodowiska.update(gl as unknown as WebGPURenderer, z.kulisy);
    z.cel = z.generator.fromCubemap(z.szescianSrodowiska.texture, z.cel);
    znacznik('niebo-gotowe');
    scena.background =
      wysokosc < WYSOKOSC_NOCNEGO_TLA ? new Color(kolorTla(wysokosc)) : z.szescian.texture;
    // Środowisko trafia tylko do materiałów modeli (`envNode`), nie do terenu: patrz `ustawSrodowisko`.
    scena.environment = null;
    ustawSrodowisko(z.cel.texture);
    invalidate();
  }, [pobierz, invalidate, azymut, wysokosc, north, wlaczone]);

  return null;
}
