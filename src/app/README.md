# src/app

Punkt wejścia aplikacji, układ ekranu, powiązanie magazynu stanu z Reactem.

- **Właściciel:** `inzynier-interfejsu`
- **Zasada warstwy:** Warstwa najwyższa — może importować wszystko.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Widok i podział (E3-06, ADR-026)

- `preferencje.ts` — zapamiętany widok (`planer-dzialki:widok`) i udział 2D w podziale
  (`planer-dzialki:podzial`) w `localStorage`; odczyt raz przy montażu `App`, zapis przy zmianie;
  błąd lub zła wartość → domyślna (`2d`, 50). Zapamiętane „3D” montuje scenę od razu.
- `App` dzieli obszar „2D + 3D” przez `flex` (`p 1 0%` / `(100−p) 1 0%`) z `Rozdzielacz` między
  widokami (tylko od 1024 px). Zaznaczenie w 3D używa tej samej funkcji `zaznacz` co rzut
  (`Widok3D`: `zaznaczone`, `naZaznacz`); podczas rysowania granicy `[]` i `undefined`.

## Wygląd i motyw (E9-11a)

- `style.css` — tokeny semantyczne w `@theme` (`bg-powierzchnia`, `text-tekst-slaby`,
  `border-obramowanie`, `bg-akcent`, `ring-fokus`, `rounded-karta`, `shadow-karta` …), motyw
  ciemny nadpisuje te same zmienne (media query systemu i `data-motyw="ciemny"`), klasy komponentów
  (`.przycisk*`, `.segment*`), krój Inter (tylko latin i latin-ext). W kodzie nie używamy surowej
  palety Tailwinda (`stone-*`, `sky-*`) — tylko tokenów; rzut 2D i nakładki sceny 3D też są na
  tokenach (`--color-rzut-*` i wspólne, E9-11b), więc mają oba motywy; eksport PDF zostaje w kolorach
  do druku.
- `motyw.ts` — wybór `jasny | ciemny | systemowy` w `localStorage` (`planer-dzialki-motyw`),
  `data-motyw` na `<html>`; skrypt w `index.html` ustawia go przed pierwszym malowaniem.
  `PrzelacznikMotywu.tsx` — przełącznik w pasku. Kontrast tokenów (WCAG AA) pilnuje
  `tests/jednostkowe/app/tokeny.test.ts` (czyta `style.css`).
