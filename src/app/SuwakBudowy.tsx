import { useEffect, useId, useMemo, useState } from 'react';
import { dataZNumeru, numerDnia } from '@/budowa/daty';
import { harmonogram } from '@/budowa/harmonogram';
import type { Model3d } from '@/budowa/model3d';
import { widokBudowyNaDzien, type TrybBudowy, type WidokBudowy } from '@/budowa/model3dWCzasie';
import type { Proces } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { sukces, type Wynik } from '@/wspolne/wynik';
import { wczytajModelBudowy, wczytajProcesBudowy } from './daneBudowy';
import { dzisiaj } from './dzien';
import type { ParametryFundamentu } from './Widok3D';

/**
 * Suwak „na dzień” w widoku 3D (E16-03c, ADR-041): wybór dnia budowy, przyciski „poprzedni / następny
 * etap”, przełącznik plan / faktycznie i nazwa etapu na dzień. Widok liczy `widokBudowyNaDzien`
 * (`src/budowa`) i podaje go scenie przez `naWidok`; to ustawienie widoku, nie projektu. Doczytywany
 * leniwie, tylko gdy projekt ma plan budowy (proces i model 3D z `dane/budowa`).
 */

/** Cele dotyku ≥ 44 px na telefonie (E16-05). */
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

interface Dane {
  proces: Proces;
  model: Model3d;
}

/** Proces i model 3D (`daneBudowy`): model sprawdzony względem procesu; błąd → komunikat i ponowienie. */
async function wczytajDane(): Promise<Wynik<Dane, string[]>> {
  const proces = await wczytajProcesBudowy();
  if (!proces.ok) return proces;
  const model = await wczytajModelBudowy(proces.wartosc);
  return model.ok ? sukces({ proces: proces.wartosc, model: model.wartosc }) : model;
}

const FORMAT = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const opisDnia = (numer: number) => FORMAT.format(new Date(numer * 86_400_000));

/** Dni (numery), po których zmienia się bieżący etap: koniec ostatniego kroku etapów 0…i (rosnąco). */
function przejscia(proces: Proces, projekt: Projekt, tryb: TrybBudowy, dzis: string): number[] {
  const h = harmonogram(proces, projekt, dzis);
  const wynik = new Set<number>();
  let maks = -Infinity;
  for (const e of proces.etapy) {
    const kroki = h.kroki.filter((k) => k.etapId === e.id && k.status !== 'skipped');
    if (kroki.length === 0) continue;
    let kompletny = true;
    for (const k of kroki) {
      const koniec = tryb === 'plan' ? k.plan?.koniec : k.koniec;
      const n = koniec ? numerDnia(koniec) : null;
      if (n === null) kompletny = false;
      else maks = Math.max(maks, n);
    }
    if (!kompletny) break;
    wynik.add(maks);
  }
  return [...wynik].sort((a, b) => a - b);
}

export function SuwakBudowy({
  projekt,
  naWidok,
}: {
  projekt: Projekt;
  /** Widok budowy dla sceny (null — pełny dom) i parametry fundamentu z modelu. */
  naWidok: (v: { widok: WidokBudowy; fundament: ParametryFundamentu } | null) => void;
}) {
  const [dane, ustawDane] = useState<Wynik<Dane, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  // Jedyny odczyt „dziś” suwaka (przekazywany w dół).
  const dzis = dzisiaj();
  useEffect(() => {
    let zywy = true;
    void wczytajDane().then((d) => {
      if (zywy) ustawDane(d);
    });
    return () => {
      zywy = false;
    };
  }, [proba]);
  if (!dane) return null;
  if (!dane.ok) {
    return (
      <div
        role="alert"
        className="flex shrink-0 flex-wrap items-center gap-2 border-t border-obramowanie bg-powierzchnia p-2 text-sm text-blad"
      >
        <span>Nie udało się wczytać danych budowy na dzień.</span>
        <Przycisk
          className={DOTYK}
          onClick={() => {
            ustawDane(null);
            ustawProbe((p) => p + 1);
          }}
        >
          Spróbuj ponownie
        </Przycisk>
      </div>
    );
  }
  return <Suwak dane={dane.wartosc} dzis={dzis} projekt={projekt} naWidok={naWidok} />;
}

