import { useEffect, useId, useMemo, useState } from 'react';
import type { Projekt } from '@/projekt/schemat';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { coTeraz, punktyEtapu, type PunktWidoku } from '@/budowa/postepList';
import { Przycisk } from '@/ui/Przycisk';
import { opisBledu } from './bledy';
import { wczytajDaneList, type DaneList } from './daneList';
import { dzisiaj } from './dzien';
import { funkcjaWlaczona } from './funkcje';
import { poziomSzczegolow, wymagajZdjeciaPrzedZakryciem } from './funkcjeZestawy';
import { useMagazyn, useProjekt } from './kontekst';
import { fabryka, Leniwie } from './Leniwe';
import { blokadaZdjeciaPrzedZakryciem, operacjeOdhacz, OPIS_BLOKADY_ZZ } from './listyUi';
import { popros } from './pokazPunkt';
import { przejdzDoPanelu } from './pomocPaneli';
import { useOpcjeHarmonogramu } from './przerwyDane';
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
  krytyczny: 'ważne',
  kolejny: 'następny w etapie',
} as const;

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

const przypomnieniaOkresowe = fabryka(
  'PrzypomnieniaOkresowe',
  () => import('./PrzypomnieniaOkresowe'),
  (m) => m.default,
);

/** Przypomnienia okresowe (E22-04c): zaległe, ładują się tylko przy funkcji „protokoły” i punktach z powtarzaniem/okresem. */
const maOkresowe = (p: Projekt): boolean =>
  funkcjaWlaczona('protokoly') &&
  Object.values(p.checks?.state ?? {}).some(
    (x) => x.repeat !== undefined || x.period !== undefined,
  );

/** Pierwsze zdanie objaśnienia „Po co?” (do ~160 znaków). */
function pierwszeZdanie(tekst: string | null): string | null {
  if (tekst === null) return null;
  const z = tekst.split(/(?<=[.!?])\s/)[0]?.trim() ?? '';
  if (z === '') return null;
  return z.length > 160 ? `${z.slice(0, 157)}…` : z;
}

/** Przechodzi do punktu: wybiera zakładkę „Listy kontrolne” (gdy jest), rozwija panel, prosi panel list o fokus. */
function pokazWPanelu(p: PunktWidoku): void {
  przejdzDoPanelu('listy');
  popros({ etapId: p.etapId, punktId: p.id });
}

export default function KartaCoTeraz() {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const [dane, ustawDane] = useState<DaneList | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [odhaczono, ustawOdhaczono] = useState('');
  const dzis = dzisiaj();
  const idKarty = useId();
  const zz = wymagajZdjeciaPrzedZakryciem();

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
  const opcjeH = useOpcjeHarmonogramu(dane?.proces ?? null, projekt);
  const h = useMemo(() => {
    if (!dane || !projekt.construction) return null;
    const z = zestawProcedur();
    return harmonogram(dane.proces, projekt, dzis, { zestawy: new Map([[z.id, z]]), ...opcjeH });
  }, [dane, projekt, dzis, opcjeH]);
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

  const odhacz = (p: PunktWidoku, indeks: number) => {
    const op = operacjeOdhacz(p, magazyn.getState().historia.projekt, dzis, true);
    if (op === null) return;
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    if (!w.ok) return;
    ustawOdhaczono(`Odhaczono: ${p.tytul}`);
    // Fokus na następnej kratce (ta sama pozycja po zniknięciu odhaczonej) albo na nagłówku karty.
    requestAnimationFrame(() => {
      const kratki = document
        .getElementById(idKarty)
        ?.querySelectorAll<HTMLInputElement>('input[type="checkbox"]');
      const cel = kratki?.[Math.min(indeks, (kratki?.length ?? 0) - 1)];
      (cel ?? document.getElementById(`${idKarty}-naglowek`))?.focus();
    });
  };
  // Etap raz jako podtytuł grupy (punkty jednego etapu idą razem; kolejność z `coTeraz` zachowana).
  const grupy: { etapId: string; pozycje: typeof teraz }[] = [];
  for (const poz of teraz) {
    const g = grupy.find((x) => x.etapId === poz.punkt.etapId);
    if (g) g.pozycje.push(poz);
    else grupy.push({ etapId: poz.punkt.etapId, pozycje: [poz] });
  }
  let numer = -1;

  return (
    <section
      id={idKarty}
      aria-label="Co teraz — na dziś"
      data-testid="karta-co-teraz"
      className="karta p-3 text-sm"
    >
      <h3 id={`${idKarty}-naglowek`} tabIndex={-1} className="font-semibold">
        Co teraz
      </h3>
      <p className="text-xs text-tekst-slaby">Najważniejsze na teraz. Odhacz, gdy zrobione.</p>
      <p role="status" className="min-h-4 text-xs text-tekst-slaby">
        {odhaczono}
      </p>
      {blad && (
        <p role="alert" className="text-blad">
          {blad}
        </p>
      )}
      {teraz.length === 0 ? (
        <p className="text-tekst-slaby">Na razie nic do zrobienia na listach.</p>
      ) : (
        grupy.map((g) => (
          <div key={g.etapId} className="mt-1">
            <h4 className="text-xs font-semibold text-tekst-slaby">
              {nazwyEtapow.get(g.etapId) ?? g.etapId}
            </h4>
            <ul className="flex flex-col gap-1">
              {g.pozycje.map(({ punkt, powod }) => {
                const indeks = ++numer;
                const zablokowany = blokadaZdjeciaPrzedZakryciem(
                  punkt,
                  projekt.checks?.state[punkt.id],
                  zz,
                );
                const poCo = pierwszeZdanie(punkt.poCo);
                const idOpisu = `${idKarty}-${indeks}`;
                return (
                  <li key={punkt.id} className="flex flex-wrap items-center gap-x-2">
                    <label className={`flex min-w-0 flex-1 items-start gap-2 ${DOTYK}`}>
                      <input
                        type="checkbox"
                        checked={false}
                        onChange={() => (zablokowany ? pokazWPanelu(punkt) : odhacz(punkt, indeks))}
                        className="mt-0.5 h-5 w-5 shrink-0"
                        aria-label={`Zrobione: ${punkt.tytul}`}
                        aria-describedby={zablokowany || poCo ? `${idOpisu}-opis` : undefined}
                      />
                      <span className="min-w-0">
                        {punkt.tytul}{' '}
                        <span className="text-xs text-tekst-slaby">— {POWODY[powod]}</span>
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
                    <div id={`${idOpisu}-opis`} className="basis-full pb-1 pl-7 text-xs">
                      {poCo && <p className="text-tekst-slaby">Po co? {poCo}</p>}
                      {zablokowany && (
                        <p className="text-ostrzezenie" data-testid="blokada-zz-karta">
                          {OPIS_BLOKADY_ZZ} Kratka przeniesie Cię do punktu na liście.
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        ))
      )}
      {maOkresowe(projekt) && (
        <Leniwie opis="przypomnienia okresowe">
          {(proba) => {
            const Okresowe = przypomnieniaOkresowe(proba);
            return <Okresowe tylkoZalegle dane={dane} />;
          }}
        </Leniwie>
      )}
    </section>
  );
}
