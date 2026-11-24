import type { Punkt } from '@/geometria/odcinki';
import type { Wielokat } from '@/geometria/wielokat';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import type { KluczSchodow, SchodyWidoku } from './schody2d';

/**
 * Warstwa schodów rzutu (E13-03c): stopnie, linia ruchu ze strzałką „w górę” i obrys rzutu;
 * dla schodów z kondygnacji niżej — przerywany obrys otworu w stropie. Doczytywana leniwie.
 */

const sciezka = (w: Wielokat, k: Kamera, r: Rozmiar) =>
  w
    .map((p, i) => {
      const [x, y] = swiatNaEkran(k, r, p);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ') + ' Z';

/** Grot strzałki na końcu linii ruchu (piksele ekranu). */
function grot(linia: readonly Punkt[], k: Kamera, r: Rozmiar): string {
  const a = swiatNaEkran(k, r, linia[linia.length - 2] as Punkt);
  const b = swiatNaEkran(k, r, linia[linia.length - 1] as Punkt);
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: Punkt = [(b[0] - a[0]) / d, (b[1] - a[1]) / d];
  const bok: Punkt = [-u[1], u[0]];
  const P = (t: number, s: number) =>
    `${(b[0] - u[0] * t + bok[0] * s).toFixed(2)} ${(b[1] - u[1] * t + bok[1] * s).toFixed(2)}`;
  return `M${b[0].toFixed(2)} ${b[1].toFixed(2)} L${P(9, 4.5)} L${P(9, -4.5)} Z`;
}

export default function WarstwaSchodow({
  schody,
  zaznaczone,
  kamera,
  rozmiar,
}: {
  schody: readonly SchodyWidoku[];
  zaznaczone: KluczSchodow | null;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  return (
    <g data-testid="schody" pointerEvents="none">
      {schody.map((s) => {
        const wybrane =
          zaznaczone !== null && zaznaczone.domId === s.klucz.domId && zaznaczone.id === s.klucz.id;
        if (!s.aktywne) {
          return (
            <path
              key={`otwor-${s.klucz.id}`}
              d={sciezka(s.obrys, kamera, rozmiar)}
              className="fill-none stroke-rzut-schody-obrys"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              data-testid="otwor-stropu"
              data-id={s.klucz.id}
              data-obrys={s.obrys.map((p) => p.map(Math.round).join(',')).join(';')}
            />
          );
        }
        return (
          <g
            key={s.klucz.id}
            data-testid="schody-kondygnacji"
            data-id={s.klucz.id}
            data-zaznaczony={wybrane || undefined}
            data-stopni={s.stopnie.length}
          >
            {s.stopnie.map((x) => (
              <path
                key={x.nr}
                d={sciezka(x.wielokat, kamera, rozmiar)}
                className="fill-rzut-schody stroke-rzut-schody-obrys"
                strokeWidth={1}
                strokeLinejoin="round"
                data-testid="stopien"
              />
            ))}
            <path
              d={sciezka(s.obrys, kamera, rozmiar)}
              className={`fill-none ${wybrane ? 'stroke-zaznaczenie' : 'stroke-rzut-schody-obrys'}`}
              strokeWidth={wybrane ? 3 : 1.5}
              strokeLinejoin="round"
            />
            <path
              d={s.linia
                .map((p, i) => {
                  const [x, y] = swiatNaEkran(kamera, rozmiar, p);
                  return `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
                })
                .join(' ')}
              className="fill-none stroke-rzut-schody-obrys"
              strokeWidth={1.5}
              data-testid="linia-ruchu"
            />
            <path
              d={grot(s.linia, kamera, rozmiar)}
              className="fill-rzut-schody-obrys stroke-none"
            />
          </g>
        );
      })}
    </g>
  );
}
