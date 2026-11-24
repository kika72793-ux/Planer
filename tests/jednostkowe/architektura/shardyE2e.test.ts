import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// E23-08: `playwright test --list --shard=i/4` dzieli wszystkie testy e2e bez powtórzeń i pominięć
// (w CI macierz shardów 1/4…4/4). Samo wyliczenie — bez uruchamiania serwera ani przeglądarek.

const LICZBA_SHARDOW = 4;

interface Wpis {
  projekt: string;
  plik: string;
  linia: number;
  kolumna: number;
  tytul: string;
}

interface Suite {
  specs?: {
    file: string;
    line: number;
    column: number;
    title: string;
    tests: { projectName: string }[];
  }[];
  suites?: Suite[];
}

function wypisz(shard?: string): string[] {
  const argumenty = ['playwright', 'test', '--list', '--reporter=json'];
  if (shard) argumenty.push(`--shard=${shard}`);
  const wyjscie = execFileSync('npx', argumenty, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    // Projekty dymne (WebKit, Firefox) są w konfiguracji tylko w CI albo z PLANER_DYMNE=1 — lista jak w CI.
    env: { ...process.env, PLANER_DYMNE: '1' },
  });
  const raport = JSON.parse(wyjscie) as { suites: Suite[]; errors: unknown[] };
  expect(raport.errors).toEqual([]);
  const wpisy: Wpis[] = [];
  const idz = (s: Suite) => {
    for (const sp of s.specs ?? [])
      for (const t of sp.tests)
        wpisy.push({
          projekt: t.projectName,
          plik: sp.file,
          linia: sp.line,
          kolumna: sp.column,
          tytul: sp.title,
        });
    for (const c of s.suites ?? []) idz(c);
  };
  raport.suites.forEach(idz);
  return wpisy.map((w) => `${w.projekt}|${w.plik}:${w.linia}:${w.kolumna}|${w.tytul}`);
}

describe('podział testów e2e na shardy (CI)', () => {
  it(`shardy 1/${LICZBA_SHARDOW}…${LICZBA_SHARDOW}/${LICZBA_SHARDOW} razem dają dokładnie wszystkie testy, bez powtórzeń`, () => {
    const wszystkie = wypisz();
    expect(wszystkie.length).toBeGreaterThan(1000);

    const polaczone: string[] = [];
    for (let i = 1; i <= LICZBA_SHARDOW; i++) {
      const czesc = wypisz(`${i}/${LICZBA_SHARDOW}`);
      expect(czesc.length).toBeGreaterThan(0);
      polaczone.push(...czesc);
    }
    expect(polaczone.length).toBe(wszystkie.length);
    // Porównanie wielozbiorów: testy z pętli mają ten sam klucz (plik:linia:tytuł), więc liczy się
    // krotność — żaden test nie może się powtórzyć ani zniknąć.
    expect([...polaczone].sort()).toEqual([...wszystkie].sort());
  }, 180_000);

  it('projekty dymne (WebKit, Firefox) mają dokładnie spec dymny, a Chromium go nie uruchamia', () => {
    const wszystkie = wypisz();
    const dymne = wszystkie.filter((w) => w.includes('dymne.spec.ts'));
    const projekty = new Set(dymne.map((w) => w.split('|')[0]));
    expect([...projekty].sort()).toEqual(['firefox', 'webkit-telefon']);
    expect(dymne.length).toBe(12);
  }, 120_000);
});
