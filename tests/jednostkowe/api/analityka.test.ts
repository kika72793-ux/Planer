// Fałszywy fetch i magazyn w pamięci — żadnych połączeń z GitHubem ani Redis (E5-05, ADR-037).
import { describe, expect, it, vi } from 'vitest';
import {
  dzienUtc,
  magazynZEnv,
  ostatnieDni,
  utworzMagazynUpstash,
  utworzMagazynWPamieci,
} from '../../../api/_analityka/magazyn';
import { utworzObslugeStatystyk } from '../../../api/_analityka/statystyki';
import { trescIssue, utworzObslugeZgloszenia } from '../../../api/_analityka/zgloszenie';
import { utworzObslugeZdarzenia } from '../../../api/_analityka/zdarzenie';
import { czytajJson } from '../../../api/_analityka/wspolne';

const DZIEN = 24 * 3600_000;
const T0 = Date.UTC(2026, 5, 15, 12, 0, 0);
const post = (cialo: unknown, h: Record<string, string> = {}, metoda = 'POST') =>
  new Request('https://planer.test/api/x', {
    method: metoda,
    headers: h,
    ...(metoda === 'POST'
      ? { body: typeof cialo === 'string' ? cialo : JSON.stringify(cialo) }
      : {}),
  });
const get = (h: Record<string, string> = {}) =>
  new Request('https://planer.test/api/statystyki', { headers: h });

describe('dni i magazyn w pamięci', () => {
  it('ostatnie 30 dni UTC włącznie z dzisiejszym', () => {
    const dni = ostatnieDni(T0, 30);
    expect(dni).toHaveLength(30);
    expect(dni[29]).toBe('2026-06-15');
    expect(dni[0]).toBe('2026-05-17');
    expect(dzienUtc(Date.UTC(2026, 5, 15, 23, 59, 59))).toBe('2026-06-15');
    expect(dzienUtc(Date.UTC(2026, 5, 16, 0, 0, 0))).toBe('2026-06-16');
  });
  it('zlicza per rodzaj i dzień', async () => {
    const m = utworzMagazynWPamieci();
    await m.zwieksz('eksport-pdf', '2026-06-15');
    await m.zwieksz('eksport-pdf', '2026-06-15');
    expect(await m.odczytaj('eksport-pdf', ['2026-06-14', '2026-06-15'])).toEqual([0, 2]);
    expect(await m.odczytaj('import-uldk', ['2026-06-15'])).toEqual([0]);
  });
});

describe('adapter Upstash', () => {
  it('INCR+EXPIRE w pipeline i MGET z tokenem w nagłówku', async () => {
    const f = vi.fn(
      async (_u: string, _i: RequestInit) =>
        new Response(JSON.stringify({ result: ['3', null, 'x'] })),
    );
    const m = utworzMagazynUpstash('https://kv.test/', 'sekret', f);
    await m.zwieksz('import-uldk', '2026-06-15');
    const [u1, i1] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(u1).toBe('https://kv.test/pipeline');
    expect((i1.headers as Record<string, string>)['Authorization']).toBe('Bearer sekret');
    expect(JSON.parse(i1.body as string)).toEqual([
      ['INCR', 'planer:licznik:import-uldk:2026-06-15'],
      ['EXPIRE', 'planer:licznik:import-uldk:2026-06-15', 40 * 24 * 3600],
    ]);
    expect(await m.odczytaj('import-uldk', ['a', 'b', 'c'])).toEqual([3, 0, 0]);
    expect(f.mock.calls[1]?.[0]).toBe('https://kv.test');
  });
  it('błąd HTTP i zła odpowiedź to wyjątek', async () => {
    const zly = utworzMagazynUpstash(
      'https://kv.test',
      't',
      async () => new Response('', { status: 500 }),
    );
    await expect(zly.zwieksz('eksport-pdf', 'd')).rejects.toThrow();
    const pusty = utworzMagazynUpstash('https://kv.test', 't', async () => new Response('{}'));
    await expect(pusty.odczytaj('eksport-pdf', ['d'])).rejects.toThrow();
  });
  it('magazynZEnv: wymaga obu zmiennych i https', () => {
    const f = vi.fn();
    expect(magazynZEnv({}, f)).toBeNull();
    expect(magazynZEnv({ UPSTASH_REDIS_REST_URL: 'https://x' }, f)).toBeNull();
    expect(
      magazynZEnv({ UPSTASH_REDIS_REST_URL: 'http://x', UPSTASH_REDIS_REST_TOKEN: 't' }, f),
    ).toBeNull();
    expect(
      magazynZEnv({ UPSTASH_REDIS_REST_URL: 'https://x', UPSTASH_REDIS_REST_TOKEN: 't' }, f),
    ).not.toBeNull();
  });
});

