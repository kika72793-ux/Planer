import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { DirectionalLight, Vector3 } from 'three';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import {
  cienieOgraniczone,
  czyRendererProgramowy,
  kaskadyPoziomu,
  opisGpu,
  poziomJakosci,
} from './jakosc';
import { WezelKaskad } from './grafika/kaskady';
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
 *
 * Kaskady (E9-03c): na poziomach 0–1 światło dostaje `WezelKaskad` — do statycznej mapy działki
 * dochodzą okna bliskie wokół ogniska widoku (pieszy, cel orbity), przeliczane tylko przy ruchu
 * ogniska ponad ćwierć połowy boku okna, zmianie słońca, projektu i poziomu (nigdy co klatkę, więc
 * rysowanie na żądanie nie wpada w pętlę). Zmiana trybu (kaskadowe ↔ pojedyncza) tworzy nowe
 * światło (`key`): shader materiałów zależy od identyfikatora światła, więc przebuduje się raz.
 * W spacerze klatki rysują tylko przebieg główny, dopóki okno nie wymaga przeliczenia.
 * `PCFShadowMap` ustawia `Canvas shadows="percentage"`.
 */
export function Swiatla({
  slonce,
  swiatlo: parametry,
  poziom,
  promienCieni,
  reczny = false,
  dotyk = false,
  obiekty,
  site,
}: {
  slonce: Slonce;
  /** Kolory i natężenia wg wysokości słońca (E9-02): dzień, zmierzch, noc. */
  swiatlo: ParametrySwiatla;
  poziom: number;
  /** `shadow.radius` (miękkość krawędzi PCF), teksele. */
  promienCieni: number;
  /** Poziom wybrany ręcznie w przełączniku jakości (E9-03b) — znosi ograniczenie kaskad. */
  reczny?: boolean;
  /** Wskaźnik dotykowy (telefon, tablet): w trybie Auto bez kaskad (ADR-038). */
  dotyk?: boolean;
  obiekty: readonly Obiekt[];
  site: Projekt['site'];
}) {
  const swiatlo = useRef<DirectionalLight>(null);
  const wezel = useRef<WezelKaskad | null>(null);
  const gl = useThree((s) => s.gl);
  // Stan renderera czytamy przez `get()` — efekty zmieniają ustawienia mapy cieni renderera.
  const pobierz = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  const rozmiar = poziomJakosci(poziom).rozmiarCieni;
  // Noc i słońce tuż nad horyzontem: bez ostrych cieni.
  const rzucaCien = rozmiar !== null && parametry.cien;
  // Kaskady: tabela poziomu, a w trybie Auto na renderowaniu programowym (SwiftShader — e2e) jedna mapa.
  const programowy = useMemo(() => czyRendererProgramowy(opisGpu(gl)), [gl]);
  const kaskady = kaskadyPoziomu(poziom, cienieOgraniczone({ programowy, reczny, dotyk }));
  const klucz = kaskady > 1 ? 'kaskadowe' : 'pojedyncza';
  // Okna bliskie trzeba przeliczyć mimo braku ruchu ogniska: ustawia to każde zdarzenie przeliczające
  // mapę daleką, a zjada je najbliższa klatka (`useFrame` niżej).
  const wymus = useRef(true);

  // WebGPURenderer (E9-08) nie ma `shadowMap.autoUpdate/needsUpdate` — odświeżeniem cieni steruje
  // `light.shadow`: ręcznie (autoUpdate = false), a `needsUpdate` zamawia jedną mapę. Zmiana trybu
  // (`klucz`) podmienia obiekt światła, więc konfiguracja wykonuje się od nowa.
  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (!s) return;
    s.shadow.autoUpdate = false;
    if (klucz !== 'kaskadowe') return;
    const w = new WezelKaskad(s);
    s.shadow.shadowNode = w;
    wezel.current = w;
    return () => {
      wezel.current = null;
      s.shadow.shadowNode = undefined;
      w.dispose();
    };
  }, [klucz]);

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
  }, [slonce, klucz]);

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
  }, [rozmiar, klucz]);

  // Montaż, zmiana projektu, poziomu i słońca (działka: `site`, `slonce`) → jedna mapa cieni.
  useLayoutEffect(() => {
    const s = swiatlo.current;
    if (s) s.shadow.needsUpdate = rzucaCien;
    wymus.current = true;
    invalidate();
  }, [invalidate, obiekty, site, slonce, poziom, rzucaCien, klucz, kaskady]);

  // Okna bliskie (E9-03c). Priorytet −0,5: po `OrbitControls` (−1), przed resztą subskrypcji (0:
  // pieszy, hak, sonda) — czytają stan już po zamówieniu przebiegu; ujemny priorytet nie zabiera R3F
  // rysowania. Pieszy ustawia kamerę dopiero później, więc w spacerze ognisko jest o klatkę stare
  // (ułamek metra wobec progu przeliczenia rzędu metrów).
  useFrame(() => {
    const w = wezel.current;
    const s = swiatlo.current;
    if (!w || !s) return;
    if (!s.castShadow) {
      w.dezaktywuj();
      return;
    }
    const { camera, controls } = pobierz();
    const cel = (controls as { target?: Vector3 } | null)?.target;
    w.aktualizuj({
      ognisko: cel ? [cel.x, 0, cel.z] : [camera.position.x, 0, camera.position.z],
      odleglosc: cel ? camera.position.distanceTo(cel) : 0,
      kaskady,
      promienPcf: promienCieni,
      wymus: wymus.current,
    });
    wymus.current = false;
  }, -0.5);

  useEffect(() => {
    const el = gl.domElement;
    const powrot = () => {
      // Bez światła rzucającego cień (poziom bez cieni) `needsUpdate` zostaje wyłączone.
      if (swiatlo.current) swiatlo.current.shadow.needsUpdate = swiatlo.current.castShadow === true;
      wymus.current = true;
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
        key={klucz}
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
