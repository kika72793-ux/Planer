import { harmonogram, planPrzejsciemWPrzod, proceduraDomu } from '@/budowa/harmonogram';
import { operacjeZaplanuj } from '@/budowa/operacje';
import { krokiObowiazujace, type Proces } from '@/budowa/proces';
import type { DanePrzerw, PrzerwaObowiazujaca } from '@/budowa/przerwy';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Dane przerw technologicznych dla panelu „Plan budowy” (E22-01c, ADR-051 p. 6): leniwy `import()`
 * pliku `dane/budowa/przerwy.json` i `src/budowa/przerwy.ts` (nic nie wchodzi do JS startowego).
 * Przerwy liczą się do harmonogramu niezależnie od funkcji „Przerwy” — wyłączenie chowa tylko
 * interfejs. W trybie e2e test może podstawić dane przez `window.__PLANER_PRZERWY__ = { dane }`
 * (jak `__PLANER_LISTY__`). Błąd wczytania = brak przerw (harmonogram jak przed etapem).
 */

export interface PrzerwyUi {
  dane: DanePrzerw;
  obowiazujace: (projekt: Projekt) => Map<string, PrzerwaObowiazujaca>;
}

let pamiec: Promise<PrzerwyUi | null> | null = null;

async function zaladuj(proces: Proces): Promise<PrzerwyUi | null> {
  const m = await import('@/budowa/przerwy');
  const podmiana =
    import.meta.env.MODE === 'e2e'
      ? (window as unknown as { __PLANER_PRZERWY__?: { dane?: unknown } }).__PLANER_PRZERWY__?.dane
      : undefined;
  const w = await m.wczytajPrzerwy(
    podmiana === undefined
      ? () => import('@dane/budowa/przerwy.json')
      : () => Promise.resolve(podmiana),
    proces,
  );
  if (!w.ok) return null;
  const dane = w.wartosc;
  return { dane, obowiazujace: (p) => m.przerwyObowiazujace(dane, p) };
}

/** Dane przerw (jedno wczytanie na sesję, jeśli się udało); `null` — brak albo błąd. */
export function wczytajPrzerwyUi(proces: Proces): Promise<PrzerwyUi | null> {
  const p = (pamiec ??= zaladuj(proces));
  void p.then((w) => {
    if (w === null && pamiec === p) pamiec = null;
  });
  return p;
}

/**
 * „Zaplanuj od daty” z przerwami: `operacjeZaplanuj` (statusy, pozostałe pola kroków, jeden `batch`)
 * z datami planu przeliczonymi przejściem w przód uwzględniającym przerwy. Rezerwa pogodowa nie
 * jest zapisywana w datach kroków (harmonogram dolicza ją sam). Bez przerw — jak `operacjeZaplanuj`.
 */
export function operacjeZaplanujZPrzerwami(
  proces: Proces,
  projekt: Projekt,
  start: string,
  przerwy: ReadonlyMap<string, PrzerwaObowiazujaca> | undefined,
): Wynik<Operacja, string> {
  const baza = operacjeZaplanuj(proces, projekt, start);
  if (!baza.ok || baza.wartosc.type !== 'batch' || przerwy === undefined || przerwy.size === 0) {
    return baza;
  }
  const kroki = krokiObowiazujace(proces, proceduraDomu(projekt));
  const stan = new Map(harmonogram(proces, projekt, start).kroki.map((k) => [k.id, k.status]));
  const zapisy = projekt.construction?.steps ?? {};
  const pominiete = new Set([...stan].filter(([, s]) => s === 'skipped').map(([id]) => id));
  const zapisane = new Map<string, { start?: string; koniec?: string }>();
  for (const [id, s] of stan) {
    if (s !== 'done') continue;
    const z = zapisy[id];
    const s0 = z?.start ?? z?.planStart;
    const k0 = z?.end ?? z?.planEnd;
    if (s0 !== undefined || k0 !== undefined) {
      zapisane.set(id, {
        ...(s0 === undefined ? {} : { start: s0 }),
        ...(k0 === undefined ? {} : { koniec: k0 }),
      });
    }
  }
  const plan = planPrzejsciemWPrzod(kroki, start, zapisane, pominiete, { przerwy });
  if (plan.size !== kroki.length) return porazka('Nie da się wyliczyć planu (cykl zależności).');
  return sukces({
    ...baza.wartosc,
    ops: baza.wartosc.ops.map((op) => {
      const p = op.type === 'setConstructionStep' ? plan.get(op.stepId) : undefined;
      return op.type === 'setConstructionStep' && p && op.step !== null
        ? { ...op, step: { ...op.step, planStart: p.start, planEnd: p.koniec } }
        : op;
    }),
  });
}