describe('POST /api/zdarzenie', () => {
  const nowa = (t = T0) => {
    const magazyn = utworzMagazynWPamieci();
    const spy = vi.spyOn(magazyn, 'zwieksz');
    return { magazyn, spy, o: utworzObslugeZdarzenia({ magazyn, teraz: () => t }) };
  };
  it('zapisuje tylko rodzaj i dzień — bez IP, ciasteczek i nagłówków', async () => {
    const { spy, o } = nowa();
    const r = await o(
      post(
        { rodzaj: 'import-uldk' },
        { 'x-real-ip': '203.0.113.9', cookie: 'a=b', 'user-agent': 'UA-tajny' },
      ),
    );
    expect(r.status).toBe(202);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0]).toEqual(['import-uldk', '2026-06-15']);
    expect(JSON.stringify(spy.mock.calls)).not.toMatch(/203\.0\.113|UA-tajny|a=b/);
    expect(r.headers.get('set-cookie')).toBeNull();
  });
  it('odrzuca nieznany rodzaj, dodatkowe pola, zły JSON, zbyt duże ciało i złą metodę', async () => {
    const { o, spy } = nowa();
    for (const c of [{ rodzaj: 'x' }, { rodzaj: 'eksport-pdf', uid: '1' }, 'nie json', {}]) {
      expect((await o(post(c))).status).toBe(400);
    }
    expect((await o(post({ rodzaj: 'eksport-pdf' }, { 'content-length': '99999' }))).status).toBe(
      400,
    );
    expect((await o(post('x'.repeat(9000)))).status).toBe(400);
    const g = await o(post(null, {}, 'GET'));
    expect(g.status).toBe(405);
    expect(g.headers.get('allow')).toContain('POST');
    expect(spy).not.toHaveBeenCalled();
  });
  it('limit zapytań per adres, z Retry-After', async () => {
    const magazyn = utworzMagazynWPamieci();
    const { utworzLimiter } = await import('../../../api/_analityka/wspolne');
    const o = utworzObslugeZdarzenia({ magazyn, limiter: utworzLimiter(2, 60_000) });
    const z = () => post({ rodzaj: 'eksport-pdf' }, { 'x-forwarded-for': '1.1.1.1, 2.2.2.2' });
    expect((await o(z())).status).toBe(202);
    expect((await o(z())).status).toBe(202);
    const r = await o(z());
    expect(r.status).toBe(429);
    expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
    // Inny adres ma osobny limit.
    expect((await o(post({ rodzaj: 'eksport-pdf' }, { 'x-real-ip': '9.9.9.9' }))).status).toBe(202);
  });
  it('503 bez magazynu lub przy jego awarii, CORS i OPTIONS', async () => {
    expect(
      (await utworzObslugeZdarzenia({ magazyn: null })(post({ rodzaj: 'eksport-pdf' }))).status,
    ).toBe(503);
    const zepsuty = {
      zwieksz: async () => {
        throw new Error('tajny-host.example');
      },
      odczytaj: async () => [],
    };
    const r = await utworzObslugeZdarzenia({ magazyn: zepsuty, origin: 'https://planer.test' })(
      post({ rodzaj: 'eksport-pdf' }),
    );
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain('tajny-host');
    expect(r.headers.get('access-control-allow-origin')).toBe('https://planer.test');
    const op = await utworzObslugeZdarzenia({ magazyn: null, origin: 'https://planer.test' })(
      post(null, {}, 'OPTIONS'),
    );
    expect(op.status).toBe(204);
  });
});

