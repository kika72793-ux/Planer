import { memo, useEffect, useMemo } from 'react';
import { Line } from '@react-three/drei';
import { Path, Shape, ShapeGeometry, Vector2 } from 'three';
import { MeshStandardMaterial } from 'three';
import { dodajPowierzchnie, zastosujPowierzchnie } from './grafika/materialPowierzchni';
import { indeksRodzaju } from './grafika/powierzchnie';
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
 * Geometrie liczą się raz na `teren` (referencja z `modelSceny(site)`, ADR-025) i są zwalniane.
 */
function TerenBez({ teren }: { teren: ModelTerenu }) {
  const geometrie = useMemo(() => {
    const dzialka = new ShapeGeometry(ksztalt(teren.dzialka));
    const otoczenie = new ShapeGeometry(ksztalt(teren.otoczenie.zewnatrz, teren.otoczenie.otwor));
    dodajPowierzchnie(dzialka, indeksRodzaju('trawa'));
    dodajPowierzchnie(otoczenie, indeksRodzaju('trawa'));
    return { dzialka, otoczenie };
  }, [teren]);
  useEffect(
    () => () => {
      geometrie.dzialka.dispose();
      geometrie.otoczenie.dispose();
    },
    [geometrie],
  );
  const materialy = useMemo(
    () => ({
      dzialka: zastosujPowierzchnie(new MeshStandardMaterial({ color: '#8fb56b' })),
      otoczenie: zastosujPowierzchnie(new MeshStandardMaterial({ color: '#b9c9a3' })),
    }),
    [],
  );
  useEffect(
    () => () => {
      materialy.dzialka.dispose();
      materialy.otoczenie.dispose();
    },
    [materialy],
  );
  return (
    <group name="teren">
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        name="dzialka"
        geometry={geometrie.dzialka}
        material={materialy.dzialka}
      />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        name="otoczenie"
        geometry={geometrie.otoczenie}
        material={materialy.otoczenie}
      />
      <Line points={teren.granica} color="#1f2937" lineWidth={2} />
      {teren.bokDrogi && <Line points={teren.bokDrogi} color="#dc2626" lineWidth={4} />}
    </group>
  );
}

/** Porównanie po referencji: `modelSceny` jest pamiętany po `site`, więc zmiana obiektu nie dotyka terenu. */
export const Teren = memo(TerenBez);
