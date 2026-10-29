import { memo } from 'react';
import { Line } from '@react-three/drei';
import { Path, Shape, Vector2 } from 'three';
import type { ModelTerenu, Punkt2M } from './teren';

const wektory = (punkty: readonly Punkt2M[]) => punkty.map(([x, y]) => new Vector2(x, y));

function ksztalt(zewnetrzny: readonly Punkt2M[], otwor?: readonly Punkt2M[]): Shape {
  const s = new Shape(wektory(zewnetrzny));
  if (otwor) s.holes.push(new Path(wektory(otwor)));
  return s;
}

/**
 * Teren: działka i otoczenie to dwie płaskie siatki na y = 0 bez nachodzenia (brak migotania
 * głębi); otoczenie ma otwór w kształcie granicy. Siatki tylko przyjmują cień (ADR-021).
 */
function TerenBez({ teren }: { teren: ModelTerenu }) {
  return (
    <group name="teren">
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow name="dzialka">
        <shapeGeometry args={[ksztalt(teren.dzialka)]} />
        <meshStandardMaterial color="#8fb56b" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow name="otoczenie">
        <shapeGeometry args={[ksztalt(teren.otoczenie.zewnatrz, teren.otoczenie.otwor)]} />
        <meshStandardMaterial color="#b9c9a3" />
      </mesh>
      <Line points={teren.granica} color="#1f2937" lineWidth={2} />
      {teren.bokDrogi && <Line points={teren.bokDrogi} color="#dc2626" lineWidth={4} />}
    </group>
  );
}

const rowne = (a: ModelTerenu, b: ModelTerenu) => JSON.stringify(a) === JSON.stringify(b);

export const Teren = memo(TerenBez, (a, b) => rowne(a.teren, b.teren));
