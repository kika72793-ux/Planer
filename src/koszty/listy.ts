import type { ListaEtapu } from '@/budowa/listy';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { bruttoWydatku, stawkiWydatkow } from './budzet';
import type { Kosztorys } from './kosztorys';

/**
 * Ceny punktów list kontrolnych (E21-03c, ADR-049 p. 11). Bez dublowania danych: cena rzeczywista
 * to wydatki z `checkItemId`, planowana — wiersze kosztorysu z modelu dla `pozycjeCennika` punktu
 * (tylko odczyt) plus pozycje własne z `checkItemId`. Kwoty brutto jak w kosztorysie, zwroty
 * odejmowane. Warstwa czysta; `budowa` nie może importować `koszty` (ADR-003), stąd tu.
 */

export interface CenaPunktu {
  /** Plan: model + własne; `null`, gdy punkt nie ma ani wierszy z modelu, ani pozycji własnych. */
  planGr: number | null;
  /** Suma brutto wierszy kosztorysu z modelu dla `pozycjeCennika` punktu. */
  zModeluGr: number;
  /** Suma brutto pozycji własnych kosztorysu z `checkItemId` punktu. */
  wlasneGr: number;
  /** Wydatki brutto z `checkItemId` minus zwroty (może być ujemne). */
  wydatkiGr: number;
  /** Punkt ma wiersze z modelu i pozycje własne — ryzyko podwójnego liczenia. */
  podwojne: boolean;
}

const MAKS = BigInt(Number.MAX_SAFE_INTEGER);
const ogranicz = (x: bigint): number =>
  x > MAKS ? Number.MAX_SAFE_INTEGER : x < -MAKS ? -Number.MAX_SAFE_INTEGER : Number(x);

/**
 * Ceny punktów. `listy` dostarczają `pozycjeCennika` punktów (bez nich `zModeluGr` = 0). Wpis
 * dostają punkty, które mają wiersze z modelu, pozycje własne albo wydatki; id spoza `listy`
 * (punkty własne `moj-…`) tylko z pozycjami własnymi lub wydatkami. Ta sama pozycja cennika
 * wskazana przez dwa punkty liczy się w obu (odczyt, nie rozdzielanie).
 */
export function cenyPunktow(
  kosztorys: Kosztorys,
  projekt: Pick<Projekt, 'costs'>,
  listy: readonly Pick<ListaEtapu, 'punkty'>[] = [],
): Map<string, CenaPunktu> {
  const costs = projekt.costs;
  const zModelu = new Map<string, { suma: bigint; wierszy: number }>();
  for (const p of kosztorys.pozycje) {
    if (p.zrodlo !== 'przedmiar' || p.pozycjaCennikaId === undefined) continue;
    zModelu.set(p.pozycjaCennikaId, {
      suma: (zModelu.get(p.pozycjaCennikaId)?.suma ?? 0n) + BigInt(p.bruttoGr),
      wierszy: (zModelu.get(p.pozycjaCennikaId)?.wierszy ?? 0) + 1,
    });
  }
  const wiersze = new Map(kosztorys.pozycje.map((p) => [p.klucz, p] as const));

  const wynik = new Map<
    string,
    { model: bigint; wierszyModelu: number; wlasne: bigint; wlasnych: number; wydatki: bigint }
  >();
  const wpis = (id: string) => {
    let w = wynik.get(id);
    if (w === undefined) {
      w = { model: 0n, wierszyModelu: 0, wlasne: 0n, wlasnych: 0, wydatki: 0n };
      wynik.set(id, w);
    }
    return w;
  };

  for (const lista of listy) {
    for (const punkt of lista.punkty) {
      for (const idPozycji of new Set(punkt.pozycjeCennika ?? [])) {
        const m = zModelu.get(idPozycji);
        if (m === undefined) continue;
        const w = wpis(punkt.id);
        w.model += m.suma;
        w.wierszyModelu += m.wierszy;
      }
    }
  }
  for (const it of costs?.items ?? []) {
    if (it.checkItemId === undefined) continue;
    const w = wpis(it.checkItemId);
    w.wlasne += BigInt(wiersze.get(`wlasna/${it.id}`)?.bruttoGr ?? 0);
    w.wlasnych++;
  }
  const stawki = stawkiWydatkow(kosztorys, costs);
  for (const e of costs?.expenses ?? []) {
    if (e.checkItemId === undefined) continue;
    const { brutto: b } = bruttoWydatku(e, stawki);
    wpis(e.checkItemId).wydatki += e.kind === 'refund' ? -b : b;
  }

  return new Map(
    [...wynik].map(([id, w]) => [
      id,
      {
        planGr: w.wierszyModelu + w.wlasnych === 0 ? null : ogranicz(w.model + w.wlasne),
        zModeluGr: ogranicz(w.model),
        wlasneGr: ogranicz(w.wlasne),
        wydatkiGr: ogranicz(w.wydatki),
        podwojne: w.wierszyModelu > 0 && w.wlasnych > 0,
      },
    ]),
  );
}

/** Wydatek z punktu listy: etap i krok punktu, `checkItemId`. */
export type WydatekPunktu = NonNullable<Projekt['costs']>['expenses'][number];

/**
 * Operacje „Dodaj wydatek” w punkcie: z kosztorysem — sam `setExpense`; bez kosztorysu —
 * `batch` [`setCostPlan`, `setExpense`] (jedno „Cofnij”). `cennikId` i `region` tworzą kosztorys.
 */
export function operacjeWydatkuPunktu(
  projekt: Pick<Projekt, 'costs'>,
  wydatek: WydatekPunktu,
  cennikId: string,
  region: NonNullable<Projekt['costs']>['region'] = 'PL',
): Operacja {
  const op = { type: 'setExpense', expense: wydatek } as const;
  if (projekt.costs !== undefined) return op;
  return {
    type: 'batch',
    ops: [{ type: 'setCostPlan', plan: { priceSetId: cennikId, region } }, op],
  };
}

export interface CenaPlanowana {
  /** Id nowej pozycji własnej (unikalne w kosztorysie i obiektach). */
  id: string;
  nazwa: string;
  etapId: string;
  punktId: string;
  kwotaGr: number;
  zVat: boolean;
  kluczStawki?: string;
}

/**
 * „Dodaj cenę planowaną”: pozycja własna `kpl` × 1 z `checkItemId` (wchodzi do sum etapu jak
 * każda pozycja własna). Bez kosztorysu — `batch` z `setCostPlan`.
 */
export function operacjeCenyPlanowanej(
  projekt: Pick<Projekt, 'costs'>,
  cena: CenaPlanowana,
  cennikId: string,
  region: NonNullable<Projekt['costs']>['region'] = 'PL',
): Operacja {
  const op = {
    type: 'setCostItem',
    item: {
      id: cena.id,
      name: cena.nazwa,
      stageId: cena.etapId,
      unit: 'kpl',
      quantity: 1,
      unitPrice: cena.kwotaGr,
      includesVat: cena.zVat,
      ...(cena.kluczStawki === undefined ? {} : { vatKey: cena.kluczStawki }),
      checkItemId: cena.punktId,
    },
  } as const;
  if (projekt.costs !== undefined) return op;
  return {
    type: 'batch',
    ops: [{ type: 'setCostPlan', plan: { priceSetId: cennikId, region } }, op],
  };
}
