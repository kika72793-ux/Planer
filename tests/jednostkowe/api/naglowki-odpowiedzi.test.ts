// E23-07: wspólne nagłówki odpowiedzi api/ (nosniff), limit odpowiedzi ULDK, czytnik strumieniowy.
import { describe, expect, it, vi } from 'vitest';
import { utworzObslugeStatystyk } from '../../../api/_analityka/statystyki';
import { utworzObslugeZdarzenia } from '../../../api/_analityka/zdarzenie';
import { utworzObslugeZgloszenia } from '../../../api/_analityka/zgloszenie';
import { MAKS_CIALO_B, czytajJson } from '../../../api/_analityka/wspolne';
import { utworzObsluge as obslugaGis } from '../../../api/_gis/obsluga';
import { MAKS_ODPOWIEDZ_B, pobierzDzialke } from '../../../api/_uldk/klient';
import { utworzObsluge as obslugaUldk } from '../../../api/_uldk/obsluga';
import { czytajOgraniczone } from '../../../api/_wspolne/odpowiedz';

const ID = '141201_1.0001.123/4';
const WKT = 'POLYGON((500000 400000,500010 400000,500010 400020,500000 400000))';
const OK = `0\nSRID=2180;${WKT}|141201_1.0001.123/4|123/4|Obręb|Gmina|Powiat|mazowieckie\n`;
const url = (s: string) => `https://planer.test/api/x?${s}`;

describe('limit odpowiedzi ULDK', () => {
  const z = { rodzaj: 'id', id: ID } as const;
  it('limit to 256 kB', () => {
    expect(MAKS_ODPOWIEDZ_B).toBe(262144);
  });
  it('odpowiedź większa niż 256 kB → usługa niedostępna', async () => {
    const duza = OK + ' '.repeat(MAKS_ODPOWIEDZ_B);
    const w = await pobierzDzialke(z, async () => new Response(duza));
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
  it('odpowiedź chunked > 256 kB bez content-length jest przerywana', async () => {
    const anulowano = vi.fn();
    const strumien = new ReadableStream<Uint8Array>({
      pull(k) {
        k.enqueue(new Uint8Array(64 * 1024).fill(32));
      },
      cancel: anulowano,
    });
    const w = await pobierzDzialke(z, async () => new Response(strumien));
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
    expect(anulowano).toHaveBeenCalled();
  });
  it('odpowiedź poniżej limitu przechodzi', async () => {
    expect((await pobierzDzialke(z, async () => new Response(OK))).ok).toBe(true);
  });
});

describe('czytajOgraniczone i czytajJson', () => {
  it('ciało chunked > 8 kB bez content-length zostaje przerwane', async () => {
    const anulowano = vi.fn();
    let wyslano = 0;
    const strumien = new ReadableStream<Uint8Array>({
      pull(k) {
        wyslano += 1024;
        k.enqueue(new TextEncoder().encode('x'.repeat(1024)));
      },
      cancel: anulowano,
    });
    const zadanie = new Request('https://planer.test/api/x', {
      method: 'POST',
      body: strumien,
      duplex: 'half',
    } as RequestInit);
    expect(await czytajJson(zadanie)).toBeNull();
    expect(wyslano).toBeLessThanOrEqual(MAKS_CIALO_B + 64 * 1024);
    expect(anulowano).toHaveBeenCalled();
  });
  it('mała treść JSON jest czytana', async () => {
    const z = new Request('https://planer.test/api/x', { method: 'POST', body: '{"a":1}' });
    expect(await czytajJson(z)).toEqual({ a: 1 });
  });
  it('pusta treść', async () => {
    expect((await czytajOgraniczone(new Response(null), 10))?.byteLength).toBe(0);
  });
});

describe('nosniff w odpowiedziach każdej funkcji', () => {
  const sprawdz = (r: Response) => expect(r.headers.get('X-Content-Type-Options')).toBe('nosniff');

  it('ULDK: 200, 400, 405, 429, 503, OPTIONS', async () => {
    const ob = obslugaUldk({ pobierz: async () => new Response(OK), origin: 'https://p.test' });
    sprawdz(await ob(new Request(url(`zapytanie=id&id=${ID}`))));
    sprawdz(await ob(new Request(url('zapytanie=id'))));
    sprawdz(await ob(new Request(url(''), { method: 'POST' })));
    sprawdz(await ob(new Request(url(''), { method: 'OPTIONS' })));
    const zly = obslugaUldk({ pobierz: async () => new Response('x', { status: 500 }) });
    sprawdz(await zly(new Request(url(`zapytanie=id&id=${ID}`))));
  });
  it('GIS: błąd, 405 i OPTIONS', async () => {
    const ob = obslugaGis({ pobierz: async () => new Response('x') });
    sprawdz(await ob(new Request(url('usluga=zly'))));
    sprawdz(await ob(new Request(url(''), { method: 'POST' })));
    sprawdz(await ob(new Request(url(''), { method: 'OPTIONS' })));
  });
  it('zdarzenie, zgłoszenie, statystyki: 200/4xx/5xx i OPTIONS', async () => {
    const zd = utworzObslugeZdarzenia({ magazyn: null, origin: 'https://p.test' });
    sprawdz(await zd(new Request(url(''), { method: 'OPTIONS' })));
    sprawdz(await zd(new Request(url(''), { method: 'GET' })));
    sprawdz(await zd(new Request(url(''), { method: 'POST', body: 'nie' })));
    const zg = utworzObslugeZgloszenia({
      pobierz: async () => new Response('{}'),
      token: undefined,
      repo: undefined,
      origin: 'https://p.test',
    });
    sprawdz(await zg(new Request(url(''), { method: 'OPTIONS' })));
    sprawdz(await zg(new Request(url(''), { method: 'POST', body: 'nie' })));
    const st = utworzObslugeStatystyk({ magazyn: null, token: 'tajny', origin: 'https://p.test' });
    sprawdz(await st(new Request(url(''), { method: 'OPTIONS' })));
    sprawdz(await st(new Request(url(''))));
  });
});
