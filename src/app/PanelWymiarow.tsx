import { useId, useState } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import type { WymiarReczny } from '@/projekt/schemat';
import { formatujMDokladnie, parsujDlugosc } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { odlegloscDoPokazania } from '@/projekt/odleglosci';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';

/** Pierwszy wolny identyfikator „wymiar-N”. */
export function noweIdWymiaru(wymiary: readonly WymiarReczny[]): string {
  const zajete = new Set(wymiary.map((w) => w.id));
  let n = 1;
  while (zajete.has(`wymiar-${n}`)) n++;
  return `wymiar-${n}`;
}

/** Punkt „x;y” w metrach (jak w polach długości: „12,5;3”, „1250 cm;300 cm”). */
export function parsujPunkt(tekst: string): Wynik<Punkt> {
  const czesci = tekst.split(';');
  if (czesci.length !== 2) return porazka('Punkt to dwie współrzędne: x;y');
  const x = parsujDlugosc(czesci[0] ?? '');
  if (!x.ok) return x;
  const y = parsujDlugosc(czesci[1] ?? '');
  if (!y.ok) return y;
  return sukces([x.wartosc, y.wartosc]);
}

/**
 * Wymiary dodane ręcznie (E2-07): włączenie trybu dodawania (dwa kliknięcia na rzucie)
 * i lista z usuwaniem. Każda zmiana to jedna operacja.
 */
export function PanelWymiarow({
  wymiary,
  dodawanie,
  naDodawanie,
}: {
  wymiary: readonly WymiarReczny[];
  dodawanie: boolean;
  naDodawanie: (wlaczone: boolean) => void;
}) {
  const magazyn = useMagazyn();
  const idA = useId();
  const idB = useId();
  const [a, ustawA] = useState('');
  const [b, ustawB] = useState('');
  const [blad, ustawBlad] = useState<string | null>(null);
  /** Wymiar z klawiatury (E2-09: alternatywa dla dwóch kliknięć na rzucie). */
  const dodajZKlawiatury = () => {
    const pa = parsujPunkt(a);
    const pb = parsujPunkt(b);
    if (!pa.ok || !pb.ok) {
      ustawBlad(!pa.ok ? `Punkt A: ${pa.blad}` : !pb.ok ? `Punkt B: ${pb.blad}` : null);
      return;
    }
    const wynik = magazyn.getState().sprobuj({
      type: 'addDimension',
      dimension: { id: noweIdWymiaru(wymiary), a: pa.wartosc, b: pb.wartosc },
    });
    ustawBlad(wynik.ok ? null : opisBledu(wynik.blad));
    if (wynik.ok) {
      ustawA('');
      ustawB('');
    }
  };
  return (
    <section aria-label="Wymiary" className="rounded border border-stone-200 bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">Wymiary</h2>
        <button
          type="button"
          aria-pressed={dodawanie}
          className="rounded border border-stone-300 px-2 py-1 text-sm hover:bg-stone-100 aria-pressed:border-rose-600 aria-pressed:bg-rose-50"
          onClick={() => naDodawanie(!dodawanie)}
        >
          Dodaj wymiar
        </button>
      </div>
      {dodawanie && (
        <p className="mb-2 text-sm text-rose-800" role="status">
          Kliknij dwa punkty na rzucie (przyciąganie do narożników, inaczej 1 cm). Esc kończy.
        </p>
      )}
      <form
        className="mb-2 grid grid-cols-[1fr_1fr_auto] items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          dodajZKlawiatury();
        }}
      >
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={idA} className="text-xs text-stone-600">
            Punkt A (x;y)
          </label>
          <input
            id={idA}
            className="min-w-0 rounded border border-stone-300 px-2 py-1 font-mono text-sm"
            value={a}
            placeholder="0;0"
            onChange={(e) => ustawA(e.target.value)}
          />
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={idB} className="text-xs text-stone-600">
            Punkt B (x;y)
          </label>
          <input
            id={idB}
            className="min-w-0 rounded border border-stone-300 px-2 py-1 font-mono text-sm"
            value={b}
            placeholder="4;0"
            onChange={(e) => ustawB(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="rounded border border-stone-300 px-2 py-1 text-sm hover:bg-stone-100"
        >
          Dodaj
        </button>
      </form>
      {blad && (
        <p role="alert" className="mb-2 text-sm text-red-700">
          {blad}
        </p>
      )}
      {wymiary.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {wymiary.map((w) => (
            <li key={w.id} className="flex items-center justify-between gap-2">
              <span>
                {w.id}:{' '}
                {formatujMDokladnie(
                  odlegloscDoPokazania(Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])),
                )}
              </span>
              <button
                type="button"
                aria-label={`Usuń ${w.id}`}
                className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-100"
                onClick={() => {
                  const wynik = magazyn.getState().sprobuj({ type: 'removeDimension', id: w.id });
                  if (!wynik.ok) console.warn(opisBledu(wynik.blad));
                }}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
