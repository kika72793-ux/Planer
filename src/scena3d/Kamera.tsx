import { useEffectEvent, useLayoutEffect, useRef, type ComponentRef } from 'react';
import { OrbitControls } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import type { PerspectiveCamera } from 'three';
import { kameraPoczatkowa, MAKS_KAT_BIEGUNOWY, MIN_ODLEGLOSC } from './kamera';
import type { ObwiedniaM } from './uklad';
import type { Punkt } from '@/geometria/odcinki';
import { mmNaScene } from './uklad';

/**
 * Kamera orbitalna (ADR-021). Dopasowanie do działki przy montowaniu, po zmianie
 * `kluczDopasowania` (np. wczytanie pliku) i na żądanie (`dopasowania` rośnie po „Dopasuj
 * widok”). Gdy zmienia się środek sceny (edycja granicy), kamera przesuwa się razem z nim,
 * więc widok się nie przesuwa względem działki.
 */
export function Kamera({
  obwiednia,
  srodek,
  dopasowania,
  kluczDopasowania,
}: {
  obwiednia: ObwiedniaM;
  srodek: Punkt;
  dopasowania: number;
  kluczDopasowania: number;
}) {
  const sterowanie = useRef<ComponentRef<typeof OrbitControls>>(null);
  // Kamerę bierzemy ze sklepu R3F dopiero w efektach — to obiekt Three.js, który wolno zmieniać.
  const pobierz = useThree((s) => s.get);
  const rozmiar = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const proporcja = rozmiar.width > 0 && rozmiar.height > 0 ? rozmiar.width / rozmiar.height : 1;

  const poprzedni = useRef(srodek);
  const ustaw = useEffectEvent(() => {
    poprzedni.current = srodek;
    const kamera = pobierz().camera as PerspectiveCamera;
    const u = kameraPoczatkowa(obwiednia, kamera.fov, proporcja);
    kamera.position.set(...u.pozycja);
    kamera.far = Math.max(1000, 2 * u.maxOdleglosc + 500);
    kamera.updateProjectionMatrix();
    const s = sterowanie.current;
    if (s) {
      s.target.set(...u.cel);
      s.minDistance = u.minOdleglosc;
      s.maxDistance = u.maxOdleglosc;
      s.update();
    } else kamera.lookAt(...u.cel);
    invalidate();
  });

  const ostatniKlucz = useRef(kluczDopasowania);

  // Pierwsze dopasowanie, „Dopasuj widok”, nowy plik.
  useLayoutEffect(() => {
    ustaw();
  }, [dopasowania, kluczDopasowania]);

  // Przesunięcie środka sceny: kamera i cel jadą razem z działką (przed malowaniem, bez
  // przeskoku). Pomijane, gdy to samo odświeżenie dopasowuje kamerę do nowej działki.
  useLayoutEffect(() => {
    const kluczZmieniony = ostatniKlucz.current !== kluczDopasowania;
    ostatniKlucz.current = kluczDopasowania;
    const kamera = pobierz().camera;
    const dx = mmNaScene(poprzedni.current[0] - srodek[0]);
    const dz = -mmNaScene(poprzedni.current[1] - srodek[1]);
    poprzedni.current = srodek;
    if (kluczZmieniony || (dx === 0 && dz === 0)) return;
    kamera.position.x += dx;
    kamera.position.z += dz;
    const s = sterowanie.current;
    if (s) {
      s.target.x += dx;
      s.target.z += dz;
      s.update();
    }
    invalidate();
  }, [srodek, kluczDopasowania, pobierz, invalidate]);

  return (
    <OrbitControls
      ref={sterowanie}
      makeDefault
      enableDamping
      maxPolarAngle={MAKS_KAT_BIEGUNOWY}
      minDistance={MIN_ODLEGLOSC}
    />
  );
}
