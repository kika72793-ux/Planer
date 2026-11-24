import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type MagazynLicznikow,
  RODZAJE_ZDARZEN,
  type RodzajZdarzenia,
  ostatnieDni,
} from './magazyn.ts';
import { adresKlienta } from '../_wspolne/odpowiedz.ts';
import { type Limiter, utworzLimiter, utworzOdpowiedzi } from './wspolne.ts';

export const DNI_STATYSTYK = 30;

export interface ZaleznosciStatystyk {
  magazyn: MagazynLicznikow | null;
  /** PLANER_PANEL_TOKEN; brak = panel wyłączony. */
  token: string | undefined;
  origin?: string | undefined;
  limiter?: Limiter;
  teraz?: () => number;
}

const skrot = (t: string) => createHash('sha256').update(t).digest();

/** GET /api/statystyki — sumy z ostatnich 30 dni (dzień dzisiejszy UTC + 29 wcześniejszych). */
export function utworzObslugeStatystyk(zal: ZaleznosciStatystyk) {
  // Limit liczy każde zapytanie, więc zgadywanie tokenu jest spowolnione (miękko, per instancja).
  const limiter = zal.limiter ?? utworzLimiter(20, 60_000);
  const teraz = zal.teraz ?? Date.now;
  const o = utworzOdpowiedzi({ origin: zal.origin, metody: 'GET' });
  return async (z: Request): Promise<Response> => {
    if (z.method === 'OPTIONS') return o.opcje();
    if (z.method !== 'GET')
      return o.blad(405, 'Dozwolona tylko metoda GET.', { Allow: 'GET, OPTIONS' });
    const lim = limiter(adresKlienta(z));
    if (!lim.dozwolone) {
      return o.blad(429, 'Zbyt wiele zapytań.', { 'Retry-After': String(lim.retryAfterS) });
    }
    const magazyn = zal.magazyn;
    if (!zal.token || !magazyn) return o.blad(503, 'Panel niedostępny.');
    const podany = /^Bearer (.+)$/.exec(z.headers.get('authorization') ?? '')?.[1] ?? '';
    if (!timingSafeEqual(skrot(podany), skrot(zal.token))) {
      return o.blad(401, 'Brak dostępu.', { 'WWW-Authenticate': 'Bearer' });
    }
    const dni = ostatnieDni(teraz(), DNI_STATYSTYK);
    try {
      const wyniki = await Promise.all(RODZAJE_ZDARZEN.map((r) => magazyn.odczytaj(r, dni)));
      const sumy = {} as Record<RodzajZdarzenia, number>;
      const szereg = dni.map(
        (dzien) => ({ dzien }) as { dzien: string } & Record<RodzajZdarzenia, number>,
      );
      RODZAJE_ZDARZEN.forEach((r, i) => {
        const liczby = wyniki[i] ?? [];
        sumy[r] = liczby.reduce((a, b) => a + b, 0);
        szereg.forEach((w, j) => (w[r] = liczby[j] ?? 0));
      });
      return o.json(200, { ok: true, dni: DNI_STATYSTYK, sumy, szereg });
    } catch {
      return o.blad(503, 'Magazyn liczników niedostępny.');
    }
  };
}
