import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import type { KluczMebla, MebelWidoku } from './meble2d';
import { ODSUNIECIE_UCHWYTU_PX, PROMIEN_UCHWYTU_PX, polozenieUchwytu } from './mebleWidoku';

/**
 * Warstwa mebli rzutu (E15-02c): strefa dostępu zaznaczonego mebla, rzut (prostokąt, symbol
 * z bryły katalogu, przód grubszą linią, elementy górne przerywane), czerwony obrys przy
 * ostrzeżeniu i uchwyt obrotu zaznaczonego. Doczytywana leniwie razem z katalogiem.
 */

const sciezka = (w: Wielokat, k: Kamera, r: Rozmiar) =>
  w
    .map((p, i) => {
      const [x, y] = swiatNaEkran(k, r, p);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ') + ' Z';

export default function WarstwaMebli({
  meble,
  zaznaczony,
  kamera,
  rozmiar,
}: {
  meble: readonly MebelWidoku[];
  zaznaczony: KluczMebla | null;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const naEkran = (p: Punkt) => swiatNaEkran(kamera, rozmiar, p);
  const wybrany = zaznaczony ? meble.find((w) => w.klucz.id === zaznaczony.id) : undefined;
  return (
    <g data-testid="meble" pointerEvents="none">
      {wybrany?.strefy.map((s, i) => (
        <path
          key={`strefa-${i}`}
          d={sciezka(s, kamera, rozmiar)}
          className="fill-rzut-mebel-strefa/20 stroke-rzut-mebel-strefa"
          strokeWidth={1}
          strokeDasharray="4 3"
          data-testid="strefa-dostepu"
        />
      ))}
      {meble.map((w) => {
        const jest = w === wybrany;
        const blad = w.ostrzezenia.length > 0;
        const [f0, f1] = [naEkran(w.front[0]), naEkran(w.front[1])];
        return (
          <g
            key={w.klucz.id}
            data-testid="mebel"
            data-id={w.klucz.id}
            data-catalog={w.mebel.catalogId}
            data-zaznaczony={jest || undefined}
            data-ostrzezenie={blad || undefined}
            data-rodzaje={blad ? w.ostrzezenia.map((o) => o.rodzaj).join(' ') : undefined}
            data-pos={`${w.mebel.pos[0]},${w.mebel.pos[1]}`}
            data-rot={w.mebel.rot}
          >
            <title>{w.nazwa}</title>
            <path
              d={sciezka(w.obrys, kamera, rozmiar)}
              className={`fill-rzut-mebel ${
                blad
                  ? 'stroke-rzut-mebel-blad'
                  : jest
                    ? 'stroke-zaznaczenie'
                    : 'stroke-rzut-mebel-obrys'
              }`}
              strokeWidth={blad || jest ? 2.5 : 1.25}
              strokeLinejoin="round"
              data-testid="obrys-mebla"
            />
            {w.elementy.map((e, i) => (
              <path
                key={i}
                d={sciezka(e.wielokat, kamera, rozmiar)}
                className="fill-none stroke-rzut-mebel-obrys"
                strokeWidth={0.75}
                strokeDasharray={e.gorny ? '4 3' : undefined}
                opacity={0.8}
              />
            ))}
            <line
              x1={f0[0]}
              y1={f0[1]}
              x2={f1[0]}
              y2={f1[1]}
              className="stroke-rzut-mebel-obrys"
              strokeWidth={2.5}
              strokeLinecap="round"
              data-testid="front-mebla"
            />
          </g>
        );
      })}
      {wybrany &&
        (() => {
          const [u, s] = [
            naEkran(polozenieUchwytu(wybrany, ODSUNIECIE_UCHWYTU_PX / kamera.skala)),
            naEkran(wybrany.srodek),
          ];
          return (
            <g data-testid="uchwyt-mebla">
              <line
                x1={s[0]}
                y1={s[1]}
                x2={u[0]}
                y2={u[1]}
                className="stroke-zaznaczenie"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              <circle
                cx={u[0]}
                cy={u[1]}
                r={PROMIEN_UCHWYTU_PX / 2}
                className="fill-rzut-tlo stroke-zaznaczenie"
                strokeWidth={2}
              />
            </g>
          );
        })()}
    </g>
  );
}
