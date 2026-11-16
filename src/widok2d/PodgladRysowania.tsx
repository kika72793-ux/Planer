import type { Punkt } from '@/geometria/odcinki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { czyWProstokacie, prostokatWidoku, przytnijOdcinek } from './przycinanie';
import type { TrybRysowania } from './Rzut';

export default function PodgladRysowania({
  tryb,
  kamera,
  rozmiar,
}: {
  tryb: TrybRysowania;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const widok = prostokatWidoku(rozmiar);
  const ekran = tryb.punkty.map((p) => swiatNaEkran(kamera, rozmiar, p));
  const ostatni = ekran.at(-1);
  const kursor = tryb.kursor ? swiatNaEkran(kamera, rozmiar, tryb.kursor) : null;
  const odcinki = ekran.slice(1).map((p, i) => przytnijOdcinek(ekran[i] as Punkt, p, widok));
  const gumka = ostatni && kursor ? przytnijOdcinek(ostatni, kursor, widok) : null;
  return (
    <g data-testid="rysowana-granica">
      {odcinki.map(
        (o, i) =>
          o && (
            <line
              key={i}
              x1={o[0][0]}
              y1={o[0][1]}
              x2={o[1][0]}
              y2={o[1][1]}
              className="stroke-info"
              strokeWidth={2}
            />
          ),
      )}
      {gumka && (
        <line
          x1={gumka[0][0]}
          y1={gumka[0][1]}
          x2={gumka[1][0]}
          y2={gumka[1][1]}
          className="stroke-info"
          strokeWidth={1.5}
          strokeDasharray="6 4"
          data-testid="gumka"
        />
      )}
      {ekran.map(
        (p, i) =>
          czyWProstokacie(p, widok) && (
            <circle
              key={i}
              cx={p[0]}
              cy={p[1]}
              r={i === 0 ? 6 : 4}
              className={i === 0 ? 'fill-rzut-tlo stroke-info' : 'fill-info'}
              strokeWidth={2}
              data-testid="punkt-rysowania"
            />
          ),
      )}
      {kursor && czyWProstokacie(kursor, widok) && (
        <circle cx={kursor[0]} cy={kursor[1]} r={3} className="fill-info" data-testid="kursor" />
      )}
    </g>
  );
}
