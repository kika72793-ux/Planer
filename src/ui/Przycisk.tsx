import type { ButtonHTMLAttributes, Ref } from 'react';

/**
 * Przyciski (E9-11a): jeden zestaw dla całej aplikacji. Wygląd definiują klasy komponentów
 * w `src/app/style.css` (`.przycisk`, `.przycisk-podstawowy` …, warstwa `components`), zbudowane
 * z tokenów motywu — jasny i ciemny wygląd działają bez osobnych klas, a w JS zostają tylko
 * krótkie nazwy (budżet JS startowego). Klasy narzędziowe wołającego (`mt-2`, `w-full`)
 * zawsze wygrywają z klasami komponentu.
 *
 * - `drugorzedny` — domyślny; z `aria-pressed="true"` pokazuje włączony tryb (akcent),
 * - `podstawowy` — główne działanie w sekcji (jedno na sekcję),
 * - `niebezpieczny` — nieodwracalne działanie w oknie potwierdzenia,
 * - `ikonowy` — sama ikona (nazwa dostępna zostaje w `aria-label` albo ukrytym tekście).
 *
 * Stany: najechanie i wciśnięcie tylko dla aktywnych przycisków, wyłączony jest przygaszony,
 * fokus klawiatury to pierścień w kolorze `fokus`.
 */
export type WariantPrzycisku = 'drugorzedny' | 'podstawowy' | 'niebezpieczny' | 'ikonowy';

/**
 * Rozmiary: `m` (domyślny), `s` (zwarty), `xs` (najmniejszy, w wierszach list) i `pasek`
 * (pasek górny: na telefonie kwadrat 36 px na samą ikonę, od `sm` zwykły rozmiar `m`).
 */
export type RozmiarPrzycisku = 'm' | 's' | 'xs' | 'pasek';

/** Klasy przycisku — także dla elementów, które tylko wyglądają jak przycisk (np. `<a>`). */
export function klasyPrzycisku(
  wariant: WariantPrzycisku = 'drugorzedny',
  rozmiar: RozmiarPrzycisku = 'm',
  dodatkowe = '',
): string {
  return `przycisk przycisk-${wariant} przycisk-${rozmiar}${dodatkowe ? ` ${dodatkowe}` : ''}`;
}

/** Grupa przycisków-segmentów (np. widok 2D/3D, motyw): wspólna ramka i linie między segmentami. */
export const KLASY_GRUPY_SEGMENTOW = 'segmenty';

/**
 * Pojedynczy segment grupy — włączony ma kolor akcentu (`aria-pressed="true"`). Bez klas
 * `display` i odstępów: segment da się ukrywać (`hidden lg:block`), a ikonę i tekst układa wołający.
 */
export const KLASY_SEGMENTU = 'segment';

export interface WlasciwosciPrzycisku extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>;
  wariant?: WariantPrzycisku;
  rozmiar?: RozmiarPrzycisku;
}

export function Przycisk({
  ref,
  wariant,
  rozmiar,
  className,
  type = 'button',
  ...reszta
}: WlasciwosciPrzycisku) {
  return (
    <button
      ref={ref}
      type={type}
      className={klasyPrzycisku(wariant, rozmiar, className)}
      {...reszta}
    />
  );
}
