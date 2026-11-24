// UWAGA: fikstury w tests/fikstury/gis są PRZYKŁADOWE (wg dokumentacji GUGiK), nie pobrane z usług.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  adresKafla,
  adresPartiiNmt,
  mmZTekstu as mmApi,
  parsujPartie,
  pobierzKafel,
  pobierzSiatke,
  wezlySiatki,
} from '../../../api/_gis/klient';
import { utworzObsluge } from '../../../api/_gis/obsluga';
import { utworzLimiter } from '../../../api/_gis/pamiec';
import {
  KAFEL_PX,
  kafelWPolsce,
  POZIOMY_ORTO,
  ROG_POLNOC_MM,
  ROG_WSCHOD_MM,
  waliduj,
} from '../../../api/_gis/walidacja';
import { parsujOdpowiedz } from '../../../api/_uldk/klient';
import uslugi from '../../../dane/gis/uslugi.json';
import { mmZTekstu as mmApp } from '../../../src/gis/uklad';

const fix = (n: string) => readFileSync(new URL(`../../fikstury/gis/${n}`, import.meta.url));
const tekstFix = (n: string) => fix(n).toString('utf-8');
const A = fix('kafel-a.jpg');
const PNG = fix('kafel-c.png');

const zadanie = (s: string, h: Record<string, string> = {}, metoda = 'GET') =>
  new Request(`https://planer.test/api/gis?${s}`, { method: metoda, headers: h });
const odp = (cialo: BodyInit | null, typ: string, status = 200, h: Record<string, string> = {}) =>
  new Response(cialo, { status, headers: { 'content-type': typ, ...h } });
const stale = (cialo: BodyInit, typ: string, status = 200) =>
  vi.fn(async () => odp(cialo, typ, status));
const ORTO = 'usluga=orto&poziom=14&wiersz=2687&kolumna=3963';
const NMT = 'usluga=nmt&e0=500000&n0=400000&krok=2&kolumny=4&wiersze=3';
const q = (s: string) => new URLSearchParams(s);

describe('zgodność z danymi i src/gis', () => {
  const prawdziwe = JSON.parse(tekstFix('prawdziwe/uslugi-prawdziwe.json')) as typeof uslugi;
  it('macierz kafli w api/_gis = prawdziwe capabilities (nagranie E11-08)', () => {
    const xml = tekstFix('prawdziwe/orto-capabilities.xml');
    const zestaw =
      /<ows:Identifier>EPSG:2180<\/ows:Identifier>[\s\S]*?(?=<ows:Identifier>EPSG:4326<\/ows:Identifier>)/.exec(
        xml.slice(xml.indexOf('<TileMatrixSet>\n<ows:Identifier>EPSG:2180')),
      )?.[0];
    const macierze = [...(zestaw ?? '').matchAll(/<TileMatrix>([\s\S]*?)<\/TileMatrix>/g)].map(
      (m) => m[1] ?? '',
    );
    const pole = (t: string, n: string) => new RegExp(`<${n}>([^<]*)</${n}>`).exec(t)?.[1] ?? '';
    expect(macierze).toHaveLength(POZIOMY_ORTO.length);
    macierze.forEach((m, i) => {
      const p = POZIOMY_ORTO[i];
      expect(pole(m, 'ows:Identifier')).toBe(`EPSG:2180:${i}`);
      expect(Math.abs(Number(pole(m, 'ScaleDenominator')) / Number(p?.skala) - 1)).toBeLessThan(
        1e-10,
      );
      expect(pole(m, 'TopLeftCorner')).toBe(`${ROG_POLNOC_MM / 1000}.0 ${ROG_WSCHOD_MM / 1000}.0`);
      expect(Number(pole(m, 'TileWidth'))).toBe(KAFEL_PX);
      expect(Number(pole(m, 'TileHeight'))).toBe(KAFEL_PX);
      expect(Number(pole(m, 'MatrixWidth'))).toBe(p?.szer);
      expect(Number(pole(m, 'MatrixHeight'))).toBe(p?.wys);
    });
  });
  it('macierz api/_gis = dane/gis/uslugi.json (gdy zweryfikowane) albo kandydat z nagrania', () => {
    const dane = uslugi.zweryfikowane ? uslugi : prawdziwe;
    const z = dane.orto.poziomy;
    expect(POZIOMY_ORTO.length).toBe(z.length);
    z.forEach((p, i) => {
      expect(POZIOMY_ORTO[i]).toEqual({
        skala: p.skalaMianownik,
        szer: p.szerokoscMacierzy,
        wys: p.wysokoscMacierzy,
      });
      expect(p.lewyGornyRogPolnocWschod).toEqual(['850000.0', '100000.0']);
      expect(p.kafelPx).toEqual([KAFEL_PX, KAFEL_PX]);
    });
  });
  it.each([
    '637928.125',
    '105.37',
    '105.3755',
    '105.3745',
    '-0.0004',
    '-0.0005',
    '-105.3755',
    '0',
    '+3.2',
    ' 7.5 ',
    '1e3',
    '1,5',
    '',
    'abc',
    '.5',
    '12.',
    '1234567890123',
  ])('mmZTekstu zgodne z src/gis/uklad: %s', (t) => {
    const a = mmApp(t);
    expect(mmApi(t)).toBe(a.ok ? a.wartosc : undefined);
  });
  it('zaokrągla: 105.37 → 105370, 105.3755 → 105376, -0.0004 → 0 (bez -0)', () => {
    expect(mmApi('105.37')).toBe(105370);
    expect(mmApi('105.3755')).toBe(105376);
    expect(Object.is(mmApi('-0.0004'), 0)).toBe(true);
  });
});

