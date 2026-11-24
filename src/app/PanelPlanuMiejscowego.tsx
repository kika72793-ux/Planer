import { useId, useState } from 'react';
import { opisyBokow } from '@/geometria/kierunki';
import type { PlanMiejscowy } from '@/projekt/schemat';
import {
  formatujIntensywnosc,
  formatujProcent,
  parsujIntensywnosc,
  parsujProcent,
  porownajZPlanem,
  UWAGI,
  type StatusPorownania,
  type WynikPorownania,
} from '@/reguly/wskazniki';
import { formatujKat, formatujMDokladnie, parsujDlugosc, parsujKat } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { Pojecie } from './PojecieLeniwe';
import { useMagazyn, useProjekt } from './kontekst';
import { PrzyciskPomocy } from './PrzyciskPomocy';

/** Pola liczbowe planu (bez linii zabudowy). */
type PoleLiczbowePlanu =
  | 'maxCoverage'
  | 'minBiological'
  | 'minIntensity'
  | 'maxIntensity'
  | 'maxHeight'
  | 'minRoofPitch'
  | 'maxRoofPitch';

interface Format {
  doEdycji: (v: number) => string;
  pokaz: (v: number) => string;
  parsuj: (t: string) => Wynik<number>;
}

const PROCENT: Format = {
  doEdycji: (v) => formatujProcent(v).replace(' %', ''),
  pokaz: formatujProcent,
  parsuj: parsujProcent,
};
const INTENSYWNOSC: Format = {
  doEdycji: formatujIntensywnosc,
  pokaz: formatujIntensywnosc,
  parsuj: parsujIntensywnosc,
};
const DLUGOSC: Format = {
  doEdycji: (v) => formatujMDokladnie(v).replace(' m', ''),
  pokaz: formatujMDokladnie,
  parsuj: (t) => parsujDlugosc(t),
};
const KAT: Format = {
  doEdycji: (v) => formatujKat(v).replace('°', ''),
  pokaz: formatujKat,
  parsuj: parsujKat,
};

const POLA: { klucz: PoleLiczbowePlanu; etykieta: string; format: Format }[] = [
  { klucz: 'maxCoverage', etykieta: 'Maks. powierzchnia zabudowy [%]', format: PROCENT },
  {
    klucz: 'minBiological',
    etykieta: 'Min. powierzchnia biologicznie czynna [%]',
    format: PROCENT,
  },
  { klucz: 'minIntensity', etykieta: 'Min. intensywność zabudowy', format: INTENSYWNOSC },
  { klucz: 'maxIntensity', etykieta: 'Maks. intensywność zabudowy', format: INTENSYWNOSC },
  { klucz: 'maxHeight', etykieta: 'Maks. wysokość budynku [m]', format: DLUGOSC },
  { klucz: 'minRoofPitch', etykieta: 'Min. kąt nachylenia dachu [°]', format: KAT },
  { klucz: 'maxRoofPitch', etykieta: 'Maks. kąt nachylenia dachu [°]', format: KAT },
];

const STATUS: Record<StatusPorownania, string> = {
  spelnia: 'spełnia',
  'nie-spelnia': 'nie spełnia',
  'wymaga-sprawdzenia': 'wymaga sprawdzenia',
  'brak-danych': 'brak danych',
};

const KOLOR: Record<StatusPorownania, string> = {
  spelnia: 'text-sukces',
  'nie-spelnia': 'font-semibold text-blad',
  'wymaga-sprawdzenia': 'text-ostrzezenie',
  'brak-danych': 'text-tekst-slaby',
};

/**
 * Pole tekstowe z wartością opcjonalną: puste = plan nie ustala wartości. Zatwierdza Enterem
 * albo po wyjściu z pola, Escape porzuca zmianę.
 */
