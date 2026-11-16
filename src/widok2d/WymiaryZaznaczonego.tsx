import type { Wielokat } from '@/geometria/wielokat';
import { odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Obiekt } from '@/projekt/schemat';
import type { Kamera, Rozmiar } from './kamera';
import { LiniaWymiaru } from './LiniaWymiaru';
import { lancuchWymiarow, wymiaryOdObiektu } from './wymiaryObiektu';

/**
 * Wymiary zaznaczonego obiektu (E2-07): do granic i sąsiednich obiektów w 4 kierunkach,
 * opcjonalnie łańcuch; bok wybrany w panelu (E2-06) wyróżniony. Liczone z podglądu — na żywo.
 */
export default function WymiaryZaznaczonego({
  obiekt,
  obiekty,
  granica,
  bok,
  lancuch,
  kamera,
  rozmiar,
}: {
  obiekt: Obiekt;
  obiekty: readonly Obiekt[];
  granica: Wielokat;
  bok: number | null;
  lancuch: boolean;
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const { doGranic, doObiektow } = wymiaryOdObiektu(obiekt, granica, obiekty);
  const wybrany = bok === null ? null : odlegloscOdBoku(obiekt, granica, bok);
  const inneGranice = doGranic.filter((w) => w.cel.rodzaj !== 'granica' || w.cel.bok !== bok);
  const ogniwa = lancuch
    ? [
        ...lancuchWymiarow(obiekt, granica, obiekty, 'x'),
        ...lancuchWymiarow(obiekt, granica, obiekty, 'y'),
      ]
    : [];
  const wspolne = { kamera, rozmiar };
  return (
    <g data-testid="wymiary-obiektu">
      {inneGranice.map((w) => (
        <LiniaWymiaru
          key={`g-${w.cel.rodzaj === 'granica' ? w.cel.bok : ''}`}
          {...w}
          {...wspolne}
          klasaLinii="stroke-rzut-do-granicy"
          klasaTekstu="fill-rzut-do-granicy-tekst"
          testid="wymiar-do-granicy"
          dane={{ kierunek: w.kierunek, bok: w.cel.rodzaj === 'granica' ? w.cel.bok : -1 }}
        />
      ))}
      {doObiektow.map((w) => (
        <LiniaWymiaru
          key={`o-${w.cel.rodzaj === 'obiekt' ? w.cel.id : ''}`}
          {...w}
          {...wspolne}
          klasaLinii="stroke-rzut-do-obiektu"
          klasaTekstu="fill-rzut-do-obiektu-tekst"
          testid="wymiar-do-obiektu"
          testidEtykiety="etykieta-do-obiektu"
          dane={{ kierunek: w.kierunek, cel: w.cel.rodzaj === 'obiekt' ? w.cel.id : '' }}
        />
      ))}
      {ogniwa.map((w, i) => (
        <LiniaWymiaru
          key={`l-${i}`}
          {...w}
          {...wspolne}
          klasaLinii="stroke-rzut-linia-wymiaru"
          klasaTekstu="fill-rzut-etykieta-slaby"
          testid="ogniwo-lancucha"
          testidEtykiety="etykieta-lancucha"
          znaczniki
        />
      ))}
      {wybrany && bok !== null && (
        <LiniaWymiaru
          od={wybrany.naObiekcie}
          do={wybrany.naBoku}
          dlugosc={wybrany.odleglosc}
          {...wspolne}
          klasaLinii="stroke-zaznaczenie"
          klasaTekstu="fill-rzut-zaznaczenie-tekst"
          testid="wymiar-odleglosci"
          testidEtykiety="etykieta-odleglosci"
          dane={{ bok }}
          zawszeEtykieta
        />
      )}
    </g>
  );
}
