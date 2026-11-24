import type { Harmonogram } from '@/budowa/harmonogram';
import type { Proces } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Kosztorys } from './kosztorys';
import { PUNKTY_BAZOWE, vatOdNetto } from './kwoty';
import { zLiczba } from '@/wspolne/liczebniki';

/**
 * Budżet vs wydatki (E17-03a, ADR-042). Plan etapu = ręczny `costs.budget[etap]` albo brutto
 * kosztorysu etapu (źródło planu zapisane w wyniku); wydatki brutto (zwrot odejmuje);
 * odchylenie = wydatki − plan (dodatnie = przekroczenie) w groszach i w punktach bazowych planu
 * (całkowite, połowa w górę). Etap „zakończony” wg harmonogramu E16 (bez niego `null` — nie
 * wiadomo). Wydatek netto bierze stawkę z `costs.vatRates` albo ze stawek użytych w kosztorysie;
 * bez stawki liczy się w netto z ostrzeżeniem, a etap jest „niepełny”.
 */

export type RodzajOstrzezeniaBudzetu =
  | 'nieznany-etap'
  | 'nieznany-krok'
  | 'krok-z-innego-etapu'
  | 'nieznana-pozycja'
  | 'bez-pozycji'
  | 'netto-bez-stawki'
  | 'przed-planem'
  | 'poza-zakresem';

export interface OstrzezenieBudzetu {
  rodzaj: RodzajOstrzezeniaBudzetu;
  etap?: string;
  wydatekId?: string;
  komunikat: string;
}

export interface PlanEtapu {
  kwotaGr: number;
  zrodlo: 'reczny' | 'kosztorys';
}

export interface StanBudzetuEtapu {
  etap: string;
  /** Etap istnieje w procesie budowy (`false` — wydatek z nieznanym etapem). */
  znany: boolean;
  plan: PlanEtapu | null;
  /** Wydatki brutto minus zwroty (może być ujemne, gdy zwrotów jest więcej). */
  wydatkiGr: number;
  wydatkow: number;
  zwrotow: number;
  /** Wydatki − plan; `null` bez planu. Dodatnie = przekroczenie. */
  odchylenieGr: number | null;
  odchylenieBp: number | null;
  /** Wszystkie obowiązujące kroki zrobione lub pominięte; `null` — nie wiadomo. */
  zakonczony: boolean | null;
  /**
   * Są wydatki netto bez znanej stawki VAT (kwota liczona jak brutto) albo kwota etapu
   * przekroczyła 2⁵³ − 1 gr i została ograniczona.
   */
  niepelny: boolean;
}

export interface Oszczednosc {
  etap: string;
  planGr: number;
  wydatkiGr: number;
  oszczednoscGr: number;
}

export interface Budzet {
  etapy: StanBudzetuEtapu[];
  razem: {
    planGr: number;
    wydatkiGr: number;
    odchylenieGr: number;
    odchylenieBp: number | null;
    niepelny: boolean;
  };
  /** Etapy zakończone z wydatkami poniżej planu, od największej oszczędności. */
  oszczednosci: Oszczednosc[];
  ostrzezenia: OstrzezenieBudzetu[];
}

/** Odchylenie w punktach bazowych planu, połowa w górę (symetrycznie względem zera). */
export function odchylenieBp(odchylenieGr: number, planGr: number): number | null {
  if (planGr <= 0) return null;
  const abs = BigInt(Math.abs(odchylenieGr));
  const plan = BigInt(planGr);
  const bp = (2n * abs * BigInt(PUNKTY_BAZOWE) + plan) / (2n * plan);
  return odchylenieGr < 0 ? -Number(bp) : Number(bp);
}

const MAKS = BigInt(Number.MAX_SAFE_INTEGER);

/** `bigint` → `number`; poza ±(2⁵³ − 1) ograniczona, a `poza` dostaje opis miejsca. */
function liczba(x: bigint, gdzie: string, poza: (gdzie: string) => void): number {
  if (x > MAKS || x < -MAKS) {
    poza(gdzie);
    return x > 0n ? Number.MAX_SAFE_INTEGER : -Number.MAX_SAFE_INTEGER;
  }
  return Number(x);
}

/** Stawki VAT do wydatków netto: z kosztorysu, nadpisane przez `costs.vatRates`. */
export function stawkiWydatkow(
  kosztorys: Kosztorys,
  costs: Projekt['costs'],
): ReadonlyMap<string, number> {
  const stawki = new Map<string, number>();
  for (const p of kosztorys.pozycje)
    if (p.stawka.bp !== null) stawki.set(p.stawka.klucz, p.stawka.bp);
  for (const [k, bp] of Object.entries(costs?.vatRates ?? {})) stawki.set(k, bp);
  return stawki;
}

