import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Box3, Matrix4, Vector3, type InstancedMesh, type Object3D } from 'three';
import type { Punkt } from '@/geometria/odcinki';
import { cienieWKlatce as liczyCienie } from './cienie';
import { RODZAJE_INSTANCJI, type RodzajInstancji } from './instancje';
import { poziomJakosci } from './jakosc';
import type { PomiarKlatek } from './pomiar';
import { kameraPieszego, type SterowanieSpaceru } from './spacer';

/** Prostopadłościan obiektu w metrach, w układzie sceny (x, y wzwyż, z). */
export interface ProstopadloscianM {
  min: [number, number, number];
  max: [number, number, number];
}

export interface KlatkaTestowa {
  numer: number;
  /** `document.timeline.currentTime` — równe znacznikowi czasu `requestAnimationFrame` tej klatki. */
  czas: number;
  obiekty: Record<string, ProstopadloscianM>;
}

/** Pomiar wydajności (ADR-025), tylko do odczytu. */
export interface WydajnoscTestowa {
  probki: number;
  klS: number | null;
  p50: number | null;
  p95: number | null;
  poziom: number;
  poziomStartowy: number;
  /** Rzeczywisty DPR bufora (`gl.getPixelRatio()`). */
  dpr: number;
  /** Bok mapy cieni (px) albo `null` (poziom bez cieni). */
  rozmiarCieni: number | null;
  /** Czy ostatnia klatka liczyła mapę cieni (stan przed rysowaniem). */
  cienieWKlatce: boolean;
  trojkaty: number;
  /** Liczba instancji w `InstancedMesh` każdego rodzaju. */
  instancje: Record<RodzajInstancji, number>;
}

export interface HakScena {
  readonly klatki: readonly KlatkaTestowa[];
  /** Wierzchołki działki (x, y) w metrach względem środka sceny. */
  readonly teren: readonly (readonly [number, number])[];
  /** Środek sceny w mm w układzie działki. */
  readonly srodek: Punkt;
  /** W spacerze `cel` to punkt patrzenia pieszego (1 m przed oczami). */
  readonly kamera: {
    pozycja: [number, number, number];
    cel: [number, number, number];
  };
  /** Pieszy (ADR-024): pozycja w mm w układzie działki, kąty w radianach; `null` poza spacerem. */
  readonly spacer: { pozycja: Punkt; odchylenie: number; pochylenie: number } | null;
  /** Wywołania rysowania ostatniej klatki (`gl.info.render.calls`, z przebiegiem cieni). */
  readonly rysowania: number;
  /** Pomiar klatek spaceru, poziom jakości i instancje (ADR-025). */
  readonly wydajnosc: WydajnoscTestowa;
  /**
   * Jedyna zmiana stanu w haku (ADR-025): wymusza poziom jakości, żeby e2e deterministycznie
   * sprawdzały przebieg cieni po zmianie poziomu. Nie dotyczy projektu (tylko ustawienie widoku).
   */
  ustawPoziom(poziom: number): void;
}

declare global {
  interface Window {
    __scena?: HakScena;
  }
}

const MAKS_KLATEK = 20;

const trojka = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];

const wInstancjach = (o: Object3D): o is InstancedMesh =>
  Array.isArray(o.userData['idObiektow']) && 'instanceMatrix' in o;

/** Prostopadłościany instancji (bez obrotu, więc dokładne), połączone w jeden na id obiektu. */
function dodajInstancje(o: InstancedMesh, obiekty: Record<string, ProstopadloscianM>): void {
  const ids = o.userData['idObiektow'] as readonly string[];
  const obwiednia = o.geometry.boundingBox;
  if (!obwiednia) return;
  o.updateWorldMatrix(true, false);
  const macierz = new Matrix4();
  for (let k = 0; k < Math.min(o.count, ids.length); k++) {
    const id = ids[k] as string;
    o.getMatrixAt(k, macierz);
    const b = obwiednia.clone().applyMatrix4(macierz.premultiply(o.matrixWorld));
    const poprzedni = obiekty[id];
    if (poprzedni) {
      b.union(new Box3(new Vector3(...poprzedni.min), new Vector3(...poprzedni.max)));
    }
    obiekty[id] = { min: trojka(b.min), max: trojka(b.max) };
  }
}

