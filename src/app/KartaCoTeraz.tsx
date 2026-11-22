import { useEffect, useMemo, useState } from 'react';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { coTeraz, punktyEtapu, type PunktWidoku } from '@/budowa/postepList';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';
import { wczytajDaneList, type DaneList } from './daneList';
import { dzisiaj } from './dzien';
import { poziomSzczegolow } from './funkcjeZestawy';
import { useMagazyn, useProjekt } from './kontekst';
import { operacjeOdhacz } from './listyUi';
import { popros } from './pokazPunkt';
import { przejdzDoPanelu } from './pomocPaneli';
import { zestawProcedur } from './zestawAplikacji';

/**
 * Karta „Co teraz” na pierwszym ekranie (E21-05d, ADR-049 p. 6 i 12): do 3 punktów z `coTeraz` z etapem,
 * kratką (jedna operacja `setChecklistStep`/`setCheckState` — jedno „Cofnij”) i przejściem do punktu
 * w panelu list. Leniwa: dane list doczytują się dopiero po zamontowaniu karty, a ta montuje się tylko
 * wtedy, gdy zestaw i projekt tego wymagają (`kartaCoTerazWidoczna` w `KartyPanelu`).
 */

const POWODY = {
  zalegly: 'po terminie',
  'pilna-decyzja': 'pilna decyzja',
  krytyczny: 'krytyczny',
  kolejny: 'następny w etapie',
} as const;

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

/** Przechodzi do punktu: wybiera zakładkę „Listy kontrolne” (gdy jest), rozwija panel, prosi panel list o fokus. */
function pokazWPanelu(p: PunktWidoku): void {
  const zakladka = document.querySelector<HTMLElement>('[role="tab"][id$="-zakladka-listy"]');
  if (zakladka?.getAttribute('aria-selected') === 'false') zakladka.click();
  przejdzDoPanelu('listy');
  popros({ etapId: p.etapId, punktId: p.id });
}

export default function KartaCoTeraz() {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const [dane, ustawDane] = useState<DaneList | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const dzis = dzisiaj();

  useEffect(() => {
    let zywy = true;
    void wczytajDaneList().then((w) => {
      if (zywy && w.ok) ustawDane(w.wartosc);
    });
    return () => {
      zywy = false;
    };
  }, []);

  const widok = useMemo(
    () => (dane ? punktyEtapu(dane.listy, projekt, proceduraDomu(projekt), dane.proces) : null),
    [dane, projekt],
  );
  const h = useMemo(() => {
    if (!dane || !projekt.construction) return null;
    const z = zestawProcedur();
    return harmonogram(dane.proces, projekt, dzis, { zestawy: new Map([[z.id, z]]) });
  }, [dane, projekt, dzis]);
  const teraz = useMemo(
    () =>
      dane && widok
        ? coTeraz(dane.listy, widok, dane.proces, h, dzis, { poziom: poziomSzczegolow() })
        : null,
    [dane, widok, h, dzis],
  );
  const nazwyEtapow = useMemo(
    () => new Map(dane?.indeks.etapy.map((e) => [e.id, e.nazwa])),
    [dane],
  );

  if (teraz === null) return null;

  const odhacz = (p: PunktWidoku) => {
    const op = operacjeOdhacz(p, magazyn.getState().historia.projekt, dzis, true);
    if (op === null) return;
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
  };

  return (
    <section
      aria-label="Co teraz — na dziś"
      data-testid="karta-co-teraz"
      className="karta p-3 text-sm"
    >
      <h3 className="font-semibold">Co teraz</h3>
      {blad && (
        <p role="alert" className="text-blad">
          {blad}
        </p>
      )}
      {teraz.length === 0 ? (
        <p className="text-tekst-slaby">Na razie nic do zrobienia na listach.</p>
      ) : (
        <ul className="mt-1 flex flex-col gap-1">
          {teraz.map(({ punkt, powod }) => (
            <li key={punkt.id} className="flex flex-wrap items-center gap-2">
              <label className={`flex min-w-0 flex-1 items-start gap-2 ${DOTYK}`}>
                <input
                  type="checkbox"
                  checked={false}
                  onChange={() => odhacz(punkt)}
                  className="mt-0.5 h-5 w-5 shrink-0"
                  aria-label={`Zrobione: ${punkt.tytul}`}
                />
                <span className="min-w-0">
                  {punkt.tytul}{' '}
                  <span className="text-xs text-tekst-slaby">
                    — {nazwyEtapow.get(punkt.etapId) ?? punkt.etapId}, {POWODY[powod]}
                  </span>
                </span>
              </label>
              <Przycisk
                rozmiar="xs"
                className={DOTYK}
                aria-label={`Pokaż na liście: ${punkt.tytul}`}
                onClick={() => pokazWPanelu(punkt)}
              >
                Pokaż
              </Przycisk>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
