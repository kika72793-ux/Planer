// UWAGA: odpowiedzi poniżej są PRZYKŁADOWE (wg dokumentacji ULDK), nie pobrane z GUGiK.
import { describe, expect, it, vi } from 'vitest';
import { parsujOdpowiedz, pobierzDzialke, zbudujAdres } from '../../../api/_uldk/klient';
import { utworzObsluge } from '../../../api/_uldk/obsluga';
import { utworzLimiter, utworzPamiec } from '../../../api/_uldk/pamiec';
import { waliduj } from '../../../api/_uldk/walidacja';

const WKT = 'POLYGON((500000 400000,500010 400000,500010 400020,500000 400000))';
const OK = `0\nSRID=2180;${WKT}|141201_1.0001.123/4|123/4|Obręb|Gmina|Powiat|mazowieckie\n`;
const ID = '141201_1.0001.123/4';
const q = (s: string) => new URLSearchParams(s);
const tekst = (t: string, status = 200) => vi.fn(async () => new Response(t, { status }));
const zadanie = (s: string, h: Record<string, string> = {}, metoda = 'GET') =>
  new Request(`https://planer.test/api/uldk?${s}`, { method: metoda, headers: h });

describe('walidacja', () => {
  it('przyjmuje poprawne zapytania', () => {
    expect(waliduj(q(`zapytanie=id&id=${ID}`)).ok).toBe(true);
    expect(waliduj(q('zapytanie=nr&obreb=141201_1.0001&nr=12A')).ok).toBe(true);
    // Rodzaj jednostki 8 (dzielnice Warszawy) i 9 (delegatury).
    expect(waliduj(q('zapytanie=id&id=146501_8.0101.12')).ok).toBe(true);
    expect(waliduj(q('zapytanie=nr&obreb=126101_9.0001&nr=7')).ok).toBe(true);
    expect(waliduj(q('zapytanie=xy&x=500000.5&y=400000'))).toEqual({
      ok: true,
      wartosc: { rodzaj: 'xy', x: 500000.5, y: 400000 },
    });
  });
  it.each([
    'zapytanie=id&id=../etc',
    'zapytanie=id',
    'zapytanie=nr&obreb=x&nr=1',
    'zapytanie=nr&obreb=141201_1.0001&nr=1;2',
    'zapytanie=xy&x=a&y=1',
    'zapytanie=xy&x=1&y=400000',
    'zapytanie=url&id=http://zly',
    '',
  ])('odrzuca %s', (s) => {
    const w = waliduj(q(s));
    expect(!w.ok && w.blad.kod).toBe('niepoprawne-dane');
  });
});

