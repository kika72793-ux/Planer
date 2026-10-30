import { useEffect, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import {
  nastepnyPoziom,
  poZejsciu,
  PUSTA_HISTORIA,
  statystykiAdaptacji,
  type HistoriaZejsc,
} from './jakosc';
import type { PomiarKlatek } from './pomiar';

/** Jak często (ms) sprawdzamy, czy zmienić poziom — statystyki sortują próbki, więc nie co klatkę. */
const OKRES_SPRAWDZANIA_MS = 250;

/**
 * Adaptacja jakości (ADR-025), wewnątrz `Canvas`: co 250 ms patrzy na własny pomiar klatek
 * spaceru i woła `naZmiane` z nowym poziomem. Pomiar jest zerowany po każdej zmianie poziomu
 * (próbki dotyczą tylko bieżącego). Priorytet `useFrame` 0 — dodatni przejąłby rysowanie R3F.
 * Bez próbek (orbita, scena stoi) poziom się nie zmienia. Zejścia w dół blokują powrót na
 * dany poziom (60 s, 120 s, potem do końca spaceru); historia zeruje się przy zmianie `sesja`
 * (nowy spacer). DPR stosuje `Scena3D` przez `Canvas`.
 */
export function AdaptacjaJakosci({
  poziom,
  start,
  aktywna,
  pomiar,
  naZmiane,
  sesja,
}: {
  poziom: number;
  start: number;
  aktywna: boolean;
  pomiar: PomiarKlatek;
  naZmiane: (poziom: number) => void;
  /** Identyfikator spaceru (np. jego stan startowy); zmiana zeruje historię zejść. */
  sesja?: unknown;
}) {
  const historia = useRef<HistoriaZejsc>(PUSTA_HISTORIA);
  const ostatniaZmiana = useRef(0);
  const ostatnieSprawdzenie = useRef(0);

  useEffect(() => {
    historia.current = PUSTA_HISTORIA;
  }, [sesja]);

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
      historia: historia.current,
      terazMs: teraz,
    });
    if (nowy > poziom) historia.current = poZejsciu(historia.current, poziom, teraz);
    if (nowy !== poziom) naZmiane(nowy);
  });

  return null;
}