describe('GET /api/statystyki', () => {
  const TOKEN = 'token-panelu-123';
  const auth = { authorization: `Bearer ${TOKEN}` };
  it('sumuje 30 dni z granicą: dzień 31. wstecz nie wchodzi, jutro nie istnieje', async () => {
    const magazyn = utworzMagazynWPamieci();
    const dni = (n: number) => dzienUtc(T0 - n * DZIEN);
    await magazyn.zwieksz('eksport-pdf', dni(0));
    await magazyn.zwieksz('eksport-pdf', dni(29)); // najstarszy dzień okna
    await magazyn.zwieksz('eksport-pdf', dni(30)); // poza oknem
    await magazyn.zwieksz('import-uldk', dni(1));
    await magazyn.zwieksz('import-uldk', dni(1));
    const o = utworzObslugeStatystyk({ magazyn, token: TOKEN, teraz: () => T0 });
    const r = await o(get(auth));
    expect(r.status).toBe(200);
    const d = (await r.json()) as {
      sumy: Record<string, number>;
      szereg: Array<Record<string, number | string>>;
    };
    expect(d.sumy).toEqual({ 'projekt-nowy': 0, 'import-uldk': 2, 'eksport-pdf': 2 });
    expect(d.szereg).toHaveLength(30);
    expect(d.szereg[0]).toMatchObject({ dzien: dni(29), 'eksport-pdf': 1 });
    expect(d.szereg[29]).toMatchObject({ dzien: dni(0), 'eksport-pdf': 1 });
    expect(d.szereg[28]).toMatchObject({ 'import-uldk': 2 });
  });
  it('wymaga tokenu (401), bez konfiguracji 503, limit 429, zła metoda 405', async () => {
    const magazyn = utworzMagazynWPamieci();
    const o = utworzObslugeStatystyk({ magazyn, token: TOKEN, teraz: () => T0 });
    for (const h of [
      {},
      { authorization: 'Bearer zly' },
      { authorization: TOKEN },
      { authorization: 'Bearer ' },
    ] as Array<Record<string, string>>) {
      const r = await o(get(h));
      expect(r.status).toBe(401);
      expect(await r.text()).not.toContain(TOKEN);
    }
    expect((await utworzObslugeStatystyk({ magazyn, token: undefined })(get(auth))).status).toBe(
      503,
    );
    expect((await utworzObslugeStatystyk({ magazyn: null, token: TOKEN })(get(auth))).status).toBe(
      503,
    );
    expect((await o(post({}))).status).toBe(405);
    expect((await o(post(null, {}, 'OPTIONS'))).status).toBe(204);
    const { utworzLimiter } = await import('../../../api/_analityka/wspolne');
    const lim = utworzObslugeStatystyk({
      magazyn,
      token: TOKEN,
      limiter: utworzLimiter(1, 60_000),
    });
    await lim(get({}));
    expect((await lim(get(auth))).status).toBe(429);
  });
  it('awaria magazynu to 503 bez szczegółów', async () => {
    const zepsuty = {
      zwieksz: async () => undefined,
      odczytaj: async () => {
        throw new Error('kv-tajne');
      },
    };
    const r = await utworzObslugeStatystyk({ magazyn: zepsuty, token: TOKEN })(get(auth));
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain('kv-tajne');
  });
});

