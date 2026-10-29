# src/scena3d

Scena 3D (React Three Fiber, ADR-021). Tylko czyta projekt (właściwość `projekt`), niczego nie
zapisuje i nie zna magazynu ani operacji. Konwersja mm → m **wyłącznie** w `uklad.ts`
(`mmNaScene`); układ: działka (x, y, h) → scena (x, h, −y) względem `srodekSceny`.

- **Właściciel:** `inzynier-3d`
- Czyste (bez Reacta i WebGL, testy w Node): `uklad.ts`, `teren.ts`, `bryly.ts`, `kamera.ts`,
  `oswietlenie.ts`, `jakosc.ts`, `model.ts` (`modelSceny(projekt)`).
- Komponenty: `Scena3D.tsx` (eksport domyślny, ładowany leniwie z `src/app`), `Teren`, `Bryly`,
  `Kamera` (OrbitControls, „Dopasuj widok”), `Swiatla`, `HakTestowy`.
- `frameloop="demand"`: rysowanie tylko po zmianie projektu, ruchu kamery i rozmiaru.
- Brak WebGL i utrata kontekstu pokazują komunikat; rzut 2D działa dalej.
- **Hak testowy** `window.__scena` (tylko build `--mode e2e`, tylko odczyt): `klatki` (ostatnie
  20: `numer`, `czas`, `obiekty` — prostopadłościany `{min,max}` w metrach w układzie sceny),
  `teren` (wierzchołki działki `[x, y]` w m względem środka), `srodek` (mm), `kamera`
  (`pozycja`, `cel`). Jeden bufor klatek na cały czas życia haka: numeracja rośnie bez przerw
  także po zmianie projektu; `teren`, `srodek` i `kamera` czytane są na żądanie z ostatniego
  stanu sceny. Bryły zastępcze mają `name = obiekt:<id>`, `userData.idObiektu`.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).
