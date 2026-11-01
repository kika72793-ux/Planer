import { useEffect, useLayoutEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type { DirectionalLight } from 'three';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { poziomJakosci } from './jakosc';
import type { ParametrySwiatla } from './grafika/niebo';
import type { Slonce } from './oswietlenie';

/**
 * Niebo/ziemia + słońce z cieniem. Kamera cienia dopasowana do działki (`obszarCieni`).
 *
 * Mapa cieni jest statyczna (ADR-025): kamera cienia nie zależy od kamery widoku, więc
 * `autoUpdate = false`, a `needsUpdate` ustawiamy po montażu, zmianie projektu (obiektów albo
 * działki), zmianie poziomu jakości i przywróceniu kontekstu WebGL — wtedy też prosimy o klatkę.
 * Tylko gdy cienie są włączone: na poziomie bez cieni `needsUpdate` zostaje wyłączone, a mapa
 * cieni (`shadow.map`) zwolniona.
 * W spacerze klatki rysują tylko przebieg główny. `PCFShadowMap` ustawia `Canvas shadows="percentage"`.
 */
export function Swiatla({
  slonce,
  swiatlo: parametry,
  poziom,
  promienCieni,
  obiekty,
  site,
}: {
  slonce: Slonce;
  /** Kolory i natężenia wg wysokości słońca (E9-02): dzień, zmierzch, noc. */
  swiatlo: ParametrySwiatla;
  poziom: number;
  /** `shadow.radius` (miękkość krawędzi PCF). */
  promienCieni: number;
  obiekty: readonly Obiekt[];
  site: Projekt['site'];
}) {
  const swiatlo = useRef<DirectionalLight>(null);
  const gl = useThree((s) => s.gl);
  // Stan renderera czytamy przez `get()` — efekty zmieniają ustawienia mapy cieni renderera.
  const pobierz = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const rozmiar = poziomJakosci(poziom).rozmiarCieni;
  // Noc i słońce tuż nad horyzontem: bez ostrych cieni.
  const rzucaCien = rozmiar !== null && parametry.cien;

  // WebGPURenderer (E9-08) nie ma `shadowMap.autoUpdate/needsUpdate` — odświeżeniem cieni steruje
  // `light.shadow`: ręcznie (autoUpdate = false), a `needsUpdate` zamawia jedną mapę.
  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (s) s.shadow.autoUpdate = false;
  }, []);

  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (!s) return;
    const k = s.shadow.camera;
    const o = slonce.obszarCieni;
    k.left = o.lewo;
    k.right = o.prawo;
    k.top = o.gora;
    k.bottom = o.dol;
    k.near = o.blisko;
    k.far = o.daleko;
    k.updateProjectionMatrix();
    s.position.set(...slonce.pozycja);
    s.target.position.set(...slonce.cel);
    s.target.updateMatrixWorld();
  }, [slonce]);

  // Rozmiar mapy: stara mapa jest zwalniana, three utworzy nową o nowym rozmiarze.
  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (!s) return;
    if (rozmiar === null) {
      // Poziom bez cieni: zwalniamy teksturę mapy (wraca dopiero po powrocie na wyższy poziom).
      s.shadow.map?.dispose();
      s.shadow.map = null;
      return;
    }
    if (s.shadow.mapSize.x !== rozmiar || s.shadow.mapSize.y !== rozmiar) {
      s.shadow.mapSize.set(rozmiar, rozmiar);
      s.shadow.map?.dispose();
      s.shadow.map = null;
    }
  }, [rozmiar]);

  // Montaż, zmiana projektu, poziomu i słońca (działka: `site`, `slonce`) → jedna mapa cieni.
  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (s) s.shadow.needsUpdate = rzucaCien;
    invalidate();
  }, [invalidate, obiekty, site, slonce, poziom, rzucaCien]);

  useEffect(() => {
    const el = gl.domElement;
    const powrot = () => {
      // Bez światła rzucającego cień (poziom bez cieni) `needsUpdate` zostaje wyłączone.
      if (swiatlo.current) swiatlo.current.shadow.needsUpdate = swiatlo.current.castShadow === true;
      invalidate();
    };
    el.addEventListener('webglcontextrestored', powrot);
    return () => el.removeEventListener('webglcontextrestored', powrot);
  }, [gl, pobierz, invalidate]);

  return (
    <>
      <hemisphereLight
        color={parametry.hemisfera.niebo}
        groundColor={parametry.hemisfera.grunt}
        intensity={parametry.hemisfera.natezenie}
      />
      <directionalLight
        ref={swiatlo}
        color={parametry.slonce.kolor}
        intensity={parametry.slonce.natezenie}
        castShadow={rzucaCien}
        shadow-radius={promienCieni}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
      />
    </>
  );
}
