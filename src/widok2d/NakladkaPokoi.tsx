import { maPolozenie } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { formatujPole } from '@/wspolne/jednostki';
import { swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import type { PokojWidoku } from './pomieszczenia2d';

/** Nakładki rzutu doczytywane leniwie (poza startem): narożnik obiektu (E23-13) i legenda numerów pokoi (E23-27). */

const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

/** Znacznik narożnika `pos` obiektu (E23-13): pierścień i krzyż, nad obiektami, bez przechwytywania myszy. */
function NarozneObiektu({
  obiekt,
  kamera,
  rozmiar,
}: {
  obiekt: Obiekt | undefined;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  if (!obiekt || !maPolozenie(obiekt)) return null;
  const [x, y] = swiatNaEkran(kamera, rozmiar, obiekt.pos);
  return (
    <g data-testid="narozne-podswietlone" data-obiekt={obiekt.id} pointerEvents="none">
      <circle cx={x} cy={y} r={9} className="fill-none stroke-zaznaczenie" strokeWidth={3} />
      <path
        d={`M${x - 14} ${y}H${x + 14}M${x} ${y - 14}V${y + 14}`}
        className="stroke-zaznaczenie"
        strokeWidth={1.5}
      />
    </g>
  );
}

/**
 * Etykieta pokoju na ekranie (E23-27) wg szerokości koła (px): nazwa z polem, samo pole (obie rysuje
 * `Rzut`), numer z legendą jak w PDF albo nic. Numer to kolejność pokoju na kondygnacji.
 */
export function trybEtykietyPokoju(
  szer: number,
  nazwa: string,
  pole: string,
): 'dwa' | 'pole' | 'numer' | 'brak' {
  if (szer > nazwa.length * 6 + 8 && szer > 36) return 'dwa';
  if (szer > pole.length * 6 + 8) return 'pole';
  return szer >= 14 ? 'numer' : 'brak';
}

/** Numery małych pokoi w ich środkach i legenda w lewym dolnym rogu rzutu (do 8 wierszy). */
function NumeryPokoi({
  pokoje,
  kamera,
  rozmiar,
}: {
  pokoje: readonly PokojWidoku[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const male = pokoje
    .map((k, i) => ({ k, numer: i + 1, pole: formatujPole(k.poleMm2) }))
    .filter((m) => trybEtykietyPokoju(m.k.srednica * kamera.skala, m.k.nazwa, m.pole) === 'numer')
    .slice(0, 8);
  if (male.length === 0) return null;
  const klasa = `${OBWODKA} fill-rzut-etykieta text-[11px]`;
  return (
    <g data-testid="legenda-pokoi" pointerEvents="none">
      {male.map((m) => {
        const [x, y] = swiatNaEkran(kamera, rozmiar, m.k.srodek);
        return (
          <text
            key={m.numer}
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="central"
            strokeWidth={3}
            className={klasa}
            data-testid="numer-pokoju"
          >
            {m.numer}
          </text>
        );
      })}
      {male.map((m, i) => (
        <text
          key={m.numer}
          x={8}
          y={rozmiar.wysokosc - 8 - (male.length - 1 - i) * 14}
          strokeWidth={3}
          className={klasa}
        >
          {`${m.numer}. ${m.k.nazwa}, ${m.pole}`}
        </text>
      ))}
    </g>
  );
}

export default function NakladkaPokoi({
  id,
  obiekty,
  pokoje,
  kamera,
  rozmiar,
}: {
  id?: string | null;
  obiekty: readonly Obiekt[];
  pokoje: readonly PokojWidoku[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  return (
    <>
      <NarozneObiektu obiekt={obiekty.find((o) => o.id === id)} kamera={kamera} rozmiar={rozmiar} />
      <NumeryPokoi pokoje={pokoje} kamera={kamera} rozmiar={rozmiar} />
    </>
  );
}
