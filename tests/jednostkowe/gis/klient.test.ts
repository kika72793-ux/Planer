import { describe, expect, it } from 'vitest';
import {
  KOMUNIKAT_NIEDOSTEPNA,
  KOMUNIKAT_OFFLINE,
  utworzKlienta,
  type PobierzGis,
  type ParametrySiatki,
} from '@/gis/klient';
import { utworzMagazynWPamieci, utworzPamiec } from '@/gis/pamiec';

const DZIEN = 24 * 3600 * 1000;
const T0 = Date.UTC(2026, 10, 12);

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const jpeg = (): Response => new Response(JPEG, { headers: { 'Content-Type': 'image/jpeg' } });
const json = (x: unknown, status = 200): Response =>
  new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });

const SIATKA: ParametrySiatki = {
  e0Mm: 637_000_000,
  n0Mm: 487_000_000,
  krokMm: 1000,
  kolumny: 3,
  wiersze: 2,
};
const siatkaOdp = (zmiana: Record<string, unknown> = {}) => ({
  ok: true,
  siatka: {
    e0Mm: 637_000_000,
    n0Mm: 487_000_000,
    krokMm: 1000,
    kolumny: 3,
    wiersze: 2,
    h: [100_000, 100_500, null, 101_000, 101_250, 101_500],
    uklad: 'PL-EVRF2007-NH',
    ...zmiana,
  },
});

/** Pobieranie podmienione: lista zapytań + kolejka odpowiedzi (funkcja). */
function srodowisko(
  odpowiedz: (url: string, nr: number) => Response | Promise<Response>,
  opcje: { online?: () => boolean; limitCzasuMs?: number; rownolegleKafle?: number } = {},
) {
  const zapytania: string[] = [];
  let czas = T0;
  const magazyn = utworzMagazynWPamieci();
  const pamiec = utworzPamiec(magazyn, { teraz: () => czas });
  const pobierz: PobierzGis = (url, init) => {
    zapytania.push(url);
    const nr = zapytania.length;
    return new Promise((res, rej) => {
      init.signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')));
      Promise.resolve(odpowiedz(url, nr)).then(res, rej);
    });
  };
  const { online, ...reszta } = opcje;
  const klient = utworzKlienta({
    pobierz,
    pamiec,
    teraz: () => czas,
    ...(online ? { czyOnline: online } : {}),
    ...reszta,
  });
  return { klient, zapytania, magazyn, pamiec, czas: (x: number) => (czas = x) };
}

function ok<T>(w: { ok: true; wartosc: T } | { ok: false; blad: unknown }): T {
  if (!w.ok) throw new Error(JSON.stringify(w.blad));
  return w.wartosc;
}
function blad<T>(
  w:
    | { ok: true; wartosc: T }
    | { ok: false; blad: { kod: string; komunikat: string; ponowZa?: number } },
) {
  if (w.ok) throw new Error('oczekiwano błędu');
  return w.blad;
}

