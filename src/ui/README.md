# src/ui

Wspólne komponenty interfejsu (przyciski, panele, pola liczbowe z jednostkami).

- **Właściciel:** `inzynier-interfejsu`
- **Zasada warstwy:** Nie importuje `app`, `widok2d`, `scena3d`.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Rozdzielacz widoków (E3-06, ADR-026)

`Rozdzielacz.tsx` — pionowy `role="separator"` (udział lewego widoku 20–80 %), pole chwytu
12 px, przeciąganie z `setPointerCapture` (zmiana najwyżej raz na klatkę, zapis po puszczeniu),
dwuklik = 50, klawiatura: ←/→ ±5, Home 20, End 80, Enter 50. Czysta logika w `rozdzielacz.ts`
(`procentZPolozenia`, `procentZKlawisza`). Komponent nie zna projektu ani miejsca zapisu.

## System wyglądu (E9-11a)

- `Przycisk.tsx` — jeden komponent i `klasyPrzycisku()` dla wszystkich przycisków (warianty
  `drugorzedny`, `podstawowy`, `niebezpieczny`, `ikonowy`; rozmiary `m`, `s`, `xs`, `pasek`);
  grupa segmentów (`KLASY_GRUPY_SEGMENTOW`, `KLASY_SEGMENTU`). Wygląd w `src/app/style.css`
  (warstwa `components`, z tokenów) — w JS tylko krótkie nazwy klas (budżet JS startowego).
- `Ikona.tsx` — 10 ikon Lucide jako gotowe znaczniki SVG (`aria-hidden`); `lucide-react` jest tylko
  w devDependencies, a test `Ikona.test.tsx` pilnuje zgodności z oryginałem. Nowa ikona: dopisz
  znaczniki z `lucide-react/icons/<nazwa>` i oryginał w teście.