function Suwak({
  dane,
  dzis,
  projekt,
  naWidok,
}: {
  dane: Dane;
  dzis: string;
  projekt: Projekt;
  naWidok: (v: { widok: WidokBudowy; fundament: ParametryFundamentu } | null) => void;
}) {
  const { proces, model } = dane;
  const idSuwaka = useId();
  const [tryb, ustawTryb] = useState<TrybBudowy>('plan');

  // Zakres dni: plany i fakty wszystkich kroków (jak oś czasu).
  const zakres = useMemo(() => {
    const dni: number[] = [];
    for (const k of harmonogram(proces, projekt, dzis).kroki) {
      for (const d of [k.plan?.start, k.plan?.koniec, k.start, k.koniec]) {
        const n = d ? numerDnia(d) : null;
        if (n !== null) dni.push(n);
      }
    }
    return dni.length > 0 ? { od: Math.min(...dni), doDnia: Math.max(...dni) } : null;
  }, [proces, projekt, dzis]);
  const [wybrany, ustawWybrany] = useState<number | null>(null);
  const dzisN = numerDnia(dzis) as number;
  const dzien = zakres ? Math.min(zakres.doDnia, Math.max(zakres.od, wybrany ?? dzisN)) : null;

  const widok = useMemo(
    () =>
      dzien === null ? null : widokBudowyNaDzien(proces, model, projekt, dataZNumeru(dzien), tryb),
    [proces, model, projekt, dzien, tryb],
  );
  const fundament = useMemo<ParametryFundamentu>(
    () => ({
      odsadzkaMm: model.fundament.odsadzkaMm,
      wysokoscNadTerenemMm: model.fundament.wysokoscNadTerenemMm,
    }),
    [model],
  );
  // Domyślnie (suwak nietknięty) scena pokazuje pełny dom; widok „na dzień” zaczyna się od pierwszego
  // ruchu suwaka albo przycisku etapu — jedno źródło prawdy, hak testowy `ustawDzienBudowy` nie jest
  // nadpisywany na starcie.
  const aktywny = wybrany !== null;
  useEffect(() => {
    naWidok(aktywny && widok ? { widok, fundament } : null);
  }, [aktywny, widok, fundament, naWidok]);
  useEffect(() => () => naWidok(null), [naWidok]);

  const dniPrzejsc = useMemo(
    () => przejscia(proces, projekt, tryb, dzis),
    [proces, projekt, tryb, dzis],
  );
  if (!zakres || dzien === null || !widok) return null;
  const etap = proces.etapy.find((e) => e.id === widok.etapId)?.nazwa ?? widok.etapId;
  const tekst = `${opisDnia(dzien)} — ${etap}`;
  const nastepny = dniPrzejsc.find((d) => d > dzien);
  const poprzedni = [...dniPrzejsc].reverse().find((d) => d < dzien);

  return (
    <div
      role="group"
      aria-label="Budowa na dzień"
      data-testid="suwak-budowy"
      className="flex shrink-0 flex-col gap-1 border-t border-obramowanie bg-powierzchnia p-2 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={idSuwaka} className="font-medium">
          Dzień budowy
        </label>
        <span
          data-testid="opis-dnia-budowy"
          aria-hidden="true"
          className="text-xs text-tekst-slaby"
        >
          {tekst}
        </span>
      </div>
      <input
        id={idSuwaka}
        type="range"
        min={zakres.od}
        max={zakres.doDnia}
        step={1}
        value={dzien}
        data-dzien={dataZNumeru(dzien)}
        data-od={dataZNumeru(zakres.od)}
        data-do={dataZNumeru(zakres.doDnia)}
        aria-valuetext={tekst}
        onChange={(e) => ustawWybrany(Number(e.target.value))}
        className="w-full max-sm:min-h-11"
      />
      <div className="flex flex-wrap items-center gap-1">
        <Przycisk
          className={DOTYK}
          rozmiar="xs"
          disabled={poprzedni === undefined && dzien === zakres.od}
          onClick={() => ustawWybrany(poprzedni ?? zakres.od)}
        >
          Poprzedni etap
        </Przycisk>
        <Przycisk
          className={DOTYK}
          rozmiar="xs"
          disabled={nastepny === undefined && dzien === zakres.doDnia}
          onClick={() => ustawWybrany(nastepny ?? zakres.doDnia)}
        >
          Następny etap
        </Przycisk>
        <span role="group" aria-label="Źródło dat" className="ml-auto flex gap-1">
          {(['plan', 'faktyczny'] as const).map((t) => (
            <Przycisk
              className={DOTYK}
              key={t}
              rozmiar="xs"
              aria-pressed={tryb === t}
              onClick={() => ustawTryb(t)}
            >
              {t === 'plan' ? 'Plan' : 'Faktycznie'}
            </Przycisk>
          ))}
        </span>
      </div>
    </div>
  );
}