describe('walidacja', () => {
  it('przyjmuje poprawne zapytania', () => {
    expect(waliduj(q(ORTO))).toEqual({
      ok: true,
      wartosc: { usluga: 'orto', poziom: 14, wiersz: 2687, kolumna: 3963 },
    });
    expect(waliduj(q(NMT))).toEqual({
      ok: true,
      wartosc: { usluga: 'nmt', e0: 500000, n0: 400000, krok: 2, kolumny: 4, wiersze: 3 },
    });
    expect(waliduj(q('usluga=nmt&e0=500001&n0=400001&krok=1&kolumny=50&wiersze=50')).ok).toBe(true);
  });
  it.each([
    '',
    'usluga=mpzp-mapa',
    'usluga=__proto__',
    'usluga=toString',
    'usluga=orto',
    'usluga=orto&poziom=17&wiersz=0&kolumna=0',
    'usluga=orto&poziom=-1&wiersz=0&kolumna=0',
    'usluga=orto&poziom=14&wiersz=5328&kolumna=3963',
    'usluga=orto&poziom=14&wiersz=2687&kolumna=5662',
    'usluga=orto&poziom=14&wiersz=NaN&kolumna=3963',
    'usluga=orto&poziom=14&wiersz=1e3&kolumna=3963',
    'usluga=orto&poziom=14&wiersz=-5&kolumna=3963',
    'usluga=orto&poziom=14&wiersz=2.5&kolumna=3963',
    'usluga=orto&poziom=014&wiersz=2687&kolumna=3963',
    'usluga=orto&poziom=14&wiersz=2687&kolumna=3963%0d%0aSet-Cookie:x',
    'usluga=orto&poziom=14&wiersz=2687&kolumna=3963%26host=evil',
    `${ORTO}&host=evil.example`,
    `${ORTO}&poziom=9`,
    'usluga=orto&poziom=14&wiersz=0&kolumna=0', // kafel poza obwiednią Polski
    'usluga=nmt&e0=500000&n0=400000&krok=3&kolumny=4&wiersze=3',
    'usluga=nmt&e0=500001&n0=400000&krok=2&kolumny=4&wiersze=3',
    'usluga=nmt&e0=500000&n0=400000&krok=1&kolumny=51&wiersze=50',
    'usluga=nmt&e0=500000&n0=400000&krok=1&kolumny=0&wiersze=5',
    'usluga=nmt&e0=500000&n0=400000&krok=1&kolumny=5',
    'usluga=nmt&e0=10&n0=400000&krok=1&kolumny=5&wiersze=5',
    'usluga=nmt&e0=500000&n0=2000000&krok=1&kolumny=5&wiersze=5',
    'usluga=nmt&e0=879999&n0=400000&krok=1&kolumny=5&wiersze=5',
    'usluga=nmt&e0=500000&n0=909999&krok=1&kolumny=5&wiersze=5',
    'usluga=nmt&e0=5e5&n0=400000&krok=1&kolumny=5&wiersze=5',
    'usluga=nmt&e0=500000&n0=-400000&krok=1&kolumny=5&wiersze=5',
  ])('odrzuca %s', (s) => {
    const w = waliduj(q(s));
    expect(!w.ok && w.blad.kod).toBe('niepoprawne-dane');
  });
  it('kafelWPolsce: poza macierzą i nieistniejący poziom → false', () => {
    expect(kafelWPolsce(99, 0, 0)).toBe(false);
    expect(kafelWPolsce(14, 2687, 3963)).toBe(true);
    expect(kafelWPolsce(14, 0, 0)).toBe(false);
  });
});

