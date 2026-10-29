import { memo } from 'react';
import { Shape, Vector2 } from 'three';
import type { BrylaZastepcza } from './bryly';

const KOLOR: Record<BrylaZastepcza['kategoria'], string> = {
  budynek: '#e0d3b8',
  zadaszenie: '#b08968',
  nawierzchnia: '#9ca3af',
  instalacja: '#64748b',
  zielen: '#4d7c0f',
  ogrodzenie: '#78716c',
};

/**
 * Graniastosłup rzutu. Kształt leży w płaszczyźnie (x, y) w metrach i rośnie wzdłuż +z;
 * obrót −90° wokół X daje dokładnie (x, h, −y) (ADR-021). `name` i `userData` — testy
 * i późniejsze zaznaczanie.
 */
function BrylaBez({ bryla }: { bryla: BrylaZastepcza }) {
  const ksztalt = new Shape(bryla.kontur.map(([x, y]) => new Vector2(x, y)));
  return (
    <mesh
      name={`obiekt:${bryla.id}`}
      userData={{ idObiektu: bryla.id }}
      rotation={[-Math.PI / 2, 0, 0]}
      castShadow
      receiveShadow
    >
      <extrudeGeometry args={[ksztalt, { depth: bryla.wysokosc, bevelEnabled: false }]} />
      <meshStandardMaterial color={KOLOR[bryla.kategoria]} />
    </mesh>
  );
}

const Bryla = memo(
  BrylaBez,
  (a, b) =>
    a.bryla.wysokosc === b.bryla.wysokosc &&
    a.bryla.kategoria === b.bryla.kategoria &&
    JSON.stringify(a.bryla.kontur) === JSON.stringify(b.bryla.kontur),
);

export function Bryly({ bryly }: { bryly: readonly BrylaZastepcza[] }) {
  return (
    <group name="bryly">
      {bryly.map((b) => (
        <Bryla key={b.id} bryla={b} />
      ))}
    </group>
  );
}
