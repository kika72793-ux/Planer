import { readFileSync } from 'node:fs';

/*
 * Wzorzec `dluga-historia` (E23-06a) jako generator — bez 5 MB pliku w repozytorium. Deterministyczny:
 * bierze `dom-3-kondygnacje.planer.json` (schemat 17, pusta historia) i dopisuje 3 000 wpisów
 * (`batch` z 14 operacji `move` pierwszego obiektu, współrzędne z prostych wzorów, czas co minutę od
 * 2026-01-01T00:00:00Z). Tekst zwarty > 2 MB — powyżej progu propozycji wyczyszczenia historii.
 */

export const LICZBA_WPISOW_DLUGIEJ_HISTORII = 3000;

type Dane = { objects: { id: string }[]; history: unknown[] } & Record<string, unknown>;

export function dlugaHistoria(): Dane {
  const bazowy = JSON.parse(
    readFileSync(new URL('./dom-3-kondygnacje.planer.json', import.meta.url), 'utf8'),
  ) as Dane;
  const id = (bazowy.objects[0] as { id: string }).id;
  const t0 = Date.UTC(2026, 0, 1);
  const history = Array.from({ length: LICZBA_WPISOW_DLUGIEJ_HISTORII }, (_, i) => ({
    op: {
      type: 'batch',
      ops: Array.from({ length: 14 }, (_, j) => ({
        type: 'move',
        id,
        to: [1000 + ((i * 7 + j * 13) % 9000), 2000 + ((i * 11 + j * 17) % 9000)],
      })),
    },
    time: new Date(t0 + i * 60_000).toISOString(),
  }));
  return { ...bazowy, history };
}

/** Tekst pliku projektu jak „Zapisz plik” (wcięcie 2, końcowy znak nowej linii). */
export function tekstDlugiejHistorii(): string {
  return `${JSON.stringify(dlugaHistoria(), null, 2)}\n`;
}