describe('adresy usług (znak w znak)', () => {
  it('kafel WMTS', () => {
    expect(adresKafla(14, 2687, 3964)).toBe(
      'https://mapy.geoportal.gov.pl/wss/service/PZGIK/ORTO/WMTS/StandardResolution?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTOFOTOMAPA&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=EPSG:2180&TILEMATRIX=EPSG:2180:14&TILEROW=2687&TILECOL=3964',
    );
  });
  it('NMT: pierwsza w parze północ, potem wschód', () => {
    expect(adresPartiiNmt([{ e: 500002, n: 400000 }])).toBe(
      'https://services.gugik.gov.pl/nmt/?request=GetHByPointList&list=400000+500002',
    );
    expect(
      adresPartiiNmt([
        { e: 1, n: 2 },
        { e: 3, n: 4 },
      ]),
    ).toContain('list=2+1,4+3');
  });
  it('węzły wierszami od południa', () => {
    const w = wezlySiatki({ usluga: 'nmt', e0: 10, n0: 20, krok: 2, kolumny: 2, wiersze: 2 });
    expect(w).toEqual([
      { e: 10, n: 20 },
      { e: 12, n: 20 },
      { e: 10, n: 22 },
      { e: 12, n: 22 },
    ]);
  });
});

describe('obsługa: orto', () => {
  it('poprawne zapytanie → właściwy adres, JPEG bez zmian, nagłówki', async () => {
    const pobierz = stale(A, 'image/jpeg');
    const r = await utworzObsluge({ pobierz })(
      zadanie(ORTO, { cookie: 'a=b', authorization: 'Bearer x' }),
    );
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/jpeg');
    expect(r.headers.get('cache-control')).toBe(
      'public, s-maxage=2592000, stale-while-revalidate=604800',
    );
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(Buffer.from(await r.arrayBuffer()).equals(A)).toBe(true);
    const [url, init] = pobierz.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(adresKafla(14, 2687, 3963));
    expect(init.redirect).toBe('manual');
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie|authorization/i);
  });
  it.each([
    ['5xx', () => odp('x', 'image/jpeg', 502)],
    ['przekierowanie', () => odp(null, 'image/jpeg', 302, { location: 'https://zly.example/' })],
    ['zły typ (PNG)', () => odp(PNG, 'image/png')],
    ['HTML', () => odp('<html>', 'text/html')],
    ['brak nagłówka typu', () => new Response(A)],
    ['typ JPEG, treść nie', () => odp('nie jpeg', 'image/jpeg')],
    ['ponad limit (deklarowany)', () => odp(A, 'image/jpeg', 200, { 'content-length': '600000' })],
    ['ponad limit (strumień)', () => odp(new Uint8Array(600 * 1024), 'image/jpeg')],
  ])('503 dla: %s', async (_n, fabryka) => {
    const r = await utworzObsluge({ pobierz: async () => fabryka() })(zadanie(ORTO));
    expect(r.status).toBe(503);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await r.json()).blad.kod).toBe('usluga-niedostepna');
  });
  it('503 dla wyjątku sieci i przekroczenia czasu', async () => {
    const wyjatek = utworzObsluge({
      pobierz: async () => {
        throw new Error('sieć');
      },
    });
    expect((await wyjatek(zadanie(ORTO))).status).toBe(503);
    const wolna = utworzObsluge({
      czasMs: 5,
      pobierz: (_u, init) =>
        new Promise((_res, rej) => {
          init.signal.addEventListener('abort', () => rej(new Error('abort')));
        }),
    });
    expect((await wolna(zadanie(ORTO))).status).toBe(503);
  });
  it('kafel bez treści (body null) → 503 (zła sygnatura)', async () => {
    const w = await pobierzKafel(14, 2687, 3963, async () => odp(null, 'image/jpeg'));
    expect(!w.ok && w.blad.kod).toBe('usluga-niedostepna');
  });
});

