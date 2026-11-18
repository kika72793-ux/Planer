import { useId, useState } from 'react';
import type { Pomieszczenie, Obiekt, Operacja, Wykonczenie } from '@/projekt/schemat';
import type { KluczPokoju } from '@/widok2d/pomieszczenia2d';
import { PoleKoloru } from '@/ui/PoleKoloru';
import { Przycisk } from '@/ui/Przycisk';
import { formatujPole } from '@/wspolne/jednostki';
import { NAZWY_FUNKCJI, type FunkcjaPomieszczenia } from '@/wnetrza/funkcje';
import {
  pomieszczeniaKondygnacji,
  sumaPolMm2,
  type PomieszczenieKondygnacji,
} from '@/wnetrza/pomieszczenia';
import {
  domyslneWykonczenie,
  pozycjaKatalogu,
  pozycjePowierzchni,
  rozstrzygnijWykonczenie,
  type Powierzchnia,
} from '@/wnetrza/wykonczenia';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { kluczPokojuWPunkcie, noweIdPokoju, punktWPokoju } from './pomieszczeniaPanel';
import { PrzyciskPomocy } from './PrzyciskPomocy';

type Dom = Obiekt & { type: 'house' };

type ZmianyPokoju = Partial<
  Pick<Pomieszczenie, 'name' | 'use' | 'floorFinish' | 'wallFinish' | 'ceilingFinish'>
>;

const POWIERZCHNIE: readonly { pw: Powierzchnia; pole: keyof ZmianyPokoju; nazwa: string }[] = [
  { pw: 'floor', pole: 'floorFinish', nazwa: 'posadzki' },
  { pw: 'wall', pole: 'wallFinish', nazwa: 'ścian' },
  { pw: 'ceiling', pole: 'ceilingFinish', nazwa: 'sufitu' },
];

/** Przypis do tabeli metraży (ADR-039): pole to suma pól pomieszczeń, nie wartość z normy. */
const PRZYPIS_NORMY = 'powierzchnia użytkowa — orientacyjnie, PN-ISO 9836 do weryfikacji';

/**
 * Pomieszczenia kondygnacji domu (E13-02c, ADR-039): nazwa i funkcja zaznaczonego pokoju
 * (zapis jako nadpisanie `setRoom` przypięte punktem wewnątrz pokoju), usunięcie nadpisania,
 * osierocone nadpisania (przypnij / usuń) i tabela metraży kondygnacji.
 */
