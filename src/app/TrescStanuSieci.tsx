import { useEffect } from 'react';
import { odpowiadajNaZapytanieDocache } from './pracaOffline';
import { useOnline } from './siec';
import { odswiezNaNowaWersje, useNowaWersja } from './sw';

/** Treść regionu „Offline” / „Nowa wersja” — leniwa, razem z obsługą service workera (budżet startu). */
export function TrescStanuSieci() {
  const online = useOnline();
  const nowa = useNowaWersja();
  // E20-03c: po aktualizacji SW pyta, czy odtworzyć dane „na zapas” (wybór z localStorage).
  useEffect(() => odpowiadajNaZapytanieDocache(), []);
  return (
    <>
      {!online && <span>Offline — zapis lokalny działa, wyszukiwanie działki wymaga sieci</span>}
      {nowa && (
        <span>
          Nowa wersja —{' '}
          <button type="button" className="underline" onClick={odswiezNaNowaWersje}>
            odśwież
          </button>
        </span>
      )}
    </>
  );
}
