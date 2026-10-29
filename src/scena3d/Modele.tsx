import { memo, useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import { maModel, siatkaObiektu } from './modele';
import type { SiatkaObiektu } from './siatka';

/**
 * Jeden wspólny materiał wszystkich modeli (ADR-022): kolory niosą wierzchołki, więc kolejne
 * obiekty nie mnożą materiałów ani programów shadera.
 */
const MATERIAL = new MeshStandardMaterial({ vertexColors: true });

function geometria(siatka: SiatkaObiektu): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(siatka.pozycje, 3));
  g.setAttribute('color', new BufferAttribute(siatka.kolory, 3));
  // Siatka bez indeksów: normalne są płaskie (jedna na trójkąt).
  g.computeVertexNormals();
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/**
 * Model jednego obiektu: dokładnie jeden węzeł z `userData.idObiektu` (hak testowy liczy z niego
 * prostopadłościan, później zaznaczanie). Siatka liczy się tylko po zmianie obiektu (referencji —
 * Immer zostawia niezmienione obiekty) albo środka sceny; stara geometria jest zwalniana.
 */
function ModelBez({ obiekt, x, y }: { obiekt: Obiekt; x: number; y: number }) {
  const g = useMemo(() => {
    const siatka = siatkaObiektu(obiekt, [x, y]);
    return siatka ? geometria(siatka) : null;
  }, [obiekt, x, y]);
  useEffect(() => () => g?.dispose(), [g]);
  if (!g) return null;
  return (
    <mesh
      name={`obiekt:${obiekt.id}`}
      userData={{ idObiektu: obiekt.id }}
      geometry={g}
      material={MATERIAL}
      castShadow
      receiveShadow
    />
  );
}

const Model = memo(ModelBez);

/** Modele proceduralne obiektów, które je mają (budynki, zadaszenia, ogrodzenia). */
export function Modele({ obiekty, srodek }: { obiekty: readonly Obiekt[]; srodek: Punkt }) {
  return (
    <group name="modele">
      {obiekty.filter(maModel).map((o) => (
        <Model key={o.id} obiekt={o} x={srodek[0]} y={srodek[1]} />
      ))}
    </group>
  );
}
