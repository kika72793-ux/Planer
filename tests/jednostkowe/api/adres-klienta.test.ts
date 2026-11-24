// Adres klienta do limitu zapytań (E23-07, rewizja po recenzji etapu 23): nagłówki platformy mają
// pierwszeństwo, a podrobiony x-forwarded-for nie zmienia klucza limitu. Bez sieci i bez Redis.
import { describe, expect, it, vi } from 'vitest';
import { utworzMagazynWPamieci } from '../../../api/_analityka/magazyn';
import { utworzObslugeZdarzenia } from '../../../api/_analityka/zdarzenie';
import { utworzObsluge as obslugaGis } from '../../../api/_gis/obsluga';
import { adresKlienta } from '../../../api/_wspolne/odpowiedz';
import { utworzObsluge as obslugaUldk } from '../../../api/_uldk/obsluga';
import { utworzLimiter } from '../../../api/_uldk/pamiec';

const WKT = 'POLYGON((500000 400000,500010 400000,500010 400020,500000 400000))';
const ID = '141201_1.0001.123/4';
const OK = `0\nSRID=2180;${WKT}|${ID}|123/4|Obręb|Gmina|Powiat|mazowieckie\n`;
const ZAPYTANIE_ULDK = `zapytanie=id&id=${ID}`;
const ZAPYTANIE_NMT = 'usluga=nmt&e0=500000&n0=400000&krok=2&kolumny=4&wiersze=3';

const zadanieAdresu = (h: Record<string, string> = {}) =>
  new Request('https://planer.test/api/x', { headers: h });
const tekst = (t: string) => vi.fn(async () => new Response(t, { status: 200 }));
const uldk = (s: string, h: Record<string, string>) =>
  new Request(`https://planer.test/api/uldk?${s}`, { headers: h });
const nmt = (h: Record<string, string>) =>
  new Request(`https://planer.test/api/gis?${ZAPYTANIE_NMT}`, { headers: h });
const zdarzenie = (h: Record<string, string>) =>
  new Request('https://planer.test/api/zdarzenie', {
    method: 'POST',
    headers: h,
    body: JSON.stringify({ rodzaj: 'eksport-pdf' }),
  });

describe('adresKlienta — kolejność zaufania', () => {
  it('x-nf-client-connection-ip (Netlify) wygrywa z podrobionym x-forwarded-for', () => {
    const z = zadanieAdresu({
      'x-nf-client-connection-ip': '198.51.100.7',
      'x-forwarded-for': '6.6.6.6, 7.7.7.7',
      'x-real-ip': '8.8.8.8',
    });
    expect(adresKlienta(z)).toBe('198.51.100.7');
  });

  it('bez Netlify: x-vercel-forwarded-for, potem x-real-ip przed x-forwarded-for', () => {
    expect(
      adresKlienta(
        zadanieAdresu({ 'x-vercel-forwarded-for': '203.0.113.5', 'x-real-ip': '9.9.9.9' }),
      ),
    ).toBe('203.0.113.5');
    expect(
      adresKlienta(zadanieAdresu({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' })),
    ).toBe('9.9.9.9');
  });

  it('w x-forwarded-for bierze ostatni wpis, nie pierwszy (dopisany przez proxy)', () => {
    expect(adresKlienta(zadanieAdresu({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }))).toBe('2.2.2.2');
    expect(adresKlienta(zadanieAdresu({ 'x-forwarded-for': '1.1.1.1,  2.2.2.2 ,' }))).toBe(
      '2.2.2.2',
    );
  });

  it('wartości niebędące adresem IP są pomijane; brak nagłówków → nieznany', () => {
    expect(adresKlienta(zadanieAdresu({ 'x-nf-client-connection-ip': 'nie-ip <script>' }))).toBe(
      'nieznany',
    );
    expect(
      adresKlienta(
        zadanieAdresu({ 'x-nf-client-connection-ip': '', 'x-forwarded-for': '4.4.4.4' }),
      ),
    ).toBe('4.4.4.4');
    expect(adresKlienta(zadanieAdresu({ 'x-forwarded-for': 'x'.repeat(200) }))).toBe('nieznany');
    expect(adresKlienta(zadanieAdresu())).toBe('nieznany');
  });

  it('adres IPv6 jest akceptowany', () => {
    expect(adresKlienta(zadanieAdresu({ 'x-nf-client-connection-ip': '2001:db8::1' }))).toBe(
      '2001:db8::1',
    );
  });
});

describe('podrobiony x-forwarded-for nie zmienia klucza limitu (Netlify)', () => {
  it('ULDK: ten sam klient z różnymi x-forwarded-for dostaje 429', async () => {
    const o = obslugaUldk({ pobierz: tekst(OK), limiter: utworzLimiter(1, 60_000) });
    const klient = { 'x-nf-client-connection-ip': '198.51.100.7' };
    expect(
      (await o(uldk(ZAPYTANIE_ULDK, { ...klient, 'x-forwarded-for': '1.1.1.1' }))).status,
    ).toBe(200);
    expect(
      (await o(uldk(ZAPYTANIE_ULDK, { ...klient, 'x-forwarded-for': '5.5.5.5' }))).status,
    ).toBe(429);
    // Inny adres połączenia ma osobny limit, nawet z tym samym podrobionym nagłówkiem.
    expect(
      (
        await o(
          uldk(ZAPYTANIE_ULDK, {
            'x-nf-client-connection-ip': '203.0.113.20',
            'x-forwarded-for': '5.5.5.5',
          }),
        )
      ).status,
    ).toBe(200);
  });

  it('GIS: ten sam klient z różnymi x-forwarded-for dostaje 429', async () => {
    const pobierz = vi.fn(
      async () => new Response('', { status: 200, headers: { 'content-type': 'text/plain' } }),
    );
    const o = obslugaGis({ pobierz, limiterNmt: utworzLimiter(1, 60_000) });
    const klient = { 'x-nf-client-connection-ip': '198.51.100.7' };
    await o(nmt({ ...klient, 'x-forwarded-for': '1.1.1.1' }));
    expect((await o(nmt({ ...klient, 'x-forwarded-for': '5.5.5.5' }))).status).toBe(429);
  });

  it('analityka: ten sam klient z różnymi x-forwarded-for dostaje 429', async () => {
    const o = utworzObslugeZdarzenia({
      magazyn: utworzMagazynWPamieci(),
      limiter: utworzLimiter(1, 60_000),
    });
    const klient = { 'x-nf-client-connection-ip': '198.51.100.7' };
    expect((await o(zdarzenie({ ...klient, 'x-forwarded-for': '1.1.1.1' }))).status).toBe(202);
    expect((await o(zdarzenie({ ...klient, 'x-forwarded-for': '5.5.5.5' }))).status).toBe(429);
  });
});