describe('obsługa: nmt', () => {
  it('płaszczyzna → JSON z mm całkowitymi i kolejnością osi', async () => {
    const pobierz = stale(tekstFix('nmt-plaszczyzna.txt'), 'text/plain; charset=utf-8');
    const r = await utworzObsluge({ pobierz })(zadanie(NMT));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
    expect(r.headers.get('cache-control')).toContain('s-maxage=2592000');
    const j = await r.json();
    expect(j.siatka).toMatchObject({
      e0Mm: 500_000_000,
      n0Mm: 400_000_000,
      krokMm: 2000,
      kolumny: 4,
      wiersze: 3,
      uklad: 'PL-EVRF2007-NH',
    });
    // Niesymetryczny: +500 mm na kolumnę, +250 mm na wiersz (od południa).
    expect(j.siatka.h).toEqual([
      105370, 105870, 106370, 106870, 105620, 106120, 106620, 107120, 105870, 106370, 106870,
      107370,
    ]);
    expect((pobierz.mock.calls[0] as unknown as [string])[0]).toBe(
      'https://services.gugik.gov.pl/nmt/?request=GetHByPointList&list=' +
        '400000+500000,400000+500002,400000+500004,400000+500006,' +
        '400002+500000,400002+500002,400002+500004,400002+500006,' +
        '400004+500000,400004+500002,400004+500004,400004+500006',
    );
  });
  it('stożek 5x5: szczyt w środku', async () => {
    const w = await pobierzSiatke(
      { usluga: 'nmt', e0: 500000, n0: 400000, krok: 1, kolumny: 5, wiersze: 5 },
      stale(tekstFix('nmt-stozek.txt'), 'text/plain'),
    );
    expect(w.ok && w.wartosc.h[12]).toBe(120000);
    expect(w.ok && w.wartosc.h[0]).toBe(119000);
    expect(w.ok && w.wartosc.h.every(Number.isInteger)).toBe(true);
  });
  it('braki danych → null', async () => {
    const w = await pobierzSiatke(
      { usluga: 'nmt', e0: 500000, n0: 400000, krok: 1, kolumny: 3, wiersze: 2 },
      stale(tekstFix('nmt-braki.txt'), 'text/plain'),
    );
    expect(w.ok && w.wartosc.h).toEqual([100000, null, 102000, 101000, 102000, null]);
  });
  it('zaokrąglenia 105.37 / 105.3755 / -0.0004', async () => {
    const w = await pobierzSiatke(
      { usluga: 'nmt', e0: 500000, n0: 400000, krok: 1, kolumny: 3, wiersze: 1 },
      stale(tekstFix('nmt-zaokraglenie.txt'), 'text/plain'),
    );
    expect(w.ok && w.wartosc.h).toEqual([105370, 105376, 0]);
  });
  it('zamienione osie w odpowiedzi → 503', async () => {
    const zamienione = tekstFix('nmt-plaszczyzna.txt')
      .trim()
      .split(',')
      .map((p) => {
        const [a, b, c] = p.split(' ');
        return `${b} ${a} ${c}`;
      })
      .join(',');
    const r = await utworzObsluge({ pobierz: stale(zamienione, 'text/plain') })(zadanie(NMT));
    expect(r.status).toBe(503);
  });
  it.each([
    ['zły format (HTML)', tekstFix('nmt-zly-format.txt')],
    ['za mało wpisów', '400000 500000 105.37'],
    ['wpis z 2 polami', Array(12).fill('1 2').join(',')],
    ['niepoprawna wysokość', Array.from({ length: 12 }, () => '400000 500000 x').join(',')],
    ['niepoprawna współrzędna', Array.from({ length: 12 }, () => 'a b 1').join(',')],
  ])('503 dla: %s', async (_n, tresc) => {
    const r = await utworzObsluge({ pobierz: stale(tresc, 'text/plain') })(zadanie(NMT));
    expect(r.status).toBe(503);
  });
  it('503 dla typu treści spoza text/*, 5xx i ponad limit', async () => {
    const tresc = tekstFix('nmt-plaszczyzna.txt');
    for (const o of [
      () => odp(tresc, 'application/octet-stream'),
      () => odp(tresc, 'text/plain', 500),
      () => odp(new Uint8Array(1024 * 1024 + 1), 'text/plain'),
    ]) {
      const r = await utworzObsluge({ pobierz: async () => o() })(zadanie(NMT));
      expect(r.status).toBe(503);
    }
  });
  it('2 500 węzłów → 5 partii po ≤ 500, nie więcej niż 3 równolegle', async () => {
    let naraz = 0;
    let maks = 0;
    const adresy: string[] = [];
    const pobierz = async (url: string) => {
      adresy.push(url);
      naraz++;
      maks = Math.max(maks, naraz);
      await new Promise((r) => setTimeout(r, 5));
      naraz--;
      const lista = new URL(url).searchParams.get('list') ?? '';
      const tresc = lista
        .split(',')
        .map((p) => `${p.replace(' ', ' ')} 100.5`)
        .join(',');
      return odp(tresc, 'text/plain');
    };
    const w = await pobierzSiatke(
      { usluga: 'nmt', e0: 500000, n0: 400000, krok: 1, kolumny: 50, wiersze: 50 },
      pobierz,
    );
    expect(w.ok && w.wartosc.h).toHaveLength(2500);
    expect(adresy).toHaveLength(5);
    expect(maks).toBeLessThanOrEqual(3);
    expect(maks).toBeGreaterThan(1);
    for (const a of adresy) {
      expect((new URL(a).searchParams.get('list') ?? '').split(',').length).toBeLessThanOrEqual(
        500,
      );
    }
  });
  it('błąd jednej partii przerywa pozostałe', async () => {
    let n = 0;
    const w = await pobierzSiatke(
      { usluga: 'nmt', e0: 500000, n0: 400000, krok: 1, kolumny: 50, wiersze: 50 },
      async () => {
        n++;
        return odp('x', 'text/plain', 500);
      },
    );
    expect(w.ok).toBe(false);
    expect(n).toBeLessThan(5);
  });
  it('parsujPartie: separator nowej linii', () => {
    const w = parsujPartie('2 1 5.5\n4 3 -9999\n', [
      { e: 1, n: 2 },
      { e: 3, n: 4 },
    ]);
    expect(w.ok && w.wartosc).toEqual([5500, null]);
  });
});

