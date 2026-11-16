import { z } from 'zod';
import {
  MAKS_NOTOWAN,
  MAKS_SKLEPOW,
  NotowanieSchemat,
  SklepSchemat,
  type Notowanie,
  type Projekt,
  type Sklep,
} from '@/projekt/schemat';
import { szablonPoprawny } from './linkiSklepow';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Plik bazy cen (E18-01d, ADR-047): eksport i import sklepów i notowań jako JSON
 * `{ format: 'planer-ceny', version: 1, exported, shops, quotes }`. Plik nie zawiera danych
 * projektu poza bazą cen. Czysta logika: import zwraca to, co należy dodać operacją
 * `mergePriceBook`; nic nie pobiera ze stron sklepów.
 */

export const FORMAT_PLIKU_CEN = 'planer-ceny';
export const WERSJA_PLIKU_CEN = 1;
/** Największy przyjmowany plik (bajty UTF-8). */
export const MAKS_ROZMIAR_PLIKU_CEN = 1_048_576;

const schematPliku = z.strictObject({
  format: z.literal(FORMAT_PLIKU_CEN),
  version: z.literal(WERSJA_PLIKU_CEN),
  exported: z.iso.date(),
  shops: z.array(SklepSchemat).max(MAKS_SKLEPOW, `Najwyżej ${MAKS_SKLEPOW} sklepów`),
  quotes: z.array(NotowanieSchemat).max(MAKS_NOTOWAN, `Najwyżej ${MAKS_NOTOWAN} notowań`),
});

/** Kolejność kluczy jak w schemacie — eksport jest deterministyczny (bajt w bajt). */
function sklepDoPliku(s: Sklep): Sklep {
  return {
    id: s.id,
    name: s.name,
    region: s.region,
    kind: s.kind,
    ...(s.searchUrl !== undefined && { searchUrl: s.searchUrl }),
    ...(s.delivery && {
      delivery: { amount: s.delivery.amount, includesVat: s.delivery.includesVat },
    }),
    ...(s.note !== undefined && { note: s.note }),
  };
}

function notowanieDoPliku(n: Notowanie): Notowanie {
  return {
    id: n.id,
    target: { kind: n.target.kind, id: n.target.id },
    shopId: n.shopId,
    amount: n.amount,
    includesVat: n.includesVat,
    unit: n.unit,
    date: n.date,
    source: { kind: n.source.kind, ...(n.source.note !== undefined && { note: n.source.note }) },
    ...(n.product !== undefined && { product: n.product }),
    ...(n.code !== undefined && { code: n.code }),
  };
}

/** Eksport bazy cen projektu (`dzien` = `RRRR-MM-DD` eksportu): JSON z wcięciem 2 i końcowym `\n`. */
export function eksportBazyCen(projekt: Pick<Projekt, 'costs'>, dzien: string): string {
  const plik = {
    format: FORMAT_PLIKU_CEN,
    version: WERSJA_PLIKU_CEN,
    exported: dzien,
    shops: (projekt.costs?.shops ?? []).map(sklepDoPliku),
    quotes: (projekt.costs?.quotes ?? []).map(notowanieDoPliku),
  };
  return `${JSON.stringify(plik, null, 2)}\n`;
}

export interface WynikImportuCen {
  /** Nowe sklepy do `mergePriceBook` (sklepy już istniejące o tej nazwie i regionie — pominięte). */
  shops: Sklep[];
  /** Nowe notowania do `mergePriceBook` (z poprawionymi `shopId` i, przy kolizji, `id`). */
  quotes: Notowanie[];
  /** Notowania pominięte jako duplikaty (istniejące w projekcie albo powtórzone w pliku). */
  pominiete: number;
  /** Ile sklepów i notowań dostało nowe `id` z powodu kolizji. */
  zmienioneId: number;
  /**
   * Nowe sklepy, którym pominięto `searchUrl`, bo szablon nie przechodzi `szablonPoprawny`
   * (sklep zostaje, bez linku „sprawdź w sklepie”; reszta pliku jest przyjmowana).
   */
  odrzuconeSzablony: number;
}

const kluczSklepu = (s: Pick<Sklep, 'name' | 'region'>) =>
  `${s.region}\u0000${s.name.trim().toLocaleLowerCase('pl')}`;

const kluczNotowania = (n: Notowanie, sklepId: string) =>
  [n.target.kind, n.target.id, sklepId, n.date, n.amount, n.unit].join('\u0000');

/** Wolne id: `<id>-2`, `<id>-3`… (obcięte tak, by zmieścić się w 64 znakach). */
function noweId(id: string, zajete: ReadonlySet<string>): string {
  for (let i = 2; ; i++) {
    const kandydat = `${id.slice(0, 64 - String(i).length - 1)}-${i}`;
    if (!zajete.has(kandydat)) return kandydat;
  }
}