export function PanelPomieszczen({
  dom,
  floorId,
  pokoj,
  naPokoj,
}: {
  dom: Dom;
  /** Pokazywana kondygnacja domu. */
  floorId: string;
  /** Zaznaczony pokój rzutu (ważny tylko, gdy dotyczy tej kondygnacji). */
  pokoj: KluczPokoju | null;
  naPokoj: (pokoj: KluczPokoju | null) => void;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const idFunkcji = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const wynik = pomieszczeniaKondygnacji(projekt, dom.id, floorId);
  const przedmiar = przedmiarKondygnacji(projekt, dom.id, floorId);
  const kondygnacja = dom.floors.find((f) => f.id === floorId);
  const wybrany =
    pokoj && pokoj.floorId === floorId
      ? (wynik.pomieszczenia.find((p) => p.klucz === pokoj.klucz) ?? null)
      : null;

  const wyslij = (op: Operacja): boolean => {
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    return w.ok;
  };
  const wybierz = (klucz: string | null) =>
    naPokoj(klucz === null ? null : { domId: dom.id, floorId, klucz });

  /**
   * Zapisuje nadpisanie wybranego pokoju (nowe przypięte punktem w pokoju albo zmiana istniejącego)
   * jedną operacją `setRoom`; pola `undefined` i puste nazwy są usuwane z nadpisania.
   */
  const zapisz = (p: PomieszczenieKondygnacji, zmiany: ZmianyPokoju) => {
    const baza: Pomieszczenie = p.nadpisanie ?? {
      id: noweIdPokoju(projekt),
      at: punktWPokoju(p.wielokat, p.otwory),
    };
    const room = Object.fromEntries(
      Object.entries({ ...baza, ...zmiany }).filter(([, v]) => v !== undefined && v !== ''),
    ) as unknown as Pomieszczenie;
    if (wyslij({ type: 'setRoom', objectId: dom.id, floorId, room })) wybierz(room.id);
  };

  const usunNadpisanie = (p: PomieszczenieKondygnacji) => {
    const n = p.nadpisanie;
    if (!n) return;
    if (!wyslij({ type: 'removeRoom', objectId: dom.id, roomId: n.id })) return;
    const po = magazyn.getState().historia.projekt;
    wybierz(kluczPokojuWPunkcie(po, dom.id, floorId, n.at));
  };

  const przypnij = (n: Pomieszczenie, p: PomieszczenieKondygnacji) => {
    const room: Pomieszczenie = { ...n, at: punktWPokoju(p.wielokat, p.otwory) };
    if (wyslij({ type: 'setRoom', objectId: dom.id, floorId, room })) wybierz(room.id);
  };

  return (
    <section
      aria-label="Pomieszczenia"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="panel-pomieszczen"
    >
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-sm font-semibold">
          Pomieszczenia{kondygnacja ? ` — ${kondygnacja.name}` : ''}
        </h3>
        <PrzyciskPomocy panel="pomieszczenia" tytul="Pomieszczenia" />
      </div>

      {wybrany ? (
        <div className="mb-2 grid grid-cols-1 gap-2 rounded-pole border border-zaznaczenie-obw p-2 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${idFunkcji}-nazwa`} className="text-sm text-tekst-slaby">
              Nazwa pomieszczenia
            </label>
            <input
              id={`${idFunkcji}-nazwa`}
              // Klucz z nazwą: cofnięcie lub inna zmiana odświeża pole bez lokalnego stanu.
              key={`${wybrany.klucz}:${wybrany.nazwa}`}
              type="text"
              maxLength={40}
              defaultValue={wybrany.nazwa}
              className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
              onBlur={(e) => {
                const tekst = e.target.value.trim();
                if (tekst === wybrany.nazwa) return;
                zapisz(wybrany, { name: tekst });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                else if (e.key === 'Escape') {
                  e.currentTarget.value = wybrany.nazwa;
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${idFunkcji}-funkcja`} className="text-sm text-tekst-slaby">
              Funkcja pomieszczenia
            </label>
            <select
              id={`${idFunkcji}-funkcja`}
              value={wybrany.nadpisanie?.use ?? ''}
              className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
              onChange={(e) =>
                zapisz(wybrany, {
                  use: (e.target.value || undefined) as FunkcjaPomieszczenia | undefined,
                })
              }
            >
              <option value="">— nie wybrano —</option>
              {(Object.keys(NAZWY_FUNKCJI) as FunkcjaPomieszczenia[]).map((f) => (
                <option key={f} value={f}>
                  {NAZWY_FUNKCJI[f]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2" data-testid="wykonczenia-pokoju">
            {POWIERZCHNIE.map(({ pw, pole, nazwa }) => (
              <WykonczeniePowierzchni
                key={pw}
                pw={pw}
                nazwa={nazwa}
                pokoj={wybrany}
                naZmiane={(w) => zapisz(wybrany, { [pole]: w })}
              />
            ))}
            {przedmiar.pomieszczenia
              .find((x) => x.klucz === wybrany.klucz)
              ?.ostrzezenia.map((o) => (
                <p
                  key={o}
                  className="text-xs text-ostrzezenie"
                  data-testid="ostrzezenie-wykonczenia"
                >
                  {o}
                </p>
              ))}
            {(wybrany.nadpisanie?.floorFinish ||
              wybrany.nadpisanie?.wallFinish ||
              wybrany.nadpisanie?.ceilingFinish) && (
              <div>
                <Przycisk
                  rozmiar="xs"
                  onClick={() =>
                    zapisz(wybrany, {
                      floorFinish: undefined,
                      wallFinish: undefined,
                      ceilingFinish: undefined,
                    })
                  }
                >
                  Przywróć domyślne
                </Przycisk>
              </div>
            )}
          </div>
          <p className="text-xs text-tekst-slaby sm:col-span-2">
            Powierzchnia: {formatujPole(wybrany.poleMm2)}
          </p>
          {wybrany.nadpisanie && (
            <div className="sm:col-span-2">
              <Przycisk rozmiar="xs" onClick={() => usunNadpisanie(wybrany)}>
                Usuń nadpisanie
              </Przycisk>
            </div>
          )}
        </div>
      ) : (
        <p className="mb-2 text-xs text-tekst-slaby">
          Kliknij pomieszczenie na rzucie, aby nadać mu nazwę i funkcję.
        </p>
      )}
      {blad && (
        <p role="alert" className="mb-2 text-xs text-blad">
          {blad}
        </p>
      )}

      {wynik.osierocone.length > 0 && (
        <div className="mb-2" data-testid="osierocone-pokoje">
          <h4 className="text-sm font-semibold">Osierocone nadpisania</h4>
          <ul className="flex flex-col gap-1">
            {wynik.osierocone.map(({ nadpisanie: n, powod }) => (
              <li key={n.id} className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span>
                  {n.name ?? (n.use ? NAZWY_FUNKCJI[n.use] : n.id)} ({n.id}) —{' '}
                  {powod === 'zdublowane'
                    ? 'drugie nadpisanie tego pokoju'
                    : 'punkt poza pomieszczeniem'}
                </span>
                <span className="flex gap-1">
                  <Przycisk
                    rozmiar="xs"
                    aria-label={`Przypnij ${n.id} do zaznaczonego pokoju`}
                    disabled={!wybrany || wybrany.nadpisanie !== undefined}
                    title={
                      wybrany?.nadpisanie
                        ? 'Zaznaczony pokój ma już nadpisanie'
                        : 'Najpierw zaznacz pomieszczenie na rzucie'
                    }
                    onClick={() => wybrany && przypnij(n, wybrany)}
                  >
                    Przypnij
                  </Przycisk>
                  <Przycisk
                    rozmiar="xs"
                    aria-label={`Usuń osierocone nadpisanie ${n.id}`}
                    onClick={() => wyslij({ type: 'removeRoom', objectId: dom.id, roomId: n.id })}
                  >
                    Usuń
                  </Przycisk>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {wynik.pomieszczenia.length > 0 && (
        <table className="w-full text-left text-xs" data-testid="tabela-metrazy">
          <caption className="sr-only">Metraże pomieszczeń kondygnacji</caption>
          <thead>
            <tr className="text-tekst-slaby">
              <th scope="col" className="py-0.5 font-normal">
                Pomieszczenie
              </th>
              <th scope="col" className="py-0.5 text-right font-normal">
                Pole
              </th>
            </tr>
          </thead>
          <tbody>
            {wynik.pomieszczenia.map((p) => (
              <tr key={p.klucz} data-testid="wiersz-metrazu">
                <th scope="row" className="py-0.5 font-normal">
                  {p.nazwa}
                </th>
                <td className="py-0.5 text-right tabular-nums">{formatujPole(p.poleMm2)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t border-obramowanie font-semibold">
              <th scope="row" className="py-0.5">
                Razem
              </th>
              <td className="py-0.5 text-right tabular-nums" data-testid="suma-metrazy">
                {formatujPole(sumaPolMm2(wynik))}
              </td>
            </tr>
          </tfoot>
        </table>
      )}
      {przedmiar.pomieszczenia.length > 0 && (
        <div className="mt-3 overflow-x-auto" data-testid="przedmiar">
          <table className="w-full text-left text-xs">
            <caption className="mb-1 text-left text-sm font-semibold">
              Przedmiar kondygnacji (orientacyjnie)
            </caption>
            <thead>
              <tr className="text-tekst-slaby">
                <th scope="col" className="py-0.5 font-normal">
                  Pomieszczenie
                </th>
                <th scope="col" className="py-0.5 text-right font-normal">
                  Posadzka
                </th>
                <th scope="col" className="py-0.5 text-right font-normal">
                  Ściany
                </th>
                <th scope="col" className="py-0.5 text-right font-normal">
                  Sufit
                </th>
              </tr>
            </thead>
            <tbody>
              {przedmiar.pomieszczenia.map((p) => (
                <tr key={p.klucz} data-testid="wiersz-przedmiaru">
                  <th scope="row" className="py-0.5 font-normal">
                    {p.nazwa}
                  </th>
                  <td className="py-0.5 text-right tabular-nums">{formatujPole(p.posadzkaMm2)}</td>
                  <td className="py-0.5 text-right tabular-nums">{formatujPole(p.scianyMm2)}</td>
                  <td className="py-0.5 text-right tabular-nums">{formatujPole(p.sufitMm2)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr
                className="border-t border-obramowanie font-semibold"
                data-testid="suma-przedmiaru"
              >
                <th scope="row" className="py-0.5">
                  Razem
                </th>
                <td className="py-0.5 text-right tabular-nums">
                  {formatujPole(przedmiar.posadzkaMm2)}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatujPole(przedmiar.scianyMm2)}
                </td>
                <td className="py-0.5 text-right tabular-nums">
                  {formatujPole(przedmiar.sufitMm2)}
                </td>
              </tr>
            </tfoot>
          </table>
          <p className="mt-1 text-xs text-tekst-slaby">
            Ściany netto (bez okien i drzwi); wartości orientacyjne, bez zapasów i odpadów.
          </p>
        </div>
      )}
      {wynik.pomieszczenia.length > 0 && (
        <p className="mt-1 text-xs text-tekst-slaby">{PRZYPIS_NORMY}</p>
      )}
    </section>
  );
}

/** Materiał i kolor jednej powierzchni pokoju; domyślne (wg funkcji pokoju) jest oznaczone. */
function WykonczeniePowierzchni({
  pw,
  nazwa,
  pokoj,
  naZmiane,
}: {
  pw: Powierzchnia;
  nazwa: string;
  pokoj: PomieszczenieKondygnacji;
  naZmiane: (w: Wykonczenie | undefined) => void;
}) {
  const idMaterialu = useId();
  const use = pokoj.nadpisanie?.use;
  const pole = POWIERZCHNIE.find((x) => x.pw === pw)?.pole as
    'floorFinish' | 'wallFinish' | 'ceilingFinish';
  const zapisane = pokoj.nadpisanie?.[pole];
  const widoczne = rozstrzygnijWykonczenie(zapisane, pw, use);
  const domyslne = domyslneWykonczenie(use, pw);
  // Nieznany materiał z pliku: osobna pozycja, żeby lista pokazywała prawdę.
  const nieznany = zapisane && !widoczne.pozycja ? zapisane.material : null;
  const wartosc = nieznany ?? zapisane?.material ?? domyslne.id;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_6rem] items-end gap-2">
      <div className="flex min-w-0 flex-col gap-1">
        <label htmlFor={idMaterialu} className="text-sm text-tekst-slaby">
          {`Materiał ${nazwa}`}
        </label>
        <select
          id={idMaterialu}
          value={wartosc}
          className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
          onChange={(e) =>
            // Wybór domyślnego zdejmuje nadpisanie (pokój podąża za funkcją); inny — bez własnego koloru.
            naZmiane(e.target.value === domyslne.id ? undefined : { material: e.target.value })
          }
        >
          {nieznany && <option value={nieznany}>{`Nieznany: ${nieznany}`}</option>}
          {pozycjePowierzchni(pw).map((p) => (
            <option key={p.id} value={p.id}>
              {p.id === domyslne.id ? `${p.nazwa} (domyślne)` : p.nazwa}
            </option>
          ))}
        </select>
      </div>
      <PoleKoloru
        etykieta={`Kolor ${nazwa}`}
        wartosc={widoczne.kolor}
        naZmiane={(color) =>
          naZmiane({
            material: pozycjaKatalogu(wartosc)?.powierzchnia === pw ? wartosc : domyslne.id,
            color,
          })
        }
      />
    </div>
  );
}