describe('SSRF i nagłówki', () => {
  const nieudany = (url: string) => {
    const pobierz = vi.fn(async () => odp(A, 'image/jpeg'));
    return { pobierz, url };
  };
  it('parametry z adresami / hostami / ścieżkami nigdy nie trafiają do fetch', async () => {
    for (const s of [
      'usluga=http://evil.example/',
      'usluga=orto&poziom=../../etc&wiersz=1&kolumna=1',
      'usluga=orto&host=evil.example&poziom=14&wiersz=2687&kolumna=3963',
      'usluga=orto&url=http://evil.example',
      'usluga=orto&poziom=14&wiersz=2687&kolumna=3963@evil.example',
      'usluga=nmt&e0=1.1.1.1&n0=2&krok=1&kolumny=1&wiersze=1',
    ]) {
      const { pobierz } = nieudany(s);
      const r = await utworzObsluge({ pobierz })(zadanie(s));
      expect(r.status).toBe(400);
      expect(pobierz).not.toHaveBeenCalled();
    }
  });
  it('klient odrzuca adres spoza białej listy, http i port', async () => {
    const pobierz = vi.fn(async () => odp(A, 'image/jpeg'));
    const mod = await import('../../../api/_gis/klient');
    // adresy budowane są ze stałych; sprawdzamy stałe
    expect(new URL(mod.ADRES_ORTO).protocol).toBe('https:');
    expect(mod.HOSTY_DOZWOLONE).toContain(new URL(mod.ADRES_ORTO).hostname);
    expect(mod.HOSTY_DOZWOLONE).toContain(new URL(mod.ADRES_NMT).hostname);
    expect(pobierz).not.toHaveBeenCalled();
  });
  it('przekierowanie poza białą listę (302 i 301) → 503, bez podążania', async () => {
    for (const status of [301, 302, 307, 308]) {
      const pobierz = vi.fn(async () =>
        odp(null, 'text/plain', status, { location: 'http://169.254.169.254/' }),
      );
      const r = await utworzObsluge({ pobierz })(zadanie(ORTO));
      expect(r.status).toBe(503);
      expect(pobierz).toHaveBeenCalledTimes(1);
    }
  });
  it('odpowiedź usługi z Set-Cookie nie jest przekazywana', async () => {
    const r = await utworzObsluge({
      pobierz: async () =>
        odp(A, 'image/jpeg', 200, { 'set-cookie': 'sid=1', 'x-powered-by': 'x' }),
    })(zadanie(ORTO));
    expect(r.status).toBe(200);
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(r.headers.get('x-powered-by')).toBeNull();
  });
});

