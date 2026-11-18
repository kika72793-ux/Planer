import { NAGLOWKI_BAZOWE } from '../_wspolne/odpowiedz.ts';
import { type DzialkaUldk, type PobierzFn, pobierzDzialke } from './klient.ts';
import { utworzLimiter, utworzPamiec } from './pamiec.ts';
import { type BladUldk, waliduj } from './walidacja.ts';

export interface Zaleznosci {
  pobierz: PobierzFn;
  /** Dozwolony origin CORS (np. https://planer.example); brak = tylko ta sama domena. */
  origin?: string | undefined;
  limiter?: ReturnType<typeof utworzLimiter>;
  pamiec?: ReturnType<typeof utworzPamiec<DzialkaUldk>>;
  czasMs?: number;
}

const STATUS: Record<BladUldk['kod'], number> = {
  'niepoprawne-dane': 400,
  'nie-znaleziono': 404,
  'usluga-niedostepna': 503,
  limit: 429,
};

export function utworzObsluge(zal: Zaleznosci): (zadanie: Request) => Promise<Response> {
  const limiter = zal.limiter ?? utworzLimiter(30, 60_000);
  const pamiec = zal.pamiec ?? utworzPamiec<DzialkaUldk>(24 * 3600_000, 500);

  return async (zadanie) => {
    const naglowki: Record<string, string> = {
      ...NAGLOWKI_BAZOWE,
      'Content-Type': 'application/json; charset=utf-8',
    };
    if (zal.origin) {
      naglowki['Access-Control-Allow-Origin'] = zal.origin;
      naglowki['Access-Control-Allow-Methods'] = 'GET, OPTIONS';
      naglowki['Vary'] = 'Origin';
    }
    const odpowiedz = (kod: number, cialo: unknown, dodatkowe: Record<string, string> = {}) =>
      new Response(JSON.stringify(cialo), { status: kod, headers: { ...naglowki, ...dodatkowe } });
    const blad = (b: BladUldk, dodatkowe: Record<string, string> = {}) =>
      odpowiedz(
        STATUS[b.kod],
        { ok: false, blad: b },
        { 'Cache-Control': 'no-store', ...dodatkowe },
      );

    if (zadanie.method === 'OPTIONS') return new Response(null, { status: 204, headers: naglowki });
    if (zadanie.method !== 'GET') {
      return odpowiedz(
        405,
        { ok: false, blad: { kod: 'niepoprawne-dane', komunikat: 'Dozwolona tylko metoda GET.' } },
        { 'Cache-Control': 'no-store', Allow: 'GET, OPTIONS' },
      );
    }
    const w = waliduj(new URL(zadanie.url).searchParams);
    if (!w.ok) return blad(w.blad);

    // Na Vercelu platforma ustawia x-real-ip i nadpisuje x-forwarded-for (ADR-027); za innym
    // pośrednikiem pierwszy wpis x-forwarded-for podaje klient — limit jest wtedy miękki.
    const ip =
      zadanie.headers.get('x-real-ip')?.trim() ||
      zadanie.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
      'nieznany';
    const lim = limiter(ip);
    if (!lim.dozwolone) {
      return blad(
        { kod: 'limit', komunikat: 'Zbyt wiele zapytań — spróbuj za chwilę.' },
        { 'Retry-After': String(lim.retryAfterS) },
      );
    }

    const klucz = JSON.stringify(w.wartosc);
    const zPamieci = pamiec.pobierz(klucz);
    const wynik = zPamieci
      ? ({ ok: true, wartosc: zPamieci } as const)
      : await pobierzDzialke(w.wartosc, zal.pobierz, zal.czasMs);
    if (!wynik.ok) return blad(wynik.blad);
    if (!zPamieci) pamiec.zapisz(klucz, wynik.wartosc);
    return odpowiedz(
      200,
      { ok: true, dzialka: wynik.wartosc },
      { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800' },
    );
  };
}
