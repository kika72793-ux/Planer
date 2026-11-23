# src/geometria

Geometria 2D w czystym TypeScript: odległości, pola, przecięcia, bufory stref. Wyniki wymiarów w mm.

- **Właściciel:** `inzynier-geometrii`
- **Zasada warstwy:** Importuje tylko `wspolne`. Bez Reacta i Three.js.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Moduły

- `odcinki.ts` — punkty, odcinki, przecięcia, odległości (ADR-009).
- `wielokat.ts` — pola, orientacja, położenie punktu, prostota, odsuwanie, prostokąty obiektów.
- `obszary.ts` — różnica wielokątów i odsunięcie do wnętrza (Clipper, mm całkowite, ADR-039);
  `ukladLokalny.ts` — działka ↔ układ lokalny obiektu z zaokrągleniem do mm;
  `liniaWewnetrzna` (w `wielokat.ts`) — obrys odsunięty do wnętrza o grubość ścian.
- `kierunki.ts`, `strefy.ts` — kierunki świata i bufory stref.
- `wypukle.ts` — wielokąty wypukłe (ADR-040, kolizje mebli): `kolizjaWypuklych` (SAT; styk
  krawędzią lub wierzchołkiem = brak kolizji, tolerancja 1e-6 mm) z polem części wspólnej
  (`czescWspolnaWypuklych`, Sutherland–Hodgman) i `punktWewnetrzny` wielokąta prostego.
- `kolizje.ts` — ruch koła wśród przeszkód (ADR-024, spacer E3-04): `Przeszkoda`
  (wielokąt prosty | koło | odcinek, mm), `indeksPrzeszkod` (obwiednie + siatka komórek
  2000 mm), `przeszkodyWPoblizu`, `odlegloscOdPrzeszkody` (0 we wnętrzu i na brzegu —
  nigdy ujemna), `czyWolne` (odległość ≥ r − 1e-6), `przesunKolo` / `torKola` (podkroki
  ≤ min(100 mm, r / 2), do 4 rund wypchnięcia o r − d od najbliższego punktu, podkrok
  odrzucany przy pozycji zajętej, środku w przeszkodzie albo przesunięciu > 0,9 r —
  ślizganie bez tunelowania). Bez wiedzy o projekcie; co jest przeszkodą, ustala
  `scena3d/przeszkody.ts`. Opcjonalny `LicznikSprawdzen` — liczba zapytań i sprawdzonych
  przeszkód do testów wydajności (zamiast milisekund).
- `przenikanie.ts` — U przegród na liczbach całkowitych (E22-06a, ADR-051 p. 10): `oporWarstwy`
  (d/λ jako nieskracalny `Ulamek` `bigint`, m²·K/W), `sumaOporow`, `wspolczynnikU(warstwy, rs?)` →
  `{ uMW, rDziesiecioTysiecznych } | null` (mm, mW/(m·K), rs w 10⁻⁴ m²·K/W, U w mW/(m²·K); jedno
  zaokrąglenie połówkowo w górę; bez `rs` → `null`; dane spoza zakresu → `RangeError`). Bez wartości
  normowych — opory przejmowania podaje wywołujący.

## Układ PL-1992 (E4-02, ADR-028)

`uklad1992.ts`: odwrotne odwzorowanie Gaussa-Krügera EPSG:2180 (`geograficzne1992`) i zbieżność
południków (`zbieznoscPoludnikow1992`, stopnie, dodatnia na wschód od 19°).
