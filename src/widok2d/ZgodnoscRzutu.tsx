import { useMemo } from 'react';
import type { Wielokat } from '@/geometria/wielokat';
import type { Obiekt } from '@/projekt/schemat';
import type { WynikOceny } from '@/reguly/ocena';
import type { Kamera, Rozmiar } from './kamera';
import { NakladkaZgodnosci } from './NakladkaZgodnosci';
import { rysunkiWynikow } from './zgodnosc';

/**
 * Nakładka zgodności w rzucie (E4-07) wraz z przeliczeniem wyników na rysunki — doczytywana leniwie
 * (`Rzut.tsx`), bo teksty wyników i rysowanie stref potrzebne są dopiero po wczytaniu silnika reguł
 * (budżet JS startowego, E12-00a).
 */
export default function ZgodnoscRzutu({
  wyniki,
  obiekty,
  ...reszta
}: {
  wyniki: readonly WynikOceny[];
  obiekty: readonly Obiekt[];
  granica: Wielokat;
  szerokosci: readonly number[];
  kamera: Kamera;
  rozmiar: Rozmiar;
  pasyDane?: Record<string, string>;
}) {
  const rysunki = useMemo(() => rysunkiWynikow(wyniki, obiekty), [wyniki, obiekty]);
  return <NakladkaZgodnosci {...reszta} rysunki={rysunki} />;
}
