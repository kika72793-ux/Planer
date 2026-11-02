import type { Magazyn } from '@/projekt/magazyn';
import type { Operacja } from '@/projekt/schemat';
import { wyslijZdarzenie } from '@/uslugi/analityka';
import { utworzMigawke } from '@/zapis/autozapis';
import { opisBledu } from './bledy';

export type WynikImportu =
  { rodzaj: 'zaimportowano' } | { rodzaj: 'anulowano' } | { rodzaj: 'blad'; komunikat: string };

/**
 * Import znalezionej działki jedną operacją (można ją cofnąć). Przed zastąpieniem granicy
 * tworzy migawkę projektu; gdy się nie uda, pyta o zgodę (CLAUDE.md). Część kawałka „uldkKlient”
 * — poza JS startowym (E9-11b).
 */
export async function importujDzialke(operacja: Operacja, magazyn: Magazyn): Promise<WynikImportu> {
  const kopia = await utworzMigawke(magazyn.getState().historia.projekt, 'przed-importem');
  if (
    !kopia.ok &&
    !window.confirm(
      `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
        'Nową granicę można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
    )
  ) {
    return { rodzaj: 'anulowano' };
  }
  const wynik = magazyn.getState().sprobuj(operacja);
  if (!wynik.ok) return { rodzaj: 'blad', komunikat: opisBledu(wynik.blad) };
  wyslijZdarzenie('import-uldk');
  return { rodzaj: 'zaimportowano' };
}
