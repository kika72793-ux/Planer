import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react';
import { harmonogram, type Harmonogram, type StanKroku } from '@/budowa/harmonogram';
import { operacjeStatusuKroku, operacjeZaplanuj } from '@/budowa/operacje';
import { przypomnienia, type Przypomnienie } from '@/budowa/przypomnienia';
import type { KrokProcesu, Proces } from '@/budowa/proces';
import { dokumentWymagany } from '@/budowa/blokery';
import type { PrzerwaDanych, PrzerwaObowiazujaca } from '@/budowa/przerwy';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import type { Wynik } from '@/wspolne/wynik';
import { opisBledu } from './bledy';
import { OdnosnikPoradnika, Pojecie } from './PojecieLeniwe';
import {
  ETYKIETA_SZACUNKU,
  etapyKrokow,
  IKONA_STATUSU,
  NAZWA_STATUSU,
  noweIdWykonawcy,
  nazwyKrokow,
  opisBlokera,
  opisZakresu,
  STATUSY,
  zapisKroku,
  zKrokiem,
} from './budowaUi';
import { dzisiaj } from './dzien';
import { funkcjaWlaczona } from './funkcje';
import { budowaWlaczona } from './budowaFlaga';
import { wczytajProcesBudowy } from './daneBudowy';
import { wczytajPrzerwyUi, type PrzerwyUi } from './przerwyDane';
import { zestawProcedur } from './zestawAplikacji';
import { useMagazyn, useProjekt } from './kontekst';
import { GaleriaEtapu } from './GaleriaEtapu';
import { fabryka, Leniwie } from './Leniwe';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import { DNI, zLiczba } from '@/wspolne/liczebniki';

/** Cele dotyku ≥ 44 px na telefonie (E16-05). */
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

const przypomnieniaOkresowe = fabryka(
  'PrzypomnieniaOkresowe',
  () => import('./PrzypomnieniaOkresowe'),
  (m) => m.default,
);

/** Przypomnienia okresowe (E22-04c): ładują się tylko przy funkcji „protokoły” i punktach z powtarzaniem/okresem. */
const maOkresowe = (p: Projekt): boolean =>
  funkcjaWlaczona('protokoly') &&
  Object.values(p.checks?.state ?? {}).some(
    (x) => x.repeat !== undefined || x.period !== undefined,
  );

/** Oś czasu (E16-02c) — osobny leniwy kawałek, doczytywany po jej rozwinięciu. */
const osCzasu = fabryka(
  'OsCzasu',
  () => import('./OsCzasu'),
  (m) => m.OsCzasu,
);

/** Notatnik budowy (E16-04b) — osobny leniwy kawałek (zdjęcia, IndexedDB), doczytywany z panelem planu. */
const notatnik = fabryka(
  'PanelNotatnika',
  () => import('./PanelNotatnika'),
  (m) => m.PanelNotatnika,
);

/** Panel „Listy kontrolne” (E21-05a, ADR-049) — osobny leniwy kawałek z danymi list. */
const panelList = fabryka(
  'PanelList',
  () => import('./PanelList'),
  (m) => m.PanelList,
);

/** Przerwy technologiczne i rezerwa pogodowa (E22-01c) — osobny leniwy kawałek. */
const przerwyKroku = fabryka(
  'PrzerwyKroku',
  () => import('./PrzerwyUi'),
  (m) => m.PrzerwyKroku,
);
const rezerwaPogodowa = fabryka(
  'RezerwaPogodowa',
  () => import('./PrzerwyUi'),
  (m) => m.RezerwaPogodowa,
);

