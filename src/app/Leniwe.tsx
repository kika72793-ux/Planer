import {
  Component,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type LazyExoticComponent,
  type ReactNode,
} from 'react';
import type * as SilnikOceny from './ocenaApp';
import { Przycisk } from '@/ui/Przycisk';

/** Opóźnienie doczytania sekcji, gdy użytkownik nic nie robi (po pierwszym rysunku). */
const OPOZNIENIE_MS = 2000;

let wszystkoGotowe = false;

/* Doczytania poza gestem dotyku (E20-05): w trakcie ruchu palca i ~0,6 s po nim czekają. */
let ostatniDotyk = 0;
if (typeof window !== 'undefined') {
  for (const z of ['pointerdown', 'pointermove', 'pointerup']) {
    addEventListener(
      z,
      (e) => (e as PointerEvent).pointerType === 'touch' && (ostatniDotyk = performance.now()),
      true,
    );
  }
}

/** Uruchamia `fn` poza gestem dotykowym (po nim ~0,6 s ciszy). Zwraca anulowanie. */
export function zaplanuj(fn: () => void): () => void {
  let t: ReturnType<typeof setTimeout>;
  const probuj = () => {
    t = setTimeout(() => {
      const teraz = performance.now();
      // Także w trakcie wejścia w 3D (E20-08, flaga `l3d` z `Widok3D`: czas końca wstrzymania).
      if (teraz - ostatniDotyk < 600 || Number(document.documentElement.dataset.l3d) > teraz)
        return probuj();
      ostatniDotyk = teraz - 500; // kolejne doczytania ~100 ms później, nie w tym samym zadaniu
      fn();
    }, 50);
  };
  probuj();
  return () => clearTimeout(t);
}

/** Doczytanie sekcji od razu (np. skrót z adresu `?panel=budowa`) — przed pierwszym renderem. */
export function wymusGotowe() {
  wszystkoGotowe = true;
}

/**
 * Uruchamia `fn` raz: po pierwszej interakcji albo po krótkim czasie od startu (poza gestem dotyku).
 * Dla kodu, którego pierwszy ekran nie potrzebuje (E21-00: trwałość danych poza pomiarem startu).
 */
export function poStarcie(fn: () => void) {
  const k = new AbortController();
  const rusz = () => {
    k.abort();
    clearTimeout(t);
    zaplanuj(fn);
  };
  const t = setTimeout(rusz, OPOZNIENIE_MS);
  for (const z of ['keydown', 'focusin', 'pointerdown'])
    addEventListener(z, rusz, { signal: k.signal });
}

/** Prawda po pierwszej interakcji albo po krótkim czasie od startu — wtedy sekcje się doczytują. */
export function useGotowe(): boolean {
  const [gotowe, ustaw] = useState(wszystkoGotowe);
  useEffect(() => {
    if (gotowe) return;
    const zdarzenia = ['keydown', 'focusin', 'pointerdown'] as const;
    const koniec = (e?: Event) => {
      // Dotyk palety lub rzutu (przeciąganie) nie może wywołać zmiany układu w trakcie gestu.
      if (e?.type === 'pointerdown' && e.target instanceof Element) {
        if (e.target.closest('[data-testid="rzut"],[aria-label="Paleta obiektów"]')) return;
      }
      wszystkoGotowe = true;
      ustaw(true);
    };
    // Po czasie: w kolejce (bezczynność, nie w trakcie gestu) — render całego panelu to ~100 ms.
    let anuluj: (() => void) | undefined;
    const t = setTimeout(() => (anuluj = zaplanuj(koniec)), OPOZNIENIE_MS);
    const k = new AbortController();
    zdarzenia.forEach((z) => addEventListener(z, koniec, { signal: k.signal }));
    return () => {
      clearTimeout(t);
      anuluj?.();
      k.abort();
    };
  }, [gotowe]);
  return gotowe;
}

const adresyKawalkow: Record<string, string | undefined> = {};

/**
 * Wczytanie fragmentu z ponowieniem. Przeglądarka zapamiętuje nieudany dynamiczny import danego
 * adresu, więc ponowienie dodaje `?proba=n` (adres bierzemy z komunikatu błędu — jak w Widok3D).
 * Bez znanego adresu komunikat prosi o odświeżenie strony.
 */
