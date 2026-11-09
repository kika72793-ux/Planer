import { memo, useEffect, useMemo, useState } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import type { ThreeEvent } from '@react-three/fiber';
import { geometriaZSiatki, MATERIAL_MODELI, MATERIAL_ZAZNACZONY } from './geometriaSceny';
import { czyInstancjonowany } from './instancje';
import { Instancje } from './Instancje';
import { poziomJakosci, rzucaCien, type ArchitekturaPoziomu } from './jakosc';
import { widokiObiektow, widokObiektu } from './kondygnacje3d';
import { Meble3D } from './Meble3D';
import { idMeblaTrafienia, obiektyBezZmianMebli } from './meble3d';
import { siatkaObiektu } from './modele';
import { wykonczeniaDomu, type WykonczeniaDomu } from './wykonczenia3d';
import { idTrafienia } from './zaznaczanie';

/**
 * Model jednego obiektu: dokładnie jeden węzeł z `userData.idObiektu` (hak testowy liczy z niego
 * prostopadłościan, później zaznaczanie). Siatka liczy się tylko po zmianie obiektu (referencji —
 * Immer zostawia niezmienione obiekty) albo środka sceny; stara geometria jest zwalniana.
 * Zmiana `rzuca` (poziom jakości) nie przelicza siatki; zmiana szczegółów architektury (E9-10: poziom
 * 3 → 4) — tak (poziomy 0–3 dzielą jedną referencję, więc ich zmiana siatek nie rusza).
 */
function ModelBez({
  obiekt,
  x,
  y,
  rzuca,
  zaznaczony,
  architektura,
  stropy,
  doKondygnacji,
  poziomMm,
  wykonczenia,
}: {
  obiekt: Obiekt;
  x: number;
  y: number;
  rzuca: boolean;
  zaznaczony: boolean;
  architektura: ArchitekturaPoziomu;
  /** Kondygnacje (E13-01e): stropy domu, widok „do kondygnacji” i poziom ściany działowej. */
  stropy: boolean;
  doKondygnacji: string | null;
  poziomMm: number;
  /** Wykończenia pokojów domu (E13-04c); stabilna referencja per wersja domu. */
  wykonczenia: WykonczeniaDomu | null;
}) {
  const g = useMemo(
    () =>
      geometriaZSiatki(
        siatkaObiektu(obiekt, [x, y], architektura, {
          stropy,
          doKondygnacji,
          poziom: poziomMm,
          wykonczenia,
        }),
      ),
    [obiekt, x, y, architektura, stropy, doKondygnacji, poziomMm, wykonczenia],
  );
  useEffect(() => () => g.dispose(), [g]);
  return (
    <mesh
      name={`obiekt:${obiekt.id}`}
      userData={{ idObiektu: obiekt.id }}
      geometry={g}
      material={zaznaczony ? MATERIAL_ZAZNACZONY : MATERIAL_MODELI}
      castShadow={rzuca}
      receiveShadow
    />
  );
}

const Model = memo(ModelBez);

const BRAK: readonly string[] = [];

/** Klik w meble zaznacza dom (meble nie są jeszcze zaznaczalne osobno — E15-02). */
const idDomuMebli = (userData: Readonly<Record<string, unknown>>): string | null => {
  const id = userData['idDomuMebli'];
  return typeof id === 'string' ? id : null;
};

/**
 * Modele proceduralne obiektów projektu (ADR-023). Zieleń (drzewa, krzewy) idzie przez
 * instancje (ADR-025) — jeden węzeł `InstancedMesh` na rodzaj; reszta to jeden węzeł na obiekt.
 */
export function Modele({
  obiekty,
  srodek,
  poziom,
  zaznaczone = BRAK,
  naWybor,
  doKondygnacji = null,
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  /** Poziom jakości (`jakosc.ts`): od niego zależy, które modele rzucają cień. */
  poziom: number;
  /** Id zaznaczonych obiektów (ADR-026): podświetlone zamianą materiału / kolorem instancji. */
  zaznaczone?: readonly string[];
  /** Wywoływane raz na kliknięcie, z najbliższym trafionym obiektem; brak → bez obsługi. */
  naWybor?: (id: string, przelacz: boolean, mebelId?: string) => void;
  /**
   * „Pokaż do kondygnacji” (E13-01e): id kondygnacji domu albo null (wszystkie). Dom jest wtedy przebudowany
   * do wierzchu tej kondygnacji (bez dachu), a ściany działowe wyższych kondygnacji nie są rysowane.
   */
  doKondygnacji?: string | null;
}) {
  const zbior = useMemo(() => new Set(zaznaczone), [zaznaczone]);
  const { architektura, kondygnacje, wykonczenia, meble } = poziomJakosci(poziom);
  // Siatka domu nie zależy od mebli (E15-01e): przy zmianie samych mebli dom zachowuje poprzednią referencję.
  const [stabilne, ustawStabilne] = useState({ zrodlo: obiekty, wynik: obiekty });
  let aktualne = stabilne;
  if (stabilne.zrodlo !== obiekty) {
    aktualne = { zrodlo: obiekty, wynik: obiektyBezZmianMebli(stabilne.wynik, obiekty) };
    ustawStabilne(aktualne);
  }
  const bezMebli = aktualne.wynik;
  // Widok kondygnacji liczy się po zmianie obiektów albo wyboru, nie w każdej klatce.
  const widoki = useMemo(
    () => widokiObiektow(obiekty, kondygnacje ? doKondygnacji : null),
    [obiekty, doKondygnacji, kondygnacje],
  );
  // R3F woła obsługę grupy dla każdego trafienia od najbliższego: pierwsze kończy propagację.
  const naKlik = naWybor
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        const id = idTrafienia(e.object.userData, e.instanceId) ?? idDomuMebli(e.object.userData);
        if (id === null) return;
        const mebel = idMeblaTrafienia(e.object.userData, e.faceIndex ?? undefined);
        naWybor(id, e.nativeEvent.shiftKey, mebel ?? undefined);
      }
    : undefined;
  return (
    <group name="modele" onClick={naKlik}>
      {bezMebli.map((o) => {
        if (czyInstancjonowany(o)) return null;
        const widok = widokObiektu(widoki, o.id);
        if (widok.ukryty) return null;
        return (
          <Model
            key={o.id}
            obiekt={o}
            x={srodek[0]}
            y={srodek[1]}
            rzuca={rzucaCien(o.type, poziom)}
            zaznaczony={zbior.has(o.id)}
            architektura={architektura}
            stropy={kondygnacje}
            doKondygnacji={widok.doKondygnacji}
            poziomMm={widok.poziom}
            wykonczenia={wykonczenia && o.type === 'house' ? wykonczeniaDomu(o, bezMebli) : null}
          />
        );
      })}
      {meble && (
        <Meble3D
          obiekty={obiekty}
          srodek={srodek}
          doKondygnacji={kondygnacje ? doKondygnacji : null}
          rzuca={rzucaCien('house', poziom)}
          zaznaczone={zbior}
        />
      )}
      <Instancje obiekty={obiekty} srodek={srodek} poziom={poziom} zaznaczone={zbior} />
    </group>
  );
}
