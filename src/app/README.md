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
