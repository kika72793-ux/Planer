import type { Magazyn } from '@/projekt/magazyn';
import type { Operacja } from '@/projekt/schemat';
import { utworzMigawke } from '@/zapis/autozapis';
import { opisBledu } from './bledy';

export type WynikWstawienia =
  { rodzaj: 'wstawiono' } | { rodzaj: 'anulowano' } | { rodzaj: 'blad'; komunikat: string };

/**
 * Wstawienie gotowego układu jedną operacją (jedno „Cofnij”, ADR-043). Migawka „przed-gotowcem”
 * jest obowiązkowa przed każdym wstawieniem; gdy się nie uda, pytamy o zgodę (jak w `importDzialki`)
 * i bez zgody nic się nie zmienia. Część leniwego kawałka „Gotowe układy” — poza JS startowym.
 */
export async function wstawGotowiec(
  operacja: Operacja,
  magazyn: Magazyn,
): Promise<WynikWstawienia> {
  const kopia = await utworzMigawke(magazyn.getState().historia.projekt, 'przed-gotowcem');
  if (
    !kopia.ok &&
    !window.confirm(
      `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
        'Wstawienie układu można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
    )
  ) {
    return { rodzaj: 'anulowano' };
  }
  const wynik = magazyn.getState().sprobuj(operacja);
  if (!wynik.ok) return { rodzaj: 'blad', komunikat: opisBledu(wynik.blad) };
  return { rodzaj: 'wstawiono' };
}
