/** Wspólne elementy funkcji api/ (E23-07): nagłówki odpowiedzi i czytnik z limitem bajtów. */

/** Nagłówki dodawane do każdej odpowiedzi każdej funkcji api/ (także błędów i 204). */
export const NAGLOWKI_BAZOWE: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
};

/**
 * Nagłówki platformy, których klient nie podrobi (platforma je ustawia i nadpisuje), w kolejności
 * pierwszeństwa: Netlify podaje adres połączenia TCP, Vercel — `x-vercel-forwarded-for` i `x-real-ip`.
 */
const NAGLOWKI_PLATFORMY = [
  'x-nf-client-connection-ip',
  'x-vercel-forwarded-for',
  'x-real-ip',
] as const;

/** Format adresu IPv4/IPv6 (w tym IPv4 w IPv6, np. `::ffff:1.2.3.4`); najdłuższy tekstowy IPv6 ma 45 znaków. */
const WZOR_ADRESU_IP = /^[0-9a-fA-F:.]{2,45}$/;

/** Ostatni wpis listy rozdzielonej przecinkami, jeśli jest adresem IP. */
function ostatniAdresIp(wartosc: string | null): string | undefined {
  const wpisy = (wartosc ?? '')
    .split(',')
    .map((w) => w.trim())
    .filter((w) => w !== '');
  const ostatni = wpisy[wpisy.length - 1];
  return ostatni !== undefined && WZOR_ADRESU_IP.test(ostatni) ? ostatni : undefined;
}

/**
 * Adres klienta do limitu zapytań (E23-07, rewizja po recenzji etapu 23). Reguła zaufania:
 * 1. `x-nf-client-connection-ip` — Netlify ustawia adres połączenia; klient go nie podrobi.
 * 2. `x-vercel-forwarded-for`, potem `x-real-ip` — Vercel ustawia je sam i nadpisuje wartości klienta.
 * 3. Ostatni (nie pierwszy) wpis `x-forwarded-for` — dopisuje go najbliższy zaufany proxy. Wpisy
 *    przed nim podaje klient, więc pierwszy wpis łatwo podrobić i nie wolno go brać.
 * Poza tymi platformami nagłówki pochodzą od klienta — limit jest wtedy miękki.
 * Adres służy wyłącznie do liczenia zapytań i nigdzie nie jest zapisywany (RODO).
 */
export function adresKlienta(zadanie: Request): string {
  for (const naglowek of NAGLOWKI_PLATFORMY) {
    const adres = ostatniAdresIp(zadanie.headers.get(naglowek));
    if (adres !== undefined) return adres;
  }
  return ostatniAdresIp(zadanie.headers.get('x-forwarded-for')) ?? 'nieznany';
}

/** Czyta treść z limitem bajtów; ponad limit → `undefined` (strumień jest przerywany). */
export async function czytajOgraniczone(
  odp: Pick<Response, 'headers' | 'body'>,
  maks: number,
): Promise<Uint8Array | undefined> {
  const deklarowana = Number(odp.headers.get('content-length'));
  if (Number.isFinite(deklarowana) && deklarowana > maks) return undefined;
  if (odp.body === null) return new Uint8Array(0);
  const czytnik = odp.body.getReader();
  const kawalki: Uint8Array[] = [];
  let suma = 0;
  for (;;) {
    const { done, value } = await czytnik.read();
    if (done) break;
    suma += value.byteLength;
    if (suma > maks) {
      await czytnik.cancel().catch(() => undefined);
      return undefined;
    }
    kawalki.push(value);
  }
  const wynik = new Uint8Array(suma);
  let przesuniecie = 0;
  for (const k of kawalki) {
    wynik.set(k, przesuniecie);
    przesuniecie += k.byteLength;
  }
  return wynik;
}
