// UWAGA: fikstury w tests/fikstury/gis są PRZYKŁADOWE (wg dokumentacji GUGiK), nie pobrane z usług.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  adresInfoMpzp,
  adresMapyMpzp,
  mmNaM,
  pobierzInfoMpzp,
  BLAD_GMINA_WLASNY_SERWER,
  WARSTWA_MPZP,
  WARSTWA_MPZP_INFO,
  wymiaryMapy,
} from '../../../api/_gis/klient';
import { czystaData, czystyUrl, czysty, parsujInfo } from '../../../api/_gis/mpzp';
import { utworzObsluge } from '../../../api/_gis/obsluga';
import { utworzLimiter } from '../../../api/_gis/pamiec';
import { waliduj } from '../../../api/_gis/walidacja';

const fix = (n: string) => readFileSync(new URL(`../../fikstury/gis/${n}`, import.meta.url));
const txt = (n: string) => fix(n).toString('utf-8');
const oczekiwane = JSON.parse(txt('mpzp-oczekiwane.json')) as Record<
  string,
  { typ: string; plany: unknown[] }
>;
const odp = (c: BodyInit | null, typ: string, status = 200, h: Record<string, string> = {}) =>
  new Response(c, { status, headers: { 'content-type': typ, ...h } });
const zad = (s: string, h: Record<string, string> = {}) =>
  new Request(`https://planer.test/api/gis?${s}`, { headers: h });
const MAPA = 'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500200&n1=400100&px=512';
const INFO = 'usluga=mpzp-info&e=500000.5&n=400000.25';
const q = (s: string) => new URLSearchParams(s);

describe('fikstury → oczekiwany JSON', () => {
  const pliki = Object.keys(oczekiwane).filter((k) => k !== 'opis');
  it.each(pliki)('%s', (plik) => {
    const o = oczekiwane[plik];
    expect(parsujInfo(txt(plik), o?.typ ?? '')).toEqual(o?.plany);
  });
  it('capabilities zawiera warstwę z kodu', () => {
    expect(txt('mpzp-capabilities.xml')).toContain(`<Name>${WARSTWA_MPZP}</Name>`);
  });
  it('złośliwe: nic niebezpiecznego w wyniku', () => {
    const j = JSON.stringify(parsujInfo(txt('mpzp-info-zlosliwe.html'), 'text/html'));
    expect(j).not.toMatch(/<|>|script|javascript|onclick|onerror|zly/i);
  });
  it('constructor / __proto__ w XML i tekście nie wywracają parsera', () => {
    const xml = '<a><constructor>x</constructor><__proto__>y</__proto__><symbol>1MN</symbol></a>';
    expect(parsujInfo(xml, 'text/xml')).toEqual([{ symbol: '1MN' }]);
    const t = 'constructor: x\n__proto__: y\nSymbol: 2U';
    expect(parsujInfo(t, 'text/plain')).toEqual([{ symbol: '2U' }]);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });
  it('HTML bez tabel (tekst), niedomknięty <script>, pusty, XML bez elementów', () => {
    expect(parsujInfo('<p>Symbol: 7MN<br>Przeznaczenie: Dom</p><script>x', 'text/html')).toEqual([
      { symbol: '7MN', przeznaczenie: 'Dom' },
    ]);
    expect(parsujInfo('', 'text/html')).toEqual([]);
    expect(parsujInfo('<a/>', 'text/xml')).toEqual([]);
  });
  it('przycina długość pól', () => {
    const [p] = parsujInfo(
      `Symbol: ${'a'.repeat(50)}\nPrzeznaczenie: ${'b'.repeat(300)}`,
      'text/plain',
    );
    expect(p?.symbol).toHaveLength(20);
    expect(p?.przeznaczenie).toHaveLength(200);
  });
  it('plain: puste linie rozdzielają plany; powtórzone pole też', () => {
    expect(parsujInfo('Symbol: 1A\n\nSymbol: 2B', 'text/plain')).toHaveLength(2);
    expect(parsujInfo('Symbol: 1A\nSymbol: 2B', 'text/plain')).toHaveLength(2);
  });
});

