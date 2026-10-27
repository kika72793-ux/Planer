# Planer Działki

> **Repozytorium prywatne.** Kod i dokumentacja nie są publiczne — nie udostępniaj, nie forkuj publicznie i nie publikuj fragmentów kodu bez zgody właściciela.

„CAD działki dla laika”: wpisujesz numer działki, dostajesz prawdziwą granicę z ULDK (GUGiK), stawiasz dom z dokładnością do centymetra i od razu widzisz, czy spełnia polskie warunki techniczne (odległości od granicy, okapy, miejsca postojowe) — w przeglądarce, ze spacerem 3D na telefonie.

## Dokumentacja

- [Specyfikacja, recenzja i roadmapa](docs/SPECYFIKACJA-I-ROADMAPA.md)
- [Plan realizacji — etapy 0–7, zadania i bramki](docs/PLAN.md)

## Zasady od pierwszego dnia

- Wszystkie wymiary w danych to **liczby całkowite w milimetrach**.
- Widok 2D z wymiarowaniem jest głównym narzędziem; 3D służy do oglądania i spaceru.
- Geometria i reguły to czysty TypeScript, niezależny od Three.js.
- Przepisy to wersjonowane dane z paragrafem i datą obowiązywania, nie kod na sztywno.
- Wynik reguł to pomoc, nie opinia projektanta.
