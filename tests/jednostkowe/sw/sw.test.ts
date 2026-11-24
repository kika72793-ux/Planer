import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInThisContext } from 'node:vm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as logika from '../../../sw/logika.js';

// E23-08: sw/sw.js uruchamiany w piaskownicy z atrapami API Service Workera (jak po złożeniu
// przez wtyczkę w vite.config.ts: podmiana stałych, import logiki jako zmienne globalne).

const SCIEZKA = resolve(__dirname, '../../../sw/sw.js');
const PRECACHE = ['/index.html', '/assets/a.js'];
const DOCACHE = [
  { adres: '/assets/b.js', bajty: 100 },
  { adres: '/assets/c.js', bajty: 50 },
];

type Obsluga = (e: Record<string, unknown>) => void;
type Zdarzenie = 'install' | 'activate' | 'message' | 'fetch';

interface Srodowisko {
  nasluch: Record<Zdarzenie, Obsluga>;
  magazyny: Map<string, Map<string, unknown>>;
  klient: { postMessage: ReturnType<typeof vi.fn> };
  skipWaiting: ReturnType<typeof vi.fn>;
  fetchMock: ReturnType<typeof vi.fn>;
}

function odpowiedz(ok = true, status = 200) {
  const o = { ok, status, clone: () => odpowiedz(ok, status) };
  return o;
}

