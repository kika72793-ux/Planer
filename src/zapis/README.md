# src/zapis

Zapis i odczyt plików `.planer.json`, autozapis w IndexedDB z migawkami, migracje `schemaVersion`.

- **Właściciel:** `inzynier-geometrii`
- **Zasada warstwy:** Importuje `wspolne`, `geometria`, `projekt`. Bez Reacta.

Granice warstw wymusza ESLint (`eslint.config.js`, ADR-003).

## Migracje

`migracje.ts`: `MIGRACJE[n]` zamienia wersję n na n + 1 (ADR-006). Wydanych migracji nie
zmieniamy. Ostatnia: 7 → 8 (E3-03, ADR-023) — tylko numer (nowe typy `tree`, `shrub`); wzorzec
`tests/wzorcowe/stary-format-v7-wszystkie-typy`.
