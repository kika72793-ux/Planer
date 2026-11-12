import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { DOPISEK_PRZYKLADOWY, type KatalogGotowcow, type OpisUkladu } from '@/gotowce/katalog';
import type { Projekt } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import { rzutWszystkichDomow } from '@/widok2d/podgladGotowca';
import { Przycisk } from '@/ui/Przycisk';
import type { Wynik } from '@/wspolne/wynik';
import { katalogGotowcow, ukladGotowca } from './daneGotowcow';
import {
  ETYKIETY_GARAZU,
  ETYKIETY_METRAZU,
  ETYKIETY_RODZAJU,
  FILTR_POCZATKOWY,
  WSZYSTKIE,
  filtrujUklady,
  opisKarty,
  type FiltrUkladow,
  type GotowiecRzutu,
} from './gotoweUkladyUi';
import type { Komunikat } from './plikProjektu';
import { STAN_KREATORA_POCZATKOWY, type StanKreatora } from './kreatorUi';
import { UstawienieGotowca } from './UstawienieGotowca';

/** Kreator „dobierz układ” (E14-03c) — osobny kawałek, doczytywany po kliknięciu wejścia. */
const Kreator = lazy(() => import('./Kreator'));

/**
 * Dialog „Gotowe układy” (E14-02d, ADR-043): lista 24 układów z filtrami i miniaturami rzutu, potem
 * ustawienie wybranego na działce (`UstawienieGotowca`). Cały kawałek jest leniwy — start aplikacji
 * ma tylko przycisk wejścia. Stan listy i podglądu to stan widoku, nie projekt.
 */

export interface WlasciwosciGotowychUkladow {
  zestaw: Zestaw | null;
  dzien: string;
  /** Podgląd na rzucie (null — brak); ustawiany przez ustawienie, czyszczony przy zamknięciu. */
  naPodglad: (g: GotowiecRzutu | null) => void;
  naKomunikat: (k: Komunikat) => void;
  /** Zamknięcie dialogu (wołający oddaje fokus przyciskowi wejścia). */
  naZamknij: () => void;
}

const DOTYK = 'max-sm:min-h-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

/** Prawda, gdy element wszedł w obszar widoku (bez IntersectionObserver — od razu). */
function useWidoczny(ref: RefObject<Element | null>): boolean {
  const [widoczny, ustaw] = useState(typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const el = ref.current;
    if (widoczny || !el) return;
    const obserwator = new IntersectionObserver(
      (wpisy) => {
        if (wpisy.some((w) => w.isIntersecting)) {
          ustaw(true);
          obserwator.disconnect();
        }
      },
      { rootMargin: '200px' },
    );
    obserwator.observe(el);
    return () => obserwator.disconnect();
  }, [ref, widoczny]);
  return widoczny;
}

const punkty = (w: readonly (readonly [number, number])[], gl: number): string =>
  w.map(([x, y]) => `${x},${gl - y}`).join(' ');

