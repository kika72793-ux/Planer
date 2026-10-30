import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/** Klient proxy /api/uldk (E4-01, ADR-027). UI importu to E4-03. */
export const KOMUNIKAT_NIEDOSTEPNA = 'Usługa GUGiK jest niedostępna — narysuj granicę ręcznie';

export type ZapytanieDzialki =
  | { rodzaj: 'id'; id: string }
  | { rodzaj: 'nr'; obreb: string; nr: string }
  | { rodzaj: 'xy'; x: number; y: number };

const dzialkaSchema = z.object({
  teryt: z.string(),
  geometriaWkt: z.string(),
  srid: z.literal(2180),
  numer: z.string(),
  obreb: z.string(),
  gmina: z.string(),
  powiat: z.string(),
  wojewodztwo: z.string(),
});
export type DzialkaUldk = z.infer<typeof dzialkaSchema>;

const odpowiedzSchema = z.union([
  z.object({ ok: z.literal(true), dzialka: dzialkaSchema }),
  z.object({
    ok: z.literal(false),
    blad: z.object({ kod: z.string(), komunikat: z.string() }),
  }),
]);

export interface BladPobrania {
  kod: 'niepoprawne-dane' | 'nie-znaleziono' | 'usluga-niedostepna' | 'limit' | 'przerwano';
  komunikat: string;
  /** Prawda, gdy aplikacja ma zaproponować ręczne rysowanie granicy. */
  proponujReczne: boolean;
  /** Przy kodzie `limit`: za ile sekund ponowić (nagłówek Retry-After), jeśli podany. */
  ponowZaSekund?: number;
}

/** Własny limit czasu zapytania klienta (ms) — GUGiK bywa wolny (recenzja E4-01). */
export const LIMIT_CZASU_MS = 10_000;

const KODY = ['niepoprawne-dane', 'nie-znaleziono', 'usluga-niedostepna', 'limit'] as const;

export async function pobierzDzialke(
  zapytanie: ZapytanieDzialki,
  pobierz: (url: string, sygnal: AbortSignal) => Promise<Response> = (u, sygnal) =>
    fetch(u, { signal: sygnal }),
  adres = '/api/uldk',
  limitCzasuMs = LIMIT_CZASU_MS,
  /** Przerwanie przez wywołującego (nowe szukanie, zmiana pola) — to nie błąd usługi. */
  zewnetrzny?: AbortSignal,
): Promise<Wynik<DzialkaUldk, BladPobrania>> {
  const p = new URLSearchParams({ zapytanie: zapytanie.rodzaj });
  if (zapytanie.rodzaj === 'id') p.set('id', zapytanie.id);
  else if (zapytanie.rodzaj === 'nr') {
    p.set('obreb', zapytanie.obreb);
    p.set('nr', zapytanie.nr);
  } else {
    p.set('x', String(zapytanie.x));
    p.set('y', String(zapytanie.y));
  }
  const niedostepna = porazka<BladPobrania>({
    kod: 'usluga-niedostepna',
    komunikat: KOMUNIKAT_NIEDOSTEPNA,
    proponujReczne: true,
  });
  const kontroler = new AbortController();
  const zegar = setTimeout(() => kontroler.abort(), limitCzasuMs);
  const przerwij = () => kontroler.abort();
  zewnetrzny?.addEventListener('abort', przerwij);
  if (zewnetrzny?.aborted) kontroler.abort();
  const przerwano = () =>
    porazka<BladPobrania>({ kod: 'przerwano', komunikat: 'Przerwano', proponujReczne: false });
  try {
    const odp = await pobierz(`${adres}?${p.toString()}`, kontroler.signal);
    const dane = odpowiedzSchema.safeParse(await odp.json());
    if (!dane.success) return niedostepna;
    if (dane.data.ok) return sukces(dane.data.dzialka);
    const b = dane.data.blad;
    const kod = KODY.find((k) => k === b.kod);
    if (!kod || kod === 'usluga-niedostepna') return niedostepna;
    if (kod === 'limit') {
      const sekundy = Number(odp.headers.get('Retry-After'));
      return porazka({
        kod,
        komunikat: b.komunikat,
        proponujReczne: false,
        ...(Number.isFinite(sekundy) && sekundy > 0 && odp.headers.has('Retry-After')
          ? { ponowZaSekund: Math.ceil(sekundy) }
          : {}),
      });
    }
    return porazka({ kod, komunikat: b.komunikat, proponujReczne: kod === 'nie-znaleziono' });
  } catch {
    return zewnetrzny?.aborted ? przerwano() : niedostepna;
  } finally {
    clearTimeout(zegar);
    zewnetrzny?.removeEventListener('abort', przerwij);
  }
}
