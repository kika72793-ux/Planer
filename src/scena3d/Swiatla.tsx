import { useLayoutEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import type { DirectionalLight } from 'three';
import type { Slonce } from './oswietlenie';

/** Niebo/ziemia + słońce z cieniem. Kamera cienia dopasowana do działki (`obszarCieni`). */
export function Swiatla({ slonce, rozmiarCieni }: { slonce: Slonce; rozmiarCieni: number }) {
  const swiatlo = useRef<DirectionalLight>(null);
  const invalidate = useThree((s) => s.invalidate);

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
    invalidate();
  }, [slonce, invalidate]);

  return (
    <>
      <hemisphereLight args={['#dbeafe', '#6b7280', 1.1]} />
      <directionalLight
        ref={swiatlo}
        intensity={2.2}
        castShadow
        shadow-mapSize={[rozmiarCieni, rozmiarCieni]}
        shadow-bias={-0.0005}
        shadow-normalBias={0.03}
      />
    </>
  );
}