describe('klient: kafel', () => {
  it('pobiera z /api/gis, zapisuje; drugie wywołanie z pamięci bez zapytania', async () => {
    const s = srodowisko(() => jpeg());
    const a = ok(await s.klient.pobierzKafel(13, 5000, 8000));
    expect(s.zapytania).toEqual(['/api/gis?usluga=orto&poziom=13&wiersz=5000&kolumna=8000']);
    expect(a.zrodlo).toBe('siec');
    expect(a.pobrano).toBe(T0);
    expect(a.nieaktualne).toBe(false);
    expect(new Uint8Array(a.dane)).toEqual(JPEG);
    const b = ok(await s.klient.pobierzKafel(13, 5000, 8000));
    expect(s.zapytania).toHaveLength(1);
    expect(b.zrodlo).toBe('pamiec');
    expect(b.pobrano).toBe(T0);
  });

  it('offline z wpisem (świeżym): dane z pamięci z datą pobrania, bez zapytania', async () => {
    let online = true;
    const s = srodowisko(() => jpeg(), { online: () => online });
    ok(await s.klient.pobierzKafel(1, 2, 3));
    online = false;
    s.czas(T0 + 10 * DZIEN);
    const w = ok(await s.klient.pobierzKafel(1, 2, 3));
    expect(w.zrodlo).toBe('pamiec');
    expect(w.pobrano).toBe(T0);
    expect(s.zapytania).toHaveLength(1);
  });

  it('po TTL i offline: dane z oznaczeniem „nieaktualne” i datą', async () => {
    let online = true;
    const s = srodowisko(() => jpeg(), { online: () => online });
    ok(await s.klient.pobierzKafel(1, 2, 3));
    online = false;
    s.czas(T0 + 181 * DZIEN);
    const w = ok(await s.klient.pobierzKafel(1, 2, 3));
    expect(w.nieaktualne).toBe(true);
    expect(w.pobrano).toBe(T0);
    expect(w.komunikat).toContain('2026-11-12');
    expect(w.komunikat).toContain('nieaktualne');
    expect(s.zapytania).toHaveLength(1);
  });

  it('po TTL i online: pobranie i nadpisanie', async () => {
    const s = srodowisko(() => jpeg());
    ok(await s.klient.pobierzKafel(1, 2, 3));
    s.czas(T0 + 181 * DZIEN);
    const w = ok(await s.klient.pobierzKafel(1, 2, 3));
    expect(w.zrodlo).toBe('siec');
    expect(s.zapytania).toHaveLength(2);
    expect(s.magazyn.wpisy.get('orto:1:2:3')?.pobrano).toBe(T0 + 181 * DZIEN);
    expect(ok(await s.klient.pobierzKafel(1, 2, 3)).zrodlo).toBe('pamiec');
  });

  it('po TTL i awaria 503: nieaktualne dane z pamięci', async () => {
    let psuj = false;
    const s = srodowisko(() => (psuj ? json({ ok: false }, 503) : jpeg()));
    ok(await s.klient.pobierzKafel(1, 2, 3));
    psuj = true;
    s.czas(T0 + 200 * DZIEN);
    const w = ok(await s.klient.pobierzKafel(1, 2, 3));
    expect(w.nieaktualne).toBe(true);
    expect(w.komunikat).toContain('niedostępna');
  });

  it('offline bez wpisu: błąd `offline` z komunikatem z ADR-045, bez zapytania', async () => {
    const s = srodowisko(() => jpeg(), { online: () => false });
    const b = blad(await s.klient.pobierzKafel(1, 2, 3));
    expect(b.kod).toBe('offline');
    expect(b.komunikat).toBe(KOMUNIKAT_OFFLINE);
    expect(s.zapytania).toHaveLength(0);
  });

  it('błąd sieci (fetch odrzucony) bez wpisu → offline', async () => {
    const s = srodowisko(() => Promise.reject(new TypeError('Failed to fetch')));
    expect(blad(await s.klient.pobierzKafel(1, 2, 3)).kod).toBe('offline');
  });

  it.each([500, 502, 503, 504, 403])(
    'HTTP %d bez wpisu → usluga-niedostepna z komunikatem ADR-045',
    async (status) => {
      const s = srodowisko(() =>
        json({ ok: false, blad: { kod: 'usluga-niedostepna', komunikat: 'x' } }, status),
      );
      const b = blad(await s.klient.pobierzKafel(1, 2, 3));
      expect(b.kod).toBe('usluga-niedostepna');
      expect(b.komunikat).toBe(KOMUNIKAT_NIEDOSTEPNA);
    },
  );

  it('429: kod limit z Retry-After; bez nagłówka 60 s', async () => {
    const s = srodowisko((_u, nr) =>
      nr === 1
        ? new Response('{}', { status: 429, headers: { 'Retry-After': '12' } })
        : new Response('{}', { status: 429 }),
    );
    const a = blad(await s.klient.pobierzKafel(1, 2, 3));
    expect(a).toMatchObject({
      kod: 'limit',
      ponowZa: 12,
      komunikat: 'Zbyt wiele zapytań — spróbuj za 12 s',
    });
    expect(blad(await s.klient.pobierzKafel(1, 2, 4)).ponowZa).toBe(60);
  });

  it('400 i 404: kody i komunikat z odpowiedzi (lub domyślny)', async () => {
    const s = srodowisko((_u, nr) =>
      nr === 1
        ? json(
            { ok: false, blad: { kod: 'niepoprawne-dane', komunikat: 'Kafel poza Polską.' } },
            400,
          )
        : new Response('<html>', { status: 404 }),
    );
    expect(blad(await s.klient.pobierzKafel(1, 2, 3))).toEqual({
      kod: 'niepoprawne-dane',
      komunikat: 'Kafel poza Polską.',
    });
    expect(blad(await s.klient.pobierzKafel(1, 2, 4)).kod).toBe('nie-znaleziono');
  });

  it('odpowiedź niezgodna z kontraktem → usluga-niedostepna (nie trafia do pamięci)', async () => {
    const zle: Response[] = [
      new Response('<html>spa</html>', { headers: { 'Content-Type': 'text/html' } }),
      new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'Content-Type': 'image/jpeg' } }),
      new Response(new Uint8Array(512 * 1024 + 1).fill(0xff), {
        headers: { 'Content-Type': 'image/jpeg' },
      }),
    ];
    for (const r of zle) {
      const s = srodowisko(() => r);
      expect(blad(await s.klient.pobierzKafel(1, 2, 3)).kod).toBe('usluga-niedostepna');
      expect(s.magazyn.wpisy.size).toBe(0);
    }
  });

  it('niepoprawne parametry → niepoprawne-dane bez zapytania', async () => {
    const s = srodowisko(() => jpeg());
    for (const [p, w, k] of [
      [-1, 0, 0],
      [0, 1.5, 0],
      [0, 0, Number.NaN],
    ] as [number, number, number][]) {
      expect(blad(await s.klient.pobierzKafel(p, w, k)).kod).toBe('niepoprawne-dane');
    }
    expect(s.zapytania).toHaveLength(0);
  });

  it('limit czasu: zapytanie przerwane → usluga-niedostepna', async () => {
    const s = srodowisko(() => new Promise<Response>(() => undefined), { limitCzasuMs: 20 });
    expect(blad(await s.klient.pobierzKafel(1, 2, 3)).kod).toBe('usluga-niedostepna');
  });

  it('przerwanie z zewnątrz: `przerwano` (przed i w trakcie)', async () => {
    const s = srodowisko(() => new Promise<Response>(() => undefined));
    const k = new AbortController();
    const w = s.klient.pobierzKafel(1, 2, 3, { sygnal: k.signal });
    setTimeout(() => k.abort(), 5);
    expect(blad(await w).kod).toBe('przerwano');
    expect(blad(await s.klient.pobierzKafel(1, 2, 3, { sygnal: k.signal })).kod).toBe('przerwano');
    expect(s.zapytania).toHaveLength(1);
  });

  it('zapis ponad kwotę: dane pokazane, `bezZapisu`', async () => {
    const magazyn = utworzMagazynWPamieci(1);
    const klient = utworzKlienta({
      pobierz: () => Promise.resolve(jpeg()),
      pamiec: utworzPamiec(magazyn),
    });
    const w = ok(await klient.pobierzKafel(1, 2, 3));
    expect(w.zrodlo).toBe('siec');
    expect(w.bezZapisu).toBe(true);
    expect(magazyn.wpisy.size).toBe(0);
  });
});

