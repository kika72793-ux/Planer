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