/**
 * Import bazy cen z tekstu: format i wersja, schemat, ≤ 1 MB, deduplikacja notowań po (cel, sklep,
 * data, kwota, jednostka), nowe `id` przy kolizji, łączenie sklepów o tej samej nazwie i regionie,
 * limity po scaleniu. Błąd → lista przyczyn, nigdy wyjątek.
 */
export function importBazyCen(
  tekst: string,
  projekt: Pick<Projekt, 'costs'> & Partial<Pick<Projekt, 'objects'>>,
): Wynik<WynikImportuCen, string[]> {
  if (new TextEncoder().encode(tekst).length > MAKS_ROZMIAR_PLIKU_CEN) {
    return porazka(['Plik cen jest większy niż 1 MB']);
  }
  let dane: unknown;
  try {
    dane = JSON.parse(tekst);
  } catch {
    return porazka(['To nie jest poprawny plik JSON']);
  }
  const naglowek =
    typeof dane === 'object' && dane !== null ? (dane as Record<string, unknown>) : {};
  if (naglowek.format !== FORMAT_PLIKU_CEN) {
    return porazka(['To nie jest plik bazy cen Planera (format „planer-ceny”)']);
  }
  if (naglowek.version !== WERSJA_PLIKU_CEN) {
    return porazka([
      `Nieobsługiwana wersja pliku cen (${String(naglowek.version)}); ta wersja czyta tylko wersję ${WERSJA_PLIKU_CEN}`,
    ]);
  }
  const w = schematPliku.safeParse(dane);
  if (!w.success) {
    return porazka(
      w.error.issues.map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message)),
    );
  }
  const plik = w.data;

  const istniejaceSklepy = projekt.costs?.shops ?? [];
  const istniejaceNotowania = projekt.costs?.quotes ?? [];
  // Id sklepów i notowań to jedna przestrzeń z całym kosztorysem i obiektami (schemat): nowe id
  // nie może kolidować z obiektami, pozycjami, wydatkami, sklepami ani notowaniami.
  const zajete = new Set<string>([
    ...(projekt.objects ?? []).map((o) => o.id),
    ...(projekt.costs?.items ?? []).map((x) => x.id),
    ...(projekt.costs?.expenses ?? []).map((x) => x.id),
    ...istniejaceSklepy.map((s) => s.id),
    ...istniejaceNotowania.map((n) => n.id),
  ]);
  const sklepPoNazwie = new Map(istniejaceSklepy.map((s) => [kluczSklepu(s), s.id] as const));
  const przypisanie = new Map<string, string>();
  const noweSklepy: Sklep[] = [];
  let zmienione = 0;
  let odrzucone = 0;

  for (const s of plik.shops) {
    if (przypisanie.has(s.id)) return porazka([`Powtórzony identyfikator sklepu „${s.id}”`]);
    const klucz = kluczSklepu(s);
    const istnieje = sklepPoNazwie.get(klucz);
    if (istnieje !== undefined) {
      przypisanie.set(s.id, istnieje);
      continue;
    }
    let id = s.id;
    if (zajete.has(id)) {
      id = noweId(id, zajete);
      zmienione++;
    }
    zajete.add(id);
    sklepPoNazwie.set(klucz, id);
    przypisanie.set(s.id, id);
    const { searchUrl, ...reszta } = s;
    const szablonOk = searchUrl !== undefined && szablonPoprawny(searchUrl).ok;
    if (searchUrl !== undefined && !szablonOk) odrzucone++;
    noweSklepy.push(szablonOk ? { ...reszta, id, searchUrl } : { ...reszta, id });
  }
  if (istniejaceSklepy.length + noweSklepy.length > MAKS_SKLEPOW) {
    return porazka([`Po scaleniu byłoby ponad ${MAKS_SKLEPOW} sklepów`]);
  }

  const znane = new Set(istniejaceNotowania.map((n) => kluczNotowania(n, n.shopId)));
  const noweNotowania: Notowanie[] = [];
  let pominiete = 0;
  for (const n of plik.quotes) {
    const sklepId = przypisanie.get(n.shopId);
    if (sklepId === undefined) {
      return porazka([`Notowanie „${n.id}” wskazuje nieznany sklep „${n.shopId}”`]);
    }
    const klucz = kluczNotowania(n, sklepId);
    if (znane.has(klucz)) {
      pominiete++;
      continue;
    }
    znane.add(klucz);
    let id = n.id;
    if (zajete.has(id)) {
      id = noweId(id, zajete);
      zmienione++;
    }
    zajete.add(id);
    noweNotowania.push({ ...n, id, shopId: sklepId });
  }
  if (istniejaceNotowania.length + noweNotowania.length > MAKS_NOTOWAN) {
    return porazka([`Po scaleniu byłoby ponad ${MAKS_NOTOWAN} notowań`]);
  }
  return sukces({
    shops: noweSklepy,
    quotes: noweNotowania,
    pominiete,
    zmienioneId: zmienione,
    odrzuconeSzablony: odrzucone,
  });
}
