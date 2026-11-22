import type { PunktWidoku, StatusPunktu } from '@/budowa/postepList';
import type { Operacja, OperacjaPojedyncza, Projekt, StanPunktu } from '@/projekt/schemat';

/**
 * Logika interfejsu list kontrolnych (E21-05a, ADR-049 p. 10): składanie operacji odhaczenia,
 * identyfikator punktu własnego i stałe tekstów. Bez Reacta; moduł leniwy (poza JS startowym).
 */

/** Plakietka wersji roboczej (ADR-044, E19) — pełny tekst przy każdym etapie `do-recenzji`. */
export const PLAKIETKA_ROBOCZA =
  'wersja robocza — nie sprawdzone przez osobę z uprawnieniami budowlanymi';

export const ZASTRZEZENIE_PANELU =
  'Lista kontrolna nie zastępuje odbiorów, dziennika budowy ani nadzoru kierownika budowy.';

export const RODZAJE_WLASNEGO = [
  ['task', 'Zadanie'],
  ['defect', 'Usterka'],
  ['decision', 'Decyzja'],
] as const;

/** Etykieta rodzaju punktu w wierszu (zadanie nie dostaje etykiety). */
export const ETYKIETA_RODZAJU: Readonly<Record<string, string>> = {
  odbior: 'Odbiór',
  decyzja: 'Decyzja',
  dokument: 'Dokument',
  usterka: 'Usterka',
};

const ZNAKI = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** Id punktu własnego `moj-` + 8 znaków `[a-z0-9]`, różne od zajętych. */
export function noweIdPunktuWlasnego(zajete: ReadonlySet<string>): string {
  for (;;) {
    const losowe = crypto.getRandomValues(new Uint8Array(8));
    const id = `moj-${Array.from(losowe, (b) => ZNAKI[b % ZNAKI.length]).join('')}`;
    if (!zajete.has(id)) return id;
  }
}

const jedna = (ops: OperacjaPojedyncza[]): Operacja | null =>
  ops.length === 0
    ? null
    : ops.length === 1
      ? (ops[0] as OperacjaPojedyncza)
      : { type: 'batch', ops };

/**
 * Zmiana statusu punktu jedną operacją (jedno „Cofnij”): `done` zapisuje datę (`on`), `na`
 * („nie dotyczy”), `todo` czyści status. Pozostałe pola stanu (notatka, termin…) zostają.
 * Punkt z `listaKontrolna` (krok E4-09) ma status w `projekt.checklist` — jedno źródło prawdy:
 * odhaczenie wysyła `setChecklistStep`, a w stanie zapisuje się tylko „nie dotyczy”.
 * Zwraca `null`, gdy nic się nie zmienia.
 */
export function operacjeStatusuPunktu(
  punkt: Pick<PunktWidoku, 'id' | 'listaKontrolna'>,
  projekt: Projekt,
  dzis: string,
  status: StatusPunktu,
): Operacja | null {
  const stary: StanPunktu | undefined = projekt.checks?.state[punkt.id];
  const { status: _s, on: _o, ...reszta } = stary ?? {};
  const ops: OperacjaPojedyncza[] = [];
  if (punkt.listaKontrolna !== null && status !== 'na') {
    const bylo = (projekt.checklist ?? []).includes(punkt.listaKontrolna);
    if (bylo !== (status === 'done')) {
      ops.push({ type: 'setChecklistStep', step: punkt.listaKontrolna, done: status === 'done' });
    }
  }
  let nowy: StanPunktu | null;
  if (status === 'todo') nowy = Object.keys(reszta).length > 0 ? reszta : null;
  else if (status === 'na') nowy = { ...reszta, status: 'na' };
  else
    nowy =
      punkt.listaKontrolna !== null
        ? Object.keys(reszta).length > 0
          ? reszta
          : null
        : { ...reszta, status: 'done', on: dzis };
  if (JSON.stringify(nowy) !== JSON.stringify(stary ?? null)) {
    ops.push({ type: 'setCheckState', itemId: punkt.id, state: nowy });
  }
  return jedna(ops);
}

/** Skrót `operacjeOdhacz`: zaznaczenie kratki = `done`, odznaczenie = `todo`. */
export const operacjeOdhacz = (
  punkt: Pick<PunktWidoku, 'id' | 'listaKontrolna'>,
  projekt: Projekt,
  dzis: string,
  zrobione: boolean,
): Operacja | null => operacjeStatusuPunktu(punkt, projekt, dzis, zrobione ? 'done' : 'todo');
