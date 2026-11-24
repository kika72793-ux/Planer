# reguly/

Przepisy jako dane (etap 4): każdy próg z aktem (Dz.U.), paragrafem, cytatem, datą obowiązywania „od/do” i wersją zestawu.

- **Właściciel:** `inzynier-regul`; propozycje zmian: `straznik-przepisow` w `reguly/propozycje/`.
- Wartości wpisujemy według tekstu jednolitego z Dziennika Ustaw, nie według omówień prasowych.

## Format (E4-04, ADR-029)

Plik JSON na zestaw (`WT-2024.json`), walidowany schematem `src/reguly/schemat.ts`
(`wczytajZestaw`). Reguła bez cytatu (≥ 20 znaków), bez daty „obowiązuje od”, z progiem
ułamkowym albo z powtórzonym `id` nie przechodzi walidacji. Reguła wpisana bez porównania
z tekstem jednolitym ma `weryfikacja.status = "niezweryfikowana"` (wynik: „wymaga sprawdzenia”).

Każda reguła ma też `rodzaj` (oceniacz silnika, `src/reguly/rodzaje.ts` — wymagane progi
i warunki) i opcjonalną `waga` (ADR-031).

## WT-2024 — stan: niekompletny, czeka na teksty

`reguly` jest puste; plan w `doUzupelnienia`. **Wartości i cytaty do uzupełnienia z tekstu
jednolitego** (Dziennik Ustaw; z pamięci ani z omówień niczego nie wpisujemy):

| Klucz                        | Jednostka (wg PLAN.md)                                  | Zadanie |
| ---------------------------- | ------------------------------------------------------- | ------- |
| `wt-12-sciana-z-otworami`    | § 12 — ściana z otworami od granicy                     | E4-05   |
| `wt-12-sciana-bez-otworow`   | § 12 — ściana bez otworów od granicy                    | E4-05   |
| `wt-12-sciana-nierownolegla` | § 12 — wyjątek dla ściany nierównoległej                | E4-05   |
| `wt-12-okno-dachowe`         | § 12 — okno dachowe                                     | E4-05   |
| `wt-12-okap-gzyms`           | § 12 — okap, gzyms                                      | E4-05   |
| `wt-12-garaz-przy-granicy`   | § 12 — garaż / budynek gospodarczy przy granicy (limit) | E4-05   |
| `wt-19-miejsca-postojowe`    | § 19 — miejsca postojowe                                | E4-06   |
| `wt-31-studnia`              | § 31 — studnia                                          | E4-06   |
| `wt-36-szambo`               | § 36 — zbiornik bezodpływowy                            | E4-06   |
| `wt-271-273-las`             | § 271–273 — las                                         | E4-06   |
| `wt-14-dojazd`               | § 14 — dojazd (szerokość)                               | E4-06   |

Numery jednostek redakcyjnych w tabeli pochodzą z PLAN.md i też wymagają potwierdzenia
z tekstem jednolitym. Brak też aktu (Dz.U. rok/poz.) i „stanu prawnego na”.

## PB-procedury i lista kontrolna (E4-09, ADR-033)

- `PB-procedury.json` — reguły rodzaju `procedura-obiektu` (warunki `typy`, `rodzaje`,
  `procedura`: `bez-formalnosci` | `zgloszenie` | `pozwolenie`; opcjonalne progi
  `powierzchnia-zabudowy-maks` [mm2], `wysokosc-maks`, `rozpietosc-maks`,
  `odleglosc-od-granicy-min` [mm], `liczba-na-powierzchnie` [szt] razem z
  `powierzchnia-dzialki-na` [mm2]). **Pusty — czeka na tekst jednolity Prawa budowlanego**
  (art. 29: ustęp, punkt, cytat i progi dla każdej pozycji z `doUzupelnienia`; bez tego kreator
  pokazuje „nie ustalono — sprawdź z urzędem”).
- `lista-kontrolna.json` — kroki procesu (nie progi prawne); `podstawa` opcjonalna, do dopisania
  po weryfikacji z tekstem jednolitym.

## Terminy ustawowe (E16-01d, ADR-041)

Kroki procesu budowy (`dane/budowa/proces.json`, pole `terminy`) odwołują się do kluczy
`termin-*` w `PB-procedury.json`. Reguła terminu ma rodzaj `termin-ustawowy` i próg `termin`
w jednostce `dni` (liczba całkowita ≥ 0, dni kalendarzowe). **Wszystkie terminy są na razie
w `doUzupelnienia`** — bez wartości i cytatów, do wpisania z tekstu jednolitego Prawa
budowlanego; do tego czasu harmonogram pokazuje „brak danych — sprawdź w urzędzie”.

## Stawki VAT (E17-01d, ADR-042)

`VAT.json` — zestaw dla kosztorysu (akt: ustawa o podatku od towarów i usług). Reguły rodzaju
`stawka-vat`: próg `stawka` w jednostce `punkty-bazowe` (całkowite 0…10 000, 100 % = 10 000),
dla stawki obniżonej opcjonalnie `powierzchnia-uzytkowa-maks` [mm2] i warunek opisowy `warunek`.
**Na razie tylko `doUzupelnienia`** (`vat-podstawowa`, `vat-obnizona-budownictwo`) — bez stawek,
cytatów, numerów jednostek redakcyjnych i Dz.U.; każdy wpis ma `akt` z `rok`/`pozycja` = `null`,
`miejsce.doPotwierdzenia`, `progiDoWpisania` (nazwa i jednostka, bez wartości) i daty `null`.
Wpisuje `straznik-przepisow` z tekstu jednolitego; do tego czasu `informacjaOStawce` zwraca
„brak danych — wpisz stawkę”, a stawkę wpisuje użytkownik. Reguła niezweryfikowana też daje
„brak danych” — kosztorys nie liczy z niesprawdzonej stawki.
