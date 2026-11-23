# koszty — kosztorys i budżet (etap 17, ADR-042)

Czysta warstwa (bez Reacta i Three.js). Importuje `wspolne`, `geometria`, `projekt`, `reguly`,
`wnetrza`, `budowa`; importowana przez `ui`, `widok2d` (PDF) i `app`.

- `jednostki.ts` — rodzaje elementów, miary (mm, mm², mm³, sztuki), jednostki cennika, wyświetlanie
  w m, m², m³ dzieleniem całkowitym.
- `przedmiar.ts` — `przedmiar(projekt, katalog | null, zalozenia)` liczy ilości z modelu (nie są
  zapisywane w projekcie); wszystko całkowite, zaokrąglane w dół.

Oczekiwane przedmiary wzorców: `tests/wzorcowe/*.przedmiar.json`, liczone niezależnym skryptem
`tests/wzorcowe/przedmiar-licz.py` (nie kodem aplikacji).

Etap 18 (ADR-047) — baza cen, materiały, koszyki; pliki dochodzą z kolejnymi zadaniami:

- `bazaCen.ts` — historia i aktualne notowania, brutto z VAT, zmiana ceny, ostrzeżenia (E18-01c).
- `plikCen.ts` — eksport i import pliku `*.ceny.json` (E18-01d).
- `materialy.ts` — schemat i wczytywanie materiałów i sklepów (`dane/ceny/materialy.json`, `sklepy.json`);
  normy zużycia → lista zakupów w jednostkach zakupu (E18-02a). Dane wchodzą leniwie, `index` bez zmian.
- `linkiSklepow.ts` — `linkSprawdz`: szablony adresów wyszukiwania (https, fraza zakodowana, bez danych
  projektu) (E18-02a).
- `zakupy.ts` — `listaZakupow` (ilość z normy na `BigInt`, bez normy → „wpisz zużycie”), `porownanie` (cena brutto per sklep,
  najtańszy), `koszyki` (`jeden-sklep`, `najtaniej` — pełny przegląd podzbiorów sklepów z dostawą, `reczny`) (E18-02b).
- eksport listy zakupów CSV (E18-02d).
- `listy.ts` — ceny punktów list kontrolnych (E21-03c, ADR-049 p. 11): `cenyPunktow` (plan = wiersze modelu dla
  `pozycjeCennika` + pozycje własne z `checkItemId`; wydatki brutto minus zwroty; `podwojne`), `operacjeWydatkuPunktu`
  i `operacjeCenyPlanowanej` (`batch` z `setCostPlan` bez kosztorysu). `budzet` przyjmuje etapy list (`finanse`,
  `po-budowie`): wiersz tylko przy wydatkach, bez ostrzeżenia „nieznany etap”.

Żadnego pobierania stron sklepów (ani w kodzie, ani w testach i skryptach). Dane: `dane/ceny/`.

Etap 22 (ADR-051) — planowane pliki, tylko w leniwych kawałkach (zakaz statycznego importu z `index`):

- `finanse.ts` — transze, kredyt i zmiany zakresu obok budżetu kosztorysu (E22-03a); testy:
  `tests/jednostkowe/koszty/finanse/`.
- `wskazniki.ts` — wskaźniki zł/m² (E22-07a); dane `dane/ceny/wskazniki.json` (bez wartości → wyniki jak przed
  etapem; wartości ze źródłem, E22-07b), `dane/ceny/stany-budowy.json`.
