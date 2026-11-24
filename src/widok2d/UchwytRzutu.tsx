import type { Punkt } from '@/geometria/odcinki';
import { maPolozenie } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { formatujKat } from '@/wspolne/jednostki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import type { Podglad } from './Rzut';

const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

/**
 * Uchwyt obrotu zaznaczonego obiektu (`uchwyt` w px ekranu), znacznik przyciągnięcia i kąt w
 * trakcie obrotu — leniwy kawałek poza JS startowym (E20-01c).
 */
export default function UchwytIPrzyciagniecie({
  obiekt,
  uchwyt,
  podglad,
  kamera,
  rozmiar,
}: {
  obiekt: Obiekt | null;
  uchwyt: Punkt | null;
  podglad: Podglad | null;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const punkt = podglad?.przyciagniecie?.punkt;
  const p = punkt ? swiatNaEkran(kamera, rozmiar, punkt) : null;
  return (
    <g>
      {uchwyt && (
        <g data-testid="uchwyt-obrotu" className="cursor-grab">
          <title>Obróć (przeciągnij)</title>
          <circle
            cx={uchwyt[0]}
            cy={uchwyt[1]}
            r={7}
            className="fill-rzut-tlo stroke-zaznaczenie"
            strokeWidth={2}
          />
          {podglad?.obrot && obiekt && maPolozenie(obiekt) && (
            <text
              x={uchwyt[0] + 12}
              y={uchwyt[1]}
              dominantBaseline="central"
              strokeWidth={3}
              className={`${OBWODKA} fill-rzut-zaznaczenie-tekst text-[11px] font-semibold`}
              data-testid="kat-obrotu"
              data-do-granicy={podglad.obrot.doGranicy || undefined}
            >
              {formatujKat(podglad.obrot.rot)}
              {podglad.obrot.doGranicy ? ' ∥ granica' : ''}
            </text>
          )}
        </g>
      )}
      {p && podglad?.przyciagniecie && (
        <circle
          cx={p[0]}
          cy={p[1]}
          r={5}
          className="fill-none stroke-zaznaczenie"
          strokeWidth={2}
          data-testid="przyciagniecie"
          data-rodzaj={podglad.przyciagniecie.rodzaj}
        />
      )}
    </g>
  );
}
