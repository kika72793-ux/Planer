import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import {
  Color,
  InstancedBufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type InstancedMesh,
} from 'three';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import { geometriaZSiatki, MATERIAL_MODELI } from './geometriaSceny';
import {
  instancjeZieleni,
  pojemnoscInstancji,
  type GrupaInstancji,
  type RodzajInstancji,
} from './instancje';
import { rzucaCien } from './jakosc';

/** Typ obiektu, od którego zależy cień rodzaju (drzewo — pień i korona, krzew — krzew). */
const TYP_RODZAJU: Readonly<Record<RodzajInstancji, 'tree' | 'shrub'>> = {
  pien: 'tree',
  'korona-lisciasta': 'tree',
  'korona-iglasta': 'tree',
  krzew: 'shrub',
};

const BEZ_OBROTU = new Quaternion();

/** Mnożnik koloru wierzchołków zaznaczonej instancji (przesunięcie w stronę fuksji, ADR-026). */
export const KOLOR_ZAZNACZENIA_INSTANCJI = new Color(1.5, 0.7, 1.5);
const BIALY = new Color(1, 1, 1);

/**
 * Jeden `InstancedMesh` rodzaju (ADR-025): wspólna siatka jednostkowa, macierz instancji =
 * przesunięcie i skala. Pojemność to potęga 2 (zmiana `args` tylko przy przekroczeniu),
 * `count` = liczba instancji. `userData.idObiektow[i]` to id obiektu instancji `i`
 * (zaznaczanie w 3D: `instanceId` → id; hak testowy).
 */
function GrupaMesh({
  grupa,
  poziom,
  zaznaczone,
}: {
  grupa: GrupaInstancji;
  poziom: number;
  zaznaczone: ReadonlySet<string>;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  const geometria = useMemo(() => geometriaZSiatki(grupa.siatka), [grupa.siatka]);
  useEffect(() => () => geometria.dispose(), [geometria]);
  const liczba = grupa.instancje.length;
  const pojemnosc = pojemnoscInstancji(liczba);

  // Układ efektów: po przebudowie `instancedMesh` (nowe `args`) ref wskazuje nowy obiekt.
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const macierz = new Matrix4();
    const przesuniecie = new Vector3();
    const skala = new Vector3();
    grupa.instancje.forEach((i, k) => {
      przesuniecie.set(...i.przesuniecie);
      skala.set(...i.skala);
      macierz.compose(przesuniecie, BEZ_OBROTU, skala);
      m.setMatrixAt(k, macierz);
    });
    m.count = liczba;
    // Kolor instancji od montażu, na biało dla całej pojemności: shader z instancingiem koloru
    // kompiluje się raz, a pierwsze zaznaczenie nie powoduje rekompilacji (ADR-026).
    if (m.instanceColor?.count !== pojemnosc) {
      m.instanceColor = new InstancedBufferAttribute(new Float32Array(pojemnosc * 3).fill(1), 3);
    }
    m.instanceMatrix.needsUpdate = true;
    // Bez tego odrzucanie poza kadrem używałoby sfery z poprzednich instancji.
    m.computeBoundingSphere();
    m.userData['idObiektow'] = grupa.instancje.map((i) => i.id);
    invalidate();
  }, [grupa, liczba, pojemnosc, invalidate]);

  // Podświetlenie zaznaczonych w tej samej klatce (układ efektów + invalidate). Klucz jest
  // tekstem, więc nowa referencja zbioru o tej samej zawartości niczego nie przelicza.
  const klucz = grupa.instancje.map((i) => (zaznaczone.has(i.id) ? '1' : '0')).join('');
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m?.instanceColor) return;
    for (let k = 0; k < klucz.length; k++) {
      m.setColorAt(k, klucz[k] === '1' ? KOLOR_ZAZNACZENIA_INSTANCJI : BIALY);
    }
    m.instanceColor.needsUpdate = true;
    invalidate();
  }, [klucz, grupa, pojemnosc, invalidate]);

  return (
    <instancedMesh
      // Zmiana pojemności tworzy nowy obiekt (args), więc klucz nie jest potrzebny.
      ref={ref}
      name={`instancje:${grupa.rodzaj}`}
      args={[geometria, MATERIAL_MODELI, pojemnosc]}
      castShadow={rzucaCien(TYP_RODZAJU[grupa.rodzaj], poziom)}
      receiveShadow
    />
  );
}

/** Zieleń projektu jako instancje: tylko niepuste rodzaje (puste nie dają wywołania rysowania). */
export function Instancje({
  obiekty,
  srodek,
  poziom,
  zaznaczone,
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  poziom: number;
  zaznaczone: ReadonlySet<string>;
}) {
  const grupy = useMemo(() => instancjeZieleni(obiekty, srodek), [obiekty, srodek]);
  return (
    <>
      {grupy.map(
        (g) =>
          g.instancje.length > 0 && (
            <GrupaMesh key={g.rodzaj} grupa={g} poziom={poziom} zaznaczone={zaznaczone} />
          ),
      )}
    </>
  );
}
