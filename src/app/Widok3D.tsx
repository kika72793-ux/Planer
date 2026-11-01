import {
  Component,
  createElement,
  lazy,
  Suspense,
  useState,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { Projekt } from '@/projekt/schemat';
import type { StanPodkladow } from '@/ui/podklad';

// Jedyny import sceny: osobny fragment pakietu, pobierany po pierwszym wyborze 3D (ADR-021).
const sceny = new Map<number, ReturnType<typeof lazy<ComponentType<ScenaProps>>>>();

interface ScenaProps {
  projekt: Projekt;
  podklady?: StanPodkladow;
  kluczDopasowania: number;
  /** Widok 3D jest na ekranie; ukrycie kończy spacer (ADR-024). */
  widoczny?: boolean;
  /** Zaznaczone obiekty, ostatni = główny (ADR-026). */
  zaznaczone: readonly string[];
  naZaznacz?: (id: string | null, przelacz: boolean) => void;
}

let adresKawalka: string | null = null;

/**
 * Przeglądarka zapamiętuje nieudany dynamiczny import danego adresu (specyfikacja modułów),
 * więc samo nowe `lazy` nie wystarcza. Adres kawałka bierzemy z komunikatu błędu (Chromium go
 * podaje) i ponawiamy z parametrem `?proba=n`, co wymusza nowe żądanie. Gdy adresu nie znamy
 * (inne przeglądarki), komunikat prosi o odświeżenie strony.
 */
function wczytaj(proba: number): Promise<{ default: ComponentType<ScenaProps> }> {
  const zapamietaj = (blad: unknown): never => {
    const adres = /https?:\/\/[^\s'"]+\.js/.exec(blad instanceof Error ? blad.message : '');
    // Tylko własny kawałek pakietu: ten sam origin i katalog zasobów.
    if (adres && czyWlasnyKawalek(adres[0])) adresKawalka = adres[0];
    throw blad;
  };
  if (proba === 0) return import('@/scena3d/Scena3D').catch(zapamietaj);
  if (adresKawalka) {
    return import(/* @vite-ignore */ `${adresKawalka}?proba=${proba}`).catch(zapamietaj);
  }
  // Bez znanego adresu nie przeładowujemy strony sami (mogłoby to zgubić niezapisaną pracę):
  // komunikat błędu prosi o odświeżenie.
  return Promise.reject(new Error('Odśwież stronę, aby ponowić wczytanie widoku 3D.'));
}

function czyWlasnyKawalek(adres: string): boolean {
  try {
    const url = new URL(adres);
    return url.origin === window.location.origin && url.pathname.includes('/assets/');
  } catch {
    return false;
  }
}

/** `lazy` zapamiętuje odrzuconą obietnicę, więc każda próba dostaje własny komponent. */
function sceneDlaProby(proba: number) {
  let scena = sceny.get(proba);
  if (!scena) {
    scena = lazy(() => wczytaj(proba));
    sceny.set(proba, scena);
  }
  return scena;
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
        className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center"
      >
        <p>
          Nie udało się wczytać widoku 3D. Rzut 2D działa dalej. Jeśli ponowienie nie pomoże, zapisz
          projekt i odśwież stronę.
        </p>
        <button
          type="button"
          className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
          onClick={() => {
            this.props.naPonowienie();
            this.setState({ blad: false });
          }}
        >
          Spróbuj ponownie
        </button>
      </div>
    );
  }
}

export function Widok3D({
  projekt,
  kluczDopasowania,
  widoczny = true,
  zaznaczone,
  naZaznacz,
  podklady,
}: {
  podklady?: StanPodkladow;
  projekt: Projekt;
  kluczDopasowania: number;
  widoczny?: boolean;
  zaznaczone: readonly string[];
  naZaznacz?: (id: string | null, przelacz: boolean) => void;
}) {
  const [proba, ustawProbe] = useState(0);
  return (
    <GranicaBledu key={proba} naPonowienie={() => ustawProbe((n) => n + 1)}>
      <Suspense
        fallback={
          <p
            aria-live="polite"
            data-testid="wczytywanie-3d"
            className="p-6 text-center text-stone-600"
          >
            Wczytywanie widoku 3D…
          </p>
        }
      >
        {createElement(sceneDlaProby(proba), {
          projekt,
          kluczDopasowania,
          widoczny,
          zaznaczone,
          naZaznacz,
          podklady,
        })}
      </Suspense>
    </GranicaBledu>
  );
}
