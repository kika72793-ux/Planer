import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { nastepnyPoziom, statystykiAdaptacji } from './jakosc';
import type { PomiarKlatek } from './pomiar';

/** Jak często (ms) sprawdzamy, czy zmienić poziom — statystyki sortują próbki, więc nie co klatkę. */
const OKRES_SPRAWDZANIA_MS = 250;

/**
 * Adaptacja jakości (ADR-025), wewnątrz `Canvas`: co 250 ms patrzy na własny pomiar klatek
 * spaceru i woła `naZmiane` z nowym poziomem. Pomiar jest zerowany po każdej zmianie poziomu
 * (próbki dotyczą tylko bieżącego). Priorytet `useFrame` 0 — dodatni przejąłby rysowanie R3F.
 * Bez próbek (orbita, scena stoi) poziom się nie zmienia. DPR stosuje `Scena3D` przez `Canvas`.
 */
export function AdaptacjaJakosci({
  poziom,
  start,
  aktywna,
  pomiar,
  naZmiane,
}: {
  poziom: number;
  start: number;
  aktywna: boolean;
  pomiar: PomiarKlatek;
  naZmiane: (poziom: number) => void;
}) {
  const ostatniaZmiana = useRef(0);
  const ostatnieSprawdzenie = useRef(0);

  useEffect(() => {
    pomiar.zeruj();
    ostatniaZmiana.current = performance.now();
  }, [poziom, pomiar]);

  useFrame(() => {
    if (!aktywna) return;
    const teraz = performance.now();
    if (teraz - ostatnieSprawdzenie.current < OKRES_SPRAWDZANIA_MS) return;
    ostatnieSprawdzenie.current = teraz;
    const nowy = nastepnyPoziom({
      poziom,
      start,
      statystyki: statystykiAdaptacji(pomiar),
      odOstatniejZmianyMs: teraz - ostatniaZmiana.current,
    });
    if (nowy !== poziom) naZmiane(nowy);
  });

  return null;
}
