import { memo, useEffect, useMemo, useState } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import type { KatalogMebli } from '@/wnetrza/katalogMebli';
import { geometriaZSiatki, MATERIAL_MODELI, MATERIAL_ZAZNACZONY } from './geometriaSceny';
import { wczytajKatalogSceny } from './katalogSceny';
import type { TerenNmt } from './terenNmt';
import { mmNaScene } from './uklad';
import { domMaMeble, MEBLE_WLACZONE, siatkaMebli } from './meble3d';

/**
 * Meble w 3D (E15-01e, ADR-040): jeden węzeł `meble:<domId>` (scalona siatka, jedno wywołanie rysowania
 * i jedno w cieniach) na dom z meblami. Katalog (`dane/meble/katalog.json`) ładuje się leniwie, tu — w kawałku
 * sceny — i dopiero gdy jakiś dom ma meble; do tego czasu mebli nie rysujemy (bez migania prostopadłościanami).
 * Błąd ładowania → wszystkie meble jako prostopadłościany `size` (jak nieznany `catalogId`).
 */

type Stan = { stan: 'czeka' } | { stan: 'gotowy'; katalog: KatalogMebli | null };

/** Katalog mebli dla spaceru (przeszkody): `null` do czasu wczytania albo przy błędzie. */
export function useKatalogMebli(potrzebny: boolean): KatalogMebli | null {
  const stan = useKatalog(potrzebny);
  return stan.stan === 'gotowy' ? stan.katalog : null;
}

function useKatalog(potrzebny: boolean): Stan {
  const [stan, ustaw] = useState<Stan>({ stan: 'czeka' });
  useEffect(() => {
    if (!potrzebny) return;
    let zywy = true;
    void wczytajKatalogSceny().then((katalog) => {
      if (zywy) ustaw({ stan: 'gotowy', katalog });
    });
    return () => {
      zywy = false;
    };
  }, [potrzebny]);
  return stan;
}

function MeblaDomuBez({
  dom,
  srodek,
  katalog,
  doKondygnacji,
  rzuca,
  zaznaczony,
  poziomTerenuMm,
}: {
  dom: ObiektTypu<'house'>;
  srodek: Punkt;
  katalog: KatalogMebli | null;
  doKondygnacji: string | null;
  rzuca: boolean;
  zaznaczony: boolean;
  /** Poziom domu na terenie (E11-03b, mm względem `y = 0` sceny); 0 bez NMT. */
  poziomTerenuMm: number;
}) {
  const wynik = useMemo(() => {
    const m = siatkaMebli(dom, srodek, katalog, { doKondygnacji });
    if (!m) return null;
    const g = geometriaZSiatki(m.siatka);
    g.userData['zakresyMebli'] = m.zakresy;
    return { g, zakresy: m.zakresy };
  }, [dom, srodek, katalog, doKondygnacji]);
  const g = wynik?.g;
  useEffect(
    () => () => {
      g?.dispose();
    },
    [g],
  );
  if (!wynik) return null;
  return (
    <mesh
      name={`meble:${dom.id}`}
      userData={{ idDomuMebli: dom.id, zakresyMebli: wynik.zakresy }}
      position={poziomTerenuMm === 0 ? undefined : [0, mmNaScene(poziomTerenuMm), 0]}
      geometry={wynik.g}
      material={zaznaczony ? MATERIAL_ZAZNACZONY : MATERIAL_MODELI}
      castShadow={rzuca}
      receiveShadow
    />
  );
}

const MeblaDomu = memo(MeblaDomuBez);

export function Meble3D({
  obiekty,
  srodek,
  doKondygnacji,
  rzuca,
  zaznaczone,
  teren = null,
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  doKondygnacji: string | null;
  rzuca: boolean;
  zaznaczone: ReadonlySet<string>;
  teren?: TerenNmt | null;
}) {
  const domy = useMemo(
    () => obiekty.filter((o): o is ObiektTypu<'house'> => o.type === 'house' && domMaMeble(o)),
    [obiekty],
  );
  const stan = useKatalog(MEBLE_WLACZONE && domy.length > 0);
  if (!MEBLE_WLACZONE || stan.stan !== 'gotowy') return null;
  return (
    <>
      {domy.map((d) => (
        <MeblaDomu
          key={d.id}
          dom={d}
          srodek={srodek}
          katalog={stan.katalog}
          doKondygnacji={doKondygnacji}
          rzuca={rzuca}
          zaznaczony={zaznaczone.has(d.id)}
          poziomTerenuMm={teren?.poziomObiektu(d) ?? 0}
        />
      ))}
    </>
  );
}
