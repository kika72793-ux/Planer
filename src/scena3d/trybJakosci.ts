import { NAJNIZSZY_POZIOM } from './jakosc';

/**
 * Tryb jakości wybierany przez użytkownika (E9-03b): „Auto” (adaptacja po czasach klatek,
 * ADR-025) albo stały poziom 0–4 z tabeli `POZIOMY_JAKOSCI`. Czysty: bez Reacta i Three.js.
 * Wybór jest ustawieniem widoku w `localStorage`, nie częścią projektu.
 */

export type TrybJakosci = 'auto' | 0 | 1 | 2 | 3 | 4;

/** Klucz w `localStorage`; wartość to `auto` albo numer poziomu (`0`…`4`). */
export const KLUCZ_JAKOSCI_3D = 'planer-dzialki-jakosc-3d';

export interface OpcjaJakosci {
  tryb: TrybJakosci;
  /** Nazwa na liście i w przycisku („Jakość: Niska”). */
  nazwa: string;
  /** Jedna linia pod nazwą: co daje ten tryb i dla kogo. */
  opis: string;
}

/** Kolejność na liście: Auto, potem od najwyższej jakości (poziom 0) do najniższej (4). */
export const OPCJE_JAKOSCI: readonly OpcjaJakosci[] = [
  { tryb: 'auto', nazwa: 'Auto', opis: 'Dobór do wydajności urządzenia' },
  { tryb: 0, nazwa: 'Ultra', opis: 'Odbicia, światło odbite, SMAA; mocne komputery' },
  { tryb: 1, nazwa: 'Wysoka', opis: 'Lżejsze cienie kontaktowe, FXAA' },
  { tryb: 2, nazwa: 'Średnia', opis: 'Tekstury i cienie, bez efektów ekranowych' },
  { tryb: 3, nazwa: 'Niska', opis: 'Mniejsze cienie i rozdzielczość obrazu' },
  { tryb: 4, nazwa: 'Oszczędna', opis: 'Bez cieni i nieba; słabe telefony' },
];

/** Czy wartość jest trybem jakości (`auto` albo całkowity poziom z tabeli). */
export function czyTrybJakosci(wartosc: unknown): wartosc is TrybJakosci {
  return (
    wartosc === 'auto' ||
    (typeof wartosc === 'number' &&
      Number.isInteger(wartosc) &&
      wartosc >= 0 &&
      wartosc <= NAJNIZSZY_POZIOM)
  );
}

/** Opcja trybu (zawsze istnieje: tryby są wyliczone w `OPCJE_JAKOSCI`). */
export function opcjaTrybu(tryb: TrybJakosci): OpcjaJakosci {
  return OPCJE_JAKOSCI.find((o) => o.tryb === tryb) ?? (OPCJE_JAKOSCI[0] as OpcjaJakosci);
}

/** Zapis trybu w `localStorage`: `auto` albo cyfra poziomu. */
export function tekstTrybu(tryb: TrybJakosci): string {
  return String(tryb);
}

/** Odczyt trybu z tekstu; brak, inna wartość albo ułamek → `auto`. */
export function trybZTekstu(tekst: string | null): TrybJakosci {
  if (tekst === null) return 'auto';
  if (tekst === 'auto') return 'auto';
  if (!/^\d$/.test(tekst)) return 'auto';
  const numer = Number(tekst);
  return czyTrybJakosci(numer) ? numer : 'auto';
}

/** Poziom, który ustawia wybór: stały poziom, a dla `auto` — poziom startowy profilu urządzenia. */
export function poziomDlaTrybu(tryb: TrybJakosci, poziomStartowy: number): number {
  return tryb === 'auto' ? poziomStartowy : tryb;
}

/**
 * Tryb po utracie kontekstu grafiki (urządzenie, pamięć GPU), gdy użytkownik wybrał ręcznie Ultra
 * (poziom 0): o poziom niżej, żeby ponowna próba nie kończyła się tym samym. Inne tryby zostają
 * (`null`) — Auto ma własną adaptację, niższe poziomy są lżejsze. To zmiana na czas sesji: nie
 * trafia do `localStorage`, więc zapamiętany wybór użytkownika zostaje.
 */
export function trybPoUtracieKontekstu(tryb: TrybJakosci): TrybJakosci | null {
  return tryb === 0 ? 1 : null;
}

/** Jednozdaniowa informacja po odtworzeniu widoku z obniżonym trybem jakości. */
export function informacjaPoUtracie(nowy: TrybJakosci): string {
  return `Karta graficzna przerwała pracę przy jakości Ultra — widok odtworzono na poziomie „${opcjaTrybu(nowy).nazwa}” (tylko w tej sesji).`;
}

/** Fragment `Storage`, którego używamy (bez typów DOM — warstwa czysta). */
export interface PamiecJakosci {
  getItem(klucz: string): string | null;
  setItem(klucz: string, wartosc: string): void;
}

/** Pamięć przeglądarki albo `undefined` (brak `localStorage`, `SecurityError`, tryb prywatny). */
export function pamiecJakosci(): PamiecJakosci | undefined {
  try {
    return (globalThis as { localStorage?: PamiecJakosci }).localStorage ?? undefined;
  } catch {
    return undefined;
  }
}

/** Zapamiętany tryb; brak pamięci, błąd odczytu albo zła wartość → `auto` (bez komunikatu). */
export function wczytajTryb(
  pamiec: Pick<PamiecJakosci, 'getItem'> | undefined = pamiecJakosci(),
): TrybJakosci {
  try {
    return trybZTekstu(pamiec?.getItem(KLUCZ_JAKOSCI_3D) ?? null);
  } catch {
    return 'auto';
  }
}

/** Zapis trybu; `false`, gdy pamięć jest niedostępna lub pełna (wybór działa wtedy do końca sesji). */
export function zapiszTryb(
  pamiec: Pick<PamiecJakosci, 'setItem'> | undefined,
  tryb: TrybJakosci,
): boolean {
  if (!pamiec) return false;
  try {
    pamiec.setItem(KLUCZ_JAKOSCI_3D, tekstTrybu(tryb));
    return true;
  } catch {
    return false;
  }
}
