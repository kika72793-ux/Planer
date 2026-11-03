import { useId, useState } from 'react';
import type { Pomieszczenie, Obiekt, Operacja } from '@/projekt/schemat';
import type { KluczPokoju } from '@/widok2d/pomieszczenia2d';
import { Przycisk } from '@/ui/Przycisk';
import { formatujPole } from '@/wspolne/jednostki';
import { NAZWY_FUNKCJI, type FunkcjaPomieszczenia } from '@/wnetrza/funkcje';
import {
  pomieszczeniaKondygnacji,
  sumaPolMm2,
  type PomieszczenieKondygnacji,
} from '@/wnetrza/pomieszczenia';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { kluczPokojuWPunkcie, noweIdPokoju, punktWPokoju } from './pomieszczeniaPanel';

type Dom = Obiekt & { type: 'house' };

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

  /** Zapisuje nadpisanie wybranego pokoju (nowe przypięte punktem w pokoju albo zmiana istniejącego). */
  const zapisz = (
    p: PomieszczenieKondygnacji,
    zmiany: Partial<Pick<Pomieszczenie, 'name' | 'use'>>,
  ) => {
    const baza: Pomieszczenie = p.nadpisanie ?? {
      id: noweIdPokoju(projekt),
      at: punktWPokoju(p.wielokat, p.otwory),
    };
    const { name, use, ...reszta } = { ...baza, ...zmiany };
    const room: Pomieszczenie = {
      ...reszta,
      ...(name !== undefined && name !== '' ? { name } : {}),
      ...(use ? { use } : {}),
    };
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
      <h3 className="mb-2 text-sm font-semibold">
        Pomieszczenia{kondygnacja ? ` — ${kondygnacja.name}` : ''}
      </h3>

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
      {wynik.pomieszczenia.length > 0 && (
        <p className="mt-1 text-xs text-tekst-slaby">{PRZYPIS_NORMY}</p>
      )}
    </section>
  );
}