describe('klient: równoległość', () => {
  it('najwyżej 6 kafli naraz, wyniki w kolejności, postęp raportowany', async () => {
    let naraz = 0;
    let maks = 0;
    const s = srodowisko(async () => {
      naraz++;
      maks = Math.max(maks, naraz);
      await new Promise((r) => setTimeout(r, 5));
      naraz--;
      return jpeg();
    });
    const kafle = Array.from({ length: 20 }, (_, i) => ({
      poziom: 13,
      wiersz: 100 + i,
      kolumna: 7,
    }));
    const postep: number[] = [];
    const wyniki = await s.klient.pobierzKafle(kafle, {
      postep: (z, r) => postep.push(z * 100 + r),
    });
    expect(maks).toBe(6);
    expect(wyniki.every((w) => w.ok)).toBe(true);
    expect(s.zapytania.map((u) => u.match(/wiersz=(\d+)/)?.[1])).toHaveLength(20);
    expect(postep).toHaveLength(20);
    expect(Math.max(...postep)).toBe(20 * 100 + 20);
    expect(s.magazyn.wpisy.size).toBe(20);
  });

  it('inny limit; kolejka respektuje przerwanie czekających', async () => {
    let naraz = 0;
    let maks = 0;
    const s = srodowisko(
      async () => {
        naraz++;
        maks = Math.max(maks, naraz);
        await new Promise((r) => setTimeout(r, 5));
        naraz--;
        return jpeg();
      },
      { rownolegleKafle: 2 },
    );
    const k = new AbortController();
    const kafle = Array.from({ length: 8 }, (_, i) => ({ poziom: 1, wiersz: i, kolumna: 0 }));
    const p = s.klient.pobierzKafle(kafle, { sygnal: k.signal });
    setTimeout(() => k.abort(), 7);
    const wyniki = await p;
    expect(maks).toBe(2);
    expect(wyniki.some((w) => !w.ok && w.blad.kod === 'przerwano')).toBe(true);
    expect(s.zapytania.length).toBeLessThan(8);
  });
});

