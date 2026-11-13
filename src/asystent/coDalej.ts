/**
 * „Co dalej?” (ADR-046, E12-03): wskazówki jako dane z warunkami (te same predykaty co `pomin`).
 * Deterministyczne: wybór i kolejność zależą tylko od projektu, kontekstu i danych.
 */
import { z } from 'zod';
import type { Projekt } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { PanelSchemat } from './pomoc';
import { Warunek, WZORZEC_ID } from './scenariusz';
import { spelniony, type KontekstWarunkow } from './warunki';

const Id = z.string().regex(WZORZEC_ID);

export const CelWskazowkiSchemat = z.discriminatedUnion('rodzaj', [
  z.strictObject({ rodzaj: z.literal('panel'), panel: PanelSchemat }),
  z.strictObject({ rodzaj: z.literal('poradnik'), slug: Id }),
  z.strictObject({ rodzaj: z.literal('asystent') }),
]);
export type CelWskazowki = z.infer<typeof CelWskazowkiSchemat>;

export const WskazowkaSchemat = z.strictObject({
  id: Id,
  gdy: z.array(Warunek),
  niegdy: z.array(Warunek).optional(),
  tekst: z.string().min(1).max(160),
  cel: CelWskazowkiSchemat,
  /** Mniejsza liczba = ważniejsza wskazówka. */
  priorytet: z.int().min(0).max(1000),
});
export type Wskazowka = z.infer<typeof WskazowkaSchemat>;

export const PlikWskazowekSchemat = z.strictObject({
  id: Id,
  wersja: z.string().regex(/^\d+\.\d+\.\d+$/),
  zweryfikowane: z.literal(false),
  wskazowki: z.array(WskazowkaSchemat),
});
export type PlikWskazowek = z.infer<typeof PlikWskazowekSchemat>;

/** Schemat + unikalność id wskazówek. */
export function odczytajWskazowki(wejscie: unknown): Wynik<PlikWskazowek, string[]> {
  const p = PlikWskazowekSchemat.safeParse(wejscie);
  if (!p.success) {
    return porazka(
      p.error.issues.map((i) => `${i.path.map(String).join('.') || 'wskazówki'}: ${i.message}`),
    );
  }
  const widziane = new Set<string>();
  const bledy: string[] = [];
  for (const w of p.data.wskazowki) {
    if (widziane.has(w.id)) bledy.push(`duplikat id wskazówki: ${w.id}`);
    widziane.add(w.id);
  }
  return bledy.length > 0 ? porazka(bledy) : sukces(p.data);
}

/**
 * Do `limit` wskazówek, których wszystkie `gdy` są spełnione, a żadne `niegdy` nie jest;
 * kolejność: priorytet rosnąco, potem id. Powtórzone id (błąd danych) liczą się raz.
 */
export function coDalej(
  projekt: Projekt,
  wskazowki: readonly Wskazowka[],
  kontekst: KontekstWarunkow,
  limit = 3,
): Wskazowka[] {
  const widziane = new Set<string>();
  const pasujace: Wskazowka[] = [];
  for (const w of wskazowki) {
    if (widziane.has(w.id)) continue;
    if (!w.gdy.every((x) => spelniony(x, projekt, kontekst))) continue;
    if ((w.niegdy ?? []).some((x) => spelniony(x, projekt, kontekst))) continue;
    widziane.add(w.id);
    pasujace.push(w);
  }
  pasujace.sort((a, b) => a.priorytet - b.priorytet || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return pasujace.slice(0, Math.max(0, limit));
}
