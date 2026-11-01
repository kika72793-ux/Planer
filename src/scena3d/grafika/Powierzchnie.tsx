import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { poziomJakosci } from '@/scena3d/jakosc';
import { ustawSzczegol, zwolnijTekstury } from './materialPowierzchni';

/**
 * Włącza tekstury powierzchni zgodnie z poziomem jakości (E9-01, ADR-025). Tekstury powstają
 * dopiero tu, po wejściu w 3D (chunk `Scena3D`), więc JS startowy 2D się nie zmienia.
 * Poziom z `szczegol: 0` (najniższy) = wygląd sprzed E9-01.
 */
export function Powierzchnie({ poziom }: { poziom: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const szczegol = poziomJakosci(poziom).szczegol;
  useEffect(() => {
    ustawSzczegol(szczegol);
    invalidate();
  }, [szczegol, invalidate]);
  useEffect(() => zwolnijTekstury, []);
  return null;
}