describe('klient: siatka NMT', () => {
  it('żąda w metrach i krokach; odpowiedź zgodna → dane, drugi raz z pamięci', async () => {
    const s = srodowisko(() => json(siatkaOdp()));
    const w = ok(await s.klient.pobierzSiatke(SIATKA));
    expect(s.zapytania).toEqual([
      '/api/gis?usluga=nmt&e0=637000&n0=487000&krok=1&kolumny=3&wiersze=2',
    ]);
    expect(w.dane.h).toEqual([100_000, 100_500, null, 101_000, 101_250, 101_500]);
    expect(ok(await s.klient.pobierzSiatke(SIATKA)).zrodlo).toBe('pamiec');
    expect(s.zapytania).toHaveLength(1);
    expect([...s.magazyn.wpisy.keys()]).toEqual(['nmt:1000:637000000:487000000:3x2']);
  });

  it('krok 2 m', async () => {
    const p: ParametrySiatki = { ...SIATKA, krokMm: 2000 };
    const s = srodowisko(() => json(siatkaOdp({ krokMm: 2000 })));
    ok(await s.klient.pobierzSiatke(p));
    expect(s.zapytania[0]).toContain('krok=2&');
  });

  it.each([
    ['inne wymiary', { kolumny: 4 }],
    ['inny początek', { e0Mm: 1_000 }],
    ['zła długość h', { h: [1, 2] }],
    ['ułamek w h', { h: [1.5, 2, 3, 4, 5, 6] }],
    ['inny układ', { uklad: 'X' }],
    ['tekst zamiast liczby', { h: ['1', 2, 3, 4, 5, 6] }],
    ['inny krok', { krokMm: 2000 }],
  ])('niezgodna odpowiedź (%s) → usluga-niedostepna', async (_n, zmiana) => {
    const s = srodowisko(() => json(siatkaOdp(zmiana)));
    expect(blad(await s.klient.pobierzSiatke(SIATKA)).kod).toBe('usluga-niedostepna');
    expect(s.magazyn.wpisy.size).toBe(0);
  });

  it('niezgodne formy: brak ok, zły typ treści, nie-JSON, za duża', async () => {
    for (const r of [
      () => json({ ok: false }),
      () => new Response('{}', { headers: { 'Content-Type': 'text/html' } }),
      () => new Response('{nie json', { headers: { 'Content-Type': 'application/json' } }),
      () =>
        new Response(' '.repeat(1024 * 1024 + 1), {
          headers: { 'Content-Type': 'application/json' },
        }),
    ]) {
      const s = srodowisko(r);
      expect(blad(await s.klient.pobierzSiatke(SIATKA)).kod).toBe('usluga-niedostepna');
    }
  });

  it.each([
    { krokMm: 1500 },
    { e0Mm: 637_000_500 },
    { kolumny: 0 },
    { wiersze: 1.5 },
    { kolumny: 51, wiersze: 50 },
    { n0Mm: -2000 },
  ])('niepoprawne parametry %j → niepoprawne-dane bez zapytania', async (zmiana) => {
    const s = srodowisko(() => json(siatkaOdp()));
    const w = await s.klient.pobierzSiatke({ ...SIATKA, ...zmiana } as ParametrySiatki);
    expect(blad(w).kod).toBe('niepoprawne-dane');
    expect(s.zapytania).toHaveLength(0);
  });

  it('dokładnie 2 500 węzłów jest dozwolone', async () => {
    const s = srodowisko(() =>
      json(siatkaOdp({ kolumny: 50, wiersze: 50, h: new Array(2500).fill(1) })),
    );
    expect(ok(await s.klient.pobierzSiatke({ ...SIATKA, kolumny: 50, wiersze: 50 })).zrodlo).toBe(
      'siec',
    );
  });
});

