import { memo, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { Linia } from './grafika/Linia';
import { Path, Shape, ShapeGeometry, Vector2 } from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { dodajPowierzchnie, zarejestrujPowierzchnie } from './grafika/materialPowierzchni';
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
  // Materiały powstają w `useMemo`, ale do biblioteki powierzchni trafiają w efekcie: StrictMode
  // (dev) odtwarza efekty bez ponownego liczenia `useMemo`, więc rejestracja w pamiętanej wartości
  // zostałaby cofnięta sprzątaniem i teren zostałby bez tekstur.
  const materialy = useMemo(
    () => ({
      dzialka: new MeshStandardNodeMaterial({ color: '#8fb56b' }),
      otoczenie: new MeshStandardNodeMaterial({ color: '#b9c9a3' }),
    }),
    [],
  );
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const wyrejestruj = [
      zarejestrujPowierzchnie(materialy.dzialka),
      zarejestrujPowierzchnie(materialy.otoczenie),
    ];
    invalidate();
    return () => {
      for (const w of wyrejestruj) w();
      materialy.dzialka.dispose();
      materialy.otoczenie.dispose();
    };
  }, [materialy, invalidate]);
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
      <Linia punkty={teren.granica} kolor="#1f2937" grubosc={2} />
      {teren.bokDrogi && <Linia punkty={teren.bokDrogi} kolor="#dc2626" grubosc={4} />}
    </group>
  );
}

/** Porównanie po referencji: `modelSceny` jest pamiętany po `site`, więc zmiana obiektu nie dotyka terenu. */
export const Teren = memo(TerenBez);
