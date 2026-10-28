import { useId, useState } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import { formatujM } from '@/wspolne/jednostki';
import { utworzMigawke } from '@/zapis/autozapis';
import {
  dodajKlik,
  dodajWpis,
  KROK_PRZYCIAGANIA,
  KROK_PRZYCIAGANIA_DOKLADNY,
  parsujWpis,
  przyciagnij,
  zakonczRysowanie,
} from '@/widok2d/rysowanie';
import type { TrybRysowania } from '@/widok2d/Rzut';
import { useMagazyn } from './kontekst';

export interface StanRysowania {
  punkty: Punkt[];
  kursor: Punkt | null;
}

const krok = (dokladnie: boolean) => (dokladnie ? KROK_PRZYCIAGANIA_DOKLADNY : KROK_PRZYCIAGANIA);

/** Tryb rysowania dla rzutu: kliknięcia i kursor z przyciąganiem do siatki 5 cm (Shift: 1 cm). */
export function trybRysowania(
  stan: StanRysowania,
  ustaw: (f: (s: StanRysowania | null) => StanRysowania | null) => void,
): TrybRysowania {
  return {
    punkty: stan.punkty,
    kursor: stan.kursor,
    naKlik: (p, dokladnie) =>
      ustaw((s) => s && { ...s, punkty: dodajKlik(s.punkty, przyciagnij(p, krok(dokladnie))) }),
    naKursor: (p, dokladnie) =>
      ustaw((s) => s && { ...s, kursor: p && przyciagnij(p, krok(dokladnie)) }),
  };
}

/**
 * Panel rysowania granicy (E1-07): wpisy z klawiatury („x;y”, „długość”, „długość<kąt”),
 * cofnięcie punktu, zakończenie (jedna operacja setBoundary — można ją cofnąć) i anulowanie.
 * Przed zastąpieniem granicy tworzymy migawkę projektu (CLAUDE.md: akcja nadpisująca projekt).
 */
export function PanelRysowania({
  stan,
  ustaw,
}: {
  stan: StanRysowania;
  ustaw: (f: (s: StanRysowania | null) => StanRysowania | null) => void;
}) {
  const magazyn = useMagazyn();
  const id = useId();
  const [tekst, ustawTekst] = useState('');
  const [blad, ustawBlad] = useState<string | null>(null);

  const dodaj = () => {
    const wpis = parsujWpis(tekst);
    if (!wpis.ok) {
      ustawBlad(wpis.blad);
      return;
    }
    const wynik = dodajWpis(stan.punkty, wpis.wartosc);
    if (!wynik.ok) {
      ustawBlad(wynik.blad);
      return;
    }
    ustaw((s) => s && { ...s, punkty: wynik.wartosc });
    ustawTekst('');
    ustawBlad(null);
  };

  const [zapisuje, ustawZapisuje] = useState(false);

  const zakoncz = async () => {
    const granica = zakonczRysowanie(stan.punkty);
    if (!granica.ok) {
      ustawBlad(granica.blad);
      return;
    }
    ustawZapisuje(true);
    const kopia = await utworzMigawke(
      magazyn.getState().historia.projekt,
      'przed-rysowaniem-granicy',
    );
    ustawZapisuje(false);
    if (
      !kopia.ok &&
      !window.confirm(
        `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
          'Nową granicę można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
      )
    ) {
      return;
    }
    if (!magazyn.getState().wykonaj({ type: 'setBoundary', boundary: granica.wartosc })) {
      const b = magazyn.getState().ostatniBlad;
      ustawBlad(b ? b.komunikaty.join('; ') : 'Granica odrzucona');
      return;
    }
    ustaw(() => null);
  };

  const ostatni = stan.punkty.at(-1);

  return (
    <section
      aria-label="Rysowanie granicy"
      className="rounded border border-sky-200 bg-sky-50 p-4 text-sky-950"
    >
      <h2 className="mb-1 font-semibold">Rysowanie granicy</h2>
      <p className="mb-3 text-sm">
        Klikaj narożniki na rzucie (przyciąganie 5 cm, z Shiftem 1 cm) albo wpisuj: punkt{' '}
        <code>x;y</code>, bok <code>15&lt;90</code> (kąt od osi x, przeciwnie do zegara: 0 — w
        prawo, 90 — w górę) albo samo <code>15</code> (skręt o 90° w lewo od poprzedniego boku,
        pierwszy w prawo). Enter dodaje wpis, Enter na pustym polu kończy granicę.
      </p>
      <p className="mb-2 text-sm" data-testid="liczba-punktow">
        Narożniki: {stan.punkty.length}
        {ostatni && ` · ostatni: ${formatujM(ostatni[0])}; ${formatujM(ostatni[1])}`}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={id} className="text-sm">
            Wpis z klawiatury
          </label>
          <input
            id={id}
            className="rounded border border-sky-300 bg-white px-2 py-1 font-mono"
            value={tekst}
            aria-invalid={blad !== null}
            onChange={(e) => ustawTekst(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (tekst.trim() === '' && stan.punkty.length >= 3) void zakoncz();
                else dodaj();
              }
              // Escape: najpierw czyści wpis, dopiero na pustym polu anuluje rysowanie.
              if (e.key === 'Escape') {
                e.preventDefault();
                if (tekst !== '' || blad !== null) {
                  ustawTekst('');
                  ustawBlad(null);
                } else ustaw(() => null);
              }
              // Ctrl+Z na pustym polu cofa ostatni narożnik (w tekście działa zwykłe cofanie).
              if (
                (e.ctrlKey || e.metaKey) &&
                e.key.toLowerCase() === 'z' &&
                !e.shiftKey &&
                tekst === ''
              ) {
                e.preventDefault();
                ustaw((s) => s && { ...s, punkty: s.punkty.slice(0, -1) });
              }
            }}
          />
        </div>
        <button
          type="button"
          className="rounded border border-sky-300 bg-white px-3 py-1.5 text-sm"
          disabled={stan.punkty.length === 0}
          onClick={() => ustaw((s) => s && { ...s, punkty: s.punkty.slice(0, -1) })}
        >
          Cofnij punkt
        </button>
        <button
          type="button"
          className="rounded border border-sky-700 bg-sky-700 px-3 py-1.5 text-sm text-white disabled:opacity-40"
          disabled={stan.punkty.length < 3 || zapisuje}
          onClick={() => void zakoncz()}
        >
          Zakończ granicę
        </button>
        <button
          type="button"
          className="rounded border border-sky-300 bg-white px-3 py-1.5 text-sm"
          onClick={() => ustaw(() => null)}
        >
          Anuluj
        </button>
      </div>
      {blad && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {blad}
        </p>
      )}
    </section>
  );
}
