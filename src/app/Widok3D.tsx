import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { Projekt } from '@/projekt/schemat';

// Jedyny import sceny: osobny fragment pakietu, pobierany po pierwszym wyborze 3D (ADR-021).
const Scena3D = lazy(() => import('@/scena3d/Scena3D'));

/** Błąd wczytania fragmentu sceny (np. brak sieci) — komunikat, rzut 2D działa dalej. */
class GranicaBledu extends Component<{ children: ReactNode }, { blad: boolean }> {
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
        <p>Nie udało się wczytać widoku 3D. Rzut 2D działa dalej.</p>
        <button
          type="button"
          className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
          onClick={() => this.setState({ blad: false })}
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
}: {
  projekt: Projekt;
  kluczDopasowania: number;
}) {
  return (
    <GranicaBledu>
      <Suspense
        fallback={
          <p role="status" className="p-6 text-center text-stone-600">
            Wczytywanie widoku 3D…
          </p>
        }
      >
        <Scena3D projekt={projekt} kluczDopasowania={kluczDopasowania} />
      </Suspense>
    </GranicaBledu>
  );
}
