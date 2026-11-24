import type { Punkt } from '@/geometria/odcinki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';

/** Punkty i odcinek kalibracji skali podkładu (leniwy kawałek poza JS startowym). */
export default function KalibracjaRzutu({
  punkty,
  kamera,
  rozmiar,
}: {
  punkty: readonly Punkt[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const [a, b] = punkty.map((p) => swiatNaEkran(kamera, rozmiar, p));
  return (
    <g data-testid="kalibracja" pointerEvents="none">
      {punkty.length === 2 && a && b && (
        <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="stroke-wymiar" strokeWidth={2} />
      )}
      {punkty.map((p, i) => {
        const e = swiatNaEkran(kamera, rozmiar, p);
        return <circle key={i} cx={e[0]} cy={e[1]} r={5} className="fill-wymiar stroke-rzut-tlo" />;
      })}
    </g>
  );
}
