import type { Magazyn } from '@/projekt/magazyn';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { utworzMigawke } from '@/zapis/autozapis';
import { opisBledu } from './bledy';

export type WynikWstawienia =
  { rodzaj: 'wstawiono' } | { rodzaj: 'anulowano' } | { rodzaj: 'blad'; komunikat: string };

/**
 * Wstawienie gotowego układu jedną operacją (jedno „Cofnij”, ADR-043). Migawka „przed-gotowcem”
 * jest obowiązkowa przed każdym wstawieniem; gdy się nie uda, pytamy o zgodę (jak w `importDzialki`)
 * i bez zgody nic się nie zmienia. Część leniwego kawałka „Gotowe układy” — poza JS startowym.
 */
export type ZrodloOperacji = Operacja | ((projekt: Projekt) => Operacja | null);

/**
 * `operacja` może być funkcją od projektu bieżącego — wywołujemy ją dopiero PO migawce, na tym
 * samym projekcie, który migawka zachowała. Gdy projekt zmienił się w trakcie zapisu migawki
 * (np. Ctrl+Z), nic nie wstawiamy: kopia nie odpowiadałaby stanowi, który nadpisujemy.
 */
export async function wstawGotowiec(
  operacja: ZrodloOperacji,
  magazyn: Magazyn,
): Promise<WynikWstawienia> {
  const przed = magazyn.getState().historia.projekt;
  const kopia = await utworzMigawke(przed, 'przed-gotowcem');
  if (
    !kopia.ok &&
    !window.confirm(
      `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
        'Wstawienie układu można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
    )
  ) {
    return { rodzaj: 'anulowano' };
  }
  const biezacy = magazyn.getState().historia.projekt;
  if (biezacy !== przed) {
    return {
      rodzaj: 'blad',
      komunikat: 'Projekt zmienił się w trakcie wstawiania. Nic nie wstawiono — spróbuj ponownie.',
    };
  }
  const op = typeof operacja === 'function' ? operacja(biezacy) : operacja;
  if (!op) return { rodzaj: 'blad', komunikat: 'Nie można wstawić tego układu.' };
  const wynik = magazyn.getState().sprobuj(op);
  if (!wynik.ok) return { rodzaj: 'blad', komunikat: opisBledu(wynik.blad) };
  return { rodzaj: 'wstawiono' };
}
