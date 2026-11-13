import type { Punkt } from '@/geometria/odcinki';
import type { Kamera, Rozmiar } from './kamera';
import WarstwaGeoportalu, {
  type CzescWarstwyGeoportalu,
  type WlasciwosciGeoportalu,
} from './WarstwaGeoportalu';
import WarstwaPomiaru from './WarstwaPomiaru';

/**
 * Jedna leniwa nakładka rzutu (E11-02b, E11-05a): geoportal (zdjęcie, warstwice, atrybucja) i pomiar
 * w jednym kawałku — `Rzut.tsx` wstawia ją w kilku miejscach stosu przez jeden `lazy` (budżet JS startowego).
 */
export interface WlasciwosciNakladek {
  c: CzescWarstwyGeoportalu | 'pomiar';
  g?: WlasciwosciGeoportalu | null | undefined;
  b: readonly Punkt[];
  k: Kamera;
  r: Rozmiar;
}

export default function NakladkiRzutu({ c, g, b, k, r }: WlasciwosciNakladek) {
  if (c === 'pomiar') {
    return g?.pomiar ? <WarstwaPomiaru {...g.pomiar} granica={b} kamera={k} rozmiar={r} /> : null;
  }
  return g ? <WarstwaGeoportalu czesc={c} {...g} kamera={k} rozmiar={r} /> : null;
}
