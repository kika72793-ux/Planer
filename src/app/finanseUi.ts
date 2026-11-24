import type { KompletnoscTranszy } from '@/koszty/finanse';
import { parsujKwote } from '@/koszty/kwoty';
import type { Transza } from '@/projekt/schemat';
import { odmien, type FormyLiczebnika } from '@/wspolne/liczebniki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { losowyId } from './budowaUi';

/** Pomocnicze funkcje panelu „Finanse budowy” (E22-03b): czyste, bez Reacta. */

const FAKTURY: FormyLiczebnika = ['faktura', 'faktury', 'faktur'];
const ZDJECIA: FormyLiczebnika = ['zdjęcie', 'zdjęcia', 'zdjęć'];
const WPISY: FormyLiczebnika = ['wpis notatnika', 'wpisy notatnika', 'wpisów notatnika'];
const PUNKTY: FormyLiczebnika = ['punkt', 'punkty', 'punktów'];

export const ZASTRZEZENIE_FINANSOW =
  'Zestawienie informacyjne z danych wpisanych w planerze — nie jest protokołem odbioru i nie zastępuje dokumentów wymaganych przez bank. Wymagania banku sprawdź w umowie kredytowej.';
export const DOPISEK_RATY = 'bez oprocentowania — kwotę raty podaje bank';

export const noweIdTranszy = (transze: readonly Pick<Transza, 'id'>[]): string =>
  losowyId('transza', new Set(transze.map((t) => t.id)));
export const noweIdZmiany = (zmiany: readonly { id: string }[]): string =>
  losowyId('zmiana', new Set(zmiany.map((t) => t.id)));

/** Różnica ze znakiem („-3 000,50”, „+120”) → grosze, ≠ 0. */
export function parsujRoznice(tekst: string): Wynik<number> {
  const t = tekst.trim();
  const minus = t.startsWith('-') || t.startsWith('−');
  const w = parsujKwote(minus || t.startsWith('+') ? t.slice(1) : t);
  if (!w.ok) return w;
  if (w.wartosc === 0) return porazka('Różnica nie może być zerem.');
  return sukces(minus ? -w.wartosc : w.wartosc);
}

/** Etykiety brakujących dowodów („1 faktura”, „punkty: …”); pusta lista — niczego nie brakuje. */
export function brakiTranszy(
  k: KompletnoscTranszy,
  nazwaPunktu: (id: string) => string = (id) => id,
): string[] {
  const b = k.brakuje;
  const jest = (n: number, formy: FormyLiczebnika) => (n > 0 ? [`${n} ${odmien(n, formy)}`] : []);
  return [
    ...jest(b.faktury, FAKTURY),
    ...jest(b.zdjecia, ZDJECIA),
    ...jest(b.wpisy, WPISY),
    ...(b.punkty.length > 0
      ? [`${odmien(b.punkty.length, PUNKTY)}: ${b.punkty.map(nazwaPunktu).join(', ')}`]
      : []),
  ];
}

/** Dowody transzy z jedną zmienioną listą; puste listy znikają, a pusty obiekt — razem z polem. */
export function zDowodem(
  t: Transza,
  rodzaj: 'expenses' | 'photos' | 'checks' | 'journal',
  ids: readonly string[],
): Transza {
  const reszta = Object.fromEntries(
    Object.entries({ ...t.evidence, [rodzaj]: ids.length > 0 ? ids : undefined }).filter(
      ([, v]) => v !== undefined,
    ),
  );
  const { evidence: _stare, ...bez } = t;
  return Object.keys(reszta).length > 0 ? { ...bez, evidence: reszta } : bez;
}

/** Wymagania transzy z jedną zmienioną wartością (0 albo pusta lista usuwa pole). */
export function zWymaganiem(
  t: Transza,
  pole: 'invoices' | 'photos' | 'journal' | 'checks',
  wartosc: number | readonly string[],
): Transza {
  const puste = Array.isArray(wartosc) ? wartosc.length === 0 : wartosc === 0;
  const reszta = Object.fromEntries(
    Object.entries({ ...t.required, [pole]: puste ? undefined : wartosc }).filter(
      ([, v]) => v !== undefined,
    ),
  );
  const { required: _stare, ...bez } = t;
  return Object.keys(reszta).length > 0 ? { ...bez, required: reszta } : bez;
}
