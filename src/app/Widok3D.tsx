import {
  Component,
  createElement,
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import { flagi } from './kontekst';
import type { WidokBudowy } from '@/budowa/model3dWCzasie';
import type { Projekt } from '@/projekt/schemat';
import type { StanPodkladow } from '@/ui/podklad';
import { Przycisk } from '@/ui/Przycisk';
import type { SiatkaWysokosci } from '@/gis/nmt';
import type { OrtofotoDlaSceny } from './geoportalStan';
import type { StanUsePodklady } from './usePodklady';
import { budowaWlaczona } from './budowaFlaga';
import { funkcjaWlaczona } from './funkcje';

/** Parametry poglądowego fundamentu (z `dane/budowa/model-3d.json`); kształt jak w scenie. */
export interface ParametryFundamentu {
  odsadzkaMm: number;
  wysokoscNadTerenemMm: number;
}

interface ScenaProps {
  projekt: Projekt;
  /** Teren z NMT (E11-04b): siatka z panelu „Zdjęcie i teren”; brak — scena płaska. */
  nmt?: SiatkaWysokosci | null | undefined;
  ortofoto?: OrtofotoDlaSceny | null | undefined;
  atrybucjaNmt?: string | null | undefined;
  udostepnianie?: boolean;
  podklady?: StanPodkladow;
  kluczDopasowania: number;
  /** „Obejrzyj w 3D” (E23-02b): kolejny numer żądania kadru z poziomu oczu od strony drogi (0 — brak). */
  kadrOdDrogi?: number | undefined;
  /** Widok 3D jest na ekranie; ukrycie kończy spacer (ADR-024). */
  widoczny?: boolean;
  /** Zaznaczone obiekty, ostatni = główny (ADR-026). */
  zaznaczone: readonly string[];
  naZaznacz?: (id: string | null, przelacz: boolean, mebelId?: string) => void;
  /** Budynek „na dzień” (E16-03c): widok z suwaka i parametry fundamentu; brak — pełny dom. */
  widokBudowy?: WidokBudowy | null;
  fundamentBudowy?: ParametryFundamentu | undefined;
}

type ModulSceny = { default: ComponentType<ScenaProps> };

/** Wczytana scena (po udanym imporcie): kolejne montaże nie migają napisem wczytywania. */
let scenaGotowa: ComponentType<ScenaProps> | null = null;
/** Trwający (albo zakończony powodzeniem) import; po błędzie czyszczony, żeby ponowić. */
let wczytywanie: Promise<ModulSceny> | null = null;
/** Liczba nieudanych wczytań widocznych dla użytkownika (montaż sceny) = numer kolejnej próby. */
let nieudane = 0;
let adresKawalka: string | null = null;

/** Znacznik czasu wejścia w 3D (odczyt w `tests/e2e/wejscie3d.spec.ts` i w panelu Performance). */
function znacznik(nazwa: string): void {
  if (typeof performance !== 'undefined') performance.mark(`scena3d:${nazwa}`);
}

/**
 * Jedyny import sceny: osobny fragment pakietu, pobierany po pierwszym wyborze 3D albo wcześniej,
 * przy najechaniu/dotknięciu przycisku widoku 3D (ADR-021, E9-12). Import jest wspólny dla obu wejść.
 *
 * Przeglądarka zapamiętuje nieudany dynamiczny import danego adresu (specyfikacja modułów),
 * więc samo ponowne `import()` nie wystarcza. Adres kawałka bierzemy z komunikatu błędu
 * (Chromium go podaje) i ponawiamy z parametrem `?proba=n`, co wymusza nowe żądanie. Gdy adresu
 * nie znamy (inne przeglądarki), komunikat prosi o odświeżenie strony.
 */
function wczytaj(): Promise<ModulSceny> {
  if (wczytywanie) return wczytywanie;
  const zapamietaj = (blad: unknown): never => {
    const adres = /https?:\/\/[^\s'"]+\.js/.exec(blad instanceof Error ? blad.message : '');
    // Tylko własny kawałek pakietu: ten sam origin i katalog zasobów.
    if (adres && czyWlasnyKawalek(adres[0])) adresKawalka = adres[0];
    wczytywanie = null;
    throw blad;
  };
  znacznik('import-start');
  const proba = nieudane;
  let ladowanie: Promise<ModulSceny>;
  if (proba === 0) {
    ladowanie = import('@/scena3d/Scena3D');
  } else if (adresKawalka) {
    ladowanie = import(/* @vite-ignore */ `${adresKawalka}?proba=${proba}`) as Promise<ModulSceny>;
  } else {
    // Bez znanego adresu nie przeładowujemy strony sami (mogłoby to zgubić niezapisaną pracę):
    // komunikat błędu prosi o odświeżenie.
    ladowanie = Promise.reject(new Error('Odśwież stronę, aby ponowić wczytanie widoku 3D.'));
  }
  wczytywanie = ladowanie.then((m) => {
    scenaGotowa = m.default;
    znacznik('import-gotowy');
    return m;
  }, zapamietaj);
  return wczytywanie;
}

function czyWlasnyKawalek(adres: string): boolean {
  try {
    const url = new URL(adres);
    return url.origin === window.location.origin && url.pathname.includes('/assets/');
  } catch {
    return false;
  }
}

/**
 * Wstępne doczytanie sceny (E9-12): przyciski „3D” i „2D + 3D” wołają to po najechaniu,
 * dotknięciu albo fokusie, zanim padnie kliknięcie. NIE przy starcie: budżet JS startowego 2D
 * (ADR-021). Błąd pobrania jest tu ignorowany — właściwa próba przy montażu sceny pokaże
 * komunikat z ponowieniem.
 */
export function przedladujScene3D(): void {
  if (!scenaGotowa) wczytaj().catch(() => undefined);
}

/** Błąd wczytania fragmentu sceny (np. brak sieci) — komunikat, rzut 2D działa dalej. */
class GranicaBledu extends Component<
  { children: ReactNode; naPonowienie: () => void },
  { blad: boolean }
> {
  override state = { blad: false };
  static getDerivedStateFromError() {
    return { blad: true };
  }
  override render() {
    if (!this.state.blad) return this.props.children;
    return (
      <div
        role="alert"
        data-testid="widok-3d-blad"
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-tekst"
      >
        <p>
          Nie udało się wczytać widoku 3D. Rzut 2D działa dalej. Jeśli ponowienie nie pomoże, zapisz
          projekt i odśwież stronę.
        </p>
        <Przycisk
          onClick={() => {
            this.props.naPonowienie();
            this.setState({ blad: false });
          }}
        >
          Spróbuj ponownie
        </Przycisk>
      </div>
    );
  }
}

// E16-03c: suwak „na dzień” doczytuje się leniwie, tylko gdy projekt ma plan budowy (budżet JS startowego).
const SuwakBudowy = lazy(() => import('./SuwakBudowy').then((m) => ({ default: m.SuwakBudowy })));

/** Napis do czasu wczytania kawałka (bez `Suspense`: jego reveal czekałby co najmniej 300 ms). */
function Wczytywanie() {
  return (
    <div
      aria-live="polite"
      data-testid="wczytywanie-3d"
      className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-tekst-slaby"
    >
      <p>Przygotowuję widok 3D — to może potrwać kilka sekund</p>
      <p className="text-sm">1. Moduły — trwa</p>
    </div>
  );
}

/** Wczytuje kawałek sceny i ją montuje; błąd wczytania trafia do `GranicaBledu`. */
function WczytanaScena(props: ScenaProps) {
  const [stan, ustawStan] = useState<{ scena: ComponentType<ScenaProps> | null; blad?: unknown }>({
    scena: scenaGotowa,
  });
  useEffect(() => {
    if (stan.scena) return;
    let zywy = true;
    wczytaj().then(
      (m) => zywy && ustawStan({ scena: m.default }),
      (blad: unknown) => {
        nieudane++;
        if (zywy) ustawStan({ scena: null, blad });
      },
    );
    return () => {
      zywy = false;
    };
  }, [stan.scena]);
  if (stan.blad !== undefined) throw stan.blad;
  if (!stan.scena) return <Wczytywanie />;
  return createElement(stan.scena, props);
}

export function Widok3D({
  projekt,
  kluczDopasowania,
  kadrOdDrogi,
  widoczny = true,
  zaznaczone,
  naZaznacz,
  stan,
}: {
  /** Podkłady lokalne i dane z panelu „Zdjęcie i teren” (E11-04b: teren NMT i zdjęcie dla sceny). */
  stan?: StanUsePodklady;
  projekt: Projekt;
  kluczDopasowania: number;
  kadrOdDrogi?: number | undefined;
  widoczny?: boolean;
  zaznaczone: readonly string[];
  naZaznacz?: (id: string | null, przelacz: boolean, mebelId?: string) => void;
}) {
  const [proba, ustawProbe] = useState(0);
  // E20-08: do pierwszej klatki sceny (najwyżej 10 s) doczytania paneli (`Leniwe.zaplanuj`) czekają —
  // nie konkurują z wejściem w 3D. Flagę zdejmuje scena po pierwszej klatce.
  useEffect(() => {
    document.documentElement.dataset.l3d = String(performance.now() + 10_000);
  }, []);
  const [budowa, ustawBudowe] = useState<{
    widok: WidokBudowy;
    fundament: ParametryFundamentu;
  } | null>(null);
  const planBudowy = budowaWlaczona() && projekt.construction !== undefined;
  // E22-08b: „Wg odhaczonych” działa także bez planu budowy (przy listach kontrolnych w projekcie).
  const listy = funkcjaWlaczona('listy');
  const suwak = planBudowy || (listy && projekt.checks !== undefined);
  const b = suwak ? budowa : null;
  return (
    <div className="flex h-full w-full flex-col">
      <div className="relative min-h-0 flex-1">
        <GranicaBledu key={proba} naPonowienie={() => ustawProbe((n) => n + 1)}>
          <WczytanaScena
            projekt={projekt}
            widokBudowy={b?.widok ?? null}
            fundamentBudowy={b?.fundament}
            kluczDopasowania={kluczDopasowania}
            kadrOdDrogi={kadrOdDrogi}
            widoczny={widoczny}
            zaznaczone={zaznaczone}
            naZaznacz={naZaznacz}
            podklady={stan?.podklady}
            nmt={stan?.geo?.nmt}
            ortofoto={stan?.geo?.ortofoto}
            atrybucjaNmt={stan?.geo?.atrybucjaNmt}
            udostepnianie={flagi.mobilne}
          />
        </GranicaBledu>
      </div>
      {suwak && (
        <Suspense fallback={null}>
          <SuwakBudowy projekt={projekt} naWidok={ustawBudowe} plan={planBudowy} listy={listy} />
        </Suspense>
      )}
    </div>
  );
}
