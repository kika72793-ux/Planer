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

/** Zmiana pól stanu punktu: `null`, pusty tekst, `false` i pusta lista usuwają pole. */
export type ZmianaStanu = { [K in keyof StanPunktu]?: StanPunktu[K] | null };

/**
 * Operacja zapisu pól stanu punktu (notatka, kto, termin, zdjęcia…) — jedna zmiana = jedno „Cofnij”.
 * Pozostałe pola (status, data) zostają; pusty stan usuwa wpis. `null`, gdy nic się nie zmienia.
 */
export function operacjaPolaPunktu(
  punktId: string,
  projekt: Pick<Projekt, 'checks'>,
  zmiana: ZmianaStanu,
): Operacja | null {
  const stary: StanPunktu | undefined = projekt.checks?.state[punktId];
  const puste = (v: unknown) =>
    v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length);
  const polaStare = Object.entries(stary ?? {}).filter(([k]) => !(k in zmiana));
  const polaNowe = Object.entries(zmiana).filter(([, v]) => !puste(v));
  const nowy: Record<string, unknown> = Object.fromEntries([...polaStare, ...polaNowe]);
  // `on` tylko przy `status` (schemat).
  if (nowy.status === undefined) delete nowy.on;
  const koniec = Object.keys(nowy).length > 0 ? (nowy as StanPunktu) : null;
  // Kanoniczny zapis (klucze posortowane na każdym poziomie — także w `protocols`, `repeat`, `period`).
  const kanon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(kanon)
      : v !== null && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
              .map(([k, x]) => [k, kanon(x)]),
          )
        : v;
  const norm = (o: object | null | undefined) => JSON.stringify(kanon(o ?? null));
  if (norm(koniec) === norm(stary)) return null;
  return { type: 'setCheckState', itemId: punktId, state: koniec };
}

/**
 * Blokada „nie odhaczysz bez zdjęcia przed zakryciem” (ADR-049 p. 13): tylko interfejs i tylko
 * przy preferencji `zz`. Zrobiony punkt (np. z pliku z innego urządzenia) da się odznaczyć.
 */
export const blokadaZdjeciaPrzedZakryciem = (
  punkt: Pick<PunktWidoku, 'przedZakryciem' | 'status'>,
  stan: Pick<StanPunktu, 'coveredPhotos'> | undefined,
  zz: boolean,
): boolean =>
  zz && punkt.przedZakryciem && punkt.status !== 'done' && (stan?.coveredPhotos?.length ?? 0) === 0;

export const OPIS_BLOKADY_ZZ =
  'Najpierw dodaj zdjęcie przed zakryciem (w szczegółach punktu) — wtedy kratka się odblokuje. Wymaganie wyłączysz w Ustawienia → Funkcje.';

export const MAKS_NOTATKI = 1000;

/** Ostrzeżenie o podwójnym liczeniu: punkt ma wiersze z modelu, a użytkownik dodaje własną cenę (ADR-049 p. 11). */
export const PODWOJNE_LICZENIE =
  'Ten punkt ma już cenę z modelu domu (kosztorys). Własna cena planowana zostanie dodana do niej — upewnij się, że nie liczysz tego samego dwa razy.';
