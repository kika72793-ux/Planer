import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import type { PunktListy } from '@/budowa/listy';
import { operacjeStatusuKroku } from '@/budowa/operacje';
import {
  coTeraz,
  filtruj,
  postepCalosci,
  postepEtapu,
  propozycjaZamknieciaKroku,
  punktyEtapu,
  type FiltrList,
  type Postep,
  type PunktWidoku,
  type StatusPunktu,
} from '@/budowa/postepList';
import type { Operacja, PunktWlasny } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { utworzMigawke } from '@/zapis/autozapis';
import { opisBledu } from './bledy';
import { EksportList } from './EksportList';
import { nazwyKrokow } from './budowaUi';
import { wczytajDaneList, type DaneList } from './daneList';
import { dzisiaj } from './dzien';
import { poziomSzczegolow, wymagajZdjeciaPrzedZakryciem } from './funkcjeZestawy';
import { useMagazyn, useProjekt } from './kontekst';
import {
  blokadaZdjeciaPrzedZakryciem,
  noweIdPunktuWlasnego,
  operacjeStatusuPunktu,
  PLAKIETKA_ROBOCZA,
  ZASTRZEZENIE_PANELU,
} from './listyUi';
import { PanelListFormularz } from './PanelListFormularz';
import { PanelListPunkt } from './PanelListPunkt';
import { nasluchuj } from './pokazPunkt';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import { Potwierdzenie } from './Potwierdzenie';
import { useOpcjeHarmonogramu } from './przerwyDane';
import { zestawProcedur } from './zestawAplikacji';
import type { Wynik } from '@/wspolne/wynik';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

/** Filtry panelu: trzy z logiki list i „Usterki otwarte” (punkty rodzaju usterka, jeszcze nie zrobione). */
type FiltrPanelu = FiltrList | 'usterki';
const FILTRY: readonly (readonly [FiltrPanelu, string])[] = [
  ['wszystkie', 'Wszystkie'],
  ['do-zrobienia', 'Do zrobienia'],
  ['moje', 'Moje'],
  ['usterki', 'Usterki otwarte'],
];

const POWODY = {
  zalegly: 'po terminie',
  'pilna-decyzja': 'pilna decyzja',
  krytyczny: 'ważne',
  kolejny: 'następny w etapie',
} as const;