export function wczytajKawalek<T>(
  klucz: string,
  importer: () => Promise<T>,
  proba: number,
): Promise<T> {
  const zapamietaj = (blad: unknown): never => {
    const adres = /https?:\/\/[^\s'"]+\.js/.exec(blad instanceof Error ? blad.message : '')?.[0];
    // Tylko własne pliki z `/assets/` (adres z komunikatu błędu pochodzi z przeglądarki).
    if (adres?.startsWith(`${window.location.origin}/`) && adres.includes('/assets/')) {
      adresyKawalkow[klucz] = adres;
    }
    throw blad;
  };
  if (proba === 0) return importer().catch(zapamietaj);
  const adres = adresyKawalkow[klucz];
  if (!adres) return Promise.reject(new Error('Odśwież stronę, aby ponowić wczytanie.'));
  return (import(/* @vite-ignore */ `${adres}?proba=${proba}`) as Promise<T>).catch(zapamietaj);
}

type Fabryka<P> = (proba: number) => LazyExoticComponent<ComponentType<P>>;

/** `lazy` zapamiętuje odrzuconą obietnicę, więc każda próba dostaje własny komponent. */
export function fabryka<P, M>(
  klucz: string,
  importer: () => Promise<M>,
  wybierz: (m: M) => ComponentType<P>,
): Fabryka<P> {
  const bufor = new Map<number, LazyExoticComponent<ComponentType<P>>>();
  return (proba) => {
    let k = bufor.get(proba);
    if (!k) {
      k = lazy(() => wczytajKawalek(klucz, importer, proba).then((m) => ({ default: wybierz(m) })));
      bufor.set(proba, k);
    }
    return k;
  };
}

/** `fabryka` dla modułu, którego eksport nazywa się tak samo jak klucz (krócej — budżet JS startowego). */
function leniwy<K extends string, M extends Record<K, (p: never) => unknown>>(
  importer: () => Promise<M>,
  nazwa: K,
  klucz: string = nazwa,
): Fabryka<Wlasciwosci<M[K]>> {
  return fabryka(klucz, importer, (m) => m[nazwa] as unknown as ComponentType<Wlasciwosci<M[K]>>);
}
type Wlasciwosci<C> = C extends (p: infer P) => unknown ? P : never;

/** Sekcje panelu doczytywane po pierwszym rysunku (ADR-021: budżet JS startowego). */
export const panelZgodnosci = leniwy(() => import('./PanelZgodnosci'), 'PanelZgodnosci');
export const panelListyKontrolnej = leniwy(
  () => import('./Procedury'),
  'PanelListyKontrolnej',
  'Procedury',
);
/** Panel „Plan budowy” (E16-02b) — proces budowy i harmonogram doczytują się razem z nim. */
export const panelPlanuBudowy = leniwy(() => import('./PanelPlanuBudowy'), 'PanelPlanuBudowy');
/** Panel wymiarów ręcznych (E16-05) — poza JS startowym, doczytywany po pierwszej interakcji. */
export const panelWymiarow = leniwy(() => import('./PanelWymiarow'), 'PanelWymiarow');
/** Panel „Kosztorys” (E17-02c) — cennik, `src/koszty` i dane cen doczytują się razem z nim. */
export const panelKosztorysu = leniwy(() => import('./PanelKosztorysu'), 'PanelKosztorysu');
export const panelEksportuPdf = leniwy(
  () => import('./EksportPdf'),
  'PanelEksportuPdf',
  'EksportPdf',
);
/** Przełączniki warstw rzutu (E22-10b) — preferencja urządzenia, moduł poza JS startowym. */
export const Warstwy = lazy(() => import('./WarstwyRzutu'));
/** Sekcja „Znajdź działkę” (E4-03) — wyszukiwarka ULDK i jej walidacja doczytują się po pierwszej interakcji (E22-00c). */
export const znajdzDzialke = leniwy(() => import('./ZnajdzDzialke'), 'ZnajdzDzialke');
/** Lista obiektów (E14-00a) — doczytywana po pierwszej interakcji. */
export const listaObiektow = leniwy(() => import('./ListaObiektow'), 'ListaObiektow');
/** Stała karta „Co dalej” i spis sekcji panelu (E23-01a) — po pierwszym geście albo po czasie. */
export const kartyPanelu = leniwy(() => import('./KartyPanelu'), 'KartyPanelu');
/** Dialog „Gotowe układy” (E14-02d) — lista, podgląd i wstawienie doczytują się po kliknięciu wejścia. */
export const gotoweUklady = leniwy(() => import('./GotoweUklady'), 'default', 'GotoweUklady');
/** Panel asystenta „krok po kroku” (E12-01d, ADR-046) — scenariusz, kreator i układy doczytują się po kliknięciu wejścia. */
export const asystent = leniwy(() => import('./Asystent'), 'default', 'Asystent');
/** Okno „Poradniki i słownik” (E19-01f) — wiedza i dane poradników doczytują się po kliknięciu wejścia. */
export const oknoPoradnikow = leniwy(() => import('./PoradnikiOkno'), 'PoradnikiOkno');
/** Okno „Ustawienia → Funkcje” (E21-01b, ADR-049) — zestawy i opisy doczytują się po kliknięciu. */
export const oknoFunkcji = leniwy(() => import('./OknoFunkcji'), 'OknoFunkcji');
/** Plan miejscowy / WZ (E4-08) — doczytywany pod paletą (nie przesuwa jej; budżet JS). */
export const panelPlanuMiejscowego = leniwy(
  () => import('./PanelPlanuMiejscowego'),
  'PanelPlanuMiejscowego',
);

/**
 * Rzadko otwierane panele i dialogi (E9-11b, budżet JS startowego): panel zaznaczonego obiektu
 * (po pierwszym zaznaczeniu), rysowanie granicy, skróty klawiaturowe, historia wersji.
 */
export const panelObiektu = leniwy(() => import('./PanelObiektu'), 'PanelObiektu');
export const panelRysowania = leniwy(() => import('./PanelRysowania'), 'PanelRysowania');
export const pomocSkrotow = leniwy(() => import('./PomocSkrotow'), 'PomocSkrotow');
/** Rozdzielacz widoków „2D + 3D” — tylko w tym układzie (od 1024 px). */
export const rozdzielacz = leniwy(() => import('@/ui/Rozdzielacz'), 'Rozdzielacz');
export const historiaWersji = leniwy(() => import('./HistoriaWersji'), 'HistoriaWersji');

/** Silnik oceny (dynamiczny import) z obsługą błędu i ponowieniem. */
type Silnik = typeof SilnikOceny;
export function useSilnik(wlaczony: boolean) {
  const [stan, ustaw] = useState<{ silnik: Silnik | null; blad: boolean }>({
    silnik: null,
    blad: false,
  });
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    if (!wlaczony) return;
    let zywy = true;
    wczytajKawalek('ocenaApp', () => import('./ocenaApp'), proba).then(
      (m) => zywy && ustaw({ silnik: m, blad: false }),
      () => zywy && ustaw({ silnik: null, blad: true }),
    );
    return () => {
      zywy = false;
    };
  }, [wlaczony, proba]);
  return {
    silnik: stan.silnik,
    blad: stan.blad,
    ponow: () => {
      ustaw({ silnik: null, blad: false });
      ustawProbe((p) => p + 1);
    },
  };
}

