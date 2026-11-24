import { z } from 'zod';
import { type MagazynLicznikow, RODZAJE_ZDARZEN, dzienUtc } from './magazyn.ts';
import { adresKlienta } from '../_wspolne/odpowiedz.ts';
import { czytajJson, type Limiter, utworzLimiter, utworzOdpowiedzi } from './wspolne.ts';

const schemat = z.strictObject({ rodzaj: z.enum(RODZAJE_ZDARZEN) });

export interface ZaleznosciZdarzenia {
  /** null = analityka nieskonfigurowana (brak zmiennych środowiskowych). */
  magazyn: MagazynLicznikow | null;
  origin?: string | undefined;
  limiter?: Limiter;
  teraz?: () => number;
}

/** POST /api/zdarzenie {rodzaj} — zwiększa dzienny licznik; nic więcej nie zapisuje. */
export function utworzObslugeZdarzenia(zal: ZaleznosciZdarzenia) {
  const limiter = zal.limiter ?? utworzLimiter(60, 60_000);
  const teraz = zal.teraz ?? Date.now;
  const o = utworzOdpowiedzi({ origin: zal.origin, metody: 'POST' });
  return async (z: Request): Promise<Response> => {
    if (z.method === 'OPTIONS') return o.opcje();
    if (z.method !== 'POST')
      return o.blad(405, 'Dozwolona tylko metoda POST.', { Allow: 'POST, OPTIONS' });
    const lim = limiter(adresKlienta(z));
    if (!lim.dozwolone) {
      return o.blad(429, 'Zbyt wiele zapytań.', { 'Retry-After': String(lim.retryAfterS) });
    }
    const w = schemat.safeParse(await czytajJson(z));
    if (!w.success) return o.blad(400, 'Niepoprawne zdarzenie.');
    if (!zal.magazyn) return o.blad(503, 'Analityka niedostępna.');
    try {
      await zal.magazyn.zwieksz(w.data.rodzaj, dzienUtc(teraz()));
    } catch {
      return o.blad(503, 'Analityka niedostępna.');
    }
    return o.json(202, { ok: true });
  };
}