function PoleOpcjonalne({
  etykieta,
  wartosc,
  format,
  naZatwierdz,
}: {
  etykieta: string;
  wartosc: number | undefined;
  format: Format;
  naZatwierdz: (v: number | undefined) => string | null;
}) {
  const id = useId();
  const [tekst, ustawTekst] = useState<string | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const biezacy = wartosc === undefined ? '' : format.doEdycji(wartosc);

  const zatwierdz = () => {
    if (tekst === null) return;
    const t = tekst.trim();
    let nowa: number | undefined;
    if (t !== '') {
      const w = format.parsuj(t);
      if (!w.ok) {
        ustawBlad(w.blad);
        return;
      }
      nowa = w.wartosc;
    }
    const odrzucenie = nowa === wartosc ? null : naZatwierdz(nowa);
    if (odrzucenie) {
      ustawBlad(odrzucenie);
      return;
    }
    ustawTekst(null);
    ustawBlad(null);
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-tekst-slaby">
        {etykieta}
      </label>
      <input
        id={id}
        inputMode="decimal"
        placeholder="nie ustala"
        className="w-full min-w-0 rounded-pole border border-obramowanie-mocne px-2 py-1 tabular-nums aria-invalid:border-blad"
        value={tekst ?? biezacy}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-blad` : undefined}
        onChange={(e) => ustawTekst(e.target.value)}
        onBlur={zatwierdz}
        onKeyDown={(e) => {
          if (e.key === 'Enter') zatwierdz();
          if (e.key === 'Escape') {
            ustawTekst(null);
            ustawBlad(null);
          }
        }}
      />
      {blad && (
        <p id={`${id}-blad`} role="alert" className="text-sm text-blad">
          {blad}
        </p>
      )}
    </div>
  );
}

function bezPola<K extends keyof PlanMiejscowy>(plan: PlanMiejscowy, klucz: K): PlanMiejscowy {
  return Object.fromEntries(Object.entries(plan).filter(([k]) => k !== klucz)) as PlanMiejscowy;
}

/**
 * Plan miejscowy / WZ (E4-08, ADR-030): wartości z wypisu zapisane w projekcie (operacja
 * `setLocalPlan` — jedna zmiana = jedno „cofnij”) i tabela wskaźników projektu.
 */
export function PanelPlanuMiejscowego() {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const dzialka = projekt.site;
  const plan = dzialka.rules.local;
  const n = dzialka.boundary.length;
  const nazwy = opisyBokow(dzialka.boundary, dzialka.north, dzialka.road?.edge);
  const [blad, ustawBlad] = useState<string | null>(null);
  const idRodzaju = useId();
  const idNumeru = useId();
  const idDaty = useId();
  const [numer, ustawNumer] = useState<string | null>(null);

  const ustawPlan = (nowy: PlanMiejscowy | null): string | null => {
    const w = magazyn.getState().sprobuj({ type: 'setLocalPlan', plan: nowy });
    const komunikat = w.ok ? null : opisBledu(w.blad);
    ustawBlad(komunikat);
    return komunikat;
  };

  const nazwaBoku = (bok: number) =>
    `bok ${bok + 1}–${((bok + 1) % n) + 1} (${nazwy[bok]?.nazwa ?? ''})`;

  const opisWiersza = (w: WynikPorownania): string => {
    const obiekt = w.obiektId ? ` (${w.obiektId})` : '';
    switch (w.klucz) {
      case 'zabudowa':
        return 'Powierzchnia zabudowy';
      case 'biologicznie-czynna':
        return 'Powierzchnia biologicznie czynna';
      case 'intensywnosc':
        return 'Intensywność zabudowy';
      case 'wysokosc':
        return `Wysokość budynku${obiekt}`;
      case 'kat-dachu':
        return `Kąt nachylenia dachu${obiekt}`;
      case 'linia-zabudowy':
        return `Linia zabudowy — ${nazwaBoku(w.bok ?? 0)}${obiekt}`;
    }
  };

  const pokaz = (w: WynikPorownania, v: number): string => {
    if (w.jednostka === 'mm') return formatujMDokladnie(v);
    if (w.jednostka === 'setne-stopnia') return formatujKat(v);
    return w.klucz === 'intensywnosc' ? formatujIntensywnosc(v) : formatujProcent(v);
  };

  const progPlanu = (w: WynikPorownania): string => {
    if (w.min !== undefined && w.max !== undefined)
      return `${pokaz(w, w.min)} – ${pokaz(w, w.max)}`;
    if (w.min !== undefined) return `≥ ${pokaz(w, w.min)}`;
    if (w.max !== undefined) return `≤ ${pokaz(w, w.max)}`;
    return '—';
  };

  const wyniki = porownajZPlanem(projekt);

  return (
    <section
      aria-labelledby={`${idRodzaju}-naglowek`}
      className="mt-4 border-t border-obramowanie pt-3"
      data-testid="plan-miejscowy"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 id={`${idRodzaju}-naglowek`} className="mr-auto font-semibold">
          Plan miejscowy / WZ
        </h3>
        <PrzyciskPomocy panel="plan-miejscowy" tytul="Plan miejscowy i warunki zabudowy" />
      </div>
      <p className="mb-2 text-sm text-tekst-slaby">
        Wartości z wypisu MPZP albo decyzji WZ — obowiązują tylko w tym projekcie.
      </p>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="slowniczek">
        Pojęcia: <Pojecie id="mpzp">MPZP</Pojecie>, <Pojecie id="wz">WZ</Pojecie>,{' '}
        <Pojecie id="linia-zabudowy">linia zabudowy</Pojecie>,{' '}
        <Pojecie id="powierzchnia-zabudowy">powierzchnia zabudowy</Pojecie>,{' '}
        <Pojecie id="intensywnosc-zabudowy">intensywność zabudowy</Pojecie>,{' '}
        <Pojecie id="powierzchnia-biologicznie-czynna">powierzchnia biologicznie czynna</Pojecie>,{' '}
        <Pojecie id="nmt">NMT</Pojecie>
      </p>
      <div className="mb-3 flex flex-col gap-1">
        <label htmlFor={idRodzaju} className="text-sm">
          Rodzaj ustaleń
        </label>
        <select
          id={idRodzaju}
          className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
          value={plan?.kind ?? ''}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '') ustawPlan(null);
            else if (v === 'MPZP' || v === 'WZ')
              ustawPlan(
                plan ? { ...plan, kind: v } : { kind: v, reference: '', buildingLines: [] },
              );
          }}
        >
          <option value="">brak (nie wpisano)</option>
          <option value="MPZP">MPZP — plan miejscowy</option>
          <option value="WZ">WZ — decyzja o warunkach zabudowy</option>
        </select>
      </div>
      {blad && (
        <p role="alert" className="mb-2 text-sm text-blad">
          {blad}
        </p>
      )}
      {plan && (
        <div className="mb-3 grid grid-cols-2 gap-2">
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor={idNumeru} className="text-sm text-tekst-slaby">
              Numer uchwały / decyzji
            </label>
            <input
              id={idNumeru}
              className="rounded-pole border border-obramowanie-mocne px-2 py-1"
              maxLength={200}
              value={numer ?? plan.reference}
              onChange={(e) => ustawNumer(e.target.value)}
              onBlur={() => {
                if (numer !== null && numer.trim() !== plan.reference) {
                  ustawPlan({ ...plan, reference: numer.trim() });
                }
                ustawNumer(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <label htmlFor={idDaty} className="text-sm text-tekst-slaby">
              Data uchwały / decyzji
            </label>
            {/* Zatwierdzenie na blur / Enter: wpisywanie roku z klawiatury daje po drodze
                poprawne daty (0002-…, 0020-…), a każda zmiana to osobne „cofnij” (ADR-030). */}
            <input
              key={plan.date ?? ''}
              id={idDaty}
              type="date"
              className="rounded-pole border border-obramowanie-mocne px-2 py-1"
              defaultValue={plan.date ?? ''}
              onBlur={(e) => {
                const v = e.target.value;
                if (v === (plan.date ?? '')) return;
                ustawPlan(v === '' ? bezPola(plan, 'date') : { ...plan, date: v });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }}
            />
          </div>
          {POLA.map(({ klucz, etykieta, format }) => (
            <PoleOpcjonalne
              key={klucz}
              etykieta={etykieta}
              wartosc={plan[klucz]}
              format={format}
              naZatwierdz={(v) =>
                ustawPlan(v === undefined ? bezPola(plan, klucz) : { ...plan, [klucz]: v })
              }
            />
          ))}
          <fieldset className="col-span-2 grid grid-cols-2 gap-2">
            <legend className="mb-1 text-sm">Linie zabudowy — odległość od boku działki</legend>
            {dzialka.boundary.map((_, bok) => {
              const linia = plan.buildingLines.find((l) => l.edge === bok);
              return (
                <PoleOpcjonalne
                  key={bok}
                  etykieta={`Linia od boku ${bok + 1}–${((bok + 1) % n) + 1} (${nazwy[bok]?.nazwa ?? ''}) [m]`}
                  wartosc={linia?.distance}
                  format={DLUGOSC}
                  naZatwierdz={(v) => {
                    const inne = plan.buildingLines.filter((l) => l.edge !== bok);
                    const linie =
                      v === undefined
                        ? inne
                        : [...inne, { edge: bok, distance: v }].sort((a, b) => a.edge - b.edge);
                    return ustawPlan({ ...plan, buildingLines: linie });
                  }}
                />
              );
            })}
          </fieldset>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="tabela-wskaznikow">
          <caption className="mb-1 text-left font-medium">
            Wskaźniki projektu i ustalenia planu
          </caption>
          <thead>
            <tr className="border-b border-obramowanie">
              <th scope="col" className="py-1 pr-2">
                Wskaźnik
              </th>
              <th scope="col" className="py-1 pr-2">
                Projekt
              </th>
              <th scope="col" className="py-1 pr-2">
                Plan
              </th>
              <th scope="col" className="py-1">
                Wynik
              </th>
            </tr>
          </thead>
          <tbody>
            {wyniki.map((w) => {
              const id = [w.klucz, w.obiektId, w.bok].filter((x) => x !== undefined).join('-');
              return (
                <tr key={id} className="border-b border-obramowanie" data-testid={`wskaznik-${id}`}>
                  <th scope="row" className="py-1 pr-2 font-normal">
                    {opisWiersza(w)}
                  </th>
                  <td className="py-1 pr-2 tabular-nums">
                    {w.wartosc === null ? '—' : pokaz(w, w.wartosc)}
                  </td>
                  <td className="py-1 pr-2 tabular-nums">{progPlanu(w)}</td>
                  <td className={`py-1 ${KOLOR[w.status]}`}>{STATUS[w.status]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {plan && <p className="mt-1 text-xs text-tekst-slaby">Źródło progów: {wyniki[0]?.zrodlo}</p>}
      <details className="mt-2 text-xs text-tekst-slaby">
        <summary>Założenia obliczeń</summary>
        <ul className="ml-4 list-disc">
          {Object.entries(UWAGI).map(([k, tekst]) => (
            <li key={k}>{tekst}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
