import { ocenProjekt, type WynikOceny } from '@/reguly/ocena';
import type { Zestaw } from '@/reguly/schemat';
import type { Projekt } from '@/projekt/schemat';

/**
 * Raport „ile wyników zmienia nowa wersja reguł” (E4-10) — logika czysta; uruchamia ją
 * `scripts/raport-regul.mjs` (`npm run raport:reguly -- --stary <zestaw> --nowy <zestaw>`).
 * Raport jest informacyjny (nie przerywa CI); używany też w E6-06.
 */

/** Dzień oceny wzorców — stały, żeby wynik zależał tylko od zestawu. */
export const DZIEN_WZORCOW = '2026-06-01';

export interface WynikProsty {
  regulaId: string;
  obiektId: string | null;
  /** Drugi obiekt reguł „obiekt od obiektu”; pole jest tylko wtedy, gdy wynik go ma. */
  obiektDrugiId?: string;
  element: string | null;
  status: WynikOceny['status'];
  wartosc: number | null;
}

/** Klucz wyniku: reguła, obiekt, drugi obiekt i element. */
export const kluczWyniku = (w: WynikProsty): string =>
  `${w.regulaId}|${w.obiektId ?? ''}|${w.obiektDrugiId ?? ''}|${w.element ?? ''}`;

/** Wyniki reguł w postaci porównywalnej: posortowane po regule, obiekcie i elemencie. */
export function wynikiProste(
  projekt: Projekt,
  zestaw: Zestaw,
  dzien = DZIEN_WZORCOW,
): WynikProsty[] {
  const klucz = kluczWyniku;
  return ocenProjekt(projekt, zestaw, dzien)
    .wyniki.map((w) => ({
      regulaId: w.regulaId,
      obiektId: w.obiektId,
      ...(w.obiektDrugiId === undefined ? {} : { obiektDrugiId: w.obiektDrugiId }),
      element: w.element,
      status: w.status,
      wartosc: w.wartosc,
    }))
    .sort((a, b) => (klucz(a) < klucz(b) ? -1 : klucz(a) > klucz(b) ? 1 : 0));
}

export interface ZmianaWyniku {
  projekt: string;
  regulaId: string;
  obiektId: string | null;
  obiektDrugiId?: string;
  element: string | null;
  /** `null` — wyniku nie było w danej wersji. */
  stary: WynikProsty | null;
  nowy: WynikProsty | null;
}

export interface Raport {
  staryId: string;
  nowyId: string;
  liczbaProjektow: number;
  liczbaWynikow: number;
  zmiany: ZmianaWyniku[];
  /** Nazwy projektów, w których coś się zmieniło (alfabetycznie). */
  projektyZmienione: string[];
}

const opisWyniku = (w: WynikProsty | null) =>
  w === null ? '—' : `${w.status}${w.wartosc === null ? '' : ` (${w.wartosc} mm)`}`;

/** Porównuje wyniki dwóch zestawów dla wszystkich projektów. Zmiana = inny status albo wartość. */
export function porownajZestawy(
  projekty: { nazwa: string; projekt: Projekt }[],
  stary: Zestaw,
  nowy: Zestaw,
  dzien = DZIEN_WZORCOW,
): Raport {
  const zmiany: ZmianaWyniku[] = [];
  let liczbaWynikow = 0;
  for (const { nazwa, projekt } of projekty) {
    const a = new Map<string, WynikProsty>();
    const b = new Map<string, WynikProsty>();
    const klucz = kluczWyniku;
    for (const w of wynikiProste(projekt, stary, dzien)) a.set(klucz(w), w);
    for (const w of wynikiProste(projekt, nowy, dzien)) b.set(klucz(w), w);
    const klucze = [...new Set([...a.keys(), ...b.keys()])].sort();
    liczbaWynikow += klucze.length;
    for (const k of klucze) {
      const s = a.get(k) ?? null;
      const n = b.get(k) ?? null;
      if (s?.status === n?.status && s?.wartosc === n?.wartosc) continue;
      const ref = (s ?? n) as WynikProsty;
      zmiany.push({
        projekt: nazwa,
        regulaId: ref.regulaId,
        obiektId: ref.obiektId,
        ...(ref.obiektDrugiId === undefined ? {} : { obiektDrugiId: ref.obiektDrugiId }),
        element: ref.element,
        stary: s,
        nowy: n,
      });
    }
  }
  return {
    staryId: `${stary.id} ${stary.wersja}`,
    nowyId: `${nowy.id} ${nowy.wersja}`,
    liczbaProjektow: projekty.length,
    liczbaWynikow,
    zmiany,
    projektyZmienione: [...new Set(zmiany.map((z) => z.projekt))].sort(),
  };
}

/** Raport w Markdownie: podsumowanie i tabela zmian. */
export function raportMarkdown(r: Raport): string {
  const linie = [
    '## Raport zmian reguł (wzorce)',
    '',
    `Stary zestaw: ${r.staryId}; nowy: ${r.nowyId}.`,
    `Projektów: ${r.liczbaProjektow}, wyników: ${r.liczbaWynikow}, zmienionych: ${r.zmiany.length}` +
      ` w ${r.projektyZmienione.length} projektach.`,
    '',
  ];
  if (r.zmiany.length === 0) return [...linie, 'Brak zmian wyników.', ''].join('\n');
  linie.push(
    `Projekty ze zmianami: ${r.projektyZmienione.join(', ')}.`,
    '',
    '| Projekt | Reguła | Obiekt | Element | Stary | Nowy |',
    '| --- | --- | --- | --- | --- | --- |',
  );
  for (const z of r.zmiany) {
    linie.push(
      `| ${z.projekt} | ${z.regulaId} | ${z.obiektId ?? '—'}${z.obiektDrugiId ? ` / ${z.obiektDrugiId}` : ''} | ${z.element ?? '—'} | ${opisWyniku(z.stary)} | ${opisWyniku(z.nowy)} |`,
    );
  }
  return [...linie, ''].join('\n');
}
