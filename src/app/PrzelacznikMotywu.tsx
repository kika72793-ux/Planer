import { useState } from 'react';
import { Ikona, type NazwaIkony } from '@/ui/Ikona';
import { KLASY_GRUPY_SEGMENTOW, KLASY_SEGMENTU } from '@/ui/Przycisk';
import { type Motyw, wczytajMotyw, zapiszMotyw, zastosujMotyw } from './motyw';
import { pamiecPreferencji } from './preferencje';

const OPCJE = [
  { id: 'jasny', nazwa: 'Jasny', ikona: 'sun' },
  { id: 'ciemny', nazwa: 'Ciemny', ikona: 'moon' },
  { id: 'systemowy', nazwa: 'Systemowy', ikona: 'monitor' },
] as const satisfies readonly { id: Motyw; nazwa: string; ikona: NazwaIkony }[];

/**
 * Przełącznik motywu w pasku (E9-11a): jasny / ciemny / systemowy. Wizualnie same ikony;
 * nazwy („Jasny” …) zostają dla czytników ekranu, a wciśnięty segment to bieżący wybór.
 */
export function PrzelacznikMotywu() {
  // Skrypt w index.html ustawił już `data-motyw`; ten sam odczyt daje ten sam wybór.
  const [motyw, ustawMotyw] = useState<Motyw>(() => wczytajMotyw());
  const wybierz = (m: Motyw) => {
    ustawMotyw(m);
    zastosujMotyw(m);
    zapiszMotyw(pamiecPreferencji(), m);
  };
  return (
    <div role="group" aria-label="Motyw" className={KLASY_GRUPY_SEGMENTOW}>
      {OPCJE.map(({ id, nazwa, ikona }) => (
        <button
          key={id}
          type="button"
          aria-pressed={motyw === id}
          title={`Motyw: ${nazwa.toLowerCase()}`}
          onClick={() => wybierz(id)}
          className={`${KLASY_SEGMENTU} flex items-center justify-center p-2`}
        >
          <Ikona nazwa={ikona} className="shrink-0" />
          <span className="sr-only">{nazwa}</span>
        </button>
      ))}
    </div>
  );
}
