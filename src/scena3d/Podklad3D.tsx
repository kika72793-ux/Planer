import { useEffect, useState } from 'react';
import { DoubleSide, SRGBColorSpace, TextureLoader, type Texture } from 'three';
import { useThree } from '@react-three/fiber';
import type { Punkt } from '@/geometria/odcinki';
import {
  polozenieTablicy,
  WYSOKOSC_PODKLADU,
  wysokoscZdjecia,
  type StanPodkladow,
} from '@/ui/podklad';
import { katNaScene, mmNaScene, punktNaScene } from './uklad';

/** Tekstura z adresu danych; po wczytaniu prosi o ponowne rysowanie (`frameloop="demand"`). */
function useTekstura(adres: string): Texture | null {
  const [tekstura, ustaw] = useState<Texture | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    let aktywna = true;
    let wczytana: Texture | null = null;
    new TextureLoader().load(
      adres,
      (t) => {
        t.colorSpace = SRGBColorSpace;
        if (!aktywna) {
          t.dispose();
          return;
        }
        wczytana = t;
        ustaw(t);
        invalidate();
      },
      undefined,
      () => undefined,
    );
    return () => {
      aktywna = false;
      wczytana?.dispose();
      ustaw(null);
    };
  }, [adres, invalidate]);
  return tekstura;
}

const BEZ_TRAFIEN = () => null;

/** Wysokość terenu w punkcie (mm względem `y = 0` sceny, E11-03b); brak terenu — płasko. */
type WysokoscTerenu = ((p: Punkt) => number) | null | undefined;

function RzutWnetrza({
  podklad,
  srodek,
  teren,
}: {
  podklad: NonNullable<StanPodkladow['rzut']>;
  srodek: Punkt;
  teren: WysokoscTerenu;
}) {
  const tekstura = useTekstura(podklad.obraz);
  if (!tekstura) return null;
  return (
    <group
      name="podklad-rzutu"
      position={punktNaScene(
        podklad.pos,
        srodek,
        WYSOKOSC_PODKLADU + (teren ? teren(podklad.pos) : 0),
      )}
      rotation={[0, katNaScene(podklad.rot), 0]}
    >
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={BEZ_TRAFIEN} renderOrder={1}>
        <planeGeometry
          args={[
            mmNaScene(podklad.szerokoscPx * podklad.skala),
            mmNaScene(podklad.wysokoscPx * podklad.skala),
          ]}
        />
        <meshBasicMaterial
          map={tekstura}
          transparent
          opacity={podklad.przezroczystosc}
          depthWrite={false}
          polygonOffset
          polygonOffsetFactor={-4}
          polygonOffsetUnits={-4}
          toneMapped={false}
        />
      </mesh>
    </group>
  );
}

function Tablica({
  zdjecie,
  srodek,
  teren,
}: {
  zdjecie: NonNullable<StanPodkladow['zdjecie']>;
  srodek: Punkt;
  teren: WysokoscTerenu;
}) {
  const tekstura = useTekstura(zdjecie.obraz);
  if (!tekstura) return null;
  const wysokosc = wysokoscZdjecia(zdjecie);
  // Płaszczyzna domyślnie patrzy w +z sceny (na południe działki); kierunek na zewnątrz θ
  // (od wschodu, przeciwnie do zegara) wymaga obrotu o θ + 90°.
  const polozenie = polozenieTablicy(zdjecie);
  return (
    <group
      name="zdjecie-domu"
      position={punktNaScene(polozenie, srodek, teren ? teren(polozenie) : 0)}
      rotation={[0, katNaScene(zdjecie.kierunek + 9000), 0]}
    >
      <mesh position={[0, mmNaScene(wysokosc) / 2, 0]} raycast={BEZ_TRAFIEN}>
        <planeGeometry args={[mmNaScene(zdjecie.szerokosc), mmNaScene(wysokosc)]} />
        <meshBasicMaterial map={tekstura} side={DoubleSide} toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Podkłady w scenie: rzut wnętrza na podłodze i zdjęcie domu jako pionowa tablica. */
export function Podklady3D({
  podklady,
  srodek,
  wysokoscTerenu,
}: {
  podklady: StanPodkladow;
  srodek: Punkt;
  wysokoscTerenu?: WysokoscTerenu;
}) {
  return (
    <>
      {podklady.rzut?.widoczny && (
        <RzutWnetrza podklad={podklady.rzut} srodek={srodek} teren={wysokoscTerenu} />
      )}
      {podklady.zdjecie?.widoczny && (
        <Tablica zdjecie={podklady.zdjecie} srodek={srodek} teren={wysokoscTerenu} />
      )}
    </>
  );
}