describe('adres i parsowanie', () => {
  it('buduje adres tylko na stały host', () => {
    for (const z of [
      { rodzaj: 'id', id: ID },
      { rodzaj: 'nr', obreb: '141201_1.0001', nr: '5' },
      { rodzaj: 'xy', x: 500000, y: 400000 },
    ] as const) {
      const u = new URL(zbudujAdres(z));
      expect(u.origin).toBe('https://uldk.gugik.gov.pl');
      expect(u.searchParams.get('srid')).toBe('2180');
    }
    expect(zbudujAdres({ rodzaj: 'xy', x: 1, y: 2 })).toContain('GetParcelByXY');
  });
  it('parsuje poprawną odpowiedź', () => {
    const w = parsujOdpowiedz(OK);
    expect(w.ok && w.wartosc).toMatchObject({ teryt: ID, srid: 2180, geometriaWkt: WKT });
  });
  it('rozpoznaje brak wyników', () => {
    const w = parsujOdpowiedz('-1 brak wyników\n');
    expect(!w.ok && w.blad.kod).toBe('nie-znaleziono');
  });
  it.each(['', '0\nsmieci', '0\nDROP|x|1|2|3|4|5', 'html<>'])('zły format %j', (t) => {
    const w = parsujOdpowiedz(t);
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
});

describe('pobierzDzialke', () => {
  const z = { rodzaj: 'id', id: ID } as const;
  it('sukces', async () => {
    expect((await pobierzDzialke(z, tekst(OK))).ok).toBe(true);
  });
  it('5xx', async () => {
    const w = await pobierzDzialke(z, tekst('err', 502));
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
  it('wyjątek sieci', async () => {
    const w = await pobierzDzialke(z, vi.fn().mockRejectedValue(new Error('x')));
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
  it('przekroczenie czasu', async () => {
    const wolny = (_u: string, i: { signal: AbortSignal }) =>
      new Promise<Response>((_r, rej) =>
        i.signal.addEventListener('abort', () => rej(new Error('t'))),
      );
    const w = await pobierzDzialke(z, wolny, 10);
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
});

describe('limit i pamięć', () => {
  it('limiter blokuje i zwalnia po oknie', () => {
    let t = 0;
    const l = utworzLimiter(2, 1000, () => t);
    expect(l('a').dozwolone && l('a').dozwolone).toBe(true);
    expect(l('a')).toEqual({ dozwolone: false, retryAfterS: 1 });
    expect(l('b').dozwolone).toBe(true);
    t = 1001;
    expect(l('a').dozwolone).toBe(true);
  });
  it('limiter czyści stare wpisy przy dużej liczbie kluczy', () => {
    let t = 0;
    const l = utworzLimiter(1, 10, () => t);
    for (let i = 0; i < 5001; i++) l(`k${i}`);
    t = 100;
    expect(l('nowy').dozwolone).toBe(true);
  });
  it('pamięć: TTL i wypieranie', () => {
    let t = 0;
    const p = utworzPamiec<number>(100, 2, () => t);
    p.zapisz('a', 1);
    p.zapisz('b', 2);
    p.zapisz('b', 3);
    p.zapisz('c', 4);
    expect(p.pobierz('a')).toBeUndefined();
    expect(p.pobierz('b')).toBe(3);
    t = 100;
    expect(p.pobierz('b')).toBeUndefined();
  });
});

describe('obsługa HTTP', () => {
  const dobre = `zapytanie=id&id=${ID}`;
  it('200 z Cache-Control i drugi raz z pamięci', async () => {
    const f = tekst(OK);
    const o = utworzObsluge({ pobierz: f });
    const r1 = await o(zadanie(dobre));
    expect(r1.status).toBe(200);
    expect(r1.headers.get('Cache-Control')).toContain('s-maxage');
    expect(((await r1.json()) as { dzialka: { srid: number } }).dzialka.srid).toBe(2180);
    await o(zadanie(dobre));
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('400, 404, 503', async () => {
    expect((await utworzObsluge({ pobierz: tekst(OK) })(zadanie('zapytanie=id&id=x'))).status).toBe(
      400,
    );
    expect((await utworzObsluge({ pobierz: tekst('-1 brak') })(zadanie(dobre))).status).toBe(404);
    const r = await utworzObsluge({ pobierz: tekst('', 500) })(zadanie(dobre));
    expect(r.status).toBe(503);
    expect(r.headers.get('Cache-Control')).toBe('no-store');
  });
  it('429 z Retry-After, limit per IP (ostatni wpis x-forwarded-for, nie pierwszy)', async () => {
    const o = utworzObsluge({ pobierz: tekst(OK), limiter: utworzLimiter(1, 60_000) });
    expect((await o(zadanie(dobre, { 'x-forwarded-for': '9.9.9.9, 2.2.2.2' }))).status).toBe(200);
    // Podrobiony pierwszy wpis nie zmienia klucza limitu.
    const r = await o(zadanie(dobre, { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' }));
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect((await o(zadanie(dobre, { 'x-forwarded-for': '3.3.3.3' }))).status).toBe(200);
  });
  it('CORS tylko dla własnej domeny; metody', async () => {
    const z = utworzObsluge({ pobierz: tekst(OK), origin: 'https://planer.test' });
    const op = await z(zadanie('', {}, 'OPTIONS'));
    expect(op.status).toBe(204);
    expect(op.headers.get('Access-Control-Allow-Origin')).toBe('https://planer.test');
    const bez = utworzObsluge({ pobierz: tekst(OK) });
    expect((await bez(zadanie(dobre))).headers.get('Access-Control-Allow-Origin')).toBeNull();
    const post = await bez(zadanie(dobre, {}, 'POST'));
    expect(post.status).toBe(405);
    expect(post.headers.get('Allow')).toBe('GET, OPTIONS');
  });
  it('limit po x-real-ip przed x-forwarded-for (ADR-027)', async () => {
    const o = utworzObsluge({ pobierz: tekst(OK), limiter: utworzLimiter(1, 60_000) });
    expect(
      (await o(zadanie(dobre, { 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '1.1.1.1' }))).status,
    ).toBe(200);
    // Podrobiony x-forwarded-for nie omija limitu, gdy platforma podaje x-real-ip.
    expect(
      (await o(zadanie(dobre, { 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '5.5.5.5' }))).status,
    ).toBe(429);
    // Bez nagłówków — wspólny klucz „nieznany”.
    expect((await o(zadanie(dobre))).status).toBe(200);
    expect((await o(zadanie(dobre))).status).toBe(429);
  });
});

describe('przypadki brzegowe (gałęzie)', () => {
  it('brak parametrów daje błąd walidacji, nie wyjątek', () => {
    for (const z of [
      'zapytanie=id',
      'zapytanie=nr',
      'zapytanie=nr&obreb=141201_1.0001',
      'zapytanie=xy',
      'zapytanie=xy&x=500000',
    ])
      expect(waliduj(q(z)).ok).toBe(false);
  });
  it('pusta odpowiedź, sam status i brakujące pola → usługa niedostępna', () => {
    for (const t of [
      '',
      '0',
      '0\n',
      `0\nSRID=2180;${WKT}`,
      `0\nSRID=2180;${WKT}|141201_1.0001.1|1`,
    ])
      expect(parsujOdpowiedz(t)).toMatchObject({ ok: false, blad: { kod: 'usluga-niedostepna' } });
  });
  it('pamięć: zapis istniejącego klucza przy pełnej pamięci nie usuwa innych', () => {
    const p = utworzPamiec<number>(60_000, 2, () => 0);
    p.zapisz('a', 1);
    p.zapisz('b', 2);
    p.zapisz('a', 3);
    expect(p.pobierz('a')).toBe(3);
    expect(p.pobierz('b')).toBe(2);
  });
});
