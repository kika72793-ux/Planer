import { useId, useMemo, useState } from 'react';
import type { Dom, Mebel, Operacja } from '@/projekt/schemat';
import { KATEGORIE_MEBLI, type KategoriaMebla, type PozycjaMebla } from '@/wnetrza/katalogMebli';
import { NAZWY_FUNKCJI } from '@/wnetrza/funkcje';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import type { KluczMebla } from '@/widok2d/meble2d';
import type { KluczPokoju } from '@/widok2d/pomieszczenia2d';
import { Przycisk } from '@/ui/Przycisk';
import { formatujM } from '@/wspolne/jednostki';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { filtrujPozycje, NAZWA_KATEGORII, operacjaWstawMebel } from './mebleUi';
import { PanelMebla } from './PanelMebla';
import { useDaneMebli } from './useDaneMebli';

/**
 * Meble zaznaczonego domu (E15-02d, ADR-040): paleta (kategorie, filtr wg funkcji zaznaczonego
 * pokoju, wyszukiwanie) i panel zaznaczonego mebla. Wstawienie: środek zaznaczonego pokoju
 * (a bez niego największego pokoju kondygnacji) z przyciąganiem, jedna operacja `setFurniture`.
 */
export function SekcjaMebli({
  dom,
  floorId,
  pokoj,
  mebel,
  naMebel,
}: {
  dom: Dom;
  floorId: string;
  pokoj: KluczPokoju | null;
  mebel: KluczMebla | null;
  naMebel: (klucz: KluczMebla | null) => void;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const dane = useDaneMebli();
  const idSzukaj = useId();
  const [tekst, ustawTekst] = useState('');
  const [kategoria, ustawKategorie] = useState<KategoriaMebla | null>(null);
  const [tylkoFunkcja, ustawTylkoFunkcje] = useState(true);
  const [blad, ustawBlad] = useState<string | null>(null);

  const kluczPokoju = pokoj && pokoj.floorId === floorId ? pokoj.klucz : null;
  const wybranyPokoj = useMemo(
    () =>
      kluczPokoju
        ? pomieszczeniaKondygnacji(projekt, dom.id, floorId).pomieszczenia.find(
            (p) => p.klucz === kluczPokoju,
          )
        : undefined,
    [projekt, dom.id, floorId, kluczPokoju],
  );
  const funkcja = wybranyPokoj?.nadpisanie?.use ?? null;
  const pozycje: PozycjaMebla[] =
    dane && dane !== 'blad'
      ? filtrujPozycje(dane.katalog.pozycje, {
          kategoria,
          funkcja: tylkoFunkcja ? funkcja : null,
          tekst,
        })
      : [];

  const wstaw = (poz: PozycjaMebla) => {
    const { op, mebel: nowy } = operacjaWstawMebel(projekt, dom, floorId, poz, kluczPokoju);
    const wynik = magazyn.getState().sprobuj(op satisfies Operacja);
    ustawBlad(wynik.ok ? null : opisBledu(wynik.blad));
    if (wynik.ok) naMebel({ domId: dom.id, floorId, id: nowy.id });
  };
  const zaznaczony: Mebel | undefined =
    mebel && mebel.floorId === floorId
      ? dom.floors.find((f) => f.id === floorId)?.furniture.find((m) => m.id === mebel.id)
      : undefined;

  return (
    <section
      aria-label="Meble"
      className="mt-3 rounded-pole border border-obramowanie p-2"
      data-testid="sekcja-mebli"
    >
      <h3 className="mb-2 text-sm font-semibold">Meble</h3>
      {dane === 'blad' && (
        <p role="alert" className="text-xs text-blad">
          Nie udało się wczytać katalogu mebli (brak sieci?). Odśwież stronę.
        </p>
      )}
      {dane === null && <p className="text-xs text-tekst-slaby">Ładowanie: katalog mebli…</p>}
      {dane && dane !== 'blad' && (
        <>
          <div className="mb-2 flex flex-col gap-1">
            <label htmlFor={idSzukaj} className="text-sm text-tekst-slaby">
              Szukaj mebla
            </label>
            <input
              id={idSzukaj}
              type="search"
              value={tekst}
              onChange={(e) => ustawTekst(e.target.value)}
              className="min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1"
            />
          </div>
          <div role="group" aria-label="Kategoria mebli" className="mb-2 flex flex-wrap gap-1">
            <Przycisk
              rozmiar="xs"
              aria-pressed={kategoria === null}
              onClick={() => ustawKategorie(null)}
            >
              Wszystkie
            </Przycisk>
            {KATEGORIE_MEBLI.map((k) => (
              <Przycisk
                key={k}
                rozmiar="xs"
                aria-pressed={kategoria === k}
                onClick={() => ustawKategorie(kategoria === k ? null : k)}
              >
                {NAZWA_KATEGORII[k]}
              </Przycisk>
            ))}
          </div>
          {funkcja && (
            <label className="mb-2 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={tylkoFunkcja}
                onChange={(e) => ustawTylkoFunkcje(e.target.checked)}
              />
              {`Tylko do funkcji pokoju: ${NAZWY_FUNKCJI[funkcja]}`}
            </label>
          )}
          <p className="mb-1 text-xs text-tekst-slaby">
            {wybranyPokoj
              ? `Wstawianie w środek pokoju: ${wybranyPokoj.nazwa}.`
              : 'Wstawianie w środek największego pokoju kondygnacji (albo domu).'}
          </p>
          {blad && (
            <p role="alert" className="mb-1 text-xs text-blad">
              {blad}
            </p>
          )}
          <ul aria-label="Katalog mebli" className="flex max-h-60 flex-col gap-1 overflow-y-auto">
            {pozycje.map((p) => (
              <li key={p.id}>
                <Przycisk
                  rozmiar="s"
                  className="w-full justify-between text-left"
                  data-catalog-id={p.id}
                  onClick={() => wstaw(p)}
                >
                  <span>
                    <span className="sr-only">Dodaj mebel: </span>
                    {p.nazwa}
                  </span>
                  <span className="text-xs text-tekst-slaby">
                    {`${formatujM(p.wymiary[0]).replace(' m', '')} × ${formatujM(p.wymiary[1])}`}
                  </span>
                </Przycisk>
              </li>
            ))}
            {pozycje.length === 0 && (
              <li className="text-xs text-tekst-slaby">Brak mebli dla tego filtra.</li>
            )}
          </ul>
        </>
      )}
      {zaznaczony && dane && dane !== 'blad' && (
        <PanelMebla
          key={zaznaczony.id}
          dom={dom}
          floorId={floorId}
          mebel={zaznaczony}
          dane={dane}
          naMebel={naMebel}
        />
      )}
    </section>
  );
}