type Wydatek = NonNullable<Projekt['costs']>['expenses'][number];

/** Brutto wydatku (zawsze dodatnie, bez znaku zwrotu); netto bez stawki liczone jak brutto. */
export function bruttoWydatku(
  w: Wydatek,
  stawki: ReadonlyMap<string, number>,
): { brutto: bigint; bezStawki: boolean } {
  const brutto = BigInt(w.amount);
  if (w.includesVat) return { brutto, bezStawki: false };
  const bp = w.vatKey === undefined ? undefined : stawki.get(w.vatKey);
  return bp === undefined
    ? { brutto, bezStawki: true }
    : { brutto: brutto + vatOdNetto(brutto, bp), bezStawki: false };
}

export function budzet(
  kosztorys: Kosztorys,
  projekt: Pick<Projekt, 'costs'>,
  proces: Pick<Proces, 'etapy'>,
  harmonogram: Harmonogram | null = null,
  /** Id etapów list spoza procesu (`finanse`, `po-budowie`) w kolejności indeksu list. */
  etapyList: readonly string[] = [],
): Budzet {
  const costs = projekt.costs;
  const ostrzezenia: OstrzezenieBudzetu[] = [];
  const poza = (etap: string | undefined) => (gdzie: string) =>
    ostrzezenia.push({
      rodzaj: 'poza-zakresem',
      ...(etap === undefined ? {} : { etap }),
      komunikat: `Kwota poza zakresem (${gdzie}) — ograniczona do największej liczby całkowitej`,
    });
  const znaneEtapy = new Map(proces.etapy.map((e) => [e.id, new Set(e.kroki.map((k) => k.id))]));
  const etapKroku = new Map(proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, e.id] as const)));

  const stawki = stawkiWydatkow(kosztorys, costs);
  const etapyListSpozaProcesu = new Set(etapyList.filter((e) => !znaneEtapy.has(e)));
  for (const e of etapyListSpozaProcesu) znaneEtapy.set(e, new Set());

  const znanePozycje = new Set([
    ...kosztorys.pozycje.flatMap((p) => (p.pozycjaCennikaId ? [p.pozycjaCennikaId] : [])),
    ...(costs?.items ?? []).map((i) => i.id),
  ]);

  const wiersze = new Map<
    string,
    { wydatki: bigint; ile: number; zwrotow: number; niepelny: boolean }
  >();
  let bezPozycji = 0;
  for (const w of costs?.expenses ?? []) {
    const wiersz = wiersze.get(w.stageId) ?? { wydatki: 0n, ile: 0, zwrotow: 0, niepelny: false };
    const { brutto, bezStawki } = bruttoWydatku(w, stawki);
    if (bezStawki) {
      wiersz.niepelny = true;
      ostrzezenia.push({
        rodzaj: 'netto-bez-stawki',
        etap: w.stageId,
        wydatekId: w.id,
        komunikat: `Wydatek „${w.id}” netto bez znanej stawki VAT — liczony jak brutto`,
      });
    }
    wiersz.wydatki += w.kind === 'refund' ? -brutto : brutto;
    wiersz.ile++;
    if (w.kind === 'refund') wiersz.zwrotow++;
    wiersze.set(w.stageId, wiersz);

    const kroki = znaneEtapy.get(w.stageId);
    const ost = (rodzaj: RodzajOstrzezeniaBudzetu, komunikat: string) =>
      ostrzezenia.push({ rodzaj, etap: w.stageId, wydatekId: w.id, komunikat });
    if (!kroki) ost('nieznany-etap', `Wydatek „${w.id}”: nieznany etap „${w.stageId}”`);
    if (w.stepId !== undefined) {
      const etapKroku_ = etapKroku.get(w.stepId);
      if (etapKroku_ === undefined)
        ost('nieznany-krok', `Wydatek „${w.id}”: nieznany krok „${w.stepId}”`);
      else if (etapKroku_ !== w.stageId) {
        ost(
          'krok-z-innego-etapu',
          `Wydatek „${w.id}”: krok „${w.stepId}” należy do etapu „${etapKroku_}”`,
        );
      }
    }
    if (w.itemId === undefined) bezPozycji++;
    else if (!znanePozycje.has(w.itemId)) {
      ost('nieznana-pozycja', `Wydatek „${w.id}”: nieznana pozycja „${w.itemId}”`);
    }
    const start = harmonogram?.etapy.find((e) => e.id === w.stageId)?.plan?.start;
    if (start !== undefined && w.date < start) {
      ost(
        'przed-planem',
        `Wydatek „${w.id}” z ${w.date} jest sprzed planowanego startu etapu (${start})`,
      );
    }
  }
  if (bezPozycji > 0) {
    ostrzezenia.push({
      rodzaj: 'bez-pozycji',
      komunikat: `${zLiczba(bezPozycji, ['wydatek', 'wydatki', 'wydatków'])} bez powiązania z pozycją kosztorysu`,
    });
  }

  const planKosztorysu = new Map(kosztorys.etapy.map((e) => [e.etap, e.bruttoGr]));
  const idProcesu = proces.etapy.map((e) => e.id);
  const kolejnosc = [
    ...(etapyList.length === 0
      ? idProcesu
      : [...etapyList, ...idProcesu.filter((e) => !etapyList.includes(e))]),
    ...[...wiersze.keys()].filter((e) => !znaneEtapy.has(e)),
    ...[...Object.keys(costs?.budget ?? {}), ...planKosztorysu.keys()].filter(
      (e) => !znaneEtapy.has(e) && !wiersze.has(e),
    ),
  ];

  const etapy: StanBudzetuEtapu[] = [];
  for (const etap of new Set(kolejnosc)) {
    const reczny = wartoscRekordu(costs?.budget, etap);
    const zKosztorysu = planKosztorysu.get(etap);
    const plan: PlanEtapu | null =
      reczny !== undefined
        ? { kwotaGr: reczny, zrodlo: 'reczny' }
        : zKosztorysu !== undefined && zKosztorysu > 0
          ? { kwotaGr: zKosztorysu, zrodlo: 'kosztorys' }
          : null;
    const w = wiersze.get(etap);
    if (plan === null && w === undefined) continue; // bez planu i bez wydatków
    if (w === undefined && etapyListSpozaProcesu.has(etap)) continue; // etap list: tylko z wydatkami
    let pozaEtapu = false;
    const pozaE = (gdzie: string) => {
      pozaEtapu = true;
      poza(etap)(gdzie);
    };
    const wydatkiGr = liczba(w?.wydatki ?? 0n, `wydatki etapu ${etap}`, pozaE);
    const stan = harmonogram?.etapy.find((e) => e.id === etap);
    const zakonczony =
      stan === undefined || (stan.obowiazujace === 0 && stan.pominiete === 0)
        ? null
        : stan.zrobione === stan.obowiazujace;
    const odchylenieGr =
      plan === null
        ? null
        : liczba(BigInt(wydatkiGr) - BigInt(plan.kwotaGr), `odchylenie etapu ${etap}`, pozaE);
    etapy.push({
      etap,
      znany: znaneEtapy.has(etap),
      plan,
      wydatkiGr,
      wydatkow: w?.ile ?? 0,
      zwrotow: w?.zwrotow ?? 0,
      odchylenieGr,
      odchylenieBp:
        plan === null || odchylenieGr === null || pozaEtapu
          ? null
          : odchylenieBp(odchylenieGr, plan.kwotaGr),
      zakonczony,
      niepelny: (w?.niepelny ?? false) || pozaEtapu,
    });
  }

  // Sumy na `bigint`: suma planów etapów (każdy ≤ 2⁵³ − 1) może wyjść poza zakres `number`.
  let pozaRazem = false;
  const pozaR = (gdzie: string) => {
    pozaRazem = true;
    poza(undefined)(gdzie);
  };
  const sumaPlanu = etapy.reduce((s, e) => s + BigInt(e.plan?.kwotaGr ?? 0), 0n);
  const sumaWydatkow = etapy.reduce((s, e) => s + BigInt(e.wydatkiGr), 0n);
  const planGr = liczba(sumaPlanu, 'plan razem', pozaR);
  const wydatkiGr = liczba(sumaWydatkow, 'wydatki razem', pozaR);
  const odchylenieRazemGr = liczba(sumaWydatkow - sumaPlanu, 'odchylenie razem', pozaR);
  return {
    etapy,
    razem: {
      planGr,
      wydatkiGr,
      odchylenieGr: odchylenieRazemGr,
      odchylenieBp: pozaRazem ? null : odchylenieBp(odchylenieRazemGr, planGr),
      niepelny: pozaRazem || etapy.some((e) => e.niepelny),
    },
    oszczednosci: etapy
      .flatMap((e) =>
        e.zakonczony === true && e.plan !== null && e.wydatkow > 0 && e.wydatkiGr < e.plan.kwotaGr
          ? [
              {
                etap: e.etap,
                planGr: e.plan.kwotaGr,
                wydatkiGr: e.wydatkiGr,
                oszczednoscGr: e.plan.kwotaGr - e.wydatkiGr,
              },
            ]
          : [],
      )
      .sort((a, b) => b.oszczednoscGr - a.oszczednoscGr),
    ostrzezenia,
  };
}
