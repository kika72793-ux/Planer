---
name: nowe-zadanie
description: Realizuje jedno zadanie z docs/PLAN.md (np. „E1-04”) pełnym cyklem — plan architekta, implementacja przez właściciela, testy, poprawki, recenzja, wpis w dzienniku, commit. Używaj zawsze, gdy prośba dotyczy zadania z planu lub kolejnego kroku budowy aplikacji.
---

# Cykl zadania z planu

Argument: ID zadania (np. `E1-04`). Bez ID — weź pierwsze nieukończone zadanie z `docs/DZIENNIK.md`
w bieżącym etapie, którego zależności są ukończone.

## 0. Sprawdzenia wstępne

- Zadanie istnieje w `docs/PLAN.md`; jego „Zależy od” są ✅ w `docs/DZIENNIK.md`.
- Bramka poprzedniego etapu jest spełniona. Jeśli nie — zatrzymaj się i powiedz, czego brakuje.
- Drzewo robocze czyste, `npm run weryfikuj` przechodzi przed zmianami.

## 1. Plan — agent `architekt`

Plan: pliki (z właścicielami), typy i sygnatury, operacje, przypadki brzegowe, mapa
„kryterium Gotowe, gdy → test”, ryzyka. Decyzje trudne do odwrócenia → ADR w `docs/DECYZJE.md`.

## 2. Implementacja — agent-właściciel z planu

Zadanie z kilku warstw → kolejno, od najniższej warstwy (geometria → projekt → … → app).
Każdy agent edytuje tylko swoje katalogi.

## 3. Testy — agent `tester`

Test dla każdego kryterium „Gotowe, gdy”; testy własności dla operacji i geometrii; e2e dla
zmian w interfejsie (desktop + telefon); nowy przypadek → plik w `tests/wzorcowe/`.

## 4. Poprawki

Błędy z testów wracają do właściciela. Powtarzaj 2–4, aż `npm run weryfikuj` i `npm run e2e`
przechodzą. Nie pomijaj i nie osłabiaj testów.

## 5. Recenzja — agent `recenzent`

**DO POPRAWY** → wróć do 2 z listą uwag. **ZATWIERDZONE** → dalej.

## 6. Dziennik

W `docs/DZIENNIK.md`: zaktualizuj tabelę stanu; dopisz wpis na górze: data, ID, co zrobiono,
decyzje (ADR), co zostało / otwarte sprawy. Ukończenie etapu → sprawdź bramkę i zapisz wynik.

## 7. Commit

Jeden commit: `<ID> <tytuł zadania>` + krótki opis „co i dlaczego”. Po bramce etapu
(po scaleniu do `main`) — tag `etap-N`.

## Wycofanie zadania

Zadanie okazało się błędne po commicie → `git revert <commit>`, wpis w dzienniku z przyczyną,
zadanie wraca do ⬜.
