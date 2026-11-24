import { memo, useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import { Linia } from './grafika/Linia';
import {
  BufferAttribute,
  BufferGeometry,
  Path,
  Shape,
  ShapeGeometry,
  Vector2,
  type Texture,
} from 'three';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { geometriaZSiatki, MATERIAL_MODELI } from './geometriaSceny';
import { makroTerenu } from './grafika/materialRoslin';
import { dodajPowierzchnie, zarejestrujPowierzchnie } from './grafika/materialPowierzchni';
import { WYSOKOSC_KRAWEZNIKA } from './grafika/obrzeze';
import { indeksRodzaju } from './grafika/powierzchnie';
import { poziomJakosci } from './jakosc';
import { nakladkaOrto } from './grafika/materialOrto';
import { uvZPozycjiKsztaltu, uvZPozycjiSceny, type OrtofotoSceny } from './grafika/ortofoto';
import type { Punkt } from '@/geometria/odcinki';
import type { ModelTerenu, Punkt2M } from './teren';
import { liniaNaTerenie, siatkaTerenu, type SiatkaTerenu, type TerenNmt } from './terenNmt';
import { WYSOKOSC_GRANICY } from './teren';

const wektory = (punkty: readonly Punkt2M[]) => punkty.map(([x, y]) => new Vector2(x, y));

function ksztalt(zewnetrzny: readonly Punkt2M[], otwor?: readonly Punkt2M[]): Shape {
  const s = new Shape(wektory(zewnetrzny));
  if (otwor) s.holes.push(new Path(wektory(otwor)));
  return s;
}

/** Linia boku przy drodze leży na wierzchu krawężnika (E9-04), nie wewnątrz niego. */
const NAD_KRAWEZNIKIEM_M = WYSOKOSC_KRAWEZNIKA / 1000 + 0.005;

/**
 * Materiały działki i otoczenia. Powstają w `useMemo`, ale do biblioteki powierzchni trafiają w efekcie: StrictMode
 * (dev) odtwarza efekty bez ponownego liczenia `useMemo`, więc rejestracja w pamiętanej wartości
 * zostałaby cofnięta sprzątaniem i teren zostałby bez tekstur.
 */
function useMaterialyTerenu(makro: boolean, nakladka: (() => unknown) | null) {
  const materialy = useMemo(
    () => ({
      dzialka: new MeshStandardNodeMaterial({ color: '#8fb56b' }),
      otoczenie: new MeshStandardNodeMaterial({ color: '#b9c9a3' }),
    }),
    [],
  );
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    // Makro szum (łaty ciemniejszej i jaśniejszej trawy) tylko na działce — otoczenie jest daleko.
    const wyrejestruj = [
      zarejestrujPowierzchnie(materialy.dzialka, {
        ...(makro ? { mnoznik: makroTerenu } : {}),
        ...(nakladka ? { nakladka } : {}),
      }),
      zarejestrujPowierzchnie(materialy.otoczenie, nakladka ? { nakladka } : {}),
    ];
    invalidate();
    return () => {
      for (const w of wyrejestruj) w();
    };
  }, [materialy, makro, nakladka, invalidate]);
  // Zwolnienie materiałów przy odmontowaniu (osobno od rejestracji: zmiana `makro` ich nie zwalnia).
  useEffect(
    () => () => {
      materialy.dzialka.dispose();
      materialy.otoczenie.dispose();
    },
    [materialy],
  );
  return materialy;
}

/** Nakładka zdjęcia dla materiałów terenu: `null`, dopóki tekstura się nie wczytała albo gdy zdjęcie wyłączone. */
function useNakladkaOrto(orto: OrtofotoSceny | null, tekstura: Texture | null) {
  const plan = orto?.plan;
  return useMemo(() => (tekstura && plan ? nakladkaOrto(tekstura, plan) : null), [tekstura, plan]);
}