describe('POST /api/zgloszenie', () => {
  const ok = {
    zestaw: { id: 'WT-2024', wersja: '1.0.0' },
    regulaId: 'wt-12-odleglosc',
    opis: 'Odległość od granicy jest błędna.',
  };
  const git = (status = 201, cialo = '{"html_url":"https://github.com/x/y/issues/1"}') =>
    vi.fn(async (_u: string, _i: RequestInit) => new Response(cialo, { status }));
  const nowa = (f = git(), extra = {}) =>
    utworzObslugeZgloszenia({
      pobierz: f,
      token: 'ghp_SEKRET',
      repo: 'wlasciciel/planer',
      ...extra,
    });

  it('tworzy issue: URL, nagłówki, etykieta, treść bez danych osobowych', async () => {
    const f = git();
    const r = await nowa(f)(post(ok, { 'x-real-ip': '203.0.113.9', cookie: 'a=b' }));
    expect(r.status).toBe(201);
    const tekst = await r.text();
    expect(tekst).not.toContain('ghp_SEKRET');
    expect(tekst).not.toContain('github.com');
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.github.com/repos/wlasciciel/planer/issues');
    const h = init.headers as Record<string, string>;
    expect(h['Authorization']).toBe('Bearer ghp_SEKRET');
    expect(h['Accept']).toBe('application/vnd.github+json');
    expect(h['X-GitHub-Api-Version']).toBe('2022-11-28');
    expect(h['User-Agent']).toBeTruthy();
    const cialo = JSON.parse(init.body as string) as {
      title: string;
      body: string;
      labels: string[];
    };
    expect(cialo.labels).toEqual(['przepisy']);
    expect(cialo.title).toContain('wt-12-odleglosc');
    expect(cialo.body).toContain('WT-2024');
    expect(cialo.body).toContain(ok.opis);
    expect(JSON.stringify(cialo)).not.toMatch(/203\.0\.113|a=b/);
  });
  it('zgłoszenie ogólne (bez regulaId) i treść w bloku kodu odpornym na ```', () => {
    const t = trescIssue({ zestaw: ok.zestaw, opis: 'przed ```` po @ktos #12 [x](http://e)' });
    expect(t).toContain('ogólnie');
    expect(t).toContain('`````\nprzed ```` po @ktos');
  });
  it('wersja aplikacji w treści zgłoszenia (E23-15); bez niej — „nieznana”', async () => {
    const f = git();
    const r = await nowa(f)(post({ ...ok, aplikacja: '0.23.1' }));
    expect(r.status).toBe(201);
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const cialo = JSON.parse(init.body as string) as { body: string };
    expect(cialo.body).toContain('Wersja aplikacji: `0.23.1`');
    expect(trescIssue({ zestaw: ok.zestaw, opis: 'Opis błędu w przepisie' })).toContain(
      'Wersja aplikacji: nieznana',
    );
    const o = nowa(git(), { limiter: () => ({ dozwolone: true, retryAfterS: 0 }) });
    for (const zla of ['a b', '[x](http://e)', 'x'.repeat(41), ''])
      expect((await o(post({ ...ok, aplikacja: zla }))).status).toBe(400);
  });
  it('walidacja: opis 10–2000, zestaw wymagany, obce pola, projekt nie przechodzi', async () => {
    const f = git();
    const o = nowa(f, { limiter: () => ({ dozwolone: true, retryAfterS: 0 }) });
    const zle = [
      { ...ok, opis: 'krótki' },
      { ...ok, opis: 'x'.repeat(2001) },
      { ...ok, opis: '         ' },
      { opis: ok.opis },
      { ...ok, zestaw: { id: 'a b', wersja: '1' } },
      { ...ok, regulaId: 'a\nb' },
      // Recenzja bezpieczeństwa: link w identyfikatorze reguły (byłby klikalny w issue).
      { ...ok, regulaId: 'https://zla-domena.example/x' },
      { ...ok, regulaId: 'Wt_12' },
      { ...ok, projekt: { objects: [] } },
      '{',
    ];
    for (const c of zle) expect((await o(post(c))).status).toBe(400);
    expect(f).not.toHaveBeenCalled();
    expect((await o(post(null, {}, 'GET'))).status).toBe(405);
    expect((await o(post(null, {}, 'OPTIONS'))).status).toBe(204);
  });
  it('honeypot: udaje sukces, ale nie woła GitHuba', async () => {
    const f = git();
    const r = await nowa(f)(post({ ...ok, www: 'http://spam' }));
    expect(r.status).toBe(200);
    expect(f).not.toHaveBeenCalled();
  });
  it('limit per adres i globalny', async () => {
    const f = git();
    const { utworzLimiter } = await import('../../../api/_analityka/wspolne');
    const o = nowa(f, {
      limiter: utworzLimiter(2, 3600_000),
      limiterGlobalny: utworzLimiter(3, 3600_000),
    });
    const z = (ip: string) => post(ok, { 'x-real-ip': ip });
    expect((await o(z('1.1.1.1'))).status).toBe(201);
    expect((await o(z('1.1.1.1'))).status).toBe(201);
    const r = await o(z('1.1.1.1'));
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBeTruthy();
    expect((await o(z('2.2.2.2'))).status).toBe(201);
    expect((await o(z('3.3.3.3'))).status).toBe(429); // limit globalny
    expect(f).toHaveBeenCalledTimes(3);
  });
  it('błędy GitHuba, wyjątek i przekroczenie czasu → ogólny komunikat bez wycieku', async () => {
    const szczegol = '{"message":"Bad credentials ghp_SEKRET","documentation_url":"x"}';
    for (const f of [
      git(401, szczegol),
      git(422, szczegol),
      git(500, szczegol),
      git(200, szczegol),
      vi.fn(async () => {
        throw new Error('ECONNREFUSED ghp_SEKRET');
      }),
    ]) {
      const r = await nowa(f)(post(ok));
      expect(r.status).toBe(502);
      const t = await r.text();
      expect(t).toContain('Nie udało się wysłać zgłoszenia');
      expect(t).not.toMatch(/ghp_SEKRET|Bad credentials|ECONN|github/i);
    }
    vi.useFakeTimers();
    const wolny = vi.fn(
      (_u: string, i: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          i.signal?.addEventListener('abort', () => rej(new Error('abort')));
        }),
    );
    const p = nowa(wolny, { czasMs: 100 })(post(ok));
    await vi.advanceTimersByTimeAsync(150);
    expect((await p).status).toBe(502);
    vi.useRealTimers();
  });
  it('503 bez tokenu, repozytorium lub przy złym formacie repo', async () => {
    const f = git();
    for (const e of [
      { token: undefined },
      { repo: undefined },
      { repo: 'bez-ukosnika' },
      { repo: 'a/b/../c' },
    ]) {
      const r = await utworzObslugeZgloszenia({ pobierz: f, token: 't', repo: 'a/b', ...e })(
        post(ok),
      );
      expect(r.status).toBe(503);
    }
    expect(f).not.toHaveBeenCalled();
  });
});

describe('czytajJson', () => {
  it('zwraca null dla niepoprawnych danych', async () => {
    expect(await czytajJson(post('{"a":1}'))).toEqual({ a: 1 });
    expect(await czytajJson(post('nie'))).toBeNull();
  });
});