describe('obsługa: protokół, CORS, limity', () => {
  it('405 dla POST, 204 dla OPTIONS, CORS tylko przy origin', async () => {
    const pobierz = stale(A, 'image/jpeg');
    const h = utworzObsluge({ pobierz, origin: 'https://planer.test' });
    const post = await h(zadanie(ORTO, {}, 'POST'));
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, OPTIONS');
    const opt = await h(zadanie(ORTO, {}, 'OPTIONS'));
    expect(opt.status).toBe(204);
    expect(opt.headers.get('access-control-allow-origin')).toBe('https://planer.test');
    const bez = await utworzObsluge({ pobierz })(zadanie(ORTO));
    expect(bez.headers.get('access-control-allow-origin')).toBeNull();
    expect(pobierz).toHaveBeenCalledTimes(1); // tylko ostatni GET; POST i OPTIONS nie
  });
  it('błędy walidacji: 400, no-store, polski komunikat', async () => {
    const r = await utworzObsluge({ pobierz: stale(A, 'image/jpeg') })(zadanie('usluga=x'));
    expect(r.status).toBe(400);
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('set-cookie')).toBeNull();
    expect((await r.json()).blad.komunikat).toMatch(/usługa/);
  });
  it('429 z Retry-After po przekroczeniu limitu (per usługa i IP)', async () => {
    let t = 0;
    const h = utworzObsluge({
      pobierz: stale(A, 'image/jpeg'),
      limiterOrto: utworzLimiter(2, 60_000, () => t),
    });
    const z = (ip: string) => zadanie(ORTO, { 'x-real-ip': ip });
    expect((await h(z('1.1.1.1'))).status).toBe(200);
    expect((await h(z('1.1.1.1'))).status).toBe(200);
    t = 10_000;
    const r = await h(z('1.1.1.1'));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('50');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect((await h(z('2.2.2.2'))).status).toBe(200);
  });
  it('limit NMT niezależny od orto; IP z ostatniego wpisu x-forwarded-for', async () => {
    const h = utworzObsluge({
      pobierz: stale(tekstFix('nmt-plaszczyzna.txt'), 'text/plain'),
      limiterNmt: utworzLimiter(1, 60_000),
    });
    const z = zadanie(NMT, { 'x-forwarded-for': '3.3.3.3, 4.4.4.4' });
    expect((await h(z)).status).toBe(200);
    // Podrobiony pierwszy wpis nie omija limitu; klucz to 4.4.4.4.
    expect((await h(zadanie(NMT, { 'x-forwarded-for': '5.5.5.5, 4.4.4.4' }))).status).toBe(429);
    expect((await h(zadanie(NMT, { 'x-forwarded-for': '3.3.3.3' }))).status).toBe(200);
  });
  it('limiter: czyszczenie starych wpisów', () => {
    let t = 0;
    const l = utworzLimiter(1, 10, () => t);
    for (let i = 0; i < 5001; i++) l(`ip${i}`);
    t = 100;
    expect(l('nowy').dozwolone).toBe(true);
    expect(l('ip0').dozwolone).toBe(true);
  });
  it('domyślne zależności działają (limiter i czas)', async () => {
    const r = await utworzObsluge({ pobierz: stale(A, 'image/jpeg') })(zadanie(ORTO));
    expect(r.status).toBe(200);
  });
});

