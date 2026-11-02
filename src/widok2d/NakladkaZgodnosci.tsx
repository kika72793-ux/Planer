import { useId } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { pasyStref, type RysunekWyniku } from './zgodnosc';

const KLASA: Record<RysunekWyniku['styl'], { linia: string; tekst: string; dash: string }> = {
  naruszenie: { linia: 'stroke-blad', tekst: 'fill-blad', dash: '' },
  sprawdzenie: { linia: 'stroke-ostrzezenie', tekst: 'fill-ostrzezenie', dash: '6 4' },
};

/** Pasy stref zakazu i podświetlenia wyników oceny (E4-07); pasy przycięte do działki. */
export function NakladkaZgodnosci({
  granica,
  szerokosci,
  rysunki,
  kamera,
  rozmiar,
  pasyDane,
}: {
  granica: Wielokat;
  szerokosci: readonly number[];
  rysunki: readonly RysunekWyniku[];
  kamera: Kamera;
  rozmiar: Rozmiar;
  pasyDane?: Record<string, string>;
}) {
  const idPrzyciecia = `przytnij-${useId().replace(/:/g, '')}`;
  const ekran = (p: Punkt) => swiatNaEkran(kamera, rozmiar, p);
  const wielokat = (w: readonly Punkt[]) =>
    w
      .map(ekran)
      .map((p) => `${p[0]},${p[1]}`)
      .join(' ');
  return (
    <g data-testid="zgodnosc" {...pasyDane}>
      <clipPath id={idPrzyciecia}>
        <polygon points={wielokat(granica)} />
      </clipPath>
      <g clipPath={`url(#${idPrzyciecia})`} data-testid="strefy-zakazu" aria-hidden="true">
        {szerokosci.flatMap((s) =>
          pasyStref(granica, s).map((p, i) => (
            <polygon
              key={`${s}/${i}`}
              points={wielokat(p)}
              className="fill-blad/15"
              data-szerokosc={s}
            />
          )),
        )}
      </g>
      {rysunki.map((r) => {
        const k = KLASA[r.styl];
        const el = r.element ? ([ekran(r.element[0]), ekran(r.element[1])] as const) : null;
        const wy = r.wymiar ? ([ekran(r.wymiar[0]), ekran(r.wymiar[1])] as const) : null;
        const srodek = wy
          ? ([(wy[0][0] + wy[1][0]) / 2, (wy[0][1] + wy[1][1]) / 2] as const)
          : null;
        return (
          <g key={r.klucz} data-testid="wynik-zgodnosci" data-styl={r.styl}>
            {el && (
              <line
                x1={el[0][0]}
                y1={el[0][1]}
                x2={el[1][0]}
                y2={el[1][1]}
                className={k.linia}
                strokeWidth={4}
                strokeLinecap="round"
                data-testid="krawedz-naruszenia"
              />
            )}
            {wy && (
              <line
                x1={wy[0][0]}
                y1={wy[0][1]}
                x2={wy[1][0]}
                y2={wy[1][1]}
                className={k.linia}
                strokeWidth={2}
                strokeDasharray={k.dash || undefined}
              />
            )}
            {srodek && r.etykieta !== '' && (
              <text
                x={srodek[0]}
                y={srodek[1] - 7}
                textAnchor="middle"
                strokeWidth={3}
                className={`paint-order-stroke stroke-rzut-etykieta-obwodka text-[11px] font-semibold ${k.tekst}`}
                data-testid="etykieta-zgodnosci"
              >
                {r.etykieta}
                {r.styl === 'sprawdzenie' ? ' ?' : ' ✗'}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}
