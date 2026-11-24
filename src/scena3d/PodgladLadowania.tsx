import type { Ref } from 'react';
import type { Punkt2M } from './teren';

export type StanTekstur = 'brak' | 'trwa' | 'gotowe';

/** Punkty konturu działki jako napis `points` SVG (oś y odwrócona: północ u góry) i ramka widoku. */
export function konturSvg(kontur: readonly Punkt2M[]): { punkty: string; ramka: string } | null {
  if (kontur.length < 3) return null;
  const xs = kontur.map((p) => p[0]);
  const ys = kontur.map((p) => p[1]);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
  const bok = Math.max(x1 - x0, y1 - y0, 1);
  const margines = bok * 0.08;
  const f = (n: number) => Math.round(n * 100) / 100;
  return {
    punkty: kontur.map((p) => `${f(p[0])},${f(-p[1])}`).join(' '),
    ramka: `${f(x0 - margines)} ${f(-y1 - margines)} ${f(x1 - x0 + 2 * margines)} ${f(y1 - y0 + 2 * margines)}`,
  };
}

const ETYKIETY: Record<StanTekstur, string> = {
  brak: '',
  trwa: 'trwa',
  gotowe: 'gotowe',
};

/**
 * Zasłona na czas przygotowania sceny (E9-12, E23-04b): rzut działki (podgląd zamiast pustej bieli),
 * napis i etapy — moduły (gotowe, skoro scena się wyrenderowała), tekstury (tylko ze zdjęciem terenu)
 * i model (do pierwszej klatki). Chowa ją `PrzygotowanieSceny` przez `ref` (bez stanu Reacta).
 */
export function PodgladLadowania({
  ref,
  dzialka,
  tekstury,
}: {
  ref: Ref<HTMLDivElement>;
  dzialka: readonly Punkt2M[];
  tekstury: StanTekstur;
}) {
  const kontur = konturSvg(dzialka);
  const etapy: [string, string][] = [['Moduły', 'gotowe']];
  if (tekstury !== 'brak') etapy.push(['Tekstury', ETYKIETY[tekstury]]);
  etapy.push(['Model i światło', 'trwa']);
  return (
    <div
      ref={ref}
      aria-live="polite"
      data-testid="scena-3d-przygotowanie"
      className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-tlo/80 p-4 text-center text-tekst"
    >
      {kontur && (
        <svg
          aria-hidden="true"
          data-testid="scena-3d-podglad"
          viewBox={kontur.ramka}
          className="max-h-[40%] w-full max-w-xs text-tekst-slaby niski:hidden"
        >
          <polygon
            points={kontur.punkty}
            fill="currentColor"
            fillOpacity="0.15"
            stroke="currentColor"
            strokeWidth="0.6%"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      )}
      <p>Przygotowuję widok 3D — to może potrwać kilka sekund</p>
      <ol className="flex flex-wrap justify-center gap-x-3 gap-y-0.5 text-sm">
        {etapy.map(([nazwa, stan], i) => (
          <li key={nazwa}>
            {i + 1}. {nazwa}
            {stan ? ` — ${stan}` : ''}
          </li>
        ))}
      </ol>
    </div>
  );
}