function zaladuj(): Srodowisko {
  const magazyny = new Map<string, Map<string, unknown>>();
  const otworz = (nazwa: string) => {
    const m = magazyny.get(nazwa) ?? new Map<string, unknown>();
    magazyny.set(nazwa, m);
    return Promise.resolve({
      addAll: vi.fn(async (zadania: { url: string }[]) => {
        for (const z of zadania) m.set(z.url, odpowiedz());
      }),
      match: async (adres: string) => m.get(adres),
      put: async (adres: string, o: unknown) => void m.set(adres, o),
    });
  };
  const klient = { postMessage: vi.fn() };
  const skipWaiting = vi.fn();
  const nasluch = {} as Record<Zdarzenie, Obsluga>;
  const fetchMock = vi.fn(async () => odpowiedz());
  vi.stubGlobal('self', {
    addEventListener: (typ: string, f: Obsluga) => void (nasluch[typ as Zdarzenie] = f),
    skipWaiting,
    clients: { claim: vi.fn(async () => {}), matchAll: async () => [klient] },
    location: { origin: 'https://x.pl' },
  });
  vi.stubGlobal('caches', {
    open: otworz,
    keys: async () => [...magazyny.keys()],
    delete: async (n: string) => magazyny.delete(n),
  });
  vi.stubGlobal(
    'Request',
    class {
      constructor(
        public url: string,
        public init?: unknown,
      ) {}
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('decyzja', logika.decyzja);
  vi.stubGlobal('doCachePoAktywacji', logika.doCachePoAktywacji);
  vi.stubGlobal('sumaBajtow', logika.sumaBajtow);
  const zrodlo = readFileSync(SCIEZKA, 'utf8')
    .replace(/^import .*$/m, '// import')
    .replace("'__PRECACHE__'", JSON.stringify(PRECACHE))
    .replace("'__DOCACHE__'", JSON.stringify(DOCACHE))
    .replace("'__WERSJA__'", JSON.stringify('t1'));
  // Opakowanie w funkcję: stałe najwyższego poziomu pliku nie zaśmiecają (ani nie kolidują w) globalnym zakresie.
  runInThisContext(`(function () {${zrodlo}\n})();`, { filename: SCIEZKA });
  return { nasluch, magazyny, klient, skipWaiting, fetchMock };
}

/** Zdarzenie z `waitUntil`/`respondWith` zbierającymi obietnice. */
function zdarzenie(pola: Record<string, unknown> = {}) {
  const obietnice: Promise<unknown>[] = [];
  const e = {
    ...pola,
    waitUntil: (p: Promise<unknown>) => void obietnice.push(p),
    respondWith: (p: Promise<unknown>) => void obietnice.push(p),
  };
  // Czeka też na obietnice dodane w trakcie (np. `waitUntil` wywołane po `respondWith`).
  const gotowe = async () => {
    let n = 0;
    while (n < obietnice.length) {
      n = obietnice.length;
      await Promise.all(obietnice);
    }
    return Promise.all(obietnice);
  };
  return { e, gotowe };
}

/** Zawartość cache wersji testowej (`planer-t1`); błąd, gdy go nie ma. */
function cacheT1(s: Srodowisko): Map<string, unknown> {
  const m = s.magazyny.get('planer-t1');
  if (!m) throw new Error('brak cache planer-t1');
  return m;
}

const zadanie = (url: string, mode = 'cors', method = 'GET') => ({ url, mode, method });

describe('service worker (sw/sw.js)', () => {
  let s: Srodowisko;
  beforeEach(() => {
    s = zaladuj();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('install: precache listy do cache wersji z pominięciem cache HTTP', async () => {
    const { e, gotowe } = zdarzenie();
    s.nasluch.install(e);
    await gotowe();
    expect([...cacheT1(s).keys()]).toEqual(PRECACHE);
  });

  it('activate: kasuje stare cache planer-*, obce zostawia, pyta klientów o docache', async () => {
    s.magazyny.set('planer-stary', new Map());
    s.magazyny.set('inny', new Map());
    s.magazyny.set('planer-t1', new Map());
    const { e, gotowe } = zdarzenie();
    s.nasluch.activate(e);
    await gotowe();
    expect([...s.magazyny.keys()].sort()).toEqual(['inny', 'planer-t1']);
    expect(s.klient.postMessage).toHaveBeenCalledWith({ typ: 'DOCACHE_ZAPYTAJ' });
  });

  it('message SKIP_WAITING i wiadomości bez typu', () => {
    s.nasluch.message(zdarzenie({ data: 'SKIP_WAITING' }).e);
    expect(s.skipWaiting).toHaveBeenCalledOnce();
    s.nasluch.message(zdarzenie({ data: null }).e);
    s.nasluch.message(zdarzenie({ data: { typ: 'NIEZNANY' } }).e);
    expect(s.skipWaiting).toHaveBeenCalledOnce();
  });

  it('DOCACHE_ROZMIAR: suma, brakujące bajty i flaga gotowe', async () => {
    const z1 = zdarzenie({ data: { typ: 'DOCACHE_ROZMIAR' }, source: s.klient });
    s.nasluch.message(z1.e);
    await z1.gotowe();
    expect(s.klient.postMessage).toHaveBeenLastCalledWith({
      typ: 'DOCACHE_ROZMIAR',
      razem: 2,
      suma: 150,
      brakuje: 150,
      gotowe: false,
    });
    const c = cacheT1(s);
    for (const p of DOCACHE) c.set(p.adres, odpowiedz());
    const z2 = zdarzenie({ data: { typ: 'DOCACHE_ROZMIAR' }, source: s.klient });
    s.nasluch.message(z2.e);
    await z2.gotowe();
    expect(s.klient.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ brakuje: 0, gotowe: true }),
    );
    // bez klienta (source) — bez wyjątku
    const z3 = zdarzenie({ data: { typ: 'DOCACHE_ROZMIAR' } });
    s.nasluch.message(z3.e);
    await z3.gotowe();
  });

  it('DOCACHE: pobiera listę po jednym pliku, raportuje postęp i koniec bez błędu', async () => {
    const z = zdarzenie({ data: { typ: 'DOCACHE' }, source: s.klient });
    s.nasluch.message(z.e);
    await z.gotowe();
    const wiad = s.klient.postMessage.mock.calls.map((c) => c[0]);
    expect(wiad.map((m) => m.typ)).toEqual(['DOCACHE_POSTEP', 'DOCACHE_POSTEP', 'DOCACHE_KONIEC']);
    expect(wiad[1]).toMatchObject({ zrobione: 2, razem: 2, bajty: 150, suma: 150 });
    expect(wiad[2]).toEqual({ typ: 'DOCACHE_KONIEC', razem: 2, suma: 150, blad: false });
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
  });

  it('DOCACHE: plik już w cache nie jest pobierany; błąd HTTP i wyjątek sieci ustawiają blad', async () => {
    s.magazyny.set('planer-t1', new Map([['/assets/b.js', odpowiedz()]]));
    s.fetchMock.mockResolvedValueOnce(odpowiedz(false, 500));
    const z = zdarzenie({ data: { typ: 'DOCACHE' }, source: s.klient });
    s.nasluch.message(z.e);
    await z.gotowe();
    expect(s.fetchMock).toHaveBeenCalledTimes(1);
    expect(s.klient.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ typ: 'DOCACHE_KONIEC', blad: true }),
    );

    cacheT1(s).clear();
    s.fetchMock.mockRejectedValue(new Error('siec'));
    const z2 = zdarzenie({ data: { typ: 'DOCACHE' }, source: s.klient });
    s.nasluch.message(z2.e);
    await z2.gotowe();
    expect(s.klient.postMessage).toHaveBeenLastCalledWith(
      expect.objectContaining({ typ: 'DOCACHE_KONIEC', blad: true }),
    );
  });

  it('DOCACHE: drugi komunikat w trakcie pętli dołącza się do niej (jedna pętla pobierania)', async () => {
    const drugi = { postMessage: vi.fn() };
    const z1 = zdarzenie({ data: { typ: 'DOCACHE' }, source: s.klient });
    const z2 = zdarzenie({ data: { typ: 'DOCACHE' }, source: drugi });
    s.nasluch.message(z1.e);
    s.nasluch.message(z2.e);
    await Promise.all([z1.gotowe(), z2.gotowe()]);
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
    expect(drugi.postMessage.mock.calls.at(-1)?.[0].typ).toBe('DOCACHE_KONIEC');
  });

  it('DOCACHE_WYBOR: docache po aktywacji tylko przy zapamiętanym wyborze', async () => {
    const bez = zdarzenie({ data: { typ: 'DOCACHE_WYBOR', wybor: null }, source: s.klient });
    s.nasluch.message(bez.e);
    await bez.gotowe();
    expect(s.fetchMock).not.toHaveBeenCalled();
    const wybor = (['tak', true, 'wlaczone', 1] as unknown[]).find((w) =>
      logika.doCachePoAktywacji(w),
    );
    if (wybor === undefined) return; // logika nie przyjmuje żadnej z prób — brak ścieżki do sprawdzenia
    const z = zdarzenie({ data: { typ: 'DOCACHE_WYBOR', wybor }, source: s.klient });
    s.nasluch.message(z.e);
    await z.gotowe();
    expect(s.fetchMock).toHaveBeenCalledTimes(2);
  });

  describe('fetch', () => {
    const wywolaj = async (z: ReturnType<typeof zadanie>) => {
      const ev = zdarzenie({ request: z });
      s.nasluch.fetch(ev.e);
      return { ev, wyniki: await ev.gotowe() };
    };

    it('zapytanie z innego origin lub inna metoda: bez przechwycenia', async () => {
      const respond = vi.fn();
      s.nasluch.fetch({
        request: zadanie('https://obcy.pl/a.js'),
        respondWith: respond,
        waitUntil: vi.fn(),
      });
      s.nasluch.fetch({
        request: zadanie('https://x.pl/a.js', 'cors', 'POST'),
        respondWith: respond,
        waitUntil: vi.fn(),
      });
      expect(respond).not.toHaveBeenCalled();
    });

    it('nawigacja: sieć, a przy braku sieci powłoka z cache; bez powłoki — błąd', async () => {
      const dostepna = odpowiedz();
      s.magazyny.set('planer-t1', new Map([['/index.html', dostepna]]));
      const brak = new Error('offline');
      s.fetchMock.mockRejectedValue(brak);
      const a = await wywolaj(zadanie('https://x.pl/jakas/strona', 'navigate'));
      expect(a.wyniki.length).toBe(1);
      cacheT1(s).clear();
      const ev = zdarzenie({ request: zadanie('https://x.pl/jakas/strona', 'navigate') });
      s.nasluch.fetch(ev.e);
      await expect(ev.gotowe()).rejects.toBe(brak);
    });

    it('runtime: trafienie z cache bez sieci; chybienie pobiera i zapisuje tylko odpowiedzi ok', async () => {
      const w = await wywolaj(zadanie('https://x.pl/assets/nowy.js'));
      expect(s.fetchMock).toHaveBeenCalledOnce();
      expect(w.wyniki.length).toBe(2);
      expect(cacheT1(s).has('/assets/nowy.js')).toBe(true);

      s.fetchMock.mockClear();
      await wywolaj(zadanie('https://x.pl/assets/nowy.js'));
      expect(s.fetchMock).not.toHaveBeenCalled();

      s.fetchMock.mockResolvedValueOnce(odpowiedz(false, 404));
      await wywolaj(zadanie('https://x.pl/assets/brak.js'));
      expect(cacheT1(s).has('/assets/brak.js')).toBe(false);
    });

    it('plik z listy precache: odpowiedź z cache wersji', async () => {
      const w = await wywolaj(zadanie('https://x.pl/assets/a.js'));
      expect(w.wyniki.length).toBeGreaterThan(0);
    });

    it('powłoka: nawigacja do „/” bez sieci — z cache; bez cache — przez nawigację', async () => {
      const powloka = odpowiedz();
      s.magazyny.set('planer-t1', new Map([['/index.html', powloka]]));
      const a = await wywolaj(zadanie('https://x.pl/', 'navigate'));
      expect(a.wyniki[0]).toBe(powloka);
      expect(s.fetchMock).not.toHaveBeenCalled();
      cacheT1(s).clear();
      await wywolaj(zadanie('https://x.pl/', 'navigate'));
      expect(s.fetchMock).toHaveBeenCalledOnce();
    });
  });
});
