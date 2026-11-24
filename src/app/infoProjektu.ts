import type { InfoProjektu, Projekt } from '@/projekt/schemat';
import { ROZSZERZENIE, dzienLokalny, nazwaPliku } from '@/zapis/plikLekki';

/**
 * Dane projektu z karty „Projekt” (E21-06c, ADR-050 p. 9): nazwa w nazwach pobieranych plików
 * i w PDF. Moduł tylko dla kawałków leniwych — nie importować ze startu (budżet JS).
 */

const POLSKIE: Readonly<Record<string, string>> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
  Ą: 'A',
  Ć: 'C',
  Ę: 'E',
  Ł: 'L',
  Ń: 'N',
  Ó: 'O',
  Ś: 'S',
  Ź: 'Z',
  Ż: 'Z',
};

/**
 * Nazwa projektu jako fragment nazwy pliku: polskie znaki → łacińskie, reszta spoza `[A-Za-z0-9.-]`
 * → `_` (ciągi zlane), bez `_` na brzegach. Brak nazwy albo nic z niej nie zostaje → `null`.
 */
export function nazwaDoPliku(nazwa: string | undefined): string | null {
  if (nazwa === undefined) return null;
  const slug = nazwa
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (z) => POLSKIE[z] ?? z)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^A-Za-z0-9.-]+/g, '_')
    .replace(/^[_.]+|_+$/g, '');
  return slug === '' ? null : slug;
}

/** Fragment nazwy pliku z projektu: nazwa z karty (transliteracja) albo numer działki (jak dotąd). */
export const projektDoPliku = (p: Pick<Projekt, 'info' | 'site'>): string | null =>
  nazwaDoPliku(p.info?.name) ?? p.site.parcelId ?? null;

/** Nazwa do nagłówków PDF: z karty (z polskimi znakami) albo numer działki. */
export const projektDoNaglowka = (p: Pick<Projekt, 'info' | 'site'>): string | null =>
  p.info?.name ?? p.site.parcelId ?? null;

/** Nowe `info` po zmianie jednego pola: puste (po obcięciu spacji) usuwa pole; brak pól → `null`. */
export function infoPoZmianie(
  info: InfoProjektu | undefined,
  pole: keyof InfoProjektu,
  wartosc: string,
): InfoProjektu | null {
  const t = wartosc.trim();
  const reszta = Object.fromEntries(Object.entries({ ...info }).filter(([k]) => k !== pole));
  const nowe: InfoProjektu = t === '' ? reszta : { ...reszta, [pole]: t };
  return Object.keys(nowe).length > 0 ? nowe : null;
}

/** Tytuł karty przeglądarki: „<nazwa> — Planer Działki” albo sama nazwa aplikacji. */
export const tytulKarty = (nazwa: string | undefined): string =>
  nazwa ? `${nazwa} — Planer Działki` : 'Planer Działki';

/**
 * Nazwa pliku projektu: z nazwą w karcie `<nazwa>-<RRRR-MM-DD>.planer.json`, bez niej jak dotąd
 * (`dzialka-<numer>-<RRRR-MM-DD>.planer.json`).
 */
export function nazwaPlikuProjektu(projekt: Projekt, data: Date = new Date()): string {
  const slug = nazwaDoPliku(projekt.info?.name);
  return slug === null ? nazwaPliku(projekt, data) : `${slug}-${dzienLokalny(data)}${ROZSZERZENIE}`;
}
