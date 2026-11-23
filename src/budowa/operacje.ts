import type { Operacja, OperacjaPojedyncza, Projekt } from '@/projekt/schemat';
import { MAKS_OPERACJI_ZBIORCZEJ, type KrokBudowy } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { poprawnaData } from './daty';
import {
  harmonogram,
  planPrzejsciemWPrzod,
  proceduraDomu,
  type OpcjeHarmonogramu,
} from './harmonogram';
import { krokiObowiazujace, wszystkieKroki, type Proces } from './proces';
import type { StatusKroku } from './blokery';

/**
 * Operacje budowy złożone z danych procesu (E16-02a, ADR-041): widok ich nie składa sam.
 * Każda zwraca jedną operację `batch` — jedno „cofnij” cofa całość.
 */

const BRAK_PLANU = 'Najpierw utwórz plan budowy.';

const batch = (ops: OperacjaPojedyncza[]): Operacja => ({ type: 'batch', ops });

/**
 * „Zaplanuj od daty”: `setConstructionPlan` + `setConstructionStep` dla każdego obowiązującego
 * kroku niezrobionego i niepominiętego (daty planu przejściem w przód, czas `max`). Pozostałe
 * pola kroków (status, wykonawca, notatki…) zostają; kroki zrobione i pominięte bez zmian.
 * `opcje.przerwy` (E22-01d): daty planu z przerwami technologicznymi. `opcje.rezerwaDni` nie
 * wpływa na zapisane daty (rezerwę dolicza harmonogram) — bez `opcje` wynik jak przed E22-01.
 */
export type OpcjeZaplanowania = Pick<OpcjeHarmonogramu, 'przerwy' | 'rezerwaDni'>;

/** Harmonogram z przerwami i rezerwą (jedno miejsce dla widoków; bez opcji — jak `harmonogram`). */
export function harmonogramZOpcjami(
  proces: Proces,
  projekt: Projekt,
  dzis: string,
  opcje: OpcjeZaplanowania = {},
) {
  return harmonogram(proces, projekt, dzis, opcje);
}

export function operacjeZaplanuj(
  proces: Proces,
  projekt: Projekt,
  start: string,
  opcje: OpcjeZaplanowania = {},
): Wynik<Operacja, string> {
  if (!poprawnaData(start)) return porazka('Niepoprawna data początku (RRRR-MM-DD).');
  const procedura = proceduraDomu(projekt);
  const kroki = krokiObowiazujace(proces, procedura);
  const stan = new Map(harmonogram(proces, projekt, start).kroki.map((k) => [k.id, k.status]));
  const zapisy = projekt.construction?.steps ?? {};
  const pominiete = new Set([...stan].filter(([, s]) => s === 'skipped').map(([id]) => id));
  // Kroki zrobione mają swoje faktyczne daty (zapis albo plan z harmonogramu); zależne liczą od nich.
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
  const plan = planPrzejsciemWPrzod(
    kroki,
    start,
    zapisane,
    pominiete,
    opcje.przerwy !== undefined && opcje.przerwy.size > 0 ? { przerwy: opcje.przerwy } : {},
  );
  if (plan.size !== kroki.length) return porazka('Nie da się wyliczyć planu (cykl zależności).');
  const ops: OperacjaPojedyncza[] = [
    { type: 'setConstructionPlan', plan: { processId: proces.id, start } },
  ];
  for (const k of kroki) {
    const status = stan.get(k.id);
    if (status === 'done' || status === 'skipped') continue;
    const p = plan.get(k.id) as { start: string; koniec: string };
    const zapis = zapisy[k.id];
    ops.push({
      type: 'setConstructionStep',
      stepId: k.id,
      step: { ...zapis, status: stan.get(k.id) ?? 'todo', planStart: p.start, planEnd: p.koniec },
    });
  }
  if (ops.length > MAKS_OPERACJI_ZBIORCZEJ) return porazka('Za dużo kroków na jedną operację.');
  return sukces(batch(ops));
}

/**
 * Zmiana statusu kroku: `setConstructionStep` (+ `setChecklistStep`, gdy krok jest krokiem listy
 * kontrolnej i jej stan się zmienia) w jednym `batch`. Daty faktyczne: „w trakcie” ustawia
 * `start` (jeśli brak), „zrobione” — `end` i `start`, „do zrobienia” czyści oba.
 */
export function operacjeStatusuKroku(
  proces: Proces,
  projekt: Projekt,
  krokId: string,
  status: StatusKroku,
  dzis: string,
): Wynik<Operacja, string> {
  if (!projekt.construction) return porazka(BRAK_PLANU);
  const krok = wszystkieKroki(proces).find((k) => k.id === krokId);
  if (!krok) return porazka(`Nie ma kroku „${krokId}”.`);
  if (!poprawnaData(dzis)) return porazka('Niepoprawna data (RRRR-MM-DD).');
  const { start: _s, end: _e, ...reszta } = projekt.construction.steps[krokId] ?? {};
  const nowy: KrokBudowy = { ...reszta, status };
  const stary = projekt.construction.steps[krokId];
  if (status === 'doing') nowy.start = stary?.start ?? dzis;
  if (status === 'done') {
    nowy.start = stary?.start ?? dzis;
    nowy.end = dzis < nowy.start ? nowy.start : dzis;
  }
  if (status === 'skipped') {
    if (stary?.start !== undefined) nowy.start = stary.start;
    if (stary?.end !== undefined) nowy.end = stary.end;
  }
  const ops: OperacjaPojedyncza[] = [];
  if (krok.listaKontrolna !== undefined) {
    const bylo = (projekt.checklist ?? []).includes(krok.listaKontrolna);
    if (bylo !== (status === 'done')) {
      ops.push({ type: 'setChecklistStep', step: krok.listaKontrolna, done: status === 'done' });
    }
  }
  ops.push({ type: 'setConstructionStep', stepId: krokId, step: nowy });
  return sukces(batch(ops));
}
