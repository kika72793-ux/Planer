import {
  type PobierzFn,
  pobierzInfoMpzp,
  pobierzKafel,
  pobierzMapeMpzp,
  pobierzSiatke,
} from './klient.ts';
import { NAGLOWKI_BAZOWE } from '../_wspolne/odpowiedz.ts';
import { utworzLimiter } from './pamiec.ts';
import { type BladGis, waliduj } from './walidacja.ts';

export interface Zaleznosci {
  pobierz: PobierzFn;
  /** Dozwolony origin CORS (np. https://planer.example); brak = tylko ta sama domena. */
  origin?: string | undefined;
  limiterOrto?: ReturnType<typeof utworzLimiter>;
  limiterNmt?: ReturnType<typeof utworzLimiter>;
  limiterMpzpMapa?: ReturnType<typeof utworzLimiter>;
  limiterMpzpInfo?: ReturnType<typeof utworzLimiter>;
  czasMs?: number;
}

const STATUS: Record<BladGis['kod'], number> = {
  'niepoprawne-dane': 400,
  'nie-znaleziono': 404,
  'usluga-niedostepna': 503,
  limit: 429,
};

const DNI_30_S = 30 * 24 * 3600;
const CACHE_DZIEN = 'public, s-maxage=86400, stale-while-revalidate=604800';
const CACHE_SUKCES = `public, s-maxage=${DNI_30_S}, stale-while-revalidate=604800`;

export function utworzObsluge(zal: Zaleznosci): (zadanie: Request) => Promise<Response> {
  const limiterOrto = zal.limiterOrto ?? utworzLimiter(300, 60_000);
  const limiterNmt = zal.limiterNmt ?? utworzLimiter(30, 60_000);
  const limiterMpzpMapa = zal.limiterMpzpMapa ?? utworzLimiter(60, 60_000);
  const limiterMpzpInfo = zal.limiterMpzpInfo ?? utworzLimiter(30, 60_000);

  return async (zadanie) => {
    const naglowki: Record<string, string> = { ...NAGLOWKI_BAZOWE };
    if (zal.origin) {
      naglowki['Access-Control-Allow-Origin'] = zal.origin;
      naglowki['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
      naglowki['Vary'] = 'Origin';
    }
    const json = (kod: number, cialo: unknown, dodatkowe: Record<string, string> = {}) =>
      new Response(JSON.stringify(cialo), {
        status: kod,
        headers: { ...naglowki, 'Content-Type': 'application/json; charset=utf-8', ...dodatkowe },
      });
    const blad = (b: BladGis, dodatkowe: Record<string, string> = {}) =>
      json(STATUS[b.kod], { ok: false, blad: b }, { 'Cache-Control': 'no-store', ...dodatkowe });

    if (zadanie.method === 'OPTIONS') return new Response(null, { status: 204, headers: naglowki });
    if (zadanie.method !== 'GET') {
      return json(
        405,
        { ok: false, blad: { kod: 'niepoprawne-dane', komunikat: 'Dozwolona tylko metoda GET.' } },
        { 'Cache-Control': 'no-store', Allow: 'GET, OPTIONS' },
      );
    }
    const w = waliduj(new URL(zadanie.url).searchParams);
    if (!w.ok) return blad(w.blad);

    // Jak w ADR-027: na Vercelu x-real-ip ustawia platforma; poza nim limit jest miękki.
    const ip =
      zadanie.headers.get('x-real-ip')?.trim() ||
      zadanie.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'nieznany';
    const z = w.wartosc;
    const limiter = {
      orto: limiterOrto,
      nmt: limiterNmt,
      'mpzp-mapa': limiterMpzpMapa,
      'mpzp-info': limiterMpzpInfo,
    }[z.usluga];
    const lim = limiter(ip);
    if (!lim.dozwolone) {
      return blad(
        { kod: 'limit', komunikat: 'Zbyt wiele zapytań — spróbuj za chwilę.' },
        { 'Retry-After': String(lim.retryAfterS) },
      );
    }

    if (z.usluga === 'orto') {
      const kafel = await pobierzKafel(z.poziom, z.wiersz, z.kolumna, zal.pobierz, zal.czasMs);
      if (!kafel.ok) return blad(kafel.blad);
      return new Response(kafel.wartosc as BodyInit, {
        status: 200,
        headers: { ...naglowki, 'Content-Type': 'image/jpeg', 'Cache-Control': CACHE_SUKCES },
      });
    }
    if (z.usluga === 'mpzp-mapa') {
      const mapa = await pobierzMapeMpzp(z, zal.pobierz, zal.czasMs);
      if (!mapa.ok) return blad(mapa.blad);
      return new Response(mapa.wartosc as BodyInit, {
        status: 200,
        headers: { ...naglowki, 'Content-Type': 'image/png', 'Cache-Control': CACHE_DZIEN },
      });
    }
    if (z.usluga === 'mpzp-info') {
      const info = await pobierzInfoMpzp(z, zal.pobierz, zal.czasMs);
      if (!info.ok) return blad(info.blad);
      return json(200, { ok: true, plany: info.wartosc }, { 'Cache-Control': CACHE_DZIEN });
    }
    const siatka = await pobierzSiatke(z, zal.pobierz, zal.czasMs);
    if (!siatka.ok) return blad(siatka.blad);
    return json(200, { ok: true, siatka: siatka.wartosc }, { 'Cache-Control': CACHE_SUKCES });
  };
}
