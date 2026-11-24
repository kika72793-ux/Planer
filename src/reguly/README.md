# src/reguly

Silnik reguł: przepisy jako dane z `reguly/`, wynik „spełnia / nie spełnia / wymaga sprawdzenia” z podstawą prawną.

- **Właściciel:** `inzynier-regul`
- **Zasada warstwy:** Importuje `wspolne`, `geometria`, `projekt`. Bez Reacta i Three.js. Żadnych progów na sztywno w kodzie.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Moduły (E4-04, ADR-029)

- `schemat.ts` — Zod: akt, jednostka redakcyjna, próg (mm / setne stopnia / mm² / szt / dni /
  punkty bazowe 0…10 000, całkowite), reguła, zestaw (z planem `doUzupelnienia`: akt bez roku
  i pozycji, miejsce do potwierdzenia, progi do wpisania, daty `null`), nadpisanie MPZP/WZ.
- `zestaw.ts` — `wczytajZestaw` (Wynik z listą błędów), `regulyNaDzien`, `informacjaOZestawie`
  (wersja, „stan prawny na”, kompletność — dla interfejsu), `opisPodstawy`,
  `zastosujNadpisania`, typ `WynikReguly`.
- Dane zestawu dołącza warstwa wyżej (import z `reguly/` wymaga aliasu — ADR-029).
- `wskazniki.ts` — wskaźniki zabudowy projektu i porównanie z ustaleniami MPZP/WZ
  (`site.rules.local`): `wskaznikiProjektu`, `porownajZPlanem`, wpisywanie/pokazywanie
  udziałów w setnych procenta (E4-08, ADR-030).
- `rodzaje.ts` — rodzaje reguł: wymagane progi i warunki (ADR-031).
- `ocena.ts` — `ocenProjekt(projekt, zestaw, dzień)`: wyniki reguł z podstawą prawną,
  nadpisania z `site.rules.overrides` (E4-05, E4-06, ADR-031).
- `procedury.ts` — kreator procedury: `proceduryObiektow`, liczniki obiektów, ostrzeżenia
  (E4-09, ADR-033); `listaKontrolna.ts` — schemat listy „od działki do odbioru” i postęp.
- `terminy.ts` — terminy ustawowe dla harmonogramu budowy:
  `informacjaOTerminie(zestaw, klucz, dzien, prog?)` → liczba dni z podstawą prawną (reguła rodzaju `termin-ustawowy`, próg
  `termin` w jednostce `dni`) albo „brak danych — sprawdź w urzędzie”;
  `odwolanieTerminuRozwiazywalne` (E16-01d, ADR-041).
- `stawki.ts` — stawki VAT dla kosztorysu: `informacjaOStawce(zestaw, klucz, dzien)` → stawka
  w punktach bazowych z podstawą prawną (zweryfikowana reguła rodzaju `stawka-vat`; warunek
  i próg powierzchni użytkowej, jeśli są) albo „brak danych — wpisz stawkę” (E17-01d, ADR-042).
- `energia.ts` — ocena U przegród (E22-06b, ADR-051 p. 10): `ocenPrzegrody(projekt, zestawy, dzien)` →
  `WynikPrzegrody[]` (status `spelnia` / `nie-spelnia` / `wymaga-sprawdzenia` / `brak-danych`, U i `u-max`
  w mW/(m²·K), odległość, podstawa prawna). Reguła rodzaju `przenikanie-przegrody` (próg `u-max` w jednostce
  `mW-m2K` 1…10 000, warunek `przegrody` — rodzaje przegród); bez progu w danych — „czeka na tekst jednolity”.