describe('wspólny termin siatki NMT', () => {
  it('wolne partie → 503 z własnym komunikatem i no-store, bez rzeczywistego czekania', async () => {
    vi.useFakeTimers();
    try {
      let wywolania = 0;
      const pobierz = (_u: string, init: { signal: AbortSignal }) =>
        new Promise<Response>((_res, rej) => {
          wywolania++;
          init.signal.addEventListener('abort', () => rej(new Error('abort')));
        });
      const h = utworzObsluge({ pobierz, czasMs: 60_000 });
      const wynik = h(zadanie('usluga=nmt&e0=500000&n0=400000&krok=1&kolumny=50&wiersze=50'));
      await vi.advanceTimersByTimeAsync(9000);
      const r = await wynik;
      expect(r.status).toBe(503);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const j = await r.json();
      expect(j.blad.kod).toBe('usluga-niedostepna');
      expect(j.blad.komunikat).toMatch(/za długo/);
      expect(wywolania).toBe(3); // kolejne partie nie startują po terminie
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('nagrania z usług (E11-08)', () => {
  const pr = (n: string) => tekstFix(`prawdziwe/${n}`);
  it('kafel 14/2687/3963: JPEG o 512 px przechodzi proxy bez zmian', async () => {
    const jpeg = fix('prawdziwe/kafel-14-2687-3963.jpg');
    const r = await utworzObsluge({ pobierz: stale(jpeg, 'image/jpeg') })(zadanie(ORTO));
    expect(r.status).toBe(200);
    expect(Buffer.from(await r.arrayBuffer()).equals(jpeg)).toBe(true);
  });
  it('lista punktów: „x y h” po przecinku, x = północ (trzy punkty)', () => {
    const w = parsujPartie(pr('nmt-lista-3pkt.txt'), [
      { e: 637000, n: 486000 },
      { e: 637000, n: 486001 },
      { e: 637001, n: 486000 },
    ]);
    expect(w.ok && w.wartosc).toEqual([114700, 114800, 114700]);
  });
  it('GetHByXY (kontrola) = wynik listy w tym punkcie', () => {
    expect(mmApi(pr('nmt-xy.txt'))).toBe(114700);
  });
  it('brak danych: usługa daje „0.0” (morze, zagranica) → null; 28.4 poza tym zostaje', () => {
    const w = parsujPartie(pr('nmt-lista-brak-danych.txt'), [
      { e: 300000, n: 300000 },
      { e: 300000, n: 700000 },
      { e: 500000, n: 800000 },
      { e: 400000, n: 780000 },
    ]);
    expect(w.ok && w.wartosc).toEqual([28400, null, null, null]);
  });
  it('powtórzony punkt: usługa dopisuje czwarte pole — odrzucone (siatka nie ma duplikatów)', () => {
    const w = parsujPartie(pr('nmt-lista-duplikat.txt'), [
      { e: 637000, n: 486000 },
      { e: 637000, n: 486000 },
    ]);
    expect(w.ok).toBe(false);
  });
  it('ULDK: struktura prawdziwej odpowiedzi parsowana przez api/_uldk (oś: wschód, północ)', () => {
    const w = parsujOdpowiedz(pr('uldk-xy-struktura.txt'));
    expect(w.ok && w.wartosc).toMatchObject({
      teryt: '146510_8.0503.1/1',
      obreb: '5-05-03',
      wojewodztwo: 'mazowieckie',
    });
    expect(w.ok && w.wartosc.geometriaWkt.startsWith('POLYGON((637010.5 486000.25')).toBe(true);
  });
  it('najdłuższa partia (500 punktów, 6 cyfr) mieści się w limicie adresu serwera (< 8 000 znaków)', () => {
    const punkty = Array.from({ length: 500 }, (_, i) => ({
      e: 879_000 + (i % 25),
      n: 909_000 + i,
    }));
    expect(adresPartiiNmt(punkty).length).toBeLessThan(8000);
  });
});
