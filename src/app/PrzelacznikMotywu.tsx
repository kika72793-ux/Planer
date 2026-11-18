import { useState } from 'react';
import { Ikona, type NazwaIkony } from '@/ui/Ikona';
import { KLASY_GRUPY_SEGMENTOW, KLASY_SEGMENTU, Przycisk } from '@/ui/Przycisk';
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
  const i = OPCJE.findIndex((o) => o.id === motyw);
  const biezacy = OPCJE[i] ?? OPCJE[0];
  return (
    <>
      {/* Poniżej `lg` (tablet, telefon): jeden przycisk — cykl jasny / ciemny / systemowy z podpisem stanu. */}
      <Przycisk
        rozmiar="pasek"
        className="lg:hidden"
        onClick={() => wybierz((OPCJE[(i + 1) % 3] ?? biezacy).id)}
      >
        <Ikona nazwa={biezacy.ikona} />
        <span className="podpis-paska-waski">Motyw: {biezacy.nazwa.toLowerCase()}</span>
      </Przycisk>
      <div role="group" aria-label="Motyw" className={`${KLASY_GRUPY_SEGMENTOW} max-lg:hidden`}>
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
    </>
  );
}