describe('nagrania z usług (E11-08) — struktura, wartości zastąpione przykładowymi', () => {
  const pr = (n: string) => txt(`prawdziwe/${n}`);
  it('capabilities KIMPZP: warstwa mapy i warstwa zapytań z flagą queryable', () => {
    const cap = pr('kimpzp-capabilities.xml');
    const warstwa = (n: string) =>
      new RegExp(`<Layer queryable="(\\d)"[^>]*>\\s*<Name>${n}</Name>`).exec(cap)?.[1];
    expect(warstwa(WARSTWA_MPZP)).toBe('0');
    expect(warstwa(WARSTWA_MPZP_INFO)).toBe('1');
    expect(cap).toContain('<Format>text/html</Format>');
    expect(cap).toContain('<Format>image/png</Format>');
  });
  it('XML gminy (ROWSET/ROW) z duplikatem: jeden plan, względny odnośnik odrzucony', () => {
    expect(parsujInfo(pr('kimpzp-info-xml-gmina.xml'), 'text/xml')).toEqual([
      { symbol: '4XX-Z', przeznaczenie: 'teren przykładowy' },
    ]);
  });
  it('tabela kolumnowa ArcGIS w trzech skalach: jeden plan z odnośnikiem i datą', () => {
    expect(parsujInfo(pr('kimpzp-info-arcgis.odp'), 'text/html')).toEqual([
      {
        symbol: 'MW/U.1',
        przeznaczenie: 'Tereny przykładowe (MW/U.1)',
        uchwala: {
          numer: 'XX/000/20',
          data: '2020-02-01',
          url: 'https://bip.gmina-przyklad.example/?dok_id=1',
        },
      },
    ]);
  });
  it('MapServer (zagnieżdżone tabele, warstwy): tylko mpzp i mpzp_meta, NULL pomijany', () => {
    expect(parsujInfo(pr('kimpzp-info-mapserver.odp'), 'text/html')).toEqual([
      {
        symbol: '3RN',
        przeznaczenie: 'Teren przykładowy',
        uchwala: { numer: '1/I/25', data: '2025-01-02' },
      },
    ]);
  });
  it.each([
    ['kimpzp-info-arcgis-pusty.odp', 'text/html'],
    ['kimpzp-info-brak-serwisu.txt', 'text/html'],
    ['kimpzp-info-brak-wyniku.txt', 'text/html'],
  ])('brak planu: %s → []', (n, typ) => {
    expect(parsujInfo(pr(n), typ)).toEqual([]);
  });
  it('XML z Content-Type text/html (jak w usłudze) rozpoznany po treści', async () => {
    for (const plik of ['kimpzp-info-xml-gmina.xml']) {
      const w = await pobierzInfoMpzp(
        { usluga: 'mpzp-info', eMm: 500_000_000, nMm: 400_000_000 },
        async () => odp(pr(plik), 'text/html; charset=UTF-8'),
      );
      expect(w.ok && w.wartosc[0]?.symbol).toBe('4XX-Z');
    }
  });
  it('302 na serwer gminy → 503 z komunikatem o serwerze gminy (mapa i odczyt)', async () => {
    const przekierowanie = async () =>
      odp(null, 'text/html', 302, { location: 'https://wms.gmina.example/serwis' });
    for (const q of [MAPA, INFO]) {
      const r = await utworzObsluge({ pobierz: przekierowanie })(zad(q));
      expect(r.status).toBe(503);
      expect((await r.json()).blad).toEqual(BLAD_GMINA_WLASNY_SERWER);
    }
  });
});

describe('czyszczenie tekstu, URL, daty', () => {
  it('czysty', () => {
    expect(czysty('  a &amp;&lt;b&gt; <i>c</i>\u0000d  ', 50)).toBe('a & c d');
    expect(czysty('&#65;&#x42;&#0;&bogus;', 10)).toBe('AB');
    expect(czysty('klik onclick = x', 50)).toBeUndefined();
    expect(czysty('javascript:alert(1)', 50)).toBeUndefined();
    expect(czysty('   ', 5)).toBeUndefined();
  });
  it.each([
    'http://bip.example.pl/a',
    'javascript:alert(1)',
    'data:text/html,x',
    'https://user:pw@bip.example.pl/',
    'https://127.0.0.1/a',
    'https://10.0.0.1/a',
    'https://[::1]/a',
    'https://localhost/a',
    'https://0x7f.1/a',
    'https://bip.example.pl/a b',
    'nie url',
    '',
    `https://bip.example.pl/${'a'.repeat(500)}`,
  ])('odrzuca URL %s', (u) => {
    expect(czystyUrl(u)).toBeUndefined();
  });
  it('przyjmuje https z nazwą hosta', () => {
    expect(czystyUrl('https://bip.example.pl/a?x=1&amp;y=2')).toBe(
      'https://bip.example.pl/a?x=1&y=2',
    );
  });
  it('daty', () => {
    expect(czystaData('2020-02-29')).toBe('2020-02-29');
    expect(czystaData('05.06.2020')).toBe('2020-06-05');
    expect(czystaData('2021-02-29')).toBeUndefined();
    expect(czystaData('wczoraj')).toBeUndefined();
  });
});

