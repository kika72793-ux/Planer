import type { RefObject } from 'react';
import type { ImportUldk } from '@/projekt/importUldk';
import type { DzialkaUldk } from '@/uslugi/uldk';
import { Przycisk } from '@/ui/Przycisk';
import { formatujPole } from '@/wspolne/jednostki';

/**
 * Podgląd znalezionej działki przed importem. Osobny plik w kawałku „uldkKlient”: potrzebny
 * dopiero po udanym wyszukaniu, więc poza JS startowym (budżet, E9-11b).
 */
export interface Podglad {
  dzialka: DzialkaUldk;
  import: ImportUldk;
}

function ObrysSvg({ granica }: { granica: readonly (readonly [number, number])[] }) {
  const xs = granica.map((p) => p[0]);
  const ys = granica.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0 || 1;
  const h = Math.max(...ys) - y0 || 1;
  const m = Math.max(w, h) * 0.05;
  const punkty = granica.map((p) => `${p[0] - x0},${h - (p[1] - y0)}`).join(' ');
  return (
    <svg
      role="img"
      aria-label="Podgląd kształtu działki"
      data-testid="podglad-ksztaltu"
      viewBox={`${-m} ${-m} ${w + 2 * m} ${h + 2 * m}`}
      className="h-40 w-full max-w-xs rounded-pole border border-obramowanie bg-tlo"
    >
      <polygon points={punkty} fill="#d6e9c6" stroke="#3f6212" strokeWidth={Math.max(w, h) / 100} />
    </svg>
  );
}

export function PodgladDzialki({
  podglad,
  importuje,
  naImportuj,
  naglowek,
}: {
  podglad: Podglad;
  importuje: boolean;
  naImportuj: () => void;
  /** Nagłówek dostaje fokus po pokazaniu podglądu (robi to `ZnajdzDzialke`). */
  naglowek: RefObject<HTMLHeadingElement | null>;
}) {
  return (
    <div className="mt-3 flex flex-col gap-2" data-testid="podglad-dzialki">
      <h4 ref={naglowek} tabIndex={-1} className="font-semibold">
        Podgląd działki
      </h4>
      <ObrysSvg granica={podglad.import.operacja.boundary} />
      <p className="text-sm">
        Działka {podglad.dzialka.numer}, obręb {podglad.dzialka.obreb}, gmina{' '}
        {podglad.dzialka.gmina}
        <br />
        <span data-testid="podglad-pole">pole {formatujPole(podglad.import.poleMm2)}</span>
      </p>
      {podglad.import.ostrzezenia.map((o) => (
        <p key={o} role="note" className="text-sm text-ostrzezenie">
          {o}
        </p>
      ))}
      <p className="text-sm text-tekst-slaby">
        Import zastąpi obecną granicę (kopia trafi do historii wersji).
      </p>
      <div>
        <Przycisk disabled={importuje} onClick={naImportuj}>
          Importuj granicę
        </Przycisk>
      </div>
    </div>
  );
}
