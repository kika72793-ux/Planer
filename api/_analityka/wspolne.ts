import { utworzLimiter } from '../_uldk/pamiec.ts';
import { NAGLOWKI_BAZOWE, czytajOgraniczone } from '../_wspolne/odpowiedz.ts';

/** Wspólne elementy funkcji analityki i zgłoszeń (E5-05, ADR-037). */
export type Limiter = ReturnType<typeof utworzLimiter>;
export { utworzLimiter };

export const MAKS_CIALO_B = 8 * 1024;

export interface UstawieniaOdpowiedzi {
  origin?: string | undefined;
  metody: string;
}

/** Adres klienta wyłącznie do limitu zapytań — nigdzie nie zapisywany (RODO). */
export function adresDoLimitu(z: Request): string {
  return (
    z.headers.get('x-real-ip')?.trim() ||
    z.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'nieznany'
  );
}

export function utworzOdpowiedzi(u: UstawieniaOdpowiedzi) {
  const naglowki: Record<string, string> = {
    ...NAGLOWKI_BAZOWE,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (u.origin) {
    naglowki['Access-Control-Allow-Origin'] = u.origin;
    naglowki['Access-Control-Allow-Methods'] = `${u.metody}, OPTIONS`;
    naglowki['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    naglowki['Vary'] = 'Origin';
  }
  return {
    json: (kod: number, cialo: unknown, dodatkowe: Record<string, string> = {}) =>
      new Response(JSON.stringify(cialo), { status: kod, headers: { ...naglowki, ...dodatkowe } }),
    opcje: () => new Response(null, { status: 204, headers: naglowki }),
    blad: (kod: number, komunikat: string, dodatkowe: Record<string, string> = {}) =>
      new Response(JSON.stringify({ ok: false, blad: { komunikat } }), {
        status: kod,
        headers: { ...naglowki, ...dodatkowe },
      }),
  };
}

/** Czyta JSON strumieniowo; po przekroczeniu `MAKS_CIALO_B` bajtów przerywa. null = niepoprawne lub za duże. */
export async function czytajJson(z: Request): Promise<unknown> {
  const deklarowana = Number(z.headers.get('content-length') ?? 0);
  if (deklarowana > MAKS_CIALO_B) return null;
  try {
    const tresc = await czytajOgraniczone(z, MAKS_CIALO_B);
    if (tresc === undefined) return null;
    return JSON.parse(new TextDecoder().decode(tresc)) as unknown;
  } catch {
    return null;
  }
}