describe('klient: plan miejscowy', () => {
  const plan = {
    ok: true,
    plany: [
      {
        symbol: '1MN',
        przeznaczenie: 'zabudowa jednorodzinna',
        gmina: 'Test',
        uchwala: { numer: 'XX/1/2020', data: '2020-01-01', url: 'https://example.org/u' },
      },
    ],
  };

  it('punkt w metrach z 3 miejscami; wynik z pamięci przy powtórce', async () => {
    const s = srodowisko(() => json(plan));
    const w = ok(await s.klient.pobierzPlan(637_928_125, 487_123_456));
    expect(s.zapytania).toEqual(['/api/gis?usluga=mpzp-info&e=637928.125&n=487123.456']);
    expect(w.dane[0]?.symbol).toBe('1MN');
    expect(ok(await s.klient.pobierzPlan(637_928_125, 487_123_456)).zrodlo).toBe('pamiec');
  });

  it('uwaga proxy przy kilku planach nie ginie (E11-04a)', async () => {
    const uwaga = 'kilka planów — sprawdź w gminie';
    const dwa = {
      ok: true,
      plany: [
        { symbol: '1MN', uwaga },
        { symbol: '2U', uwaga },
      ],
    };
    const s = srodowisko(() => json(dwa));
    const w = ok(await s.klient.pobierzPlan(1_000, 2_000));
    expect(w.dane.map((p) => p.uwaga)).toEqual([uwaga, uwaga]);
  });

  it('plan ważny 30 dni; pusty plan (brak planu) to poprawna odpowiedź', async () => {
    const s = srodowisko(() => json({ ok: true, plany: [] }));
    expect(ok(await s.klient.pobierzPlan(1_000, 2_000)).dane).toEqual([]);
    s.czas(T0 + 31 * DZIEN);
    expect(ok(await s.klient.pobierzPlan(1_000, 2_000)).zrodlo).toBe('siec');
    expect(s.zapytania).toHaveLength(2);
  });

  it('niezgodne: zły adres uchwały, za długi tekst, brak pola; niepoprawny punkt', async () => {
    for (const x of [
      { ok: true, plany: [{ uchwala: { url: 'javascript:alert(1)' } }] },
      { ok: true, plany: [{ uchwala: { url: 'http://example.org/u' } }] },
      { ok: true, plany: [{ symbol: 'x'.repeat(501) }] },
      { ok: true },
    ]) {
      const s = srodowisko(() => json(x));
      expect(blad(await s.klient.pobierzPlan(1_000, 2_000)).kod).toBe('usluga-niedostepna');
    }
    const s = srodowisko(() => json(plan));
    expect(blad(await s.klient.pobierzPlan(-1, 2)).kod).toBe('niepoprawne-dane');
  });
});

describe('klient: klucze pamięci niebezpieczne', () => {
  it('klucze magazynu są budowane z liczb — `constructor` i `__proto__` nie występują', async () => {
    const s = srodowisko(() => jpeg());
    ok(await s.klient.pobierzKafel(1, 2, 3));
    expect([...s.magazyn.wpisy.keys()].every((k) => /^[a-z]+:[\d:x]+$/.test(k))).toBe(true);
  });
});
