import { memo, useEffect, useMemo } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import type { ThreeEvent } from '@react-three/fiber';
import { geometriaZSiatki, MATERIAL_MODELI, MATERIAL_ZAZNACZONY } from './geometriaSceny';
import { czyInstancjonowany } from './instancje';
import { Instancje } from './Instancje';
import { poziomJakosci, rzucaCien, type ArchitekturaPoziomu } from './jakosc';
import { siatkaObiektu } from './modele';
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
}: {
  obiekt: Obiekt;
  x: number;
  y: number;
  rzuca: boolean;
  zaznaczony: boolean;
  architektura: ArchitekturaPoziomu;
}) {
  const g = useMemo(
    () => geometriaZSiatki(siatkaObiektu(obiekt, [x, y], architektura)),
    [obiekt, x, y, architektura],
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
}: {
  obiekty: readonly Obiekt[];
  srodek: Punkt;
  /** Poziom jakości (`jakosc.ts`): od niego zależy, które modele rzucają cień. */
  poziom: number;
  /** Id zaznaczonych obiektów (ADR-026): podświetlone zamianą materiału / kolorem instancji. */
  zaznaczone?: readonly string[];
  /** Wywoływane raz na kliknięcie, z najbliższym trafionym obiektem; brak → bez obsługi. */
  naWybor?: (id: string, przelacz: boolean) => void;
}) {
  const zbior = useMemo(() => new Set(zaznaczone), [zaznaczone]);
  const architektura = poziomJakosci(poziom).architektura;
  // R3F woła obsługę grupy dla każdego trafienia od najbliższego: pierwsze kończy propagację.
  const naKlik = naWybor
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        const id = idTrafienia(e.object.userData, e.instanceId);
        if (id !== null) naWybor(id, e.nativeEvent.shiftKey);
      }
    : undefined;
  return (
    <group name="modele" onClick={naKlik}>
      {obiekty.map(
        (o) =>
          !czyInstancjonowany(o) && (
            <Model
              key={o.id}
              obiekt={o}
              x={srodek[0]}
              y={srodek[1]}
              rzuca={rzucaCien(o.type, poziom)}
              zaznaczony={zbior.has(o.id)}
              architektura={architektura}
            />
          ),
      )}
      <Instancje obiekty={obiekty} srodek={srodek} poziom={poziom} zaznaczone={zbior} />
    </group>
  );
}