/**
 * Teren: działka i otoczenie to dwie płaskie siatki na y = 0 bez nachodzenia (brak migotania
 * głębi); otoczenie ma otwór w kształcie granicy. Siatki tylko przyjmują cień (ADR-021).
 * Geometrie liczą się raz na `teren` (referencja z `modelSceny(site)`, ADR-025) i są zwalniane.
 * Granica (E9-04): na poziomach z obrzeżem niski pas (krawężnik przy drodze) zamiast cienkiej linii
 * — jedno wywołanie rysowania w obu wariantach; trawa działki ma makro szum koloru (łaty).
 */
function TerenBez({
  teren,
  poziom,
  srodek,
  orto,
  tekstura,
}: {
  tekstura: Texture | null;
  teren: ModelTerenu;
  poziom: number;
  srodek: Punkt;
  orto: OrtofotoSceny | null;
}) {
  const { obrzeze, makro } = poziomJakosci(poziom).roslinnosc;
  const geometrie = useMemo(() => {
    const dzialka = new ShapeGeometry(ksztalt(teren.dzialka));
    const otoczenie = new ShapeGeometry(ksztalt(teren.otoczenie.zewnatrz, teren.otoczenie.otwor));
    dodajPowierzchnie(dzialka, indeksRodzaju('trawa'));
    dodajPowierzchnie(otoczenie, indeksRodzaju('trawa'));
    if (orto) {
      for (const g of [dzialka, otoczenie]) {
        const uv = uvZPozycjiKsztaltu(g.getAttribute('position').array, srodek, orto.plan);
        g.setAttribute('uv', new BufferAttribute(uv, 2));
      }
    }
    return { dzialka, otoczenie };
  }, [teren, orto, srodek]);
  const nakladka = useNakladkaOrto(orto, tekstura);
  useEffect(
    () => () => {
      geometrie.dzialka.dispose();
      geometrie.otoczenie.dispose();
    },
    [geometrie],
  );
  const pasObrzeza = useMemo(
    () => (obrzeze ? geometriaZSiatki(teren.obrzeze) : null),
    [obrzeze, teren.obrzeze],
  );
  useEffect(() => () => pasObrzeza?.dispose(), [pasObrzeza]);
  const bokDrogi = useMemo(
    () =>
      teren.bokDrogi && obrzeze
        ? (teren.bokDrogi.map(([x, , z]) => [x, NAD_KRAWEZNIKIEM_M, z]) as [
            [number, number, number],
            [number, number, number],
          ])
        : teren.bokDrogi,
    [teren.bokDrogi, obrzeze],
  );
  const materialy = useMaterialyTerenu(makro, nakladka);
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
      {pasObrzeza ? (
        <mesh name="obrzeze" receiveShadow geometry={pasObrzeza} material={MATERIAL_MODELI} />
      ) : (
        <Linia punkty={teren.granica} kolor="#1f2937" grubosc={2} />
      )}
      {bokDrogi && <Linia punkty={bokDrogi} kolor="#dc2626" grubosc={4} />}
    </group>
  );
}

