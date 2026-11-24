import { memo, useEffect, useMemo, useState } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { Obiekt } from '@/projekt/schemat';
import type { ThreeEvent } from '@react-three/fiber';
import { czyCzescWidoczna, czyObiektWidoczny, kluczBudowy, type BudowaSceny } from './budowa3d';
import { geometriaZSiatki, MATERIAL_MODELI, MATERIAL_ZAZNACZONY } from './geometriaSceny';
import { czyInstancjonowany } from './instancje';
import { Instancje } from './Instancje';
import { poziomJakosci, rzucaCien, type ArchitekturaPoziomu } from './jakosc';
import { widokiObiektow, widokObiektu } from './kondygnacje3d';
import { Meble3D } from './Meble3D';
import { idMeblaTrafienia, obiektyBezZmianMebli } from './meble3d';
import { siatkaObiektu } from './modele';
import type { SiatkaObiektu } from './siatka';
import type { TerenNmt } from './terenNmt';
import { mmNaScene } from './uklad';
import { wykonczeniaDomu, type WykonczeniaDomu } from './wykonczenia3d';
import { idTrafienia } from './zaznaczanie';

/**
 * Model jednego obiektu: dokładnie jeden węzeł z `userData.idObiektu` (hak testowy liczy z niego
 * prostopadłościan, później zaznaczanie). Siatka liczy się tylko po zmianie obiektu (referencji —
 * Immer zostawia niezmienione obiekty) albo środka sceny; stara geometria jest zwalniana.
 * Zmiana `rzuca` (poziom jakości) nie przelicza siatki; zmiana szczegółów architektury (E9-10: poziom
 * 3 → 4) — tak (poziomy 0–3 dzielą jedną referencję, więc ich zmiana siatek nie rusza).
 */
/** Ile siatek jednego obiektu w widoku budowy pamiętamy (powrót do dnia nie przelicza domu). */
const POJEMNOSC_PAMIECI_BUDOWY = 12;
const PAMIEC_BUDOWY = new WeakMap<object, Map<string, SiatkaObiektu>>();
const NUMERY = new WeakMap<object, number>();
let licznikNumerow = 0;
const numer = (o: object | null): number => {
  if (!o) return 0;
  let n = NUMERY.get(o);
  if (n === undefined) NUMERY.set(o, (n = ++licznikNumerow));
  return n;
};

/**
 * Siatka obiektu; w widoku budowy (E16-03b) pamiętana per obiekt × klucz widoku (części, kondygnacje,
 * wygląd) i pozostałe wejścia siatki, więc przełączanie dni tam i z powrotem nie przebudowuje domu.
 */
