import type { ComponentProps } from 'react';
import KalibracjaRzutu from './KalibracjaRzutu';
import MenuKontekstowe from './MenuKontekstowe';
import PodkladRzutu from './PodkladRzutu';
import NakladkaPokoi from './NakladkaPokoi';
import StrzalkiRzutu from './StrzalkiRzutu';
import UchwytIPrzyciagniecie from './UchwytRzutu';

type Wlasciwosci =
  | ({ c: 'podklad' } & ComponentProps<typeof PodkladRzutu>)
  | ({ c: 'kalibracja' } & ComponentProps<typeof KalibracjaRzutu>)
  | ({ c: 'uchwyt' } & ComponentProps<typeof UchwytIPrzyciagniecie>)
  | ({ c: 'menu' } & ComponentProps<typeof MenuKontekstowe>)
  | ({ c: 'pokoje' } & ComponentProps<typeof NakladkaPokoi>)
  | ({ c: 'strzalki' } & ComponentProps<typeof StrzalkiRzutu>);

/**
 * Rzadkie dodatki rzutu (podkład, kalibracja, uchwyt obrotu, menu kontekstowe, strzałki) w jednym leniwym
 * kawałku poza JS startowym — `Rzut.tsx` wstawia je przez jeden `lazy` (E20-01c).
 */
export default function DodatkiRzutu(p: Wlasciwosci) {
  switch (p.c) {
    case 'podklad':
      return <PodkladRzutu {...p} />;
    case 'kalibracja':
      return <KalibracjaRzutu {...p} />;
    case 'uchwyt':
      return <UchwytIPrzyciagniecie {...p} />;
    case 'strzalki':
      return <StrzalkiRzutu {...p} />;
    case 'pokoje':
      return <NakladkaPokoi {...p} />;
    default:
      return <MenuKontekstowe {...p} />;
  }
}