/** Geometria z części siatki terenu: wspólne atrybuty wierzchołków, własny indeks; `null` dla pustego zestawu. */
function geometriaTerenu(
  indeksy: Uint32Array,
  pozycje: BufferAttribute,
  normalne: BufferAttribute,
  uv: BufferAttribute | null,
): BufferGeometry | null {
  if (indeksy.length === 0) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', pozycje);
  g.setAttribute('normal', normalne);
  if (uv) g.setAttribute('uv', uv);
  g.setIndex(new BufferAttribute(indeksy, 1));
  dodajPowierzchnie(g, indeksRodzaju('trawa'));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/**
 * Teren z NMT (E11-03b): dwa węzły jak dotąd (`dzialka`, `otoczenie` — te same materiały i liczba wywołań
 * rysowania), siatka z wysokościami z NMT. Granica i bok przy drodze to linie prowadzone po terenie (obrzeże-pas
 * zostaje dla płaskiej sceny). Geometrie zwalniane przy zmianie siatki i odmontowaniu.
 */
function TerenZNmt({
  siatka,
  model,
  srodek,
  granica,
  krawedzDrogi,
  poziom,
  orto,
  tekstura,
}: {
  orto: OrtofotoSceny | null;
  tekstura: Texture | null;
  siatka: SiatkaTerenu;
  model: TerenNmt;
  srodek: Punkt;
  granica: readonly Punkt[];
  krawedzDrogi: number | undefined;
  poziom: number;
}) {
  const { makro } = poziomJakosci(poziom).roslinnosc;
  const geometrie = useMemo(() => {
    const pozycje = new BufferAttribute(siatka.pozycje, 3);
    const normalne = new BufferAttribute(siatka.normalne, 3);
    const uv = orto
      ? new BufferAttribute(uvZPozycjiSceny(siatka.pozycje, srodek, orto.plan), 2)
      : null;
    return {
      dzialka: geometriaTerenu(siatka.indeksyDzialki, pozycje, normalne, uv),
      otoczenie: geometriaTerenu(siatka.indeksyOtoczenia, pozycje, normalne, uv),
    };
  }, [siatka, orto, srodek]);
  const nakladka = useNakladkaOrto(orto, tekstura);
  useEffect(
    () => () => {
      geometrie.dzialka?.dispose();
      geometrie.otoczenie?.dispose();
    },
    [geometrie],
  );
  const materialy = useMaterialyTerenu(makro, nakladka);
  const linie = useMemo(() => {
    const n = granica.length;
    const a = krawedzDrogi === undefined ? undefined : granica[krawedzDrogi];
    const b = krawedzDrogi === undefined ? undefined : granica[(krawedzDrogi + 1) % n];
    return {
      granica: liniaNaTerenie(model, srodek, granica, WYSOKOSC_GRANICY, true),
      bokDrogi: a && b ? liniaNaTerenie(model, srodek, [a, b], WYSOKOSC_GRANICY) : null,
    };
  }, [model, srodek, granica, krawedzDrogi]);
  return (
    <group name="teren">
      {geometrie.dzialka && (
        <mesh
          receiveShadow
          name="dzialka"
          geometry={geometrie.dzialka}
          material={materialy.dzialka}
        />
      )}
      {geometrie.otoczenie && (
        <mesh
          receiveShadow
          name="otoczenie"
          geometry={geometrie.otoczenie}
          material={materialy.otoczenie}
        />
      )}
      <Linia punkty={linie.granica} kolor="#1f2937" grubosc={2} />
      {linie.bokDrogi && <Linia punkty={linie.bokDrogi} kolor="#dc2626" grubosc={4} />}
    </group>
  );
}

/** Teren z NMT dla `Teren` (E11-03b): model wysokości, środek sceny, granica (mm) i bok przy drodze. */
export interface DaneTerenuSceny {
  model: TerenNmt;
  srodek: Punkt;
  granica: readonly Punkt[];
  krawedzDrogi: number | undefined;
}

function TerenWybor({
  teren,
  poziom,
  nmt,
  srodek,
  orto,
  tekstura,
}: {
  teren: ModelTerenu;
  poziom: number;
  nmt: DaneTerenuSceny | null;
  /** Środek sceny (mm), potrzebny do UV zdjęcia. */
  srodek: Punkt;
  /** Zdjęcie terenu (E11-03c) albo null — poziom jakości z `teksturaOrto` = 0 daje null. */
  orto: OrtofotoSceny | null;
  /** Wczytana tekstura zdjęcia (z `useTeksturaOrto`) albo null — teren z trawą. */
  tekstura: Texture | null;
}) {
  const maks = poziomJakosci(poziom).terenNmt;
  const siatka = useMemo(
    () => (nmt && maks > 0 ? siatkaTerenu(nmt.model, nmt.srodek, nmt.granica, maks) : null),
    [nmt, maks],
  );
  if (nmt && siatka) {
    return (
      <TerenZNmt
        siatka={siatka}
        model={nmt.model}
        srodek={nmt.srodek}
        granica={nmt.granica}
        krawedzDrogi={nmt.krawedzDrogi}
        poziom={poziom}
        orto={orto}
        tekstura={tekstura}
      />
    );
  }
  return <TerenBez teren={teren} poziom={poziom} srodek={srodek} orto={orto} tekstura={tekstura} />;
}

/** Porównanie po referencji: `modelSceny` jest pamiętany po `site`, więc zmiana obiektu nie dotyka terenu. */
export const Teren = memo(TerenWybor);