function siatkaZPamiecia(
  obiekt: Obiekt,
  srodek: [number, number],
  architektura: ArchitekturaPoziomu,
  opcje: Parameters<typeof siatkaObiektu>[3] & object,
): SiatkaObiektu {
  const budowa = opcje.budowa ?? null;
  if (!budowa) return siatkaObiektu(obiekt, srodek, architektura, opcje);
  const klucz = [
    kluczBudowy(budowa),
    srodek.join(','),
    Object.values(architektura).join(','),
    opcje.stropy ?? '',
    opcje.doKondygnacji ?? '',
    opcje.poziom ?? '',
    numer(opcje.wykonczenia ?? null),
    numer(opcje.wysokoscTerenu ?? null),
  ].join('#');
  let pamiec = PAMIEC_BUDOWY.get(obiekt);
  if (!pamiec) PAMIEC_BUDOWY.set(obiekt, (pamiec = new Map()));
  const znana = pamiec.get(klucz);
  if (znana) return znana;
  const nowa = siatkaObiektu(obiekt, srodek, architektura, opcje);
  pamiec.set(klucz, nowa);
  if (pamiec.size > POJEMNOSC_PAMIECI_BUDOWY) pamiec.delete(pamiec.keys().next().value as string);
  return nowa;
}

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
  budowa,
  teren,
  poziomTerenuMm,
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
  /** Budynek „na dzień” (E16-03b); stabilna referencja per wersja widoku, null — pełny. */
  budowa: BudowaSceny | null;
  /** Teren z NMT (E11-03b): ogrodzenie i ściana działowa stoją na nim w każdym punkcie; null — płasko. */
  teren: TerenNmt | null;
  /** Poziom obiektu na terenie (mm względem `y = 0` sceny): cały model jest o to przesunięty; 0 bez NMT. */
  poziomTerenuMm: number;
}) {
  const g = useMemo(
    () =>
      geometriaZSiatki(
        siatkaZPamiecia(obiekt, [x, y], architektura, {
          stropy,
          doKondygnacji,
          poziom: poziomMm,
          wykonczenia,
          budowa,
          ...(teren && (obiekt.type === 'fence' || obiekt.type === 'partition')
            ? { wysokoscTerenu: teren.wysokosc }
            : {}),
        }),
      ),
    [obiekt, x, y, architektura, stropy, doKondygnacji, poziomMm, wykonczenia, budowa, teren],
  );
  useEffect(() => () => g.dispose(), [g]);
  return (
    <mesh
      name={`obiekt:${obiekt.id}`}
      userData={{ idObiektu: obiekt.id }}
      position={poziomTerenuMm === 0 ? undefined : [0, mmNaScene(poziomTerenuMm), 0]}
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
  budowa = null,
  teren = null,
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
  /**
   * Budynek „na dzień” (E16-03b): `WidokBudowy` + parametry fundamentu albo null (pełny dom). Budynki są
   * przebudowane (części, kondygnacje, kolor), obiekty spoza budynków — filtrowane wg `widok.obiekty`.
   */
  budowa?: BudowaSceny | null;
  /**
   * Teren z NMT (E11-03b) albo null (scena płaska jak dotąd): budynki i nawierzchnie stoją na swoim poziomie
   * (posadowienie), drzewa, krzewy, studnie i szamba na terenie w swoim punkcie, ogrodzenie w każdym punkcie.
   */
  teren?: TerenNmt | null;
}) {
  const zbior = useMemo(() => new Set(zaznaczone), [zaznaczone]);
  const {
    architektura,
    kondygnacje,
    wykonczenia,
    meble,
    budowa: budowaWlaczona,
  } = poziomJakosci(poziom);
  const widokBudowy = budowaWlaczona ? budowa : null;
  // Obiekty niewidoczne w widoku budowy (np. zieleń przed zagospodarowaniem) nie trafiają do sceny.
  const obiektyWidoku = useMemo(
    () => (widokBudowy ? obiekty.filter((o) => czyObiektWidoczny(o, widokBudowy)) : obiekty),
    [obiekty, widokBudowy],
  );
  // Siatka domu nie zależy od mebli (E15-01e): przy zmianie samych mebli dom zachowuje poprzednią referencję.
  const [stabilne, ustawStabilne] = useState({ zrodlo: obiektyWidoku, wynik: obiektyWidoku });
  let aktualne = stabilne;
  if (stabilne.zrodlo !== obiektyWidoku) {
    aktualne = {
      zrodlo: obiektyWidoku,
      wynik: obiektyBezZmianMebli(stabilne.wynik, obiektyWidoku),
    };
    ustawStabilne(aktualne);
  }
  const bezMebli = aktualne.wynik;
  // Widok kondygnacji liczy się po zmianie obiektów albo wyboru, nie w każdej klatce.
  const widoki = useMemo(
    () => widokiObiektow(obiektyWidoku, kondygnacje ? doKondygnacji : null),
    [obiektyWidoku, doKondygnacji, kondygnacje],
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
            budowa={widokBudowy}
            teren={teren}
            poziomTerenuMm={teren?.poziomObiektu(o) ?? 0}
          />
        );
      })}
      {meble && czyCzescWidoczna('meble', widokBudowy) && (
        <Meble3D
          obiekty={obiektyWidoku}
          srodek={srodek}
          doKondygnacji={kondygnacje ? doKondygnacji : null}
          rzuca={rzucaCien('house', poziom)}
          zaznaczone={zbior}
          teren={teren}
        />
      )}
      <Instancje
        obiekty={obiektyWidoku}
        srodek={srodek}
        poziom={poziom}
        zaznaczone={zbior}
        teren={teren}
      />
    </group>
  );
}
