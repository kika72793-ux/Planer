/** Wspólne elementy funkcji api/ (E23-07): nagłówki odpowiedzi i czytnik z limitem bajtów. */

/** Nagłówki dodawane do każdej odpowiedzi każdej funkcji api/ (także błędów i 204). */
export const NAGLOWKI_BAZOWE: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
};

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
