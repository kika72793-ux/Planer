import { projektDemo } from '@/projekt/demo';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import type { Punkt } from '@/geometria/odcinki';
import { indeksSpaceru, krokPieszego, type StanPieszego } from '@/scena3d/spacer';
import { obiekt } from './pomocnicze-modele';

/** Projekt demo z podmienionymi obiektami (i opcjonalnie działką). */
export function projektZ(obiekty: Obiekt[], nad: Partial<Projekt['site']> = {}): Projekt {
  const p = projektDemo();
  return { ...p, site: { ...p.site, ...nad }, objects: obiekty };
}

export { obiekt };

/** Dom 10 × 10 m w (5400, 12000), ściany 400 mm; `walls` do podmiany. */
export function domZ(walls: unknown[] = [], nad: Record<string, unknown> = {}): Obiekt {
  return obiekt({
    id: 'dom-1',
    type: 'house',
    pos: [5400, 12000],
    rot: 0,
    size: [10000, 10000],
    height: 3000,
    roof: { type: 'flat', pitch: 0, overhang: 0, windows: [] },
    walls,
    ...nad,
  });
}

/** Prowadzi pieszego `sekundy` sekund kierunkiem `kat` (rad) krokami 1/60 s; zwraca pozycję. */
export function idz(projekt: Projekt, start: Punkt, kat: number, sekundy: number, bieg = false) {
  const indeks = indeksSpaceru(projekt);
  let stan: StanPieszego = { pozycja: start, odchylenie: kat, pochylenie: 0 };
  const tor: Punkt[] = [start];
  for (let i = 0; i < Math.round(sekundy * 60); i++) {
    stan = krokPieszego(stan, { naprzod: 1, wbok: 0, obrot: 0, bieg }, indeks);
    tor.push(stan.pozycja);
  }
  return { pozycja: stan.pozycja, tor };
}

export const POLNOC = Math.PI / 2;
export const POLUDNIE = -Math.PI / 2;
export const WSCHOD = 0;
export const ZACHOD = Math.PI;
