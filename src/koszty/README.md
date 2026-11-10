# koszty — kosztorys i budżet (etap 17, ADR-042)

Czysta warstwa (bez Reacta i Three.js). Importuje `wspolne`, `geometria`, `projekt`, `reguly`,
`wnetrza`, `budowa`; importowana przez `ui`, `widok2d` (PDF) i `app`.

- `jednostki.ts` — rodzaje elementów, miary (mm, mm², mm³, sztuki), jednostki cennika, wyświetlanie
  w m, m², m³ dzieleniem całkowitym.
- `przedmiar.ts` — `przedmiar(projekt, katalog | null, zalozenia)` liczy ilości z modelu (nie są
  zapisywane w projekcie); wszystko całkowite, zaokrąglane w dół.

Oczekiwane przedmiary wzorców: `tests/wzorcowe/*.przedmiar.json`, liczone niezależnym skryptem
`tests/wzorcowe/przedmiar-licz.py` (nie kodem aplikacji).
