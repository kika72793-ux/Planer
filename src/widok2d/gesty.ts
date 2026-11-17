import type { Punkt } from '@/geometria/odcinki';
import { przesun, przybliz, type Kamera, type Rozmiar } from './kamera';

import {
  gestyRozszerzone,
  PROG_RUCHU_PX,
  CZAS_PRZYTRZYMANIA_MS,
  CZAS_PODWOJNEGO_MS,
  ODLEGLOSC_PODWOJNEGO_PX,
} from './gestyProgi';

export interface StanGestu {
  /** Ile palców dotyka ekranu. */
  palce: number;
  /** `dotyk` — jeden palec w miejscu; `ruch` — jeden palec przesunięty; `wiele` — był drugi palec. */
  faza: 'brak' | 'dotyk' | 'ruch' | 'wiele' | 'menu';
  id: number;
  start: Punkt;
  czas: number;
  /** Poprzednie stuknięcie (do podwójnego). */
  stuk: { p: Punkt; t: number } | null;
}

export type ZdarzenieGestu = {
  typ: 'dol' | 'ruch' | 'gora' | 'czas' | 'anuluj';
  id: number;
  p: Punkt;
  /** Czas (ms), np. `timeStamp` zdarzenia. */
  t: number;
};

export type EfektGestu = 'stuknij' | 'podwojne' | 'przytrzymaj' | 'anuluj-przeciaganie' | null;

export const STAN_POCZATKOWY: StanGestu = {
  palce: 0,
  faza: 'brak',
  id: 0,
  start: [0, 0],
  czas: 0,
  stuk: null,
};

const odl = (a: Punkt, b: Punkt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Jeden krok automatu: nowy stan i efekt, który widok ma wykonać (albo null). */
export function krokGestu(s: StanGestu, z: ZdarzenieGestu): [StanGestu, EfektGestu] {
  switch (z.typ) {
    case 'dol':
      if (s.palce === 0) {
        return [{ ...s, palce: 1, faza: 'dotyk', id: z.id, start: z.p, czas: z.t }, null];
      }
      // Drugi palec: koniec przeciągania i stuknięć, zostaje szczypanie.
      return [
        { ...s, palce: s.palce + 1, faza: 'wiele', stuk: null },
        s.faza === 'wiele' ? null : 'anuluj-przeciaganie',
      ];
    case 'ruch':
      return s.faza === 'dotyk' && z.id === s.id && odl(z.p, s.start) >= PROG_RUCHU_PX
        ? [{ ...s, faza: 'ruch', stuk: null }, null]
        : [s, null];
    case 'czas':
      return s.faza === 'dotyk' && z.t - s.czas >= CZAS_PRZYTRZYMANIA_MS
        ? [{ ...s, faza: 'menu' }, 'przytrzymaj']
        : [s, null];
    case 'gora': {
      const palce = Math.max(0, s.palce - 1);
      if (palce > 0) return [{ ...s, palce }, null];
      if (s.faza !== 'dotyk' || z.id !== s.id) return [{ ...STAN_POCZATKOWY }, null];
      const p = s.stuk;
      const podwojne =
        p && z.t - p.t <= CZAS_PODWOJNEGO_MS && odl(p.p, s.start) <= ODLEGLOSC_PODWOJNEGO_PX;
      return [
        { ...STAN_POCZATKOWY, stuk: podwojne ? null : { p: s.start, t: z.t } },
        podwojne ? 'podwojne' : 'stuknij',
      ];
    }
    default:
      return [{ ...STAN_POCZATKOWY }, s.faza === 'brak' ? null : 'anuluj-przeciaganie'];
  }
}

/**
 * Automat z czasomierzem przytrzymania: `krok` przyjmuje zdarzenia wskaźnika dotykowego, a po
 * `CZAS_PRZYTRZYMANIA_MS` bez ruchu wywołuje `naPrzytrzymanie(punkt)`.
 */
export function utworzDotyk(naPrzytrzymanie: (p: Punkt) => void) {
  let stan = STAN_POCZATKOWY;
  let czasomierz: ReturnType<typeof setTimeout> | undefined;
  return {
    krok(typ: ZdarzenieGestu['typ'], id: number, p: Punkt, t: number): EfektGestu {
      // Przy wyłączonych gestach rozszerzonych automat nie działa (moduł służy tylko szczypaniu).
      if (!gestyRozszerzone()) return null;
      const [nowy, efekt] = krokGestu(stan, { typ, id, p, t });
      stan = nowy;
      if (typ === 'dol' || nowy.faza !== 'dotyk') clearTimeout(czasomierz);
      if (typ === 'dol' && nowy.faza === 'dotyk') {
        czasomierz = setTimeout(() => {
          const [po, e] = krokGestu(stan, { typ: 'czas', id, p, t: performance.now() });
          stan = po;
          if (e === 'przytrzymaj') naPrzytrzymanie(po.start);
        }, CZAS_PRZYTRZYMANIA_MS);
      }
      return efekt;
    },
    zatrzymaj: () => clearTimeout(czasomierz),
  };
}

export type Dotyk = ReturnType<typeof utworzDotyk>;

/** Szczypanie dwoma palcami: przybliżenie o stosunek odległości wokół środka i przesunięcie środka. */
export function szczypanie(k: Kamera, r: Rozmiar, przed: Punkt, po: Punkt, drugi: Punkt): Kamera {
  const odlPrzed = Math.hypot(przed[0] - drugi[0], przed[1] - drugi[1]);
  const odlPo = Math.hypot(po[0] - drugi[0], po[1] - drugi[1]);
  if (odlPrzed === 0) return k;
  const sx = (po[0] - przed[0]) / 2;
  const sy = (po[1] - przed[1]) / 2;
  return przybliz(przesun(k, sx, sy), r, odlPo / odlPrzed, [
    (po[0] + drugi[0]) / 2,
    (po[1] + drugi[1]) / 2,
  ]);
}
