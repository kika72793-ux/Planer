import { useCallback, useState, type Dispatch, type SetStateAction } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import type { OpisPomiaru, RodzajPomiaru, StanPomiaru } from '@/widok2d/pomiar';
import type { PomiarWarstwy } from '@/widok2d/WarstwaGeoportalu';
import { opisBledu } from './bledy';
import type { StanGeoportalu } from './geoportalStan';
import { noweIdWymiaru } from './idWymiaru';
import { useMagazyn, useProjekt } from './kontekst';

// Dwa proste przejścia stanu jak `pustyPomiar` / `cofnijPunkt` z `widok2d/pomiar.ts` — zapisane tu, żeby
// panel nie tworzył wspólnego kawałka z warstwą pomiaru (budżet JS startowego, lista kawałków w `index`).
const pusty = (rodzaj: RodzajPomiaru): StanPomiaru => ({ rodzaj, punkty: [], zakonczony: false });
const bezOstatniego = (s: StanPomiaru): StanPomiaru => ({
  ...s,
  punkty: s.punkty.slice(0, -1),
  zakonczony: false,
});

/**
 * Pomiar na zdjęciu (E11-05b, ADR-045): długość łamanej i pole wskazywane na rzucie, przyciąganie do
 * narożników granicy, porównanie z bokiem z ewidencji, wynik w regionie `aria-live`. Stan pomiaru
 * jest w widoku (poza projektem) — projekt zmienia tylko „Zapisz jako wymiar” (jedna operacja).
 * Na telefonie „Przesuń widok” oddaje wskaźnik rzutowi (przesuwanie i przybliżanie).
 */
export function PomiarNaZdjeciu({
  geoportal,
  ustaw,
}: {
  geoportal: StanGeoportalu;
  ustaw: Dispatch<SetStateAction<StanGeoportalu | null>>;
}) {
  const magazyn = useMagazyn();
  const wymiary = useProjekt((s) => s.historia.projekt.dimensions);
  const [opis, ustawOpis] = useState<OpisPomiaru | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  const [info, ustawInfo] = useState<string | null>(null);
  const pomiar = geoportal.pomiar;

  const zmien = useCallback(
    (f: (p: PomiarWarstwy) => PomiarWarstwy) =>
      ustaw((s) => (s?.pomiar ? { ...s, pomiar: f(s.pomiar) } : s)),
    [ustaw],
  );
  const naStan = useCallback(
    (stan: PomiarWarstwy['stan']) => zmien((p) => ({ ...p, stan })),
    [zmien],
  );
  const naWyjscie = useCallback(() => {
    ustaw((s) => (s ? { ...s, pomiar: null } : s));
    ustawOpis(null);
    ustawInfo(null);
  }, [ustaw]);

  const wlacz = (rodzaj: RodzajPomiaru) => {
    ustawBlad(null);
    ustawInfo(null);
    ustaw((s) =>
      s
        ? {
            ...s,
            pomiar: {
              stan: pusty(rodzaj),
              naStan,
              naWyjscie,
              naWynik: ustawOpis,
              przyciaganie: pomiar?.przyciaganie ?? true,
              przesuwanie: false,
            },
          }
        : s,
    );
  };

  const punkty = pomiar?.stan.punkty ?? [];
  const mozeZapisac = pomiar?.stan.rodzaj === 'dlugosc' && punkty.length === 2;
  const zapisz = () => {
    const [a, b] = punkty;
    if (!a || !b) return;
    const w = magazyn
      .getState()
      .sprobuj({ type: 'addDimension', dimension: { id: noweIdWymiaru(wymiary), a, b } });
    ustawBlad(w.ok ? null : opisBledu(w.blad));
    ustawInfo(w.ok ? 'Zapisano jako wymiar. Cofnij usunie go z rzutu.' : null);
  };

  return (
    <div className="mt-3 flex flex-col gap-2 text-sm" data-testid="pomiar-panel">
      <h3 className="font-semibold">Pomiar na zdjęciu</h3>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Rodzaj pomiaru">
        <Przycisk
          className="min-h-11"
          aria-pressed={pomiar?.stan.rodzaj === 'dlugosc'}
          onClick={() => wlacz('dlugosc')}
        >
          Zmierz długość
        </Przycisk>
        <Przycisk
          className="min-h-11"
          aria-pressed={pomiar?.stan.rodzaj === 'pole'}
          onClick={() => wlacz('pole')}
        >
          Zmierz pole
        </Przycisk>
      </div>
      {pomiar && (
        <>
          <p className="text-xs text-tekst-slaby">
            Kliknij albo dotknij rzut, żeby dodać punkt. Backspace cofa punkt, Esc kończy pomiar
            (drugi Esc zamyka narzędzie).
          </p>
          <label className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={pomiar.przyciaganie ?? true}
              onChange={(e) => zmien((p) => ({ ...p, przyciaganie: e.target.checked }))}
            />
            Przyciągaj do narożników granicy
          </label>
          <div className="flex flex-wrap gap-2">
            <Przycisk
              className="min-h-11"
              aria-pressed={!!pomiar.przesuwanie}
              onClick={() => zmien((p) => ({ ...p, przesuwanie: !p.przesuwanie }))}
            >
              Przesuń widok
            </Przycisk>
            <Przycisk
              className="min-h-11"
              disabled={punkty.length === 0}
              onClick={() => naStan(bezOstatniego(pomiar.stan))}
            >
              Cofnij punkt
            </Przycisk>
            <Przycisk className="min-h-11" onClick={naWyjscie}>
              Zakończ pomiar
            </Przycisk>
          </div>
          {pomiar.przesuwanie && (
            <p className="text-xs text-tekst-slaby">
              Przesuwasz i przybliżasz widok — punkty nie są dodawane. Wyłącz „Przesuń widok”, żeby
              wskazywać punkty.
            </p>
          )}
        </>
      )}
      <div aria-live="polite" data-testid="pomiar-opis">
        {pomiar && (opis?.tekst ?? opis?.komunikat ?? 'Wskaż punkty na rzucie.')}
        {info && <p>{info}</p>}
      </div>
      {blad && (
        <p role="alert" className="text-blad">
          {blad}
        </p>
      )}
      {pomiar && (
        <Przycisk className="min-h-11 self-start" disabled={!mozeZapisac} onClick={zapisz}>
          Zapisz jako wymiar
        </Przycisk>
      )}
    </div>
  );
}
