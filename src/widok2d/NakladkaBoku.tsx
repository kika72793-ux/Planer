import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';

/**
 * Nakładka kroku asystenta o boku działki (E23-02b): podświetlenie boku (`data-testid="bok-podswietlony"`,
 * `data-bok`) i numery wierzchołków granicy. Osobny kawałek — rysowana tylko na żądanie, nie na stałe.
 */
export default function NakladkaBoku({
  granica,
  bok,
  numery,
  kamera,
  rozmiar,
}: {
  granica: Wielokat;
  bok: number | null;
  numery: boolean;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const a = bok === null ? undefined : granica[bok];
  const b = bok === null ? undefined : granica[(bok + 1) % granica.length];
  const naEkran = (p: Punkt) => swiatNaEkran(kamera, rozmiar, p);
  return (
    <g pointerEvents="none">
      {a && b && (
        <line
          x1={naEkran(a)[0]}
          y1={naEkran(a)[1]}
          x2={naEkran(b)[0]}
          y2={naEkran(b)[1]}
          className="stroke-fokus"
          strokeWidth={6}
          strokeLinecap="round"
          data-testid="bok-podswietlony"
          data-bok={bok}
        />
      )}
      {numery &&
        granica.map((w, i) => {
          const [x, y] = naEkran(w);
          return (
            <g key={i} data-testid="numer-wierzcholka">
              <circle cx={x} cy={y} r={10} className="fill-powierzchnia stroke-rzut-granica" />
              <text
                x={x}
                y={y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize={11}
                className="fill-tekst"
              >
                {i + 1}
              </text>
            </g>
          );
        })}
    </g>
  );
}
