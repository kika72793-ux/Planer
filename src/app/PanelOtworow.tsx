import { useId, useState } from 'react';
import type { Budynek } from '@/projekt/obiekty';
import {
  nazwaSciany,
  operacjaDodajOtwor,
  operacjaUsunOtwor,
  operacjaZmienOtwor,
  type RodzajOtworu,
} from '@/projekt/otwory';
import type { Operacja, Otwor, StronaSciany } from '@/projekt/schemat';
import { scianyDomu, STRONY_SCIAN } from '@/projekt/sciany';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import type { SetneStopnia } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';

const NAZWA: Readonly<Record<RodzajOtworu, string>> = { window: 'okno', door: 'drzwi' };

/**
 * Ściany budynku i ich otwory (E2-08): flaga „z otworami” (dla reguły 3 m / 4 m), dodawanie
 * okna i drzwi (pierwsze wolne miejsce albo kliknięciem w ścianę na rzucie), położenie od
 * narożnika, szerokość, wysokość i parapet wpisywane liczbowo, usuwanie.
 */
export function PanelOtworow({
  budynek,
  north,
  dodawanieKliknieciem,
  naDodawanieKliknieciem,
}: {
  budynek: Budynek;
  north: SetneStopnia;
  dodawanieKliknieciem: RodzajOtworu | null;
  naDodawanieKliknieciem: (rodzaj: RodzajOtworu | null) => void;
}) {
  const magazyn = useMagazyn();
  /** Powód odrzucenia dodania — przy ścianie, której dotyczy. */
  const [bledy, ustawBledy] = useState<Partial<Record<StronaSciany, string>>>({});
  const wykonaj = (op: Wynik<Operacja> | Operacja): string | null => {
    const w = 'ok' in op ? op : { ok: true as const, wartosc: op };
    if (!w.ok) return w.blad;
    const wynik = magazyn.getState().sprobuj(w.wartosc);
    // Udana zmiana budynku — wcześniejsze komunikaty o braku miejsca są nieaktualne.
    if (wynik.ok) ustawBledy({});
    return wynik.ok ? null : opisBledu(wynik.blad);
  };
  const sciany = scianyDomu(budynek);

  return (
    <section aria-label="Ściany i otwory" className="mt-3 rounded border border-stone-200 p-2">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Ściany i otwory</h3>
        <div className="flex gap-1">
          {(['window', 'door'] as const).map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={dodawanieKliknieciem === r}
              className="rounded border border-stone-300 px-2 py-0.5 text-xs hover:bg-stone-100 aria-pressed:border-sky-600 aria-pressed:bg-sky-50"
              onClick={() => naDodawanieKliknieciem(dodawanieKliknieciem === r ? null : r)}
            >
              {r === 'window' ? 'Okno kliknięciem' : 'Drzwi kliknięciem'}
            </button>
          ))}
        </div>
      </div>
      {dodawanieKliknieciem && (
        <p role="status" className="mb-2 text-xs text-sky-800">
          Kliknij ścianę zaznaczonego budynku na rzucie. Esc kończy.
        </p>
      )}
      <ol className="flex flex-col gap-2">
        {STRONY_SCIAN.map((strona) => {
          const sciana = sciany.find((s) => s.strona === strona);
          const nazwa = nazwaSciany(budynek, strona, north);
          return (
            <li
              key={strona}
              className="rounded border border-stone-100 p-2"
              data-testid={`sciana-${strona}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-sm">
                  {nazwa}{' '}
                  <span
                    className="text-xs text-stone-500"
                    data-testid={`flaga-${strona}`}
                    data-z-otworami={sciana?.zOtworami ? 'true' : 'false'}
                  >
                    · {sciana?.zOtworami ? 'z otworami' : 'bez otworów'}
                  </span>
                </span>
                <span className="flex gap-1">
                  {(['window', 'door'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      aria-label={`Dodaj ${NAZWA[r]} — ${nazwa}`}
                      className="rounded border border-stone-300 px-2 py-0.5 text-xs hover:bg-stone-100"
                      onClick={() => {
                        const blad = wykonaj(operacjaDodajOtwor(budynek, strona, r));
                        ustawBledy((b) => ({ ...b, [strona]: blad ?? undefined }));
                      }}
                    >
                      + {NAZWA[r]}
                    </button>
                  ))}
                </span>
              </div>
              {bledy[strona] && (
                <p role="alert" className="text-xs text-red-700">
                  {bledy[strona]}
                </p>
              )}
              {sciana?.otwory.map(({ otwor }) => (
                <WierszOtworu
                  key={otwor.id}
                  otwor={otwor}
                  naZmien={(zmiany) => wykonaj(operacjaZmienOtwor(budynek, otwor.id, zmiany))}
                  naUsun={() => wykonaj(operacjaUsunOtwor(budynek, otwor.id))}
                />
              ))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function WierszOtworu({
  otwor,
  naZmien,
  naUsun,
}: {
  otwor: Otwor;
  naZmien: (zmiany: Partial<Omit<Otwor, 'id'>>) => string | null;
  naUsun: () => void;
}) {
  const idRodzaju = useId();
  return (
    <div
      className="mt-2 grid grid-cols-2 gap-2 border-t border-stone-100 pt-2"
      data-testid={`otwor-${otwor.id}`}
    >
      <div className="col-span-2 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={idRodzaju} className="text-sm text-stone-600">
            {otwor.id}: rodzaj
          </label>
          <select
            id={idRodzaju}
            className="rounded border border-stone-300 bg-white px-2 py-1"
            value={otwor.kind}
            onChange={(e) => naZmien({ kind: e.target.value as RodzajOtworu })}
          >
            <option value="window">okno</option>
            <option value="door">drzwi</option>
          </select>
        </div>
        <button
          type="button"
          aria-label={`Usuń ${otwor.id}`}
          className="rounded border border-stone-300 px-2 py-1 text-sm hover:bg-stone-100"
          onClick={naUsun}
        >
          ×
        </button>
      </div>
      <PoleDlugosci
        etykieta={`${otwor.id}: od narożnika`}
        wartosc={otwor.at}
        naZatwierdz={(at) => naZmien({ at })}
      />
      <PoleDlugosci
        etykieta={`${otwor.id}: szerokość`}
        wartosc={otwor.width}
        naZatwierdz={(width) => naZmien({ width })}
      />
      <PoleDlugosci
        // Plik z zewnątrz może nie podawać wysokości/parapetu — mówimy to wprost, zamiast „0”.
        etykieta={`${otwor.id}: wysokość${otwor.height === undefined ? ' (nie podano)' : ''}`}
        wartosc={otwor.height ?? 0}
        naZatwierdz={(height) => (height <= 0 ? 'Wysokość musi być dodatnia' : naZmien({ height }))}
      />
      <PoleDlugosci
        etykieta={`${otwor.id}: parapet${otwor.sill === undefined ? ' (nie podano)' : ''}`}
        wartosc={otwor.sill ?? 0}
        naZatwierdz={(sill) => naZmien({ sill })}
      />
    </div>
  );
}
