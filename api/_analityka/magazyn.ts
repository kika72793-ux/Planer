/**
 * Magazyn dziennych liczników zdarzeń (E5-05, ADR-037). Zapisuje wyłącznie liczby:
 * klucz = rodzaj zdarzenia + dzień (UTC). Żadnych identyfikatorów, adresów IP ani ciasteczek.
 */
export const RODZAJE_ZDARZEN = ['projekt-nowy', 'import-uldk', 'eksport-pdf'] as const;
export type RodzajZdarzenia = (typeof RODZAJE_ZDARZEN)[number];

export interface MagazynLicznikow {
  zwieksz(rodzaj: RodzajZdarzenia, dzien: string): Promise<void>;
  /** Liczniki z podanych dni (YYYY-MM-DD), w tej samej kolejności; brak wpisu = 0. */
  odczytaj(rodzaj: RodzajZdarzenia, dni: string[]): Promise<number[]>;
}

export function utworzMagazynWPamieci(): MagazynLicznikow {
  const mapa = new Map<string, number>();
  const klucz = (r: string, d: string) => `${r}:${d}`;
  return {
    zwieksz(rodzaj, dzien) {
      mapa.set(klucz(rodzaj, dzien), (mapa.get(klucz(rodzaj, dzien)) ?? 0) + 1);
      return Promise.resolve();
    },
    odczytaj: (rodzaj, dni) => Promise.resolve(dni.map((d) => mapa.get(klucz(rodzaj, d)) ?? 0)),
  };
}

export type PobierzFn = (url: string, init: RequestInit) => Promise<Response>;

/** Licznik wygasa po 40 dniach — dłużej niż okno statystyk (30 dni). */
const TTL_S = 40 * 24 * 3600;

/**
 * Adapter Upstash Redis (REST): UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN.
 * INCR + EXPIRE w jednym żądaniu `/pipeline`, odczyt przez `MGET`.
 */
export function utworzMagazynUpstash(
  url: string,
  token: string,
  pobierz: PobierzFn,
  limitCzasuMs = 5000,
): MagazynLicznikow {
  const baza = url.replace(/\/$/, '');
  const wywolaj = async (sciezka: string, cialo: unknown): Promise<unknown> => {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), limitCzasuMs);
    try {
      const r = await pobierz(`${baza}${sciezka}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cialo),
        signal: ac.signal,
      });
      if (!r.ok) throw new Error(`Magazyn liczników: HTTP ${r.status}`);
      return await r.json();
    } finally {
      clearTimeout(t);
    }
  };
  const klucz = (r: string, d: string) => `planer:licznik:${r}:${d}`;
  return {
    async zwieksz(rodzaj, dzien) {
      const k = klucz(rodzaj, dzien);
      await wywolaj('/pipeline', [
        ['INCR', k],
        ['EXPIRE', k, TTL_S],
      ]);
    },
    async odczytaj(rodzaj, dni) {
      const odp = (await wywolaj('', ['MGET', ...dni.map((d) => klucz(rodzaj, d))])) as {
        result?: (string | null)[];
      };
      const wynik = odp.result;
      if (!Array.isArray(wynik) || wynik.length !== dni.length) {
        throw new Error('Magazyn liczników: nieoczekiwana odpowiedź');
      }
      return wynik.map((w) => {
        const n = Number(w ?? 0);
        return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : 0;
      });
    },
  };
}

/** Magazyn ze zmiennych środowiskowych serwera; null, gdy nieskonfigurowany. */
export function magazynZEnv(
  env: Record<string, string | undefined>,
  pobierz: PobierzFn,
): MagazynLicznikow | null {
  const url = env['UPSTASH_REDIS_REST_URL'];
  const token = env['UPSTASH_REDIS_REST_TOKEN'];
  return url && token && url.startsWith('https://')
    ? utworzMagazynUpstash(url, token, pobierz)
    : null;
}

/** Dzień UTC jako YYYY-MM-DD. */
export const dzienUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** Ostatnie `n` dni UTC włącznie z dzisiejszym, od najstarszego. */
export function ostatnieDni(teraz: number, n: number): string[] {
  const dzien = 24 * 3600_000;
  return Array.from({ length: n }, (_, i) => dzienUtc(teraz - (n - 1 - i) * dzien));
}