describe('walidacja mpzp', () => {
  it('poprawne', () => {
    expect(waliduj(q(MAPA))).toEqual({
      ok: true,
      wartosc: {
        usluga: 'mpzp-mapa',
        e0Mm: 500_000_000,
        n0Mm: 400_000_000,
        e1Mm: 500_200_000,
        n1Mm: 400_100_000,
        px: 512,
      },
    });
    expect(waliduj(q(INFO))).toEqual({
      ok: true,
      wartosc: { usluga: 'mpzp-info', eMm: 500_000_500, nMm: 400_000_250 },
    });
    expect(waliduj(q('usluga=mpzp-info&e=500000.5&n=400000.1')).ok).toBe(true);
  });
  it.each([
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500501&n1=400100&px=512',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500100&n1=400501&px=512',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500100&n1=400100&px=1025',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500100&n1=400100&px=0',
    'usluga=mpzp-mapa&e0=500100&n0=400000&e1=500000&n1=400100&px=10',
    'usluga=mpzp-mapa&e0=500000&n0=400100&e1=500100&n1=400000&px=10',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500000&n1=400100&px=10',
    'usluga=mpzp-mapa&e0=10&n0=10&e1=20&n1=20&px=10',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500100&n1=400100',
    'usluga=mpzp-mapa&e0=1e5&n0=400000&e1=500100&n1=400100&px=10',
    'usluga=mpzp-mapa&e0=500000&n0=400000&e1=500100.1234&n1=400100&px=10',
    'usluga=mpzp-mapa&e0=-5&n0=400000&e1=500100&n1=400100&px=10',
    'usluga=mpzp-info&e=500000',
    'usluga=mpzp-info&e=1e3&n=400000',
    'usluga=mpzp-info&e=500000.1234&n=400000',
    'usluga=mpzp-info&e=500000,5&n=400000',
    'usluga=mpzp-info&e=500000&n=400000%0d%0a',
    'usluga=mpzp-info&e=500000&n=400000&warstwa=x',
    'usluga=mpzp-info&e=0&n=0',
    'usluga=mpzp-info&e=500000&n=999999',
  ])('odrzuca %s', (s) => {
    const w = waliduj(q(s));
    expect(!w.ok && w.blad.kod).toBe('niepoprawne-dane');
  });
});

describe('adresy WMS (znak w znak)', () => {
  it('GetMap: BBOX północ, wschód (niesymetryczny prostokąt), wymiary proporcjonalne', () => {
    const w = waliduj(q('usluga=mpzp-mapa&e0=500000&n0=400000&e1=500200.5&n1=400100&px=512'));
    if (!w.ok || w.wartosc.usluga !== 'mpzp-mapa') throw new Error('walidacja');
    expect(adresMapyMpzp(w.wartosc)).toBe(
      'https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego' +
        '?SERVICE=WMS&VERSION=1.3.0&LAYERS=wektor-pow&CRS=EPSG:2180&REQUEST=GetMap&STYLES=&FORMAT=image/png' +
        '&TRANSPARENT=TRUE&BBOX=400000,500000,400100,500200.5&WIDTH=512&HEIGHT=255',
    );
    expect(wymiaryMapy({ ...w.wartosc, e1Mm: 500_100_000, n1Mm: 400_200_000 })).toEqual({
      szer: 256,
      wys: 512,
    });
    expect(wymiaryMapy({ ...w.wartosc, e1Mm: 500_000_001, px: 10 })).toEqual({ szer: 1, wys: 10 });
  });
  it('GetFeatureInfo: okno ±5 m, BBOX północ, wschód', () => {
    const w = waliduj(q(INFO));
    if (!w.ok || w.wartosc.usluga !== 'mpzp-info') throw new Error('walidacja');
    expect(adresInfoMpzp(w.wartosc)).toBe(
      'https://mapy.geoportal.gov.pl/wss/ext/KrajowaIntegracjaMiejscowychPlanowZagospodarowaniaPrzestrzennego' +
        '?SERVICE=WMS&VERSION=1.3.0&LAYERS=wektor-str&CRS=EPSG:2180&REQUEST=GetFeatureInfo' +
        '&QUERY_LAYERS=wektor-str&STYLES=&INFO_FORMAT=text/html&FEATURE_COUNT=10' +
        '&BBOX=399995.25,499995.5,400005.25,500005.5&WIDTH=101&HEIGHT=101&I=50&J=50',
    );
  });
  it('mmNaM', () => {
    expect(mmNaM(500_000_000)).toBe('500000');
    expect(mmNaM(500_000_500)).toBe('500000.5');
    expect(mmNaM(1)).toBe('0.001');
    expect(mmNaM(10)).toBe('0.01');
  });
});

