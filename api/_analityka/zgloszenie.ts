import { z } from 'zod';
import type { PobierzFn } from './magazyn.ts';
import { adresKlienta } from '../_wspolne/odpowiedz.ts';
import { czytajJson, type Limiter, utworzLimiter, utworzOdpowiedzi } from './wspolne.ts';

const schemat = z.strictObject({
  regulaId: z
    .string()
    // Format identyfikatora reguły z ADR-029 (małe litery i łączniki) — bez „/” i „:”, więc
    // nie da się wstrzyknąć linku do treści issue (recenzja bezpieczeństwa E5-05).
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(100)
    .optional(),
  zestaw: z.strictObject({
    id: z.string().regex(/^[\w.-]{1,60}$/),
    wersja: z.string().regex(/^[\w.+-]{1,40}$/),
  }),
  /** Wersja aplikacji (E23-15) — opcjonalna, żeby starsi klienci działali; tylko znaki wersji. */
  aplikacja: z
    .string()
    .regex(/^[\w.+-]{1,40}$/)
    .optional(),
  opis: z.string().trim().min(10).max(2000),
  /** Honeypot: ukryte pole, które wypełnia tylko bot. */
  www: z.string().max(200).optional(),
});

const OGOLNY_BLAD = 'Nie udało się wysłać zgłoszenia — spróbuj później.';
const REPO = /^[\w.-]{1,100}\/[\w.-]{1,100}$/;

export interface ZaleznosciZgloszenia {
  pobierz: PobierzFn;
  /** GITHUB_TOKEN (uprawnienie „Issues: write” do jednego repozytorium). */
  token: string | undefined;
  /** GITHUB_REPO = owner/repo. */
  repo: string | undefined;
  origin?: string | undefined;
  limiter?: Limiter;
  limiterGlobalny?: Limiter;
  czasMs?: number;
}

/** Treść issue: opis w bloku kodu (bez linków, @wzmianek i odwołań #n), bez danych o użytkowniku. */
export function trescIssue(d: z.infer<typeof schemat>): string {
  const maks = Math.max(0, ...[...d.opis.matchAll(/`+/g)].map((m) => m[0].length));
  const plot = '`'.repeat(Math.max(3, maks + 1));
  return [
    `Zestaw przepisów: \`${d.zestaw.id}\`, wersja \`${d.zestaw.wersja}\``,
    `Wersja aplikacji: ${d.aplikacja ? `\`${d.aplikacja}\`` : 'nieznana'}`,
    `Reguła: ${d.regulaId ? `\`${d.regulaId}\`` : 'ogólnie (panel zgodności)'}`,
    '',
    'Opis zgłoszenia (od użytkownika):',
    plot,
    d.opis,
    plot,
  ].join('\n');
}

/** POST /api/zgloszenie — zgłoszenie błędu w przepisie jako issue w repozytorium (GitHub REST). */
export function utworzObslugeZgloszenia(zal: ZaleznosciZgloszenia) {
  const limiter = zal.limiter ?? utworzLimiter(5, 3600_000);
  const globalny = zal.limiterGlobalny ?? utworzLimiter(60, 3600_000);
  const o = utworzOdpowiedzi({ origin: zal.origin, metody: 'POST' });
  return async (z: Request): Promise<Response> => {
    if (z.method === 'OPTIONS') return o.opcje();
    if (z.method !== 'POST')
      return o.blad(405, 'Dozwolona tylko metoda POST.', { Allow: 'POST, OPTIONS' });
    const lim = limiter(adresKlienta(z));
    if (!lim.dozwolone) {
      return o.blad(429, 'Zbyt wiele zgłoszeń — spróbuj później.', {
        'Retry-After': String(lim.retryAfterS),
      });
    }
    const w = schemat.safeParse(await czytajJson(z));
    if (!w.success) return o.blad(400, 'Niepoprawne zgłoszenie (opis: 10–2000 znaków).');
    // Bot: udajemy sukces, nic nie tworzymy.
    if (w.data.www) return o.json(200, { ok: true });
    if (!globalny('wszyscy').dozwolone)
      return o.blad(429, 'Zbyt wiele zgłoszeń — spróbuj później.');
    if (!zal.token || !zal.repo || !REPO.test(zal.repo)) return o.blad(503, OGOLNY_BLAD);

    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), zal.czasMs ?? 8000);
    try {
      const r = await zal.pobierz(`https://api.github.com/repos/${zal.repo}/issues`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${zal.token}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'planer-dzialki',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title: `Błąd w przepisie: ${w.data.regulaId ?? 'ogólnie'} (${w.data.zestaw.id} ${w.data.zestaw.wersja})`,
          body: trescIssue(w.data),
          labels: ['przepisy'],
        }),
        signal: ac.signal,
      });
      if (r.status !== 201) return o.blad(502, OGOLNY_BLAD);
      return o.json(201, { ok: true });
    } catch {
      return o.blad(502, OGOLNY_BLAD);
    } finally {
      clearTimeout(t);
    }
  };
}