/** Miniatura rzutu parteru liczona z modelu (`rzutWszystkichDomow`) — pary bliźniaków: oba domy. */
function Miniatura({ uklad, nazwa }: { uklad: Projekt; nazwa: string }) {
  const rzut = useMemo(() => rzutWszystkichDomow(uklad, null), [uklad]);
  const { szerokoscMm: sz, glebokoscMm: gl } = rzut;
  if (sz <= 0 || gl <= 0) return null;
  const m = Math.round(Math.max(sz, gl) / 20);
  return (
    <svg
      role="img"
      aria-label={`Rzut parteru: ${nazwa}`}
      viewBox={`${-m} ${-m} ${sz + 2 * m} ${gl + 2 * m}`}
      className="h-28 w-full rounded-przycisk bg-powierzchnia-2"
      data-testid="miniatura-ukladu"
    >
      {rzut.budynki.map((b, i) => (
        <polygon
          key={i}
          points={punkty(b, gl)}
          className="fill-powierzchnia stroke-tekst-slaby"
          strokeWidth={1.5}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.pokoje.map((p) => (
        <polygon
          key={p.klucz}
          points={punkty(p.wielokat, gl)}
          className="fill-akcent-tlo stroke-obramowanie-mocne"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.schody.map((s, i) => (
        <polygon
          key={i}
          points={punkty(s, gl)}
          className="fill-obramowanie stroke-tekst-slaby"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
        />
      ))}
      {rzut.sciany.map((s, i) => (
        <polyline
          key={i}
          points={punkty(s, gl)}
          fill="none"
          className="stroke-tekst"
          strokeWidth={2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

function KartaUkladu({ opis, naWybor }: { opis: OpisUkladu; naWybor: (o: OpisUkladu) => void }) {
  const ref = useRef<HTMLLIElement>(null);
  const widoczna = useWidoczny(ref);
  const [uklad, ustawUklad] = useState<Wynik<Projekt, string> | null>(null);
  useEffect(() => {
    if (!widoczna) return;
    let zywy = true;
    void ukladGotowca(opis.id).then((w) => zywy && ustawUklad(w));
    return () => {
      zywy = false;
    };
  }, [widoczna, opis.id]);
  return (
    <li
      ref={ref}
      data-karta={opis.id}
      className="flex flex-col gap-2 rounded-karta border border-obramowanie bg-powierzchnia p-3"
    >
      {uklad?.ok ? (
        <Miniatura uklad={uklad.wartosc} nazwa={opis.nazwa} />
      ) : (
        <p className="flex h-28 items-center justify-center rounded-przycisk bg-powierzchnia-2 px-2 text-center text-xs text-tekst-slaby">
          {uklad && !uklad.ok ? 'Nie udało się wczytać rzutu' : 'Wczytywanie rzutu…'}
        </p>
      )}
      <h3 className="text-sm font-semibold">{opis.nazwa}</h3>
      <p className="text-xs text-tekst-slaby">{opisKarty(opis)}</p>
      <p className="text-xs text-ostrzezenie">
        <span className="rounded-przycisk border border-ostrzezenie px-1 font-medium">
          przykładowy
        </span>{' '}
        {DOPISEK_PRZYKLADOWY.split(';')[0]}
      </p>
      <Przycisk
        wariant="podstawowy"
        className={`mt-auto ${DOTYK}`}
        aria-label={`Ustaw na działce — ${opis.nazwa}`}
        onClick={() => naWybor(opis)}
      >
        Ustaw na działce
      </Przycisk>
    </li>
  );
}

function PoleWyboru<T extends string>({
  etykieta,
  wartosc,
  opcje,
  naZmiane,
}: {
  etykieta: string;
  wartosc: T;
  opcje: readonly (readonly [T, string])[];
  naZmiane: (w: T) => void;
}) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <label htmlFor={id}>{etykieta}</label>
      <select
        id={id}
        className={POLE}
        value={wartosc}
        onChange={(e) => naZmiane(e.target.value as T)}
      >
        {opcje.map(([w, nazwa]) => (
          <option key={w} value={w}>
            {nazwa}
          </option>
        ))}
      </select>
    </div>
  );
}

const ELEMENTY_FOKUSU =
  'button:not([disabled]), select, input, a[href], [tabindex]:not([tabindex="-1"])';

export default function GotoweUklady(props: WlasciwosciGotowychUkladow) {
  const [katalog, ustawKatalog] = useState<KatalogGotowcow | 'blad' | null>(null);
  const [proba, ustawProbe] = useState(0);
  const [filtr, ustawFiltr] = useState<FiltrUkladow>(FILTR_POCZATKOWY);
  const [wybrany, ustawWybrany] = useState<OpisUkladu | null>(null);
  /** Id ostatnio wybranego układu — po powrocie do listy fokus wraca na jego kartę. */
  const [ostatni, ustawOstatni] = useState<string | null>(null);
  /** Kreator (E14-03c): widok i odpowiedzi to stan widoku — znikają z zamknięciem dialogu. */
  const [kreator, ustawKreator] = useState(false);
  const [stanKreatora, ustawStanKreatora] = useState<StanKreatora>(STAN_KREATORA_POCZATKOWY);
  /** Skąd wybrano układ — „Wróć” wraca do listy albo do propozycji kreatora. */
  const [zKreatora, ustawZKreatora] = useState(false);

  useEffect(() => {
    let zywy = true;
    katalogGotowcow().then(
      (k) => zywy && ustawKatalog(k),
      () => zywy && ustawKatalog('blad'),
    );
    return () => {
      zywy = false;
    };
  }, [proba]);

  if (wybrany) {
    return (
      <UstawienieGotowca
        opis={wybrany}
        zestaw={props.zestaw}
        dzien={props.dzien}
        naPodglad={props.naPodglad}
        naKomunikat={props.naKomunikat}
        naZamknij={props.naZamknij}
        etykietaWstecz={zKreatora ? 'Wróć do propozycji' : undefined}
        naWstecz={() => {
          if (!zKreatora) ustawOstatni(wybrany.id);
          ustawWybrany(null);
        }}
      />
    );
  }
  if (kreator) {
    return (
      <Suspense
        fallback={<p className="fixed inset-x-0 top-1/2 text-center">Wczytywanie kreatora…</p>}
      >
        <Kreator
          stan={stanKreatora}
          naStan={ustawStanKreatora}
          naWybor={(o) => {
            ustawZKreatora(true);
            ustawWybrany(o);
          }}
          naLista={() => ustawKreator(false)}
          naZamknij={props.naZamknij}
        />
      </Suspense>
    );
  }
  return (
    <ListaUkladow
      katalog={katalog}
      filtr={filtr}
      naFiltr={ustawFiltr}
      naPonow={() => {
        ustawKatalog(null);
        ustawProbe((p) => p + 1);
      }}
      naWybor={(o) => {
        ustawZKreatora(false);
        ustawWybrany(o);
      }}
      naKreator={() => ustawKreator(true)}
      naZamknij={props.naZamknij}
      fokusNa={ostatni}
    />
  );
}

function ListaUkladow({
  katalog,
  filtr,
  naFiltr,
  naPonow,
  naWybor,
  naKreator,
  naZamknij,
  fokusNa,
}: {
  katalog: KatalogGotowcow | 'blad' | null;
  filtr: FiltrUkladow;
  naFiltr: (f: FiltrUkladow) => void;
  naPonow: () => void;
  naWybor: (o: OpisUkladu) => void;
  naKreator: () => void;
  naZamknij: () => void;
  fokusNa: string | null;
}) {
  const idTytulu = useId();
  const okno = useRef<HTMLDivElement>(null);
  const uklady = katalog && katalog !== 'blad' ? katalog.uklady : null;
  const pokazane = useMemo(() => (uklady ? filtrujUklady(uklady, filtr) : []), [uklady, filtr]);

  // Fokus na wejściu: samo okno, a po powrocie z ustawienia — karta ostatnio wybranego układu.
  const gotowa = uklady !== null;
  useEffect(() => {
    okno.current?.focus();
  }, []);
  // Fokus w <body> (np. po zniknięciu klikniętego elementu): Esc nadal zamyka okno.
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === document.body) naZamknij();
    };
    document.addEventListener('keydown', naKlawisz);
    return () => document.removeEventListener('keydown', naKlawisz);
  }, [naZamknij]);
  useEffect(() => {
    if (!gotowa || !fokusNa) return;
    const karta = okno.current?.querySelector(`[data-karta="${fokusNa}"] button`);
    if (karta instanceof HTMLElement) karta.focus();
  }, [gotowa, fokusNa]);

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40 sm:items-center sm:p-4">
      <div
        ref={okno}
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        tabIndex={-1}
        data-testid="gotowe-uklady"
        className="flex max-h-full w-full max-w-4xl flex-col rounded-t-karta bg-powierzchnia shadow-wyskakujace outline-none sm:rounded-karta"
        onKeyDown={(e) => {
          // Klawisze nie wychodzą z okna: globalne skróty (Delete, Ctrl+Z…) nie działają pod nim.
          e.stopPropagation();
          if (e.key === 'Escape') {
            naZamknij();
          } else if (e.key === 'Tab') {
            const el = [...(okno.current?.querySelectorAll<HTMLElement>(ELEMENTY_FOKUSU) ?? [])];
            const pierwszy = el[0];
            const ostatniEl = el[el.length - 1];
            const aktywny = document.activeElement;
            if (e.shiftKey && (aktywny === pierwszy || aktywny === okno.current)) {
              e.preventDefault();
              ostatniEl?.focus();
            } else if (!e.shiftKey && aktywny === ostatniEl) {
              e.preventDefault();
              pierwszy?.focus();
            }
          }
        }}
      >
        <div className="flex items-center justify-between gap-2 border-b border-obramowanie p-3 sm:p-4">
          <h2 id={idTytulu} className="font-semibold">
            Gotowe układy
          </h2>
          <Przycisk className={DOTYK} onClick={naZamknij}>
            Zamknij
          </Przycisk>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-4">
          <p className="mb-3 text-sm text-tekst-slaby">
            Własne, proste układy domów do ustawienia na działce. {DOPISEK_PRZYKLADOWY}
          </p>

          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-karta border border-obramowanie p-3 text-sm">
            <Przycisk wariant="podstawowy" className={DOTYK} onClick={naKreator}>
              Dobierz układ pytaniami
            </Przycisk>
            <span className="text-tekst-slaby">
              Kilka prostych pytań, na końcu do 3 propozycji.
            </span>
          </div>

          {katalog === null && <p aria-live="polite">Wczytywanie listy układów…</p>}
          {katalog === 'blad' && (
            <div
              role="alert"
              className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-sm"
            >
              <p>Nie udało się wczytać listy układów (brak sieci?).</p>
              <Przycisk className={`mt-2 ${DOTYK}`} onClick={naPonow}>
                Spróbuj ponownie
              </Przycisk>
            </div>
          )}

          {uklady && (
            <>
              <div
                role="group"
                aria-label="Filtry układów"
                className="mb-3 grid grid-cols-1 gap-2 min-[480px]:grid-cols-2 sm:grid-cols-4"
              >
                <PoleWyboru
                  etykieta="Rodzaj"
                  wartosc={filtr.rodzaj}
                  opcje={[
                    [WSZYSTKIE, 'Wszystkie'],
                    ...Object.entries(ETYKIETY_RODZAJU).map(
                      ([w, n]) => [w, n] as [FiltrUkladow['rodzaj'], string],
                    ),
                  ]}
                  naZmiane={(rodzaj) => naFiltr({ ...filtr, rodzaj })}
                />
                <PoleWyboru
                  etykieta="Sypialnie"
                  wartosc={filtr.sypialnie}
                  opcje={[
                    ['0', 'Dowolnie'],
                    ['1', 'Co najmniej 1'],
                    ['2', 'Co najmniej 2'],
                    ['3', 'Co najmniej 3'],
                    ['4', 'Co najmniej 4'],
                  ]}
                  naZmiane={(sypialnie) => naFiltr({ ...filtr, sypialnie })}
                />
                <PoleWyboru
                  etykieta="Garaż"
                  wartosc={filtr.garaz}
                  opcje={[
                    [WSZYSTKIE, 'Dowolnie'],
                    ...Object.entries(ETYKIETY_GARAZU).map(
                      ([w, n]) => [w, n] as [FiltrUkladow['garaz'], string],
                    ),
                  ]}
                  naZmiane={(garaz) => naFiltr({ ...filtr, garaz })}
                />
                <PoleWyboru
                  etykieta="Metraż (orientacyjnie)"
                  wartosc={filtr.metraz}
                  opcje={[
                    [WSZYSTKIE, 'Dowolny'],
                    ...Object.entries(ETYKIETY_METRAZU).map(
                      ([w, n]) => [w, n] as [FiltrUkladow['metraz'], string],
                    ),
                  ]}
                  naZmiane={(metraz) => naFiltr({ ...filtr, metraz })}
                />
              </div>

              <p aria-live="polite" data-testid="licznik-ukladow" className="mb-2 text-sm">
                Pokazano {pokazane.length} z {uklady.length} układów
              </p>

              {pokazane.length === 0 ? (
                <div className="rounded-karta border border-obramowanie p-3 text-sm">
                  <p>Żaden układ nie spełnia wybranych filtrów.</p>
                  <Przycisk
                    className={`mt-2 ${DOTYK}`}
                    onClick={() => {
                      naFiltr(FILTR_POCZATKOWY);
                      // Przycisk znika razem z komunikatem — fokus nie może wylądować w <body>.
                      okno.current?.querySelector('select')?.focus();
                    }}
                  >
                    Wyczyść filtry
                  </Przycisk>
                </div>
              ) : (
                <ul
                  aria-label="Lista układów"
                  className="grid grid-cols-1 gap-3 min-[560px]:grid-cols-2 lg:grid-cols-3"
                >
                  {pokazane.map((u) => (
                    <KartaUkladu key={u.id} opis={u} naWybor={naWybor} />
                  ))}
                </ul>
              )}
            </>
          )}

          <p className="mt-4 text-sm text-tekst-slaby">
            Masz kupiony projekt? Wczytaj rzut jako podkład w panelu „Podkład (rzut wnętrza)”.
          </p>
        </div>
      </div>
    </div>
  );
}
