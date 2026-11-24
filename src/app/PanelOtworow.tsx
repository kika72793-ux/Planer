import { useId, useState } from 'react';
import type { Budynek } from '@/projekt/obiekty';
import {
  nazwyScian,
  operacjaDodajOtwor,
  operacjaUsunOtwor,
  operacjaZmienOtwor,
  type RodzajOtworu,
} from '@/projekt/otwory';
import type { Operacja, Otwor } from '@/projekt/schemat';
import { parterKondygnacji } from '@/projekt/kondygnacje';
import { scianyDomu } from '@/projekt/sciany';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import type { SetneStopnia } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';
import { Przycisk } from '@/ui/Przycisk';
import { PrzelacznikiSkrzydla } from './PrzelacznikiSkrzydla';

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
  kondygnacja = null,
}: {
  budynek: Budynek;
  north: SetneStopnia;
  dodawanieKliknieciem: RodzajOtworu | null;
  naDodawanieKliknieciem: (rodzaj: RodzajOtworu | null) => void;
  /** Aktywna kondygnacja rzutu (E13-01c): na niej trafia nowy otwór domu; null — parter. */
  kondygnacja?: string | null;
}) {
  const magazyn = useMagazyn();
  /** Powód odrzucenia dodania — przy ścianie, której dotyczy. */
  const [bledy, ustawBledy] = useState<Partial<Record<number, string>>>({});
  const wykonaj = (op: Wynik<Operacja> | Operacja): string | null => {
    const w = 'ok' in op ? op : { ok: true as const, wartosc: op };
    if (!w.ok) return w.blad;
    const wynik = magazyn.getState().sprobuj(w.wartosc);
    // Udana zmiana budynku — wcześniejsze komunikaty o braku miejsca są nieaktualne.
    if (wynik.ok) ustawBledy({});
    return wynik.ok ? null : opisBledu(wynik.blad);
  };
  const sciany = scianyDomu(budynek);
  const nazwy = nazwyScian(budynek, north);
  // Dom z kondygnacjami (E13-01d): lista pokazuje otwory aktywnej kondygnacji (bez `floor` — parter).
  const parter = 'floors' in budynek ? parterKondygnacji(budynek)?.id : undefined;
  const naKondygnacji = (o: Otwor) => kondygnacja === null || (o.floor ?? parter) === kondygnacja;

  return (
    <section
      aria-label="Ściany i otwory"
      className="mt-3 rounded-pole border border-obramowanie p-2"
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Ściany i otwory</h3>
        <div className="flex gap-1">
          {(['window', 'door'] as const).map((r) => (
            <Przycisk
              key={r}
              aria-pressed={dodawanieKliknieciem === r}
              rozmiar="xs"
              onClick={() => naDodawanieKliknieciem(dodawanieKliknieciem === r ? null : r)}
            >
              {r === 'window' ? 'Okno kliknięciem' : 'Drzwi kliknięciem'}
            </Przycisk>
          ))}
        </div>
      </div>
      {dodawanieKliknieciem && (
        <p role="status" className="mb-2 text-xs text-info">
          Kliknij ścianę zaznaczonego budynku na rzucie. Esc kończy.
        </p>
      )}
      <ol className="flex flex-col gap-2">
        {sciany.map((sciana) => {
          const bok = sciana.bok;
          const nazwa = nazwy[bok] ?? `ściana ${bok}`;
          return (
            <li
              key={bok}
              className="rounded-pole border border-obramowanie p-2"
              data-testid={`sciana-${bok}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-sm">
                  {nazwa}{' '}
                  <span
                    className="text-xs text-tekst-slaby"
                    data-testid={`flaga-${bok}`}
                    data-z-otworami={sciana.zOtworami ? 'true' : 'false'}
                  >
                    · {sciana.zOtworami ? 'z otworami' : 'bez otworów'}
                  </span>
                </span>
                <span className="flex gap-1">
                  {(['window', 'door'] as const).map((r) => (
                    <Przycisk
                      key={r}
                      aria-label={`Dodaj ${NAZWA[r]} — ${nazwa}`}
                      rozmiar="xs"
                      onClick={() => {
                        const blad = wykonaj(
                          operacjaDodajOtwor(budynek, bok, r, undefined, kondygnacja ?? undefined),
                        );
                        ustawBledy((b) => ({ ...b, [bok]: blad ?? undefined }));
                      }}
                    >
                      + {NAZWA[r]}
                    </Przycisk>
                  ))}
                </span>
              </div>
              {bledy[bok] && (
                <p role="alert" className="text-xs text-blad">
                  {bledy[bok]}
                </p>
              )}
              {sciana.otwory
                .filter(({ otwor }) => naKondygnacji(otwor))
                .map(({ otwor }) => (
                  <WierszOtworu
                    key={otwor.id}
                    otwor={otwor}
                    naZmien={(zmiany) => wykonaj(operacjaZmienOtwor(budynek, otwor.id, zmiany))}
                    naZastap={(o) =>
                      wykonaj({ type: 'setOpening', objectId: budynek.id, side: bok, opening: o })
                    }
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
  naZastap,
  naUsun,
}: {
  otwor: Otwor;
  naZmien: (zmiany: Partial<Omit<Otwor, 'id'>>) => string | null;
  /** Zastąpienie całego otworu (np. usunięcie zawiasów) — jedna operacja `setOpening`. */
  naZastap: (otwor: Otwor) => string | null;
  naUsun: () => void;
}) {
  const idRodzaju = useId();
  return (
    <div
      className="mt-2 grid grid-cols-2 gap-2 border-t border-obramowanie pt-2"
      data-testid={`otwor-${otwor.id}`}
    >
      <div className="col-span-2 flex items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={idRodzaju} className="text-sm text-tekst-slaby">
            {otwor.id}: rodzaj
          </label>
          <select
            id={idRodzaju}
            className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
            value={otwor.kind}
            onChange={(e) => {
              const kind = e.target.value as RodzajOtworu;
              // Okno nie ma skrzydła drzwiowego — zawiasy i kierunek odpadają razem ze zmianą.
              const { hinge: _h, swing: _s, ...bez } = otwor;
              if (kind === 'window') naZastap({ ...bez, kind });
              else naZmien({ kind });
            }}
          >
            <option value="window">okno</option>
            <option value="door">drzwi</option>
          </select>
        </div>
        <Przycisk aria-label={`Usuń ${otwor.id}`} rozmiar="s" onClick={naUsun}>
          ×
        </Przycisk>
      </div>
      <PoleDlugosci
        etykieta={`${otwor.id}: od lewego narożnika (z zewnątrz)`}
        wartosc={otwor.at}
        naZatwierdz={(at) => naZmien({ at })}
      />
      <PoleDlugosci
        etykieta={`${otwor.id}: szerokość`}
        wartosc={otwor.width}
        naZatwierdz={(width) => naZmien({ width })}
      />
      {otwor.kind === 'door' && (
        <PrzelacznikiSkrzydla
          id={otwor.id}
          zawiasy={otwor.hinge}
          kierunek={otwor.swing}
          etykietyZawiasow={['Zawiasy: lewa', 'Zawiasy: prawa']}
          opcjeKierunku={[
            ['in', 'Do środka'],
            ['out', 'Na zewnątrz'],
          ]}
          naZmien={(skrzydlo) => {
            const { hinge: _h, swing: _s, ...bez } = otwor;
            naZastap(skrzydlo ? { ...bez, ...skrzydlo } : bez);
          }}
        />
      )}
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