function useProces(): { wynik: Wynik<Proces, string[]> | null; ponow: () => void } {
  const [wynik, ustaw] = useState<Wynik<Proces, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    let zywy = true;
    void wczytajProcesBudowy().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, [proba]);
  return {
    wynik,
    // Nieudane wczytanie nie jest pamiętane (`daneBudowy`) — „Spróbuj ponownie” ładuje od nowa.
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

const PRZERWOWE: readonly string[] = ['lamie-przerwe', 'sezon-zimowy'];
/** Kroki `przed` przerw, które łamie ręczna albo faktyczna data (znacznik na osi czasu). */
const krokiLamiace = (h: Harmonogram): ReadonlySet<string> =>
  new Set(
    h.ostrzezenia.flatMap((o) => (o.rodzaj === 'lamie-przerwe' && o.krokId ? [o.krokId] : [])),
  );

const DOKUMENTY_KIEDY: Readonly<Record<string, string>> = {
  zawsze: 'zawsze',
  zgloszenie: 'przy zgłoszeniu',
  pozwolenie: 'przy pozwoleniu',
  zalecany: 'zalecany',
};

/**
 * Panel „Plan budowy” (E16-02b, ADR-041): etapy procesu z postępem, kroki ze statusem (słowem
 * i ikoną), datami planu i faktycznymi, wykonawcą, notatkami i dokumentami, „Co blokuje”
 * z przyciskiem do przyczyny, „Na dziś” i „Zaplanuj od daty”. Czasy typowe to szacunek.
 * Każda zmiana to jedna operacja (złożone — jeden `batch`, jedno „Cofnij”).
 */
export function PanelPlanuBudowy({ naZaznacz }: { naZaznacz?: (id: string) => void }) {
  const listy = funkcjaWlaczona('listy');
  if (!budowaWlaczona()) return listy ? <ListyLeniwie osadzony={false} /> : null;
  return <PanelPlanu naZaznacz={naZaznacz} listy={listy} />;
}

function ListyLeniwie({ osadzony }: { osadzony: boolean }) {
  return (
    <Leniwie opis="listy kontrolne">
      {(proba) => {
        const Listy = panelList(proba);
        return <Listy osadzony={osadzony} />;
      }}
    </Leniwie>
  );
}

const ZAKLADKI = [
  ['plan', 'Harmonogram'],
  ['listy', 'Listy kontrolne'],
] as const;

/** Zakładki „Harmonogram” (domyślna — dotychczasowa treść) i „Listy kontrolne” (E21-05a). */
function Zakladki({
  id,
  aktywna,
  naWybor,
  listyOdwiedzone,
}: {
  id: string;
  aktywna: 'plan' | 'listy';
  /** Panel zakładki „Listy kontrolne” istnieje dopiero po pierwszym wejściu (`aria-controls` nie wskazuje pustki). */
  listyOdwiedzone: boolean;
  naWybor: (z: 'plan' | 'listy') => void;
}) {
  const naKlawisz = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End')
      return;
    e.preventDefault();
    const nowa = aktywna === 'plan' ? 'listy' : 'plan';
    naWybor(nowa);
    document.getElementById(`${id}-zakladka-${nowa}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Widok panelu Plan budowy" className="mb-2 flex gap-1">
      {ZAKLADKI.map(([k, nazwa]) => (
        <button
          key={k}
          type="button"
          role="tab"
          id={`${id}-zakladka-${k}`}
          aria-selected={aktywna === k}
          aria-controls={k === 'listy' && !listyOdwiedzone ? undefined : `${id}-widok-${k}`}
          tabIndex={aktywna === k ? 0 : -1}
          onClick={() => naWybor(k)}
          onKeyDown={naKlawisz}
          className={`rounded-pole border px-3 py-1.5 text-sm max-sm:min-h-11 ${
            aktywna === k
              ? 'border-akcent bg-akcent font-medium text-akcent-tekst'
              : 'border-obramowanie'
          }`}
        >
          {nazwa}
        </button>
      ))}
    </div>
  );
}

function PanelPlanu({ naZaznacz, listy }: { naZaznacz?: (id: string) => void; listy: boolean }) {
  const { wynik: proces, ponow } = useProces();
  const idNaglowka = useId();
  const [zakladka, ustawZakladke] = useState<'plan' | 'listy'>('plan');
  const [listyOdwiedzone, ustawOdwiedzone] = useState(false);
  const wybierz = (z: 'plan' | 'listy') => {
    ustawZakladke(z);
    if (z === 'listy') ustawOdwiedzone(true);
  };
  // Jeden dzień dla całego panelu (plan, notatnik) — liczony raz na render.
  const dzis = dzisiaj();
  return (
    <section aria-labelledby={idNaglowka} className="karta p-4" data-testid="plan-budowy">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id={idNaglowka} className="mr-auto font-semibold">
          Plan budowy
        </h2>
        <PrzyciskPomocy panel="plan-budowy" tytul="Plan budowy" />
      </div>
      {listy && (
        <Zakladki
          id={idNaglowka}
          aktywna={zakladka}
          naWybor={wybierz}
          listyOdwiedzone={listyOdwiedzone}
        />
      )}
      {listy && listyOdwiedzone && (
        <div
          role="tabpanel"
          id={`${idNaglowka}-widok-listy`}
          aria-labelledby={`${idNaglowka}-zakladka-listy`}
          hidden={zakladka !== 'listy'}
        >
          <ListyLeniwie osadzony />
        </div>
      )}
      <div
        {...(listy
          ? {
              role: 'tabpanel',
              id: `${idNaglowka}-widok-plan`,
              'aria-labelledby': `${idNaglowka}-zakladka-plan`,
            }
          : {})}
        hidden={listy && zakladka !== 'plan'}
      >
        {proces === null && <p className="text-sm text-tekst-slaby">Ładowanie: proces budowy…</p>}
        {proces && !proces.ok && (
          <div role="alert" className="text-sm text-blad">
            <p>Nie udało się wczytać procesu budowy.</p>
            <ul className="list-disc pl-5">
              {proces.blad.slice(0, 3).map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
            <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
              Spróbuj ponownie
            </Przycisk>
          </div>
        )}
        {proces?.ok && <TrescPlanu proces={proces.wartosc} dzis={dzis} naZaznacz={naZaznacz} />}
        {proces?.ok && (
          <section
            aria-labelledby={`${idNaglowka}-notatnik`}
            className="mt-4 border-t border-obramowanie pt-3"
            data-testid="notatnik-budowy"
          >
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h3 id={`${idNaglowka}-notatnik`} className="mr-auto text-sm font-semibold">
                Notatnik budowy
              </h3>
              <PrzyciskPomocy panel="notatnik" tytul="Notatnik budowy" />
            </div>
            <Leniwie opis="notatnik budowy">
              {(proba) => {
                const Notatnik = notatnik(proba);
                return <Notatnik proces={proces.wartosc} dzis={dzis} />;
              }}
            </Leniwie>
          </section>
        )}
      </div>
    </section>
  );
}

function TrescPlanu({
  proces,
  dzis,
  naZaznacz,
}: {
  proces: Proces;
  dzis: string;
  naZaznacz: ((id: string) => void) | undefined;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const idPanelu = useId();
  // Procedura jest w panelu domu — zaznaczamy pierwszy dom projektu.
  const naWybierzProcedure = naZaznacz
    ? () => {
        const dom = projekt.objects.find((o) => o.type === 'house');
        if (dom) naZaznacz(dom.id);
      }
    : undefined;
  const zestawy = useMemo(() => {
    const z = zestawProcedur();
    return new Map([[z.id, z]]);
  }, []);
  // Przerwy liczą się do dat zawsze; funkcja „Przerwy” chowa tylko interfejs (ADR-051 p. 11).
  const [przerwyUi, ustawPrzerwyUi] = useState<PrzerwyUi | null>(null);
  useEffect(() => {
    let zywy = true;
    void wczytajPrzerwyUi(proces).then((w) => {
      if (zywy) ustawPrzerwyUi(w);
    });
    return () => {
      zywy = false;
    };
  }, [proces]);
  const przerwy = useMemo(() => przerwyUi?.obowiazujace(projekt), [przerwyUi, projekt]);
  const przerwyWlaczone = funkcjaWlaczona('przerwy');
  const h = useMemo(
    () => harmonogram(proces, projekt, dzis, { zestawy, ...(przerwy ? { przerwy } : {}) }),
    [proces, projekt, dzis, zestawy, przerwy],
  );
  const nazwy = useMemo(() => nazwyKrokow(proces), [proces]);
  const etapy = useMemo(() => etapyKrokow(proces), [proces]);
  const budowa = projekt.construction;
  const [blad, ustawBlad] = useState<string | null>(null);
  const [otwarteEtapy, ustawEtapy] = useState<ReadonlySet<string>>(new Set());
  const [otwarteKroki, ustawKroki] = useState<ReadonlySet<string>>(new Set());
  const [osOtwarta, ustawOs] = useState(false);
  // E22-14f1: po zmianie przerwy daty zapisane z „Zaplanuj od daty” są nieaktualne — podpowiedź
  // z przyciskiem zamiast cichego przeliczenia (nie nadpisujemy ręcznych dat bez wiedzy użytkownika).
  const [przeplanuj, ustawPrzeplanuj] = useState(false);

  const wykonaj = (op: Wynik<Operacja, string> | Operacja): boolean => {
    const w = 'ok' in op ? op : ({ ok: true, wartosc: op } as const);
    if (!w.ok) {
      ustawBlad(w.blad);
      return false;
    }
    const wynik = magazyn.getState().sprobuj(w.wartosc);
    ustawBlad(wynik.ok ? null : opisBledu(wynik.blad));
    if (
      wynik.ok &&
      w.wartosc.type === 'setTechGap' &&
      budowa?.start !== undefined &&
      Object.values(budowa.steps).some((k) => k.planStart !== undefined)
    ) {
      ustawPrzeplanuj(true);
    }
    return wynik.ok;
  };

  const pokazKrok = (id: string) => {
    const etap = etapy.get(id);
    if (etap) ustawEtapy((s) => new Set(s).add(etap));
    ustawKroki((s) => new Set(s).add(id));
    // Fokus po narysowaniu rozwiniętego kroku (następna klatka).
    requestAnimationFrame(() => {
      const el = document.getElementById(`${idPanelu}-krok-${id}`);
      el?.scrollIntoView?.({ block: 'nearest' });
      el?.focus();
    });
  };
  const przelacz = (
    zbior: ReadonlySet<string>,
    ustaw: (s: ReadonlySet<string>) => void,
    id: string,
  ) => {
    const nowy = new Set(zbior);
    if (!nowy.delete(id)) nowy.add(id);
    ustaw(nowy);
  };

  return (
    <>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="szacunek-czasu">
        Czasy w planie to {ETYKIETA_SZACUNKU}: {proces.zrodloCzasu.opis}
        {proces.zrodloCzasu.zweryfikowane ? '' : ' Nie zweryfikowano ze źródłem.'}
      </p>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="slowniczek">
        Pojęcia: <Pojecie id="stan-zero">stan zero</Pojecie>,{' '}
        <Pojecie id="lawa-fundamentowa">ława fundamentowa</Pojecie>,{' '}
        <Pojecie id="plyta-fundamentowa">płyta fundamentowa</Pojecie>,{' '}
        <Pojecie id="strop">strop</Pojecie>, <Pojecie id="wieniec">wieniec</Pojecie>,{' '}
        <Pojecie id="wiezba-dachowa">więźba dachowa</Pojecie>, <Pojecie id="sso">SSO</Pojecie>,{' '}
        <Pojecie id="ssz">SSZ</Pojecie>, <Pojecie id="stan-deweloperski">stan deweloperski</Pojecie>
        , <Pojecie id="przylacze">przyłącze</Pojecie>,{' '}
        <Pojecie id="odbior-budynku">odbiór budynku</Pojecie>,{' '}
        <Pojecie id="dziennik-budowy">dziennik budowy</Pojecie>,{' '}
        <Pojecie id="kierownik-budowy">kierownik budowy</Pojecie>,{' '}
        <Pojecie id="inspektor-nadzoru">inspektor nadzoru</Pojecie>
      </p>
      <Planowanie
        proces={proces}
        projekt={projekt}
        maPlan={budowa !== undefined}
        wykonaj={wykonaj}
        dzis={dzis}
        przerwy={przerwy}
      />
      {przeplanuj && budowa?.start !== undefined && (
        <div
          role="status"
          className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ostrzezenie"
          data-testid="podpowiedz-zaplanuj-ponownie"
        >
          <span>
            Zmieniono przerwę — zapisane daty planu jeszcze jej nie uwzględniają. Daty ręczne kroków
            niezrobionych zostaną zastąpione wyliczonymi.
          </span>
          <Przycisk
            className={DOTYK}
            onClick={() => {
              const ok = wykonaj(
                operacjeZaplanuj(proces, projekt, budowa.start ?? dzis, przerwy ? { przerwy } : {}),
              );
              if (ok) ustawPrzeplanuj(false);
            }}
          >
            Zaplanuj ponownie
          </Przycisk>
          <Przycisk className={DOTYK} onClick={() => ustawPrzeplanuj(false)}>
            Zostaw daty
          </Przycisk>
        </div>
      )}
      {blad && (
        <p role="alert" className="mb-2 text-sm text-blad">
          {blad}
        </p>
      )}
      {budowa && (
        <>
          <section aria-label="Oś czasu" className="mb-3" data-testid="sekcja-osi">
            <Przycisk
              className={DOTYK}
              aria-expanded={osOtwarta}
              aria-controls={osOtwarta ? `${idPanelu}-os` : undefined}
              onClick={() => ustawOs((o) => !o)}
            >
              {osOtwarta ? 'Ukryj oś czasu' : 'Pokaż oś czasu'}
            </Przycisk>
            {osOtwarta && (
              <div id={`${idPanelu}-os`} className="mt-2">
                <Leniwie opis="oś czasu">
                  {(proba) => {
                    const Os = osCzasu(proba);
                    return (
                      <Os
                        etapy={proces.etapy}
                        h={h}
                        dzis={dzis}
                        naKrok={pokazKrok}
                        {...(przerwyWlaczone ? { lamiePrzerwe: krokiLamiace(h) } : {})}
                      />
                    );
                  }}
                </Leniwie>
              </div>
            )}
          </section>
          {przerwyWlaczone && (
            <Leniwie opis="rezerwa pogodowa">
              {(proba) => {
                const Rezerwa = rezerwaPogodowa(proba);
                return <Rezerwa projekt={projekt} h={h} wykonaj={wykonaj} />;
              }}
            </Leniwie>
          )}
          <NaDzis h={h} dzis={dzis} nazwy={nazwy} naPokaz={pokazKrok} />
          {h.ostrzezenia.length > 0 && (
            <ul className="mb-2 text-xs text-ostrzezenie" data-testid="ostrzezenia-planu">
              {h.ostrzezenia
                .filter((o) => przerwyWlaczone || !PRZERWOWE.includes(o.rodzaj))
                .slice(0, 5)
                .map((o) => (
                  <li key={`${o.rodzaj}-${o.krokId ?? ''}-${o.komunikat}`}>⚠ {o.komunikat}</li>
                ))}
            </ul>
          )}
          <ol aria-label="Etapy budowy" className="flex flex-col gap-1">
            {proces.etapy
              .filter((e) => e.wycofany !== true)
              .map((e) => {
                const stan = h.etapy.find((x) => x.id === e.id);
                if (!stan || stan.obowiazujace + stan.pominiete === 0) return null;
                const otwarty = otwarteEtapy.has(e.id);
                const idTresci = `${idPanelu}-etap-${e.id}`;
                return (
                  <li
                    key={e.id}
                    className="rounded-pole border border-obramowanie"
                    data-testid={`etap-${e.id}`}
                  >
                    <button
                      type="button"
                      aria-expanded={otwarty}
                      aria-controls={otwarty ? idTresci : undefined}
                      onClick={() => przelacz(otwarteEtapy, ustawEtapy, e.id)}
                      className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-left text-sm font-medium max-sm:min-h-11"
                    >
                      <span>{e.nazwa}</span>
                      <span className="flex items-center gap-2 text-xs font-normal text-tekst-slaby">
                        <progress
                          value={stan.zrobione}
                          max={Math.max(1, stan.obowiazujace)}
                          aria-label={`Postęp etapu ${e.nazwa}`}
                          className="w-16"
                        />
                        <span data-testid="postep-etapu">
                          {stan.zrobione} z {stan.obowiazujace}
                        </span>
                      </span>
                    </button>
                    {otwarty && (
                      <div id={idTresci} className="border-t border-obramowanie p-2">
                        <p className="mb-1 text-xs text-tekst-slaby">{e.opis}</p>
                        <OdnosnikPoradnika proces={proces} etapId={e.id} nazwa={e.nazwa} />
                        {funkcjaWlaczona('raport-postepu') && <GaleriaEtapu etapId={e.id} />}
                        <ul className="flex flex-col gap-1">
                          {e.kroki.map((k) => {
                            const s = h.kroki.find((x) => x.id === k.id);
                            return s ? (
                              <KrokBudowyWiersz
                                key={k.id}
                                idPanelu={idPanelu}
                                krok={k}
                                stan={s}
                                h={h}
                                proces={proces}
                                projekt={projekt}
                                dzis={dzis}
                                nazwy={nazwy}
                                przerwyKroku={
                                  przerwyWlaczone
                                    ? (przerwyUi?.dane.przerwy ?? []).filter(
                                        (r) => r.po === k.id || r.przed === k.id,
                                      )
                                    : []
                                }
                                otwarty={otwarteKroki.has(k.id)}
                                naPrzelacz={() => przelacz(otwarteKroki, ustawKroki, k.id)}
                                naPokaz={pokazKrok}
                                naWybierzProcedure={naWybierzProcedure}
                                wykonaj={wykonaj}
                              />
                            ) : null;
                          })}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
          </ol>
          <Wykonawcy projekt={projekt} wykonaj={wykonaj} />
        </>
      )}
    </>
  );
}

/** „Utwórz plan” i „Zaplanuj od daty” — plan z dat wyliczonych przejściem w przód (jeden `batch`). */
function Planowanie({
  proces,
  projekt,
  maPlan,
  wykonaj,
  dzis,
  przerwy,
}: {
  proces: Proces;
  projekt: Projekt;
  maPlan: boolean;
  wykonaj: (op: Wynik<Operacja, string> | Operacja) => boolean;
  dzis: string;
  przerwy: ReadonlyMap<string, PrzerwaObowiazujaca> | undefined;
}) {
  const idDaty = useId();
  const [data, ustawDate] = useState(projekt.construction?.start ?? dzis);
  return (
    <div className="mb-3 flex flex-wrap items-end gap-2">
      {!maPlan && (
        <Przycisk
          className={DOTYK}
          wariant="podstawowy"
          onClick={() => wykonaj({ type: 'setConstructionPlan', plan: { processId: proces.id } })}
        >
          Utwórz plan budowy
        </Przycisk>
      )}
      <div className="flex flex-col gap-1">
        <label htmlFor={idDaty} className="text-sm text-tekst-slaby">
          Początek budowy
        </label>
        <input
          id={idDaty}
          type="date"
          value={data}
          onChange={(e) => ustawDate(e.target.value)}
          className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
        />
      </div>
      <Przycisk
        className={DOTYK}
        onClick={() => wykonaj(operacjeZaplanuj(proces, projekt, data, przerwy ? { przerwy } : {}))}
      >
        Zaplanuj od daty
      </Przycisk>
    </div>
  );
}

const OPIS_PRZYPOMNIENIA = (p: Przypomnienie): string => {
  switch (p.rodzaj) {
    case 'po-terminie':
      return `po terminie o ${zLiczba(p.dni ?? 0, DNI)}`;
    case 'start-wkrotce':
      return p.dni === 0 ? 'start dziś' : `start za ${zLiczba(p.dni ?? 0, DNI)}`;
    case 'wlasne':
      return 'twoje przypomnienie';
    case 'brak-dokumentu':
      return 'brakuje dokumentu z poprzedniego kroku';
  }
};

/** „Na dziś”: kroki w trakcie i przypomnienia (po terminie, start wkrótce, własne, brak dokumentu). */
function NaDzis({
  h,
  dzis,
  nazwy,
  naPokaz,
}: {
  h: Harmonogram;
  dzis: string;
  nazwy: ReadonlyMap<string, string>;
  naPokaz: (id: string) => void;
}) {
  const projekt = useProjekt((s) => s.historia.projekt);
  const przyp = przypomnienia(h, dzis);
  const wTrakcie = h.kroki.filter((k) => k.status === 'doing');
  const nazwa = (id: string) => nazwy.get(id) ?? id;
  return (
    <section aria-label="Na dziś" className="mb-3" data-testid="na-dzis">
      <h3 className="text-sm font-semibold">Na dziś</h3>
      {przyp.length === 0 && wTrakcie.length === 0 ? (
        <p className="text-xs text-tekst-slaby">Nic na dziś.</p>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {wTrakcie.map((k) => (
            <li
              key={`trakcie-${k.id}`}
              className="flex flex-wrap items-center justify-between gap-1"
            >
              <span>
                {nazwa(k.id)} — {NAZWA_STATUSU.doing}
              </span>
              <Przycisk
                className={DOTYK}
                rozmiar="xs"
                aria-label={`Pokaż krok: ${nazwa(k.id)}`}
                onClick={() => naPokaz(k.id)}
              >
                Pokaż
              </Przycisk>
            </li>
          ))}
          {przyp.map((p) => (
            <li
              key={`${p.rodzaj}-${p.krokId}-${p.dokumentId ?? ''}`}
              className="flex flex-wrap items-center justify-between gap-1"
            >
              <span>
                {nazwa(p.krokId)} — {OPIS_PRZYPOMNIENIA(p)}
              </span>
              <Przycisk
                className={DOTYK}
                rozmiar="xs"
                aria-label={`Pokaż krok: ${nazwa(p.krokId)}`}
                onClick={() => naPokaz(p.krokId)}
              >
                Pokaż
              </Przycisk>
            </li>
          ))}
        </ul>
      )}
      {maOkresowe(projekt) && (
        <Leniwie opis="przypomnienia okresowe">
          {(proba) => {
            const Okresowe = przypomnieniaOkresowe(proba);
            return <Okresowe />;
          }}
        </Leniwie>
      )}
    </section>
  );
}

function KrokBudowyWiersz({
  idPanelu,
  krok,
  stan,
  h,
  proces,
  projekt,
  dzis,
  nazwy,
  przerwyKroku: przerwyDanych,
  otwarty,
  naPrzelacz,
  naPokaz,
  naWybierzProcedure,
  wykonaj,
}: {
  idPanelu: string;
  krok: KrokProcesu;
  stan: StanKroku;
  h: Harmonogram;
  proces: Proces;
  projekt: Projekt;
  dzis: string;
  nazwy: ReadonlyMap<string, string>;
  /** Przerwy z danych dotyczące kroku (puste, gdy funkcja „Przerwy” wyłączona albo brak danych). */
  przerwyKroku: readonly PrzerwaDanych[];
  otwarty: boolean;
  naPrzelacz: () => void;
  naPokaz: (id: string) => void;
  naWybierzProcedure: (() => void) | undefined;
  wykonaj: (op: Wynik<Operacja, string> | Operacja) => boolean;
}) {
  const idTresci = `${idPanelu}-tresc-krok-${krok.id}`;
  const idStatusu = useId();
  const idWykonawcy = useId();
  const idNotatek = useId();
  const idPrzypomnienia = useId();
  const budowa = projekt.construction;
  const zapis = zapisKroku(budowa, krok.id);
  const zapiszKrok = (zmiany: Partial<typeof zapis>) =>
    wykonaj({
      type: 'setConstructionStep',
      stepId: krok.id,
      step: zKrokiem(zapis, zmiany),
    });
  const nazwa = (id: string) => nazwy.get(id) ?? id;
  const twarde = stan.blokery.filter((b) => b.waga === 'twarda');
  const lamie = h.ostrzezenia.some((o) => o.rodzaj === 'lamie-przerwe' && o.krokId === krok.id);

  return (
    <li
      className="rounded-pole border border-obramowanie"
      data-testid={`krok-${krok.id}`}
      data-status={stan.status}
    >
      <button
        type="button"
        id={`${idPanelu}-krok-${krok.id}`}
        aria-expanded={otwarty}
        aria-controls={otwarty ? idTresci : undefined}
        onClick={naPrzelacz}
        className="flex w-full flex-wrap items-center justify-between gap-1 px-2 py-1 text-left text-sm max-sm:min-h-11"
      >
        <span>{krok.nazwa}</span>
        <span className="flex items-center gap-2 text-xs">
          {stan.opoznienieDni > 0 && (
            <span className="text-blad">opóźnienie {zLiczba(stan.opoznienieDni, DNI)}</span>
          )}
          {stan.zablokowany && <span className="text-ostrzezenie">zablokowany</span>}
          {przerwyDanych.length > 0 && lamie && (
            <span className="text-ostrzezenie">⚠ łamie przerwę technologiczną</span>
          )}
          <span
            data-testid="status-kroku"
            className={stan.status === 'done' ? 'text-sukces' : 'text-tekst-slaby'}
          >
            <span aria-hidden="true">{IKONA_STATUSU[stan.status]} </span>
            {NAZWA_STATUSU[stan.status]}
          </span>
        </span>
      </button>
      {otwarty && (
        <div id={idTresci} className="flex flex-col gap-2 border-t border-obramowanie p-2 text-sm">
          <p className="text-xs text-tekst-slaby">{krok.opis}</p>
          <OdnosnikPoradnika proces={proces} krokId={krok.id} nazwa={krok.nazwa} />
          <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs">
            <dt className="text-tekst-slaby">Czas typowy</dt>
            <dd>
              {krok.czasTypowyDni.min}–{krok.czasTypowyDni.max} dni ({ETYKIETA_SZACUNKU})
            </dd>
            <dt className="text-tekst-slaby">Plan</dt>
            <dd data-testid="plan-kroku">
              {opisZakresu(stan.plan?.start, stan.plan?.koniec)}
              {stan.plan && !stan.planZapisany ? ' (wyliczony)' : ''}
            </dd>
            <dt className="text-tekst-slaby">Faktycznie</dt>
            <dd>{opisZakresu(stan.start, stan.koniec)}</dd>
          </dl>

          {przerwyDanych.length > 0 && (
            <>
              {h.ostrzezenia
                .filter((o) => PRZERWOWE.includes(o.rodzaj) && o.krokId === krok.id)
                .map((o) => (
                  <p
                    key={`${o.rodzaj}-${o.komunikat}`}
                    role="note"
                    className="text-xs text-ostrzezenie"
                    data-testid="ostrzezenie-przerwy"
                  >
                    ⚠ {o.komunikat}
                  </p>
                ))}
              <Leniwie opis="przerwy technologiczne">
                {(proba) => {
                  const Przerwy = przerwyKroku(proba);
                  return (
                    <Przerwy
                      przerwy={przerwyDanych}
                      nazwy={nazwy}
                      projekt={projekt}
                      wykonaj={wykonaj}
                    />
                  );
                }}
              </Leniwie>
            </>
          )}

          {stan.blokery.length > 0 && (
            <section aria-label={`Co blokuje: ${krok.nazwa}`} data-testid="blokery">
              <h4 className="text-xs font-semibold">Co blokuje</h4>
              <ul className="flex flex-col gap-1 text-xs">
                {stan.blokery.map((b) => (
                  <li
                    key={`${b.rodzaj}-${'krokId' in b ? b.krokId : ''}-${'dokumentId' in b ? b.dokumentId : ''}-${'klucz' in b ? b.klucz : ''}`}
                    className="flex flex-wrap items-center justify-between gap-1"
                  >
                    <span className={b.waga === 'twarda' ? 'text-ostrzezenie' : 'text-tekst-slaby'}>
                      {opisBlokera(b, nazwa)}
                    </span>
                    {(b.rodzaj === 'zaleznosc' || b.rodzaj === 'dokument') && (
                      <Przycisk className={DOTYK} rozmiar="xs" onClick={() => naPokaz(b.krokId)}>
                        {b.rodzaj === 'zaleznosc' ? 'Pokaż krok' : 'Pokaż krok z dokumentem'}
                      </Przycisk>
                    )}
                    {b.rodzaj === 'procedura' && naWybierzProcedure && (
                      <Przycisk className={DOTYK} rozmiar="xs" onClick={naWybierzProcedure}>
                        Wybierz procedurę
                      </Przycisk>
                    )}
                  </li>
                ))}
              </ul>
              {twarde.length === 0 && (
                <p className="text-xs text-tekst-slaby">Nic nie blokuje tego kroku.</p>
              )}
            </section>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <label htmlFor={idStatusu} className="text-xs text-tekst-slaby">
                {`Status: ${krok.nazwa}`}
              </label>
              <select
                id={idStatusu}
                value={stan.status}
                className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
                onChange={(e) =>
                  wykonaj(
                    operacjeStatusuKroku(
                      proces,
                      projekt,
                      krok.id,
                      e.target.value as StanKroku['status'],
                      dzis,
                    ),
                  )
                }
              >
                {STATUSY.map((s) => (
                  <option key={s} value={s}>
                    {NAZWA_STATUSU[s]}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={idWykonawcy} className="text-xs text-tekst-slaby">
                {`Wykonawca: ${krok.nazwa}`}
              </label>
              <select
                id={idWykonawcy}
                value={zapis.contractorId ?? ''}
                className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
                onChange={(e) =>
                  zapiszKrok({ contractorId: e.target.value === '' ? undefined : e.target.value })
                }
              >
                <option value="">
                  {krok.wykonawca
                    ? `— nie wybrano (typowo: ${krok.wykonawca}) —`
                    : '— nie wybrano —'}
                </option>
                {(budowa?.contractors ?? []).map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <label htmlFor={idPrzypomnienia} className="text-xs text-tekst-slaby">
                {`Przypomnij: ${krok.nazwa}`}
              </label>
              <PoleDaty
                id={idPrzypomnienia}
                wartosc={zapis.remindOn ?? ''}
                naZatwierdz={(d) => zapiszKrok({ remindOn: d === '' ? undefined : d })}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label htmlFor={idNotatek} className="text-xs text-tekst-slaby">
              {`Notatki: ${krok.nazwa}`}
            </label>
            <textarea
              id={idNotatek}
              rows={2}
              maxLength={1000}
              // Klucz z zapisem: cofnięcie odświeża pole bez lokalnego stanu.
              key={zapis.notes ?? ''}
              defaultValue={zapis.notes ?? ''}
              className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
              onBlur={(e) => {
                const tekst = e.target.value.trim();
                if (tekst !== (zapis.notes ?? ''))
                  zapiszKrok({ notes: tekst === '' ? undefined : tekst });
              }}
            />
          </div>

          {krok.dokumenty.length > 0 && (
            <fieldset className="text-xs">
              <legend className="font-semibold">Dokumenty</legend>
              <ul className="flex flex-col gap-0.5">
                {krok.dokumenty.map((d) => {
                  const zebrany = (zapis.documents ?? []).includes(d.id);
                  const wymagany = dokumentWymagany(d, h.procedura);
                  return (
                    <li key={d.id}>
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={zebrany}
                          onChange={(e) => {
                            const reszta = (zapis.documents ?? []).filter((x) => x !== d.id);
                            const docs = e.target.checked ? [...reszta, d.id] : reszta;
                            zapiszKrok({ documents: docs.length > 0 ? docs : undefined });
                          }}
                        />
                        <span>
                          {d.nazwa}{' '}
                          <span className="text-tekst-slaby">
                            ({wymagany ? 'wymagany' : (DOKUMENTY_KIEDY[d.kiedy] ?? d.kiedy)})
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          )}
        </div>
      )}
    </li>
  );
}

/** Wykonawcy projektu (dane kontaktowe są w pliku — przy udostępnianiu pliku to dane osobowe). */
function Wykonawcy({
  projekt,
  wykonaj,
}: {
  projekt: Projekt;
  wykonaj: (op: Wynik<Operacja, string> | Operacja) => boolean;
}) {
  const idNazwy = useId();
  const idKontaktu = useId();
  const [nazwa, ustawNazwe] = useState('');
  const [kontakt, ustawKontakt] = useState('');
  const budowa = projekt.construction;
  if (!budowa) return null;
  return (
    <section aria-label="Wykonawcy" className="mt-3" data-testid="wykonawcy">
      <h3 className="text-sm font-semibold">Wykonawcy</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {budowa.contractors.map((w) => (
          <li key={w.id} className="flex flex-wrap items-center justify-between gap-1">
            <span>
              {w.name}
              {w.contact ? <span className="text-xs text-tekst-slaby"> — {w.contact}</span> : null}
            </span>
            <Przycisk
              className={DOTYK}
              rozmiar="xs"
              aria-label={`Usuń wykonawcę ${w.name}`}
              onClick={() => wykonaj({ type: 'removeContractor', contractorId: w.id })}
            >
              ×
            </Przycisk>
          </li>
        ))}
      </ul>
      <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <div className="flex flex-col gap-1">
          <label htmlFor={idNazwy} className="text-xs text-tekst-slaby">
            Nazwa wykonawcy
          </label>
          <input
            id={idNazwy}
            type="text"
            maxLength={120}
            value={nazwa}
            onChange={(e) => ustawNazwe(e.target.value)}
            className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={idKontaktu} className="text-xs text-tekst-slaby">
            Kontakt (opcjonalnie)
          </label>
          <input
            id={idKontaktu}
            type="text"
            maxLength={200}
            value={kontakt}
            onChange={(e) => ustawKontakt(e.target.value)}
            className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
          />
        </div>
        <Przycisk
          className={DOTYK}
          disabled={nazwa.trim() === ''}
          onClick={() => {
            const ok = wykonaj({
              type: 'setContractor',
              contractor: {
                id: noweIdWykonawcy(budowa),
                name: nazwa.trim(),
                ...(kontakt.trim() === '' ? {} : { contact: kontakt.trim() }),
              },
            });
            if (ok) {
              ustawNazwe('');
              ustawKontakt('');
            }
          }}
        >
          Dodaj wykonawcę
        </Przycisk>
      </div>
      <p className="mt-1 text-xs text-tekst-slaby">
        Kontakty zapisują się w pliku projektu — przed udostępnieniem pliku pamiętaj, że to dane
        osobowe.
      </p>
    </section>
  );
}

/**
 * Pole daty z zatwierdzeniem na blur / Enter (E16-05): wpisywanie daty z klawiatury w polu
 * `type=date` daje po drodze kilka poprawnych dat (rok 0002 → 0020 → 2026), więc zapis dopiero na
 * koniec edycji — jedna operacja. Zmiana wartości z zewnątrz (cofnij) odświeża pole.
 */
function PoleDaty({
  id,
  wartosc,
  naZatwierdz,
}: {
  id: string;
  wartosc: string;
  naZatwierdz: (data: string) => void;
}) {
  const [stan, ustaw] = useState({ tekst: wartosc, zrodlo: wartosc });
  if (stan.zrodlo !== wartosc) ustaw({ tekst: wartosc, zrodlo: wartosc });
  const zatwierdz = () => {
    if (stan.tekst !== wartosc) naZatwierdz(stan.tekst);
  };
  return (
    <input
      id={id}
      type="date"
      value={stan.tekst}
      className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11"
      onChange={(e) => ustaw({ ...stan, tekst: e.target.value })}
      onBlur={zatwierdz}
      onKeyDown={(e) => {
        if (e.key === 'Enter') zatwierdz();
      }}
    />
  );
}
