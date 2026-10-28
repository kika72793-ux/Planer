import type { WymiarReczny } from '@/projekt/schemat';
import { formatujMDokladnie } from '@/wspolne/jednostki';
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