function useDaneList(): { wynik: Wynik<DaneList, string[]> | null; ponow: () => void } {
  const [wynik, ustaw] = useState<Wynik<DaneList, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneList().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, [proba]);
  return {
    wynik,
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

const opisPostepu = (p: Postep) =>
  `${p.zrobione} z ${p.obowiazujace}${p.procent === null ? '' : ` (${p.procent}%)`}`;

function Pasek({ p, nazwa }: { p: Postep; nazwa: string }) {
  return (
    <div
      role="progressbar"
      aria-label={nazwa}
      aria-valuemin={0}
      aria-valuemax={100}
      {...(p.procent === null
        ? { 'aria-valuetext': 'brak punktów' }
        : { 'aria-valuenow': p.procent })}
      className="h-2 w-16 shrink-0 overflow-hidden rounded-full bg-obramowanie"
    >
      <div className="h-full bg-akcent" style={{ width: `${p.procent ?? 0}%` }} />
    </div>
  );
}

/**
 * Panel „Listy kontrolne” (E21-05a, ADR-049): etapy budowy jako rozwijane sekcje z postępem, punkty
 * z kratką, „nie dotyczy”, „Po co?” i szczegółem wg poziomu szczegółów, filtr, „Co teraz”, punkty
 * własne, „Punkty wycofane”, „Wyczyść listy” (potwierdzenie + migawka). Leniwy — dane list
 * doczytują się razem z panelem. Każda zmiana to jedna operacja (jedno „Cofnij”).
 * `osadzony` — wewnątrz panelu „Plan budowy” (bez własnej ramki i nagłówka).
 */
export function PanelList({ osadzony }: { osadzony?: boolean }) {
  const { wynik, ponow } = useDaneList();
  const idNaglowka = useId();
  const pomoc = <PrzyciskPomocy panel="listy" tytul="Listy kontrolne" />;
  const tresc = (
    <>
      {wynik === null && <p className="text-sm text-tekst-slaby">Ładowanie: listy kontrolne…</p>}
      {wynik && !wynik.ok && (
        <div role="alert" className="text-sm text-blad">
          <p>Nie udało się wczytać list kontrolnych.</p>
          <ul className="list-disc pl-5">
            {wynik.blad.slice(0, 3).map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
            Spróbuj ponownie
          </Przycisk>
        </div>
      )}
      {wynik?.ok && <TrescList dane={wynik.wartosc} />}
    </>
  );
  // Osadzony w „Planie budowy”: sam przycisk pomocy w linii nad treścią (nagłówek daje zakładka).
  if (osadzony)
    return (
      <div data-testid="listy-kontrolne">
        <div className="mb-2 flex flex-wrap items-center justify-end gap-2">{pomoc}</div>
        {tresc}
      </div>
    );
  return (
    <section aria-labelledby={idNaglowka} className="karta p-4" data-testid="listy-kontrolne">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id={idNaglowka} className="mr-auto font-semibold">
          Listy kontrolne
        </h2>
        {pomoc}
      </div>
      {tresc}
    </section>
  );
}

function TrescList({ dane }: { dane: DaneList }) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const idPanelu = useId();
  const dzis = dzisiaj();
  const [poziom] = useState(poziomSzczegolow);
  const [zz] = useState(wymagajZdjeciaPrzedZakryciem);
  const [wybranyFiltr, ustawFiltr] = useState<FiltrPanelu>('wszystkie');
  const [rozszerzone, ustawRozszerzone] = useState<ReadonlySet<string>>(new Set());
  const [blad, ustawBlad] = useState<string | null>(null);
  const [formularz, ustawFormularz] = useState<{ edytowany?: PunktWlasny } | null>(null);
  const [doUsuniecia, ustawDoUsuniecia] = useState<PunktWlasny | null>(null);
  const [czyszczenie, ustawCzyszczenie] = useState(false);
  const [wycofaneOtwarte, ustawWycofane] = useState(false);
  const korzen = useRef<HTMLDivElement>(null);

  const { indeks, listy, proces } = dane;
  // „Usterki otwarte” w „Prostym” tylko wtedy, gdy w projekcie są jakieś usterki.
  const saUsterki = projekt.checks?.custom.some((p) => p.kind === 'defect') ?? false;
  const filtry = FILTRY.filter(([k]) => k !== 'usterki' || poziom !== 'prosty' || saUsterki);
  const filtr: FiltrPanelu = filtry.some(([k]) => k === wybranyFiltr) ? wybranyFiltr : 'wszystkie';
  const procedura = proceduraDomu(projekt);
  const widok = useMemo(
    () => punktyEtapu(listy, projekt, procedura, proces),
    [listy, projekt, procedura, proces],
  );
  const dane_punktow = useMemo(() => {
    const m = new Map<string, PunktListy>();
    for (const l of listy) for (const p of l.punkty) m.set(p.id, p);
    return m;
  }, [listy]);
  const wlasne = useMemo(
    () => new Map((projekt.checks?.custom ?? []).map((p) => [p.id, p])),
    [projekt.checks],
  );
  const zestawy = useMemo(() => {
    const z = zestawProcedur();
    return new Map([[z.id, z]]);
  }, []);
  const opcjeH = useOpcjeHarmonogramu(proces, projekt);
  const h = useMemo(
    () =>
      projekt.construction ? harmonogram(proces, projekt, dzis, { zestawy, ...opcjeH }) : null,
    [proces, projekt, dzis, zestawy, opcjeH],
  );
  const nazwy = useMemo(() => nazwyKrokow(proces), [proces]);
  const nazwyEtapow = useMemo(() => new Map(indeks.etapy.map((e) => [e.id, e.nazwa])), [indeks]);
  // Postęp liczy punkty widoczne na tym poziomie szczegółów (w „Prostym” bez zaawansowanych).
  const widokPoziomu = useMemo(
    () => ({ ...widok, punkty: filtruj(widok.punkty, 'wszystkie', poziom) }),
    [widok, poziom],
  );
  const calosc = postepCalosci(widokPoziomu);
  const teraz = useMemo(
    () => coTeraz(listy, widok, proces, h, dzis, { poziom }),
    [listy, widok, proces, h, dzis, poziom],
  );
  // W „Prostym” bieżący etap z „Co teraz” jest od razu rozwinięty.
  const [otwarte, ustawOtwarte] = useState<ReadonlySet<string>>(() => {
    const e = teraz[0]?.punkt.etapId;
    return poziom === 'prosty' && e !== undefined ? new Set([e]) : new Set();
  });

  const wykonaj = (op: Operacja | null): boolean => {
    if (op === null) return true;
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    return w.ok;
  };
  const naStatus = (p: PunktWidoku, status: StatusPunktu) =>
    wykonaj(operacjeStatusuPunktu(p, projekt, dzis, status));

  const przelacz = (
    zbior: ReadonlySet<string>,
    ustaw: (s: ReadonlySet<string>) => void,
    id: string,
  ) => {
    const nowy = new Set(zbior);
    if (!nowy.delete(id)) nowy.add(id);
    ustaw(nowy);
  };
  const pokaz = (p: PunktWidoku) => {
    ustawOtwarte((s) => new Set(s).add(p.etapId));
    ustawFiltr('wszystkie');
    requestAnimationFrame(() => {
      const el = korzen.current?.querySelector<HTMLInputElement>(
        `input[data-punkt-pole="${p.id}"]`,
      );
      el?.scrollIntoView?.({ block: 'nearest' });
      el?.focus();
    });
  };

  // Prośba z karty „Co teraz” (E21-05d): otwarcie etapu i fokus na punkcie (tylko stabilne settery i ref).
  useEffect(
    () =>
      nasluchuj(({ etapId, punktId }) => {
        ustawOtwarte((s) => new Set(s).add(etapId));
        ustawFiltr('wszystkie');
        requestAnimationFrame(() => {
          const el = korzen.current?.querySelector<HTMLInputElement>(
            `input[data-punkt-pole="${punktId}"]`,
          );
          el?.scrollIntoView?.({ block: 'nearest' });
          el?.focus();
        });
      }),
    [],
  );

  const zapiszWlasny = (
    zmiany: Pick<PunktWlasny, 'title' | 'stageId' | 'kind' | 'why'>,
    stary: PunktWlasny | undefined,
  ) => {
    const id = stary?.id ?? noweIdPunktuWlasnego(new Set(wlasne.keys()));
    const { stageId, title, kind, why } = zmiany;
    const check: PunktWlasny = {
      id,
      stageId,
      ...(stary?.stepId !== undefined && stary.stageId === stageId ? { stepId: stary.stepId } : {}),
      title,
      ...(why === undefined ? {} : { why }),
      ...(kind === undefined ? {} : { kind }),
    };
    if (wykonaj({ type: 'setCustomCheck', check })) {
      ustawFormularz(null);
      ustawOtwarte((s) => new Set(s).add(stageId));
    }
  };

  const wyczysc = async () => {
    ustawCzyszczenie(false);
    const kopia = await utworzMigawke(
      magazyn.getState().historia.projekt,
      'przed-wyczyszczeniem-list',
    );
    if (
      !kopia.ok &&
      !(await (
        await import('./zgodaBezKopii')
      ).zapytajOBrakKopii(
        kopia.blad,
        'Wyczyszczenie list można cofnąć (Cofnij), ale kopii w historii wersji nie będzie.',
      ))
    ) {
      return;
    }
    // Stan po migawce: edycja w czasie jej tworzenia (await) nie może zostać pominięta.
    wykonaj({ type: 'setChecks', checks: null });
  };

  // Skróty eksperta (ADR-049 p. 6): j/k — następny/poprzedni punkt, x — odhacz, n — notatka; tylko przy fokusie w panelu.
  const naKlawisz = (e: KeyboardEvent<HTMLDivElement>) => {
    if (poziom !== 'ekspert' || e.ctrlKey || e.metaKey || e.altKey) return;
    const cel = e.target as HTMLElement;
    if (cel.closest('input:not([type="checkbox"]),textarea,select,[role="alertdialog"]')) return;
    if (e.key !== 'j' && e.key !== 'k' && e.key !== 'x' && e.key !== 'n') return;
    const pola = Array.from(
      korzen.current?.querySelectorAll<HTMLInputElement>('input[data-punkt-pole]') ?? [],
    );
    const wiersz = cel.closest('[data-testid="punkt-listy"]');
    const i = pola.findIndex((x) => x.closest('[data-testid="punkt-listy"]') === wiersz);
    if (e.key === 'x' || e.key === 'n') {
      if (i < 0) return;
      e.preventDefault();
      if (e.key === 'x') pola[i]?.click();
      else wiersz?.querySelector<HTMLButtonElement>('[data-akcja="notatka"]')?.click();
      return;
    }
    e.preventDefault();
    const nastepny = e.key === 'j' ? (i < 0 ? 0 : i + 1) : i < 0 ? pola.length - 1 : i - 1;
    pola[Math.max(0, Math.min(pola.length - 1, nastepny))]?.focus();
  };

  const etapDomyslny = [...otwarte][0] ?? indeks.etapy[0]?.id ?? '';
  const wycofane = [
    ...widok.wycofane,
    ...widok.ostrzezenia
      .filter((o) => o.rodzaj === 'nieznany-punkt')
      .map((o) => ({ id: o.punktId, tytul: `Punkt spoza listy (${o.punktId})` })),
  ];

  return (
    <div ref={korzen} onKeyDown={naKlawisz} data-poziom={poziom}>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="zastrzezenie-list">
        {ZASTRZEZENIE_PANELU}
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-2" data-testid="postep-list">
        <span className="text-sm font-medium">
          Postęp: <span data-testid="postep-calosci">{opisPostepu(calosc)}</span> punktów
        </span>
        <Pasek p={calosc} nazwa="Postęp wszystkich list" />
      </div>
      {blad && (
        <p role="alert" className="mb-2 text-sm text-blad">
          {blad}
        </p>
      )}
      {teraz.length > 0 && (
        <section aria-label="Co teraz" className="mb-3" data-testid="co-teraz">
          <h3 className="text-sm font-semibold">Co teraz</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {teraz.map(({ punkt, powod }) => (
              <li key={punkt.id} className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1">
                  {punkt.tytul}{' '}
                  <span className="text-xs text-tekst-slaby">
                    — {nazwyEtapow.get(punkt.etapId) ?? punkt.etapId}, {POWODY[powod]}
                  </span>
                </span>
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  aria-label={`Pokaż na liście: ${punkt.tytul}`}
                  onClick={() => pokaz(punkt)}
                >
                  Pokaż
                </Przycisk>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div
        role="group"
        aria-label="Filtr punktów"
        className="segmenty mb-2 w-fit max-w-full"
        data-testid="filtr-list"
      >
        {filtry.map(([k, n]) => (
          <button
            key={k}
            type="button"
            aria-pressed={filtr === k}
            onClick={() => ustawFiltr(k)}
            className="segment px-2.5 py-1.5 max-sm:min-h-11"
          >
            {n}
          </button>
        ))}
      </div>
      <div className="mb-2 flex flex-wrap gap-2">
        <Przycisk
          className={DOTYK}
          aria-expanded={formularz !== null}
          onClick={() => ustawFormularz((f) => (f === null ? {} : null))}
        >
          Dodaj punkt własny
        </Przycisk>
        {projekt.checks !== undefined && (
          <Przycisk className={DOTYK} onClick={() => ustawCzyszczenie(true)}>
            Wyczyść listy
          </Przycisk>
        )}
      </div>
      {formularz !== null && (
        <PanelListFormularz
          key={formularz.edytowany?.id ?? 'nowy'}
          etapy={indeks.etapy}
          etapDomyslny={formularz.edytowany?.stageId ?? etapDomyslny}
          {...(formularz.edytowany ? { poczatkowy: formularz.edytowany } : {})}
          naZapisz={(z) => zapiszWlasny(z, formularz.edytowany)}
          naAnuluj={() => ustawFormularz(null)}
        />
      )}
      <ol aria-label="Etapy list kontrolnych" className="flex flex-col gap-1">
        {indeks.etapy.map((e) => {
          const lista = listy.find((l) => l.etap === e.id);
          const postep = postepEtapu(widokPoziomu, e.id);
          const otwarty = otwarte.has(e.id);
          const idTresci = `${idPanelu}-etap-${e.id}`;
          const doPokazania = widok.punkty.filter((p) => p.etapId === e.id);
          const usterki = filtr === 'usterki';
          const otwarteUsterki = (l: PunktWidoku[]) =>
            l.filter((x) => x.rodzaj === 'usterka' && x.status === 'todo');
          const podstawowe = usterki
            ? otwarteUsterki(doPokazania)
            : filtruj(doPokazania, filtr as FiltrList, poziom);
          const wszystkie = usterki
            ? podstawowe
            : filtruj(doPokazania, filtr as FiltrList, 'pelny');
          const ukryte = wszystkie.length - podstawowe.length;
          const pelne = rozszerzone.has(e.id);
          const widoczne = pelne ? wszystkie : podstawowe;
          const grupy: { nazwa: string | null; punkty: PunktWidoku[] }[] = [];
          for (const p of widoczne) {
            const nazwa = p.wlasny ? 'Własne punkty' : (dane_punktow.get(p.id)?.grupa ?? null);
            // Jedna sekcja na grupę (w kolejności pierwszego punktu), także gdy grupa się przeplata.
            const istniejaca = grupy.find((g) => g.nazwa === nazwa);
            if (istniejaca) istniejaca.punkty.push(p);
            else grupy.push({ nazwa, punkty: [p] });
          }
          const kroki =
            otwarty && h
              ? (proces.etapy.find((x) => x.id === e.id)?.kroki ?? []).filter(
                  (k) =>
                    h.kroki.find((s) => s.id === k.id)?.status !== 'done' &&
                    propozycjaZamknieciaKroku(widok, k.id),
                )
              : [];
          return (
            <li
              key={e.id}
              className="rounded-pole border border-obramowanie"
              data-testid={`etap-listy-${e.id}`}
            >
              <h3 className="text-sm font-medium">
                <button
                  type="button"
                  aria-expanded={otwarty}
                  aria-controls={otwarty ? idTresci : undefined}
                  onClick={() => przelacz(otwarte, ustawOtwarte, e.id)}
                  className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-left max-sm:min-h-11"
                >
                  <span>{e.nazwa}</span>
                  <span className="flex items-center gap-2 text-xs font-normal text-tekst-slaby">
                    <Pasek p={postep} nazwa={`Postęp etapu ${e.nazwa}`} />
                    <span data-testid="postep-etapu-listy">
                      {postep.procent === null ? '—' : opisPostepu(postep)}
                    </span>
                  </span>
                </button>
              </h3>
              {otwarty && (
                <div id={idTresci} className="border-t border-obramowanie p-2">
                  <p className="mb-1 text-xs text-tekst-slaby">{e.opis}</p>
                  {lista?.status === 'do-recenzji' && (
                    <p
                      className="mb-1 text-xs font-medium text-ostrzezenie"
                      data-testid="wersja-robocza"
                    >
                      {PLAKIETKA_ROBOCZA}
                    </p>
                  )}
                  {kroki.map((k) => (
                    <div
                      key={k.id}
                      className="mb-1 flex flex-wrap items-center gap-2 text-sm"
                      data-testid="propozycja-kroku"
                    >
                      <span>Wszystkie punkty kroku „{nazwy.get(k.id) ?? k.id}” są zrobione.</span>
                      <Przycisk
                        rozmiar="xs"
                        className={DOTYK}
                        onClick={() => {
                          const op = operacjeStatusuKroku(proces, projekt, k.id, 'done', dzis);
                          if (op.ok) wykonaj(op.wartosc);
                          else ustawBlad(op.blad);
                        }}
                      >
                        Oznacz krok jako zakończony
                      </Przycisk>
                    </div>
                  ))}
                  {grupy.length === 0 && (
                    <p className="text-sm text-tekst-slaby">Brak punktów dla tego filtra.</p>
                  )}
                  {grupy.map((g) => (
                    <div key={g.nazwa ?? ''} className="mb-1">
                      {g.nazwa !== null && (
                        <h4 className="mb-0.5 text-xs font-semibold text-tekst-slaby">{g.nazwa}</h4>
                      )}
                      <ul className="flex flex-col gap-1">
                        {g.punkty.map((p) => {
                          const w = wlasne.get(p.id);
                          return (
                            <PanelListPunkt
                              key={p.id}
                              p={p}
                              dane={dane_punktow.get(p.id)}
                              poziom={poziom}
                              zwarty={poziom === 'ekspert'}
                              stan={projekt.checks?.state[p.id]}
                              blokadaZz={blokadaZdjeciaPrzedZakryciem(
                                p,
                                projekt.checks?.state[p.id],
                                zz,
                              )}
                              dzis={dzis}
                              listy={listy}
                              naStatus={naStatus}
                              {...(w
                                ? {
                                    naEdytuj: () => ustawFormularz({ edytowany: w }),
                                    naUsun: () => ustawDoUsuniecia(w),
                                  }
                                : {})}
                            />
                          );
                        })}
                      </ul>
                    </div>
                  ))}
                  {poziom === 'prosty' && ukryte > 0 && (
                    <Przycisk
                      className={DOTYK}
                      aria-expanded={pelne}
                      onClick={() => przelacz(rozszerzone, ustawRozszerzone, e.id)}
                    >
                      {pelne ? 'Mniej punktów' : `Więcej punktów (${ukryte})`}
                    </Przycisk>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {wycofane.length > 0 && (
        <section className="mt-3" aria-label="Punkty wycofane" data-testid="punkty-wycofane">
          <Przycisk
            className={DOTYK}
            aria-expanded={wycofaneOtwarte}
            onClick={() => ustawWycofane((o) => !o)}
          >
            Punkty wycofane ({wycofane.length})
          </Przycisk>
          {wycofaneOtwarte && (
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              <li className="text-xs text-tekst-slaby">
                Tych punktów nie ma już w aktualnych listach; Twoje odhaczenia zostają w projekcie.
              </li>
              {wycofane.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center gap-2">
                  <span className="min-w-0 flex-1">{p.tytul}</span>
                  <Przycisk
                    rozmiar="xs"
                    className={DOTYK}
                    aria-label={`Usuń wpis: ${p.tytul}`}
                    onClick={() => wykonaj({ type: 'setCheckState', itemId: p.id, state: null })}
                  >
                    Usuń wpis
                  </Przycisk>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <EksportList
        etapy={indeks.etapy}
        listy={listy}
        widok={widok}
        projekt={projekt}
        poziom={poziom}
        dzis={dzis}
      />
      {doUsuniecia && (
        <Potwierdzenie
          tytul="Usunąć punkt własny?"
          opis={`Punkt „${doUsuniecia.title}” zostanie usunięty razem z odhaczeniem i powiązaniem z wydatkami. „Cofnij” przywraca go.`}
          pozycje={[]}
          zatwierdz="Usuń punkt"
          naZgode={() => {
            wykonaj({ type: 'removeCustomCheck', id: doUsuniecia.id });
            ustawDoUsuniecia(null);
          }}
          naAnuluj={() => ustawDoUsuniecia(null)}
        />
      )}
      {czyszczenie && (
        <Potwierdzenie
          tytul="Wyczyścić listy kontrolne?"
          opis="Wszystkie odhaczenia, terminy, notatki i punkty własne znikną z projektu. Przed wyczyszczeniem powstanie kopia w historii wersji, a „Cofnij” przywraca listy."
          pozycje={[
            'Odhaczenia kroków listy kontrolnej procedury (kreator) zostają bez zmian.',
            'Plan budowy i kosztorys zostają bez zmian — poza powiązaniami wydatków i pozycji kosztorysu z punktami własnymi, które znikną razem z punktami.',
          ]}
          zatwierdz="Wyczyść listy"
          naZgode={() => void wyczysc()}
          naAnuluj={() => ustawCzyszczenie(false)}
        />
      )}
    </div>
  );
}
