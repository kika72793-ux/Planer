import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  Color,
  InstancedBufferAttribute,
  Matrix4,
  Quaternion,
  Vector3,
  type BufferGeometry,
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
import { materialKorony } from './grafika/materialRoslin';
import {
  czyBlisko,
  czyKorona,
  losoweZId,
  siatkaBogata,
  type RodzajKorony,
} from './grafika/roslinnosc';
import { poziomJakosci, rzucaCien } from './jakosc';
import type { TerenNmt } from './terenNmt';

/** Typ obiektu, od którego zależy cień rodzaju (drzewo — pień i korona, krzew — krzew). */
const TYP_RODZAJU: Readonly<Record<RodzajInstancji, 'tree' | 'shrub'>> = {
  pien: 'tree',
  'korona-lisciasta': 'tree',
  'korona-iglasta': 'tree',
  krzew: 'shrub',
};

const BEZ_OBROTU = new Quaternion();

/**
 * Geometria bogatej korony (E9-04): siatka bazowa + płaty z atrybutami wierzchołków (`plat`,
 * `srodekPlata`) i atrybutami instancji (`instSkalaLod`: skala osi w metrach i LOD, `instLosowe`:
 * ziarna, faza wiatru, odcień) — pojemność jak bufor macierzy. Obwiednia = obwiednia siatki
 * bazowej (płaty mieszczą się w niej z konstrukcji), więc hak i zaznaczanie nie zmieniają się.
 */
function geometriaBogata(rodzaj: RodzajKorony, pojemnosc: number): BufferGeometry {
  const b = siatkaBogata(rodzaj);
  const g = geometriaZSiatki({ ...b, czesci: [] });
  g.setAttribute('plat', new BufferAttribute(b.platy, 1));
  g.setAttribute('srodekPlata', new BufferAttribute(b.srodki, 3));
  g.setAttribute('instSkalaLod', new InstancedBufferAttribute(new Float32Array(pojemnosc * 4), 4));
  g.setAttribute('instLosowe', new InstancedBufferAttribute(new Float32Array(pojemnosc * 4), 4));
  return g;
}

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
  const kamera = useThree((s) => s.camera);
  const liczba = grupa.instancje.length;
  const pojemnosc = pojemnoscInstancji(liczba);
  // Bogate bryły (E9-04): korony na poziomach, które je mają; pień zawsze prosty. Rodzaj korony
  // wybiera geometrię i materiał (LOD, kształt z id i wiatr działają w cieniowaniu wierzchołków).
  const roslinnosc = poziomJakosci(poziom).roslinnosc;
  const rodzajKorony = czyKorona(grupa.rodzaj) && roslinnosc.bogate ? grupa.rodzaj : null;
  const geometria = useMemo(
    () =>
      rodzajKorony ? geometriaBogata(rodzajKorony, pojemnosc) : geometriaZSiatki(grupa.siatka),
    [rodzajKorony, pojemnosc, grupa.siatka],
  );
  useEffect(() => () => geometria.dispose(), [geometria]);
  const material = rodzajKorony ? materialKorony(rodzajKorony) : MATERIAL_MODELI;
  const prog = roslinnosc.lodProg;

  // Najnowszy stan dla `przeliczLod` (wołanego też z `useFrame`): bez zależności od każdej zmiany propsów.
  const stan = useRef({ grupa, geometria, rodzajKorony, prog });
  useLayoutEffect(() => {
    stan.current = { grupa, geometria, rodzajKorony, prog };
  });

  /** LOD koron: pełna bryła blisko kamery (z histerezą); zmiana zapisuje atrybut instancji. */
  const przeliczLod = useCallback(() => {
    const { grupa: g, geometria: geo, rodzajKorony: rodzaj, prog: p } = stan.current;
    const atrybut = geo.getAttribute('instSkalaLod') as InstancedBufferAttribute | undefined;
    if (!atrybut || !rodzaj) return;
    const tablica = atrybut.array as Float32Array;
    const kp = kamera.position;
    let zmiana = false;
    g.instancje.forEach((i, k) => {
      const [x, y, z] = i.przesuniecie;
      const bylBlisko = tablica[k * 4 + 3] === 1;
      const blisko = czyBlisko(
        2 * i.skala[0],
        Math.hypot(kp.x - x, kp.y - y, kp.z - z),
        p,
        bylBlisko,
      );
      if (blisko !== bylBlisko) {
        tablica[k * 4 + 3] = blisko ? 1 : 0;
        zmiana = true;
      }
    });
    if (zmiana) atrybut.needsUpdate = true;
  }, [kamera]);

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
    if (rodzajKorony) {
      // Skala osi (m) i losowość z id obiektu (deterministyczna: to samo drzewo wygląda tak samo).
      const skalaLod = geometria.getAttribute('instSkalaLod') as InstancedBufferAttribute;
      const losowe = geometria.getAttribute('instLosowe') as InstancedBufferAttribute;
      grupa.instancje.forEach((i, k) => {
        const l = losoweZId(i.id);
        losowe.setXYZW(k, l.a, l.b, l.faza, l.odcien);
        skalaLod.setXYZW(k, i.skala[0], i.skala[1], i.skala[2], 0);
      });
      losowe.needsUpdate = true;
      przeliczLod();
      skalaLod.needsUpdate = true;
    }
    invalidate();
  }, [grupa, liczba, pojemnosc, geometria, rodzajKorony, przeliczLod, invalidate]);

  // LOD przy ruchu kamery: liczymy w klatce, która i tak powstaje (rysowanie na żądanie).
  useFrame(przeliczLod);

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
  }, [klucz, grupa, pojemnosc, geometria, invalidate]);

  return (
    <instancedMesh
      // Zmiana pojemności, geometrii albo materiału tworzy nowy obiekt (args).
      ref={ref}
      name={`instancje:${grupa.rodzaj}`}
      args={[geometria, material, pojemnosc]}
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
  teren = null,
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  poziom: number;
  zaznaczone: ReadonlySet<string>;
  /** Teren z NMT (E11-03b): drzewa i krzewy stoją na nim w swoim punkcie; null — płasko. */
  teren?: TerenNmt | null;
}) {
  const grupy = useMemo(
    () => instancjeZieleni(obiekty, srodek, teren?.wysokosc),
    [obiekty, srodek, teren],
  );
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
