import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Box3, type Object3D, type Vector3 } from 'three';
import type { Punkt } from '@/geometria/odcinki';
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
}

declare global {
  interface Window {
    __scena?: HakScena;
  }
}

const MAKS_KLATEK = 20;

const trojka = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];

/**
 * Hak testowy (ADR-021) — montowany tylko w buildzie `--mode e2e`. Tylko odczyt: dane liczone
 * w `useFrame` ze sceny, którą ta klatka rysuje. Niczego nie zmienia w projekcie ani w scenie.
 */
export function HakTestowy({
  teren,
  srodek,
  spacer,
}: {
  teren: readonly (readonly [number, number])[];
  srodek: Punkt;
  spacer: SterowanieSpaceru;
}) {
  const scena = useThree((s) => s.scene);
  const kamera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const sterowanie = useThree((s) => s.controls) as { target: Vector3 } | null;

  // Jeden bufor na cały czas życia haka: numeracja klatek rośnie bez przerw, także gdy
  // zmienia się projekt (klatka narysowana przed efektem pasywnym trafia do tego samego bufora).
  const klatki = useRef<KlatkaTestowa[]>([]);
  const dane = useRef({ teren, srodek, kamera, sterowanie, gl });
  useLayoutEffect(() => {
    dane.current = { teren, srodek, kamera, sterowanie, gl };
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
    };
    return () => {
      delete window.__scena;
    };
  }, [spacer]);

  useFrame(() => {
    const zapis = klatki.current;
    const obiekty: Record<string, ProstopadloscianM> = {};
    scena.traverse((o: Object3D) => {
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
