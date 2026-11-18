import type { Projekt } from '@/projekt/schemat';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';

// Ekran błędu doczytuje się dopiero po awarii; gdy i to się nie uda — prosty tekst z „Odśwież”.
const EkranBledu = lazy(() => import('./EkranBledu').catch(() => ({ default: () => <Prosty /> })));

function Prosty() {
  return (
    <p role="alert" style={{ padding: 16 }}>
      Coś poszło nie tak. Projekt jest zapisany w przeglądarce.{' '}
      <button type="button" onClick={() => location.reload()}>
        Odśwież
      </button>
    </p>
  );
}

/**
 * Granica błędu całej aplikacji (E23-05): wyjątek w renderze albo błąd startu (`blad`) pokazuje
 * ekran z „Pobierz kopię projektu” zamiast białej strony. Klasa — tylko ona łapie błędy renderu.
 */
export class GranicaBledu extends Component<
  { children?: ReactNode; blad?: boolean; projekt?: () => Projekt },
  { blad: boolean }
> {
  override state = { blad: this.props.blad === true };
  static getDerivedStateFromError() {
    return { blad: true };
  }
  override render() {
    if (!this.state.blad) return this.props.children;
    return (
      <Suspense fallback={null}>
        <EkranBledu projekt={this.props.projekt} />
      </Suspense>
    );
  }
}

/** Tylko tryb e2e (w buildzie produkcyjnym gałąź jest usuwana): zdarzenie `planer:blad-renderu` rzuca wyjątek w renderze. */
export function BladTestowy() {
  const [blad, ustawBlad] = useState(false);
  useEffect(() => {
    const naZdarzenie = () => ustawBlad(true);
    addEventListener('planer:blad-renderu', naZdarzenie);
    return () => removeEventListener('planer:blad-renderu', naZdarzenie);
  }, []);
  if (blad) throw new Error('Błąd renderu (test)');
  return null;
}
