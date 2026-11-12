import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  przeczytajPoradnik,
  schematIndeksuPoradnikow,
  type IndeksPoradnikow,
  type Poradnik,
} from './poradnik';

/**
 * Wczytywanie indeksu i poradników ze źródeł wstrzykiwanych przez `src/app`
 * (`import.meta.glob` bez `eager`) — ta warstwa niczego nie importuje dynamicznie (ADR-044).
 * Błąd źródła, schematu albo reguł treści → `porazka` z listą komunikatów, nigdy wyjątek.
 */

export type ZrodloDanych = () => Promise<unknown>;
/** Klucz = ścieżka pliku (np. `/dane/poradniki/dach.json`), wartość = leniwy import. */
export type ZrodlaPoradnikow = Readonly<Record<string, ZrodloDanych>>;

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Pliki w katalogu poradników, które nie są poradnikami. */
const NIEPORADNIKI = new Set(['indeks', 'slownik']);

async function odczytaj(zrodlo: ZrodloDanych, co: string): Promise<Wynik<unknown, string[]>> {
  try {
    const surowe = await zrodlo();
    const dane =
      typeof surowe === 'object' && surowe !== null && 'default' in surowe
        ? (surowe as { default: unknown }).default
        : surowe;
    return sukces(dane);
  } catch {
    return porazka([`Nie udało się wczytać: ${co}.`]);
  }
}

export async function wczytajIndeksPoradnikow(
  zrodlo: ZrodloDanych,
): Promise<Wynik<IndeksPoradnikow, string[]>> {
  const dane = await odczytaj(zrodlo, 'indeks poradników');
  if (!dane.ok) return dane;
  const w = schematIndeksuPoradnikow.safeParse(dane.wartosc);
  return w.success
    ? sukces(w.data)
    : porazka(w.error.issues.map((i) => `${i.path.join('.') || '(indeks)'}: ${i.message}`));
}

/** Poradnik o danym slugu; slug musi zgadzać się z nazwą pliku i z polem `slug` w pliku. */
export async function wczytajPoradnik(
  slug: string,
  zrodla: ZrodlaPoradnikow,
): Promise<Wynik<Poradnik, string[]>> {
  if (!SLUG.test(slug) || NIEPORADNIKI.has(slug)) return porazka([`Nieznany poradnik „${slug}”.`]);
  const sciezka = Object.keys(zrodla).find((k) => k.split('/').pop() === `${slug}.json`);
  const zrodlo = sciezka === undefined ? undefined : zrodla[sciezka];
  if (zrodlo === undefined) return porazka([`Nieznany poradnik „${slug}”.`]);
  const dane = await odczytaj(zrodlo, `poradnik „${slug}”`);
  if (!dane.ok) return dane;
  const w = przeczytajPoradnik(dane.wartosc);
  if (!w.ok) return porazka(w.blad.split(' | '));
  if (w.wartosc.slug !== slug)
    return porazka([`Slug „${w.wartosc.slug}” w pliku nie zgadza się z nazwą pliku „${slug}”.`]);
  return w;
}
