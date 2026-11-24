import type { Punkt } from '@/geometria/odcinki';
import { odlegloscDoPokazania } from '@/projekt/odleglosci';
import { formatujMDokladnie } from '@/wspolne/jednostki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { prostokatWidoku, przytnijOdcinek } from './przycinanie';

const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

/** Linia wymiaru w mm świata z etykietą (przycięta do widoku; etykieta, gdy się mieści). */
export function LiniaWymiaru({
  od,
  do: doP,
  dlugosc,
  kamera,
  rozmiar,
  klasaLinii,
  klasaTekstu,
  testid,
  testidEtykiety,
  dane,
  znaczniki = false,
  zawszeEtykieta = false,
}: {
  od: Punkt;
  do: Punkt;
  dlugosc: number;
  kamera: Kamera;
  rozmiar: Rozmiar;
  klasaLinii: string;
  klasaTekstu: string;
  testid: string;
  testidEtykiety?: string;
  dane?: Record<string, string | number>;
  /** Kreski na końcach (wymiar ręczny i łańcuch). */
  znaczniki?: boolean;
  /** Etykieta także przy krótkiej linii (bok edytowany w panelu — E2-06). */
  zawszeEtykieta?: boolean;
}) {
  const a0 = swiatNaEkran(kamera, rozmiar, od);
  const b0 = swiatNaEkran(kamera, rozmiar, doP);
  const odc = przytnijOdcinek(a0, b0, prostokatWidoku(rozmiar));
  if (!odc) return null;
  const [a, b] = odc;
  const m: Punkt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const tekst = formatujMDokladnie(odlegloscDoPokazania(dlugosc));
  const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const pokaz = zawszeEtykieta || dl > tekst.length * SZEROKOSC_ZNAKU_WYMIARU + 8;
  // Kreska końcowa prostopadła do linii, 5 px w każdą stronę.
  const n: Punkt = dl > 0 ? [-(b[1] - a[1]) / dl, (b[0] - a[0]) / dl] : [0, 0];
  const kreska = (p: Punkt) =>
    `M${p[0] - n[0] * 5} ${p[1] - n[1] * 5} L${p[0] + n[0] * 5} ${p[1] + n[1] * 5}`;
  const daneAtrybuty = Object.fromEntries(
    Object.entries(dane ?? {}).map(([k, v]) => [`data-${k}`, v]),
  );
  return (
    <g data-testid={testid} {...daneAtrybuty}>
      <line
        x1={a[0]}
        y1={a[1]}
        x2={b[0]}
        y2={b[1]}
        className={klasaLinii}
        strokeWidth={1.25}
        strokeDasharray="4 3"
      />
      {znaczniki && (
        <path d={`${kreska(a0)} ${kreska(b0)}`} className={klasaLinii} strokeWidth={1.25} />
      )}
      {pokaz && (
        <text
          x={m[0]}
          y={m[1] - 7}
          textAnchor="middle"
          dominantBaseline="central"
          strokeWidth={3}
          className={`${OBWODKA} text-[11px] font-semibold ${klasaTekstu}`}
          data-testid={testidEtykiety}
        >
          {tekst}
        </text>
      )}
    </g>
  );
}

/** Przybliżona szerokość znaku etykiety wymiaru (px). */
const SZEROKOSC_ZNAKU_WYMIARU = 6.5;
