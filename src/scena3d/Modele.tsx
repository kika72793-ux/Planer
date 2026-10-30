import { memo, useEffect, useMemo } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import { geometriaZSiatki, MATERIAL_MODELI } from './geometriaSceny';
import { czyInstancjonowany } from './instancje';
import { Instancje } from './Instancje';
import { rzucaCien } from './jakosc';
import { siatkaObiektu } from './modele';

/**
 * Model jednego obiektu: dokładnie jeden węzeł z `userData.idObiektu` (hak testowy liczy z niego
 * prostopadłościan, później zaznaczanie). Siatka liczy się tylko po zmianie obiektu (referencji —
 * Immer zostawia niezmienione obiekty) albo środka sceny; stara geometria jest zwalniana.
 * Zmiana `rzuca` (poziom jakości) nie przelicza siatki.
 */
function ModelBez({
  obiekt,
  x,
  y,
  rzuca,
}: {
  obiekt: Obiekt;
  x: number;
  y: number;
  rzuca: boolean;
}) {
  const g = useMemo(() => geometriaZSiatki(siatkaObiektu(obiekt, [x, y])), [obiekt, x, y]);
  useEffect(() => () => g.dispose(), [g]);
  return (
    <mesh
      name={`obiekt:${obiekt.id}`}
      userData={{ idObiektu: obiekt.id }}
      geometry={g}
      material={MATERIAL_MODELI}
      castShadow={rzuca}
      receiveShadow
    />
  );
}

const Model = memo(ModelBez);

/**
 * Modele proceduralne obiektów projektu (ADR-023). Zieleń (drzewa, krzewy) idzie przez
 * instancje (ADR-025) — jeden węzeł `InstancedMesh` na rodzaj; reszta to jeden węzeł na obiekt.
 */
export function Modele({
  obiekty,
  srodek,
  poziom,
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  /** Poziom jakości (`jakosc.ts`): od niego zależy, które modele rzucają cień. */
  poziom: number;
}) {
  return (
    <group name="modele">
      {obiekty.map(
        (o) =>
          !czyInstancjonowany(o) && (
            <Model
              key={o.id}
              obiekt={o}
              x={srodek[0]}
              y={srodek[1]}
              rzuca={rzucaCien(o.type, poziom)}
            />
          ),
      )}
      <Instancje obiekty={obiekty} srodek={srodek} poziom={poziom} />
    </group>
  );
}
