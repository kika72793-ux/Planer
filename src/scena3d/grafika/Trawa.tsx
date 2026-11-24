import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  Matrix4,
  Quaternion,
  Vector3,
  type InstancedMesh,
} from 'three';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { pojemnoscInstancji } from '@/scena3d/instancje';
import { czyRendererProgramowy, opisGpu, poziomJakosci, promienTrawy } from '@/scena3d/jakosc';
import { materialTrawy } from './materialRoslin';
import { maksKepek, RozmieszczenieTrawy, siatkaKepki } from './trawa';

/** Przebudowa zestawu kępek, gdy pieszy odejdzie od środka poprzedniego zestawu o tyle (mm). */
const PROG_PRZEBUDOWY_MM = 1500;
/** Zapas promienia zestawu ponad promień zanikania (m): kępki za zanikiem nie „wskakują” po przebudowie. */
const ZAPAS_M = PROG_PRZEBUDOWY_MM / 1000 + 0.5;

const OS_Y = new Vector3(0, 1, 0);

/**
 * Trawa blisko pieszego (E9-04): jeden `InstancedMesh` kępek (5 źdźbeł) w promieniu poziomu
 * jakości wokół kamery, tylko na terenie działki poza obiektami (`RozmieszczenieTrawy`). Zestaw
 * odświeżamy w klatce, gdy pieszy przejdzie 1,5 m od poprzedniego środka — w klatce, która i tak
 * powstaje; sama trawa niczego nie zamawia (`frameloop="demand"`). Wygląd daleko i bez trawy:
 * tekstura trawy terenu (E9-01). Montowana tylko w spacerze na poziomach z `trawaPromienM` > 0, a na
 * renderowaniu programowym w trybie Auto — wcale (`promienTrawy`).
 */
export function Trawa({
  boundary,
  obiekty,
  srodek,
  poziom,
  reczny,
  wymuszenie,
}: {
  boundary: Projekt['site']['boundary'];
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  poziom: number;
  /** Poziom wybrany ręcznie w przełączniku jakości — znosi ograniczenie renderowania programowego. */
  reczny: boolean;
  /** `?trawa=1` / `?trawa=0` (`wymuszenieTrawy`) albo `null`. */
  wymuszenie: boolean | null;
}) {
  const gl = useThree((s) => s.gl);
  const programowy = useMemo(() => czyRendererProgramowy(opisGpu(gl)), [gl]);
  const promien = promienTrawy(poziom, { programowy, reczny, wymuszenie });
  return promien > 0 ? (
    <KepkiTrawy
      boundary={boundary}
      obiekty={obiekty}
      srodek={srodek}
      promien={promien}
      komorka={poziomJakosci(poziom).roslinnosc.trawaKomorkaM}
    />
  ) : null;
}

function KepkiTrawy({
  boundary,
  obiekty,
  srodek,
  promien,
  komorka,
}: {
  boundary: Projekt['site']['boundary'];
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  promien: number;
  komorka: number;
}) {
  const ref = useRef<InstancedMesh>(null);
  const kamera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const rozmieszczenie = useMemo(
    () => new RozmieszczenieTrawy(boundary, obiekty, Math.round(komorka * 1000)),
    [boundary, obiekty, komorka],
  );
  const pojemnosc = pojemnoscInstancji(maksKepek(promien + ZAPAS_M, komorka));
  const geometria = useMemo(() => {
    const s = siatkaKepki();
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(s.pozycje, 3));
    g.setAttribute('color', new BufferAttribute(s.kolory, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }, []);
  useEffect(() => () => geometria.dispose(), [geometria]);
  const material = useMemo(() => materialTrawy(promien), [promien]);
  // Środek ostatnio zbudowanego zestawu (mm); `null` — zestaw do zbudowania w najbliższej klatce.
  const srodekZestawu = useRef<Punkt | null>(null);
  const macierz = useMemo(() => new Matrix4(), []);
  const kwaternion = useMemo(() => new Quaternion(), []);
  const polozenie = useMemo(() => new Vector3(), []);
  const skala = useMemo(() => new Vector3(), []);

  // Nowy teren / poziom / mesh: zestaw trzeba zbudować od nowa.
  useLayoutEffect(() => {
    srodekZestawu.current = null;
    ref.current?.instanceMatrix.setUsage(DynamicDrawUsage);
    invalidate();
  }, [rozmieszczenie, pojemnosc, invalidate]);

  useFrame(() => {
    const m = ref.current;
    if (!m) return;
    const poz: Punkt = [srodek[0] + kamera.position.x * 1000, srodek[1] - kamera.position.z * 1000];
    const poprzedni = srodekZestawu.current;
    if (poprzedni && Math.hypot(poz[0] - poprzedni[0], poz[1] - poprzedni[1]) < PROG_PRZEBUDOWY_MM)
      return;
    const kepki = rozmieszczenie.wPromieniu(poz, promien + ZAPAS_M).slice(0, pojemnosc);
    kepki.forEach((k, i) => {
      polozenie.set((k.x - srodek[0]) / 1000, 0, -(k.y - srodek[1]) / 1000);
      kwaternion.setFromAxisAngle(OS_Y, k.obrot);
      skala.set(k.szerokosc, k.wysokosc, k.szerokosc);
      m.setMatrixAt(i, macierz.compose(polozenie, kwaternion, skala));
    });
    m.count = kepki.length;
    m.visible = kepki.length > 0;
    m.instanceMatrix.needsUpdate = true;
    srodekZestawu.current = poz;
  });

  return (
    <instancedMesh
      ref={ref}
      name="trawa"
      args={[geometria, material, pojemnosc]}
      // Zestaw jest wokół kamery i zanika z odległością: odrzucanie poza kadrem niczego nie daje.
      frustumCulled={false}
      castShadow={false}
      receiveShadow
      raycast={() => undefined}
    />
  );
}
