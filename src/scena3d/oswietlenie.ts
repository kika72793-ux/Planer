import type { SetneStopnia } from '@/wspolne/jednostki';
import { przekatna } from './kamera';
import { wysokoscSwiatla } from './grafika/niebo';
import { kierunekGeograficzny, type ObwiedniaM } from './uklad';

/** Słońce domyślne (stałe zapasowe z E3-01): azymut 180° = geograficzne południe, wysokość 40°. */
export const AZYMUT_SLONCA = 180;
export const WYSOKOSC_SLONCA = 40;
/** Zapas kamery cieni poza obwiednią działki, m. */
export const ZAPAS_CIENI = 10;
/** Zapas na wysokość brył ponad terenem w zasięgu cieni, m. */
const ZAPAS_WYSOKOSCI = 30;

export interface Slonce {
  pozycja: [number, number, number];
  cel: [number, number, number];
  /** Ortograficzna kamera cienia: granice w układzie światła i płaszczyzny obcinania. */
  obszarCieni: {
    lewo: number;
    prawo: number;
    gora: number;
    dol: number;
    blisko: number;
    daleko: number;
  };
}

/**
 * Słońce (światło kierunkowe z kamerą cienia) dla azymutu (° od północy geograficznej) i
 * wysokości (°). Wysokość światła jest ograniczona od dołu (`wysokoscSwiatla`): pod horyzontem
 * światło to „księżyc”, a tuż nad nim — najniższe położenie, dla którego cień mieści się w mapie.
 */
export function slonce(
  north: SetneStopnia,
  obwiedniaM: ObwiedniaM,
  azymut: number = AZYMUT_SLONCA,
  wysokosc: number = WYSOKOSC_SLONCA,
): Slonce {
  const promien = przekatna(obwiedniaM) / 2 + ZAPAS_CIENI;
  const cx = (obwiedniaM.min[0] + obwiedniaM.max[0]) / 2;
  const cy = (obwiedniaM.min[1] + obwiedniaM.max[1]) / 2;
  const cel: [number, number, number] = [cx, 0, cy === 0 ? 0 : -cy];
  const [kx, , kz] = kierunekGeograficzny(north, azymut);
  const w = (wysokoscSwiatla(wysokosc) * Math.PI) / 180;
  const odleglosc = 2 * promien;
  return {
    pozycja: [
      cel[0] + odleglosc * Math.cos(w) * kx,
      odleglosc * Math.sin(w),
      cel[2] + odleglosc * Math.cos(w) * kz,
    ],
    cel,
    obszarCieni: {
      lewo: -promien,
      prawo: promien,
      gora: promien,
      dol: -promien,
      blisko: 0.5,
      daleko: odleglosc + promien + ZAPAS_WYSOKOSCI,
    },
  };
}
