/**
 * Walidacja formularza „Znajdź działkę” po stronie klienta (E4-03). Wzorce takie same jak
 * w `api/_uldk/walidacja.ts` (warstwa `ui` nie importuje z `api/`); zgodność pilnuje test.
 */
const ID_DZIALKI = /^\d{6}_[1-9]\.\d{4}(\.AR_\d{1,3})?\.\d{1,5}[A-Za-z]?(\/\d{1,5})?$/;
const OBREB = /^\d{6}_[1-9]\.\d{4}$/;
const NR_DZIALKI = /^\d{1,5}[A-Za-z]?(\/\d{1,5})?$/;

export const PODPOWIEDZ_ID = 'Numer działki z wypisu, np. 146501_8.0101.12 (gmina, obręb, numer)';
export const PODPOWIEDZ_OBREBU = 'Numer obrębu z wypisu, np. 146501_8.0101 (gmina i obręb)';
export const PODPOWIEDZ_NUMERU = 'Np. 12, 12/3 albo 12A';

export type PolaFormularza = { tryb: 'id'; id: string } | { tryb: 'nr'; obreb: string; nr: string };

export type BledyFormularza = Partial<Record<'id' | 'obreb' | 'nr', string>>;

export function walidujFormularz(pola: PolaFormularza): BledyFormularza {
  const b: BledyFormularza = {};
  if (pola.tryb === 'id') {
    if (!ID_DZIALKI.test(pola.id.trim()))
      b.id = `Niepoprawny identyfikator działki. ${PODPOWIEDZ_ID}`;
  } else {
    if (!OBREB.test(pola.obreb.trim()))
      b.obreb = `Niepoprawny identyfikator obrębu. ${PODPOWIEDZ_OBREBU}`;
    if (!NR_DZIALKI.test(pola.nr.trim())) b.nr = `Niepoprawny numer działki. ${PODPOWIEDZ_NUMERU}`;
  }
  return b;
}
