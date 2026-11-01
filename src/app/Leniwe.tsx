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

/** Opóźnienie doczytania sekcji, gdy użytkownik nic nie robi (po pierwszym rysunku). */
const OPOZNIENIE_MS = 2000;

let wszystkoGotowe = false;

/** Prawda po pierwszej interakcji albo po krótkim czasie od startu — wtedy sekcje się doczytują. */
export function useGotowe(): boolean {
  const [gotowe, ustaw] = useState(wszystkoGotowe);
  useEffect(() => {
    if (gotowe) return;
    const zdarzenia = ['keydown', 'focusin', 'pointerdown'] as const;
    const koniec = (e: Event) => {
      // Dotyk palety lub rzutu (przeciąganie) nie może wywołać zmiany układu w trakcie gestu.
      if (e.type === 'pointerdown' && e.target instanceof Element) {
        if (e.target.closest('[data-testid="rzut"], [aria-label="Paleta obiektów"]')) return;
      }
      wszystkoGotowe = true;
      ustaw(true);
    };
    const t = setTimeout(() => koniec(new Event('czas')), OPOZNIENIE_MS);
    zdarzenia.forEach((z) => window.addEventListener(z, koniec));
    return () => {
      clearTimeout(t);
      zdarzenia.forEach((z) => window.removeEventListener(z, koniec));
    };
  }, [gotowe]);
  return gotowe;
}

const adresyKawalkow = new Map<string, string>();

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
    const adres = /https?:\/\/[^\s'"]+\.js/.exec(blad instanceof Error ? blad.message : '');
    if (adres) {
      try {
        const url = new URL(adres[0]);
        if (url.origin === window.location.origin && url.pathname.includes('/assets/')) {
          adresyKawalkow.set(klucz, adres[0]);
        }
      } catch {
        /* adres nieparsowalny — bez ponowienia z parametrem */
      }
    }
    throw blad;
  };
  if (proba === 0) return importer().catch(zapamietaj);
  const adres = adresyKawalkow.get(klucz);
  if (!adres) return Promise.reject(new Error('Odśwież stronę, aby ponowić wczytanie.'));
  return (import(/* @vite-ignore */ `${adres}?proba=${proba}`) as Promise<T>).catch(zapamietaj);
}

type Fabryka<P> = (proba: number) => LazyExoticComponent<ComponentType<P>>;

/** `lazy` zapamiętuje odrzuconą obietnicę, więc każda próba dostaje własny komponent. */
function fabryka<P, M>(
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

/** Sekcje panelu doczytywane po pierwszym rysunku (ADR-021: budżet JS startowego). */
export const panelZgodnosci = fabryka(
  'PanelZgodnosci',
  () => import('./PanelZgodnosci'),
  (m) => m.PanelZgodnosci,
);
export const panelListyKontrolnej = fabryka(
  'Procedury',
  () => import('./Procedury'),
  (m) => m.PanelListyKontrolnej,
);
export const panelEksportuPdf = fabryka(
  'EksportPdf',
  () => import('./EksportPdf'),
  (m) => m.PanelEksportuPdf,
);
/** Plan miejscowy / WZ (E4-08) — doczytywany pod paletą (nie przesuwa jej; budżet JS). */
export const panelPlanuMiejscowego = fabryka(
  'PanelPlanuMiejscowego',
  () => import('./PanelPlanuMiejscowego'),
  (m) => m.PanelPlanuMiejscowego,
);

/** Panel ściany działowej (E8-01) — tylko po zaznaczeniu ściany (budżet JS startowego). */
export const panelScianyDzialowej = fabryka(
  'PanelScianyDzialowej',
  () => import('./PanelScianyDzialowej'),
  (m) => m.PanelScianyDzialowej,
);

export const sekcjaProcedury = fabryka(
  'Procedury',
  () => import('./Procedury'),
  (m) => m.SekcjaProcedury,
);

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
    <div role="alert" className="mb-3 rounded border border-red-300 bg-red-50 p-3 text-sm">
      <p>Nie udało się wczytać: {opis} — odśwież</p>
      <button
        type="button"
        className="mt-2 rounded border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100"
        onClick={naPonowienie}
      >
        Spróbuj ponownie
      </button>
    </div>
  );
}

class GranicaBledu extends Component<
  { opis: string; naPonowienie: () => void; children: ReactNode },
  { blad: boolean }
> {
  override state = { blad: false };
  static getDerivedStateFromError() {
    return { blad: true };
  }
  override render() {
    if (!this.state.blad) return this.props.children;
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

/** Suspense + granica błędu; dzieci dostają numer próby (nowy `lazy` przy ponowieniu). */
export function Leniwie({
  opis,
  children,
}: {
  opis: string;
  children: (proba: number) => ReactNode;
}) {
  const [proba, ustawProbe] = useState(0);
  return (
    <GranicaBledu opis={opis} naPonowienie={() => ustawProbe((p) => p + 1)}>
      <Suspense fallback={<p className="mb-3 text-sm text-stone-500">Ładowanie: {opis}…</p>}>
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
  const gotowe = useGotowe();
  if (!gotowe) return <p className="mb-3 text-sm text-stone-500">Ładowanie: {opis}…</p>;
  return <Leniwie opis={opis}>{children}</Leniwie>;
}