/**
 * Hak testowy (ADR-021) — montowany tylko w buildzie `--mode e2e`. Tylko odczyt: dane liczone
 * w `useFrame` ze sceny, którą ta klatka rysuje. Niczego nie zmienia w projekcie ani w scenie
 * (wyjątek: `ustawPoziom` — poziom jakości widoku).
 */
export function HakTestowy({
  teren,
  srodek,
  spacer,
  pomiar,
  poziom,
  poziomStartowy,
  wymusPoziom,
}: {
  teren: readonly (readonly [number, number])[];
  srodek: Punkt;
  spacer: SterowanieSpaceru;
  pomiar: PomiarKlatek;
  poziom: number;
  poziomStartowy: number;
  wymusPoziom: (poziom: number) => void;
}) {
  const scena = useThree((s) => s.scene);
  const kamera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const sterowanie = useThree((s) => s.controls) as { target: Vector3 } | null;

  // Jeden bufor na cały czas życia haka: numeracja klatek rośnie bez przerw, także gdy
  // zmienia się projekt (klatka narysowana przed efektem pasywnym trafia do tego samego bufora).
  const klatki = useRef<KlatkaTestowa[]>([]);
  const dane = useRef({ teren, srodek, kamera, sterowanie, gl, poziom, poziomStartowy });
  const cienieWKlatce = useRef(false);
  useLayoutEffect(() => {
    dane.current = { teren, srodek, kamera, sterowanie, gl, poziom, poziomStartowy };
  });

  useEffect(() => {
    const bufor = klatki.current;
    window.__scena = {
      get klatki() {
        return bufor.slice();
      },
      get teren() {
        return dane.current.teren;
      },
      get srodek() {
        return dane.current.srodek;
      },
      get kamera() {
        const { kamera: k, sterowanie: st, srodek: sr } = dane.current;
        const p = spacer.stan;
        const cel = p
          ? kameraPieszego(p, sr).cel
          : st
            ? trojka(st.target)
            : ([0, 0, 0] as [number, number, number]);
        return { pozycja: trojka(k.position), cel };
      },
      get spacer() {
        const p = spacer.stan;
        return p
          ? {
              pozycja: [p.pozycja[0], p.pozycja[1]] as Punkt,
              odchylenie: p.odchylenie,
              pochylenie: p.pochylenie,
            }
          : null;
      },
      get rysowania() {
        return dane.current.gl.info.render.calls;
      },
      ustawPoziom: wymusPoziom,
      get wydajnosc() {
        const d = dane.current;
        const instancje = Object.fromEntries(RODZAJE_INSTANCJI.map((r) => [r, 0])) as Record<
          RodzajInstancji,
          number
        >;
        scena.traverse((o) => {
          if (!wInstancjach(o) || !o.name.startsWith('instancje:')) return;
          instancje[o.name.slice('instancje:'.length) as RodzajInstancji] = o.count;
        });
        return {
          ...pomiar.statystyki(),
          poziom: d.poziom,
          poziomStartowy: d.poziomStartowy,
          dpr: d.gl.getPixelRatio(),
          rozmiarCieni: poziomJakosci(d.poziom).rozmiarCieni,
          cienieWKlatce: cienieWKlatce.current,
          trojkaty: d.gl.info.render.triangles,
          instancje,
        };
      },
    };
    return () => {
      delete window.__scena;
    };
  }, [spacer, pomiar, scena, wymusPoziom]);

  useFrame(() => {
    // Stan przed rysowaniem tej klatki: three zeruje `needsUpdate` dopiero po przebiegu cieni.
    cienieWKlatce.current = liczyCienie(gl.shadowMap, scena);
    const zapis = klatki.current;
    const obiekty: Record<string, ProstopadloscianM> = {};
    scena.traverse((o: Object3D) => {
      if (wInstancjach(o)) {
        dodajInstancje(o, obiekty);
        return;
      }
      const id = o.userData['idObiektu'];
      if (typeof id !== 'string') return;
      const b = new Box3().setFromObject(o);
      obiekty[id] = { min: trojka(b.min), max: trojka(b.max) };
    });
    const numer = (zapis.at(-1)?.numer ?? 0) + 1;
    zapis.push({ numer, czas: Number(document.timeline.currentTime ?? 0), obiekty });
    if (zapis.length > MAKS_KLATEK) zapis.shift();
  });

  return null;
}