describe('obsługa mpzp', () => {
  const PNG = fix('mpzp-mapa.png');
  it('mapa: PNG bez zmian, cache 1 dzień, nosniff, bez nagłówków klienta', async () => {
    const pobierz = vi.fn(async () => odp(PNG, 'image/png'));
    const r = await utworzObsluge({ pobierz })(zad(MAPA, { cookie: 'a=b', authorization: 'x' }));
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toBe('image/png');
    expect(r.headers.get('cache-control')).toBe(
      'public, s-maxage=86400, stale-while-revalidate=604800',
    );
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('set-cookie')).toBeNull();
    expect(Buffer.from(await r.arrayBuffer()).equals(PNG)).toBe(true);
    const [url, init] = pobierz.mock.calls[0] as unknown as [string, RequestInit];
    expect(new URL(url).hostname).toBe('mapy.geoportal.gov.pl');
    expect(init.redirect).toBe('manual');
    expect(JSON.stringify(init.headers)).not.toMatch(/cookie|authorization/i);
  });
  it.each([
    ['5xx', () => odp('x', 'image/png', 500)],
    ['przekierowanie', () => odp(null, 'image/png', 302, { location: 'http://127.0.0.1/' })],
    ['JPEG zamiast PNG', () => odp(fix('kafel-a.jpg'), 'image/jpeg')],
    ['typ PNG, treść nie', () => odp('nie png', 'image/png')],
    ['ponad 2 MB', () => odp(new Uint8Array(2 * 1024 * 1024 + 1), 'image/png')],
  ])('mapa 503: %s', async (_n, f) => {
    const r = await utworzObsluge({ pobierz: async () => f() })(zad(MAPA));
    expect(r.status).toBe(503);
    expect(r.headers.get('cache-control')).toBe('no-store');
  });
  it('info: JSON z planami, cache 1 dzień', async () => {
    const pobierz = vi.fn(async () =>
      odp(txt('mpzp-info-tabela.html'), 'text/html; charset=utf-8'),
    );
    const r = await utworzObsluge({ pobierz })(zad(INFO));
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toContain('s-maxage=86400');
    const j = await r.json();
    expect(j).toEqual({ ok: true, plany: oczekiwane['mpzp-info-tabela.html']?.plany });
  });
  it('info: application/xml traktowany jak XML; brak planu → []', async () => {
    const x = await pobierzInfoMpzp(
      { usluga: 'mpzp-info', eMm: 500_000_000, nMm: 400_000_000 },
      async () => odp(txt('mpzp-info.xml'), 'application/xml'),
    );
    expect(x.ok && x.wartosc[0]?.symbol).toBe('3MW');
    const r = await utworzObsluge({
      pobierz: async () => odp(txt('mpzp-info-brak-planu.html'), 'text/html'),
    })(zad(INFO));
    expect(await r.json()).toEqual({ ok: true, plany: [] });
  });
  it.each([
    ['ponad 64 kB', () => odp('a'.repeat(64 * 1024 + 1), 'text/html')],
    ['zły typ', () => odp('{}', 'application/json')],
    ['5xx', () => odp('x', 'text/html', 503)],
    ['przekierowanie', () => odp(null, 'text/html', 301, { location: 'https://zly.example' })],
  ])('info 503: %s', async (_n, f) => {
    const r = await utworzObsluge({ pobierz: async () => f() })(zad(INFO));
    expect(r.status).toBe(503);
    expect((await r.json()).blad.kod).toBe('usluga-niedostepna');
  });
  it('400 nie woła fetch; 429 z Retry-After (osobne limity)', async () => {
    const pobierz = vi.fn(async () => odp(PNG, 'image/png'));
    const h = utworzObsluge({ pobierz, limiterMpzpMapa: utworzLimiter(1, 60_000) });
    expect((await h(zad('usluga=mpzp-info&e=1&n=1'))).status).toBe(400);
    expect(pobierz).not.toHaveBeenCalled();
    expect((await h(zad(MAPA))).status).toBe(200);
    const r = await h(zad(MAPA));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
    expect(r.headers.get('cache-control')).toBe('no-store');
    const hi = utworzObsluge({
      pobierz: async () => odp('Symbol: 1A', 'text/plain'),
      limiterMpzpInfo: utworzLimiter(1, 60_000),
    });
    expect((await hi(zad(INFO))).status).toBe(200);
    expect((await hi(zad(INFO))).status).toBe(429);
  });
});