/** Komunikat błędu wczytania z przyciskiem ponowienia. */
export function BladDoczytania({ opis, naPonowienie }: { opis: string; naPonowienie: () => void }) {
  return (
    <div role="alert" className="mb-3 rounded-karta border border-blad-obw bg-blad-tlo p-3 text-sm">
      <p>Nie udało się wczytać: {opis} — odśwież</p>
      <Przycisk className="mt-2" onClick={naPonowienie}>
        Spróbuj ponownie
      </Przycisk>
    </div>
  );
}

class GranicaBledu extends Component<
  { opis: string; naPonowienie: () => void; cicho?: boolean; children: ReactNode },
  { blad: boolean }
> {
  override state = { blad: false };
  static getDerivedStateFromError() {
    return { blad: true };
  }
  override render() {
    if (!this.state.blad) return this.props.children;
    if (this.props.cicho) return null;
    return (
      <BladDoczytania
        opis={this.props.opis}
        naPonowienie={() => {
          this.props.naPonowienie();
          this.setState({ blad: false });
        }}
      />
    );
  }
}

/**
 * Suspense + granica błędu; dzieci dostają numer próby (nowy `lazy` przy ponowieniu).
 * `zastepczy` zastępuje napis „Ładowanie” (np. pusty element o stałych wymiarach, by układ nie
 * skakał), a `cicho` zamiast komunikatu błędu pokazuje nic (element opcjonalny, jak rozdzielacz).
 */
export function Leniwie({
  opis,
  children,
  zastepczy,
  cicho,
}: {
  opis: string;
  children: (proba: number) => ReactNode;
  zastepczy?: ReactNode;
  cicho?: boolean;
}) {
  const [proba, ustawProbe] = useState(0);
  return (
    <GranicaBledu opis={opis} cicho={cicho} naPonowienie={() => ustawProbe((p) => p + 1)}>
      {/* aria-live (nie role=status — w panelu jest jeden status, autozapis): czytnik ogłosi stan. */}
      <Suspense
        fallback={
          zastepczy ?? (
            <p aria-live="polite" className="mb-3 text-sm text-tekst-slaby">
              Ładowanie: {opis}…
            </p>
          )
        }
      >
        {children(proba)}
      </Suspense>
    </GranicaBledu>
  );
}

/** Jak `Leniwie`, ale dopiero po `useGotowe` (opóźnione doczytanie sekcji panelu). */
export function Doczytywane({
  opis,
  children,
}: {
  opis: string;
  children: (proba: number) => ReactNode;
}) {
  if (!useGotowe()) return <p className="mb-3 text-sm text-tekst-slaby">Ładowanie: {opis}…</p>;
  return <Leniwie opis={opis}>{children}</Leniwie>;
}
