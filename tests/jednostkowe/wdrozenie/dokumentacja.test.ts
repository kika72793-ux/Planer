import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Spójność dokumentacji wdrożenia z kodem (E23-10b). Test czyta pliki z dysku i nic nie zmienia.
// Każda zmienna środowiskowa czytana przez kod wdrożony (api/, src/, vite.config.ts, strony.ts)
// musi być wymieniona w docs/WDROZENIE.md, a lokalne odnośniki w README.md muszą wskazywać
// istniejące pliki i kotwice.

const KATALOG_GLOWNY = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const sciezka = (wzgledna: string) => join(KATALOG_GLOWNY, wzgledna);

/** Pliki kodu, które trafiają do aplikacji albo funkcji serverless. */
const ROZSZERZENIA_KODU = /\.(ts|tsx|js|mjs|cjs)$/;
const POMIJANE = new Set(['node_modules', 'dist', 'dist-mapy']);

function plikiKodu(katalog: string): string[] {
  const wynik: string[] = [];
  for (const nazwa of readdirSync(katalog)) {
    if (POMIJANE.has(nazwa)) continue;
    const pelna = join(katalog, nazwa);
    if (statSync(pelna).isDirectory()) wynik.push(...plikiKodu(pelna));
    else if (ROZSZERZENIA_KODU.test(nazwa)) wynik.push(pelna);
  }
  return wynik;
}

/** Zakres skanowania: api/, src/, vite.config.ts i strony.ts (zgodnie z zadaniem E23-10b). */
function plikiWdrozone(): string[] {
  return [
    ...plikiKodu(sciezka('api')),
    ...plikiKodu(sciezka('src')),
    sciezka('vite.config.ts'),
    sciezka('strony.ts'),
  ];
}

/**
 * Zmienne czytane z środowiska:
 * - `process.env.X` i `process.env['X']` (api/, src/, vite.config.ts, strony.ts);
 * - `env['X']` i `env["X"]` — przekazany obiekt środowiska (np. `magazynZEnv` w api/, `decyzjaAdresu` w strony.ts);
 * - `import.meta.env.VITE_X` oraz `.VITE_X` z `loadEnv(...)` (vite.config.ts).
 * Wbudowane wartości Vite (`MODE`, `PROD`, `DEV`) nie są zmiennymi do ustawiania i nie są tu zbierane.
 */
const WZORCE: RegExp[] = [
  /process\.env\.([A-Za-z_][A-Za-z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Za-z_][A-Za-z0-9_]*)['"]\s*\]/g,
  /\benv\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /import\.meta\.env\.(VITE_[A-Z0-9_]+)/g,
  /\.(VITE_[A-Z0-9_]+)\b/g,
];

function zmienneWKodzie(pliki: string[]): Map<string, string[]> {
  const znalezione = new Map<string, string[]>();
  for (const plik of pliki) {
    const kod = readFileSync(plik, 'utf8');
    for (const wzorzec of WZORCE) {
      for (const trafienie of kod.matchAll(wzorzec)) {
        const nazwa = trafienie[1];
        if (!nazwa) continue;
        const gdzie = znalezione.get(nazwa) ?? [];
        const wzgledny = plik.slice(KATALOG_GLOWNY.length + 1);
        if (!gdzie.includes(wzgledny)) gdzie.push(wzgledny);
        znalezione.set(nazwa, gdzie);
      }
    }
  }
  return znalezione;
}

const WDROZENIE = readFileSync(sciezka('docs/WDROZENIE.md'), 'utf8');
const README = readFileSync(sciezka('README.md'), 'utf8');

/** Nazwa wymieniona w dokumencie jako kod (`NAZWA`) — tak zapisujemy zmienne w tabelach. */
function wymienionaWDokumencie(nazwa: string, dokument: string): boolean {
  return dokument.includes(`\`${nazwa}\``);
}

/** Kotwica zgodna z GitHubem: małe litery, bez znaków interpunkcji, spacje → myślniki. */
function kotwica(naglowek: string): string {
  return naglowek
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .trim()
    .replace(/\s/g, '-');
}

function kotwiceDokumentu(dokument: string): Set<string> {
  const kotwice = new Set<string>();
  for (const linia of dokument.split('\n')) {
    const naglowek = /^#{1,6}\s+(.*?)\s*#*\s*$/.exec(linia);
    if (naglowek?.[1]) kotwice.add(kotwica(naglowek[1]));
  }
  return kotwice;
}

describe('dokumentacja wdrożenia — zmienne środowiskowe', () => {
  const zmienne = zmienneWKodzie(plikiWdrozone());

  it('skaner znajduje zmienne, które wiemy, że kod czyta (test nie jest pusty)', () => {
    for (const oczekiwana of [
      'PLANER_ORIGIN',
      'UPSTASH_REDIS_REST_URL',
      'UPSTASH_REDIS_REST_TOKEN',
      'PLANER_PANEL_TOKEN',
      'GITHUB_TOKEN',
      'GITHUB_REPO',
      'VITE_ADRES_STRONY',
      'NETLIFY',
      'VERCEL',
    ]) {
      expect(zmienne.has(oczekiwana), `skaner nie widzi ${oczekiwana}`).toBe(true);
    }
  });

  it('każda zmienna czytana przez api/, src/, vite.config.ts i strony.ts jest wymieniona w docs/WDROZENIE.md', () => {
    const brakujace = [...zmienne.entries()]
      .filter(([nazwa]) => !wymienionaWDokumencie(nazwa, WDROZENIE))
      .map(([nazwa, gdzie]) => `${nazwa} (${gdzie.join(', ')})`);
    expect(brakujace, 'zmienne do dopisania w docs/WDROZENIE.md').toEqual([]);
  });

  it('VITE_ADRES_STRONY i zmienne api/ mają własne wiersze w tabelach (nie tylko wzmianki w tekście)', () => {
    for (const nazwa of [
      'VITE_ADRES_STRONY',
      'PLANER_ORIGIN',
      'GITHUB_REPO',
      'PLANER_PANEL_TOKEN',
    ]) {
      const wiersz = WDROZENIE.split('\n').find((l) => l.startsWith(`| \`${nazwa}\``));
      expect(wiersz, `brak wiersza tabeli dla ${nazwa}`).toBeDefined();
    }
  });
});

describe('README — odnośniki i stan projektu', () => {
  it('każdy lokalny odnośnik w README.md wskazuje istniejący plik (i kotwicę, jeśli jest)', () => {
    const odnosniki = [...README.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? '');
    const lokalne = odnosniki.filter((o) => o && !/^(https?:|mailto:|#)/.test(o));
    expect(lokalne.length, 'README powinien mieć lokalne odnośniki').toBeGreaterThan(0);

    const bledy: string[] = [];
    for (const odnosnik of lokalne) {
      const [czesc = '', kotwicaOdnosnika] = odnosnik.split('#', 2);
      const cel = sciezka(czesc);
      if (!existsSync(cel)) {
        bledy.push(`${odnosnik}: brak pliku`);
        continue;
      }
      if (kotwicaOdnosnika && czesc.endsWith('.md')) {
        const zyjace = kotwiceDokumentu(readFileSync(cel, 'utf8'));
        if (!zyjace.has(decodeURIComponent(kotwicaOdnosnika))) {
          bledy.push(`${odnosnik}: brak kotwicy w ${czesc}`);
        }
      }
    }
    expect(bledy, 'zepsute odnośniki w README.md').toEqual([]);
  });

  it('README odsyła do docs/PLAN-V2.md i api/README.md', () => {
    expect(README).toContain('](docs/PLAN-V2.md)');
    expect(README).toContain('](api/README.md)');
  });

  it('README mówi uczciwie, że zestawy przepisów i cennik są puste, a CI nie startuje z powodu płatności', () => {
    expect(README).toMatch(/zestawy przepis[oó]w.*pust/is);
    expect(README).toMatch(/cennik.*pust/is);
    expect(README).toMatch(/CI.*płatno/is);
  });

  it('README wskazuje etapy 0–20 i etap 23 w toku', () => {
    expect(README).toMatch(/etapy?\s+\*{0,2}0[–-]20\*{0,2}/);
    expect(README).toMatch(/23.*w toku/is);
  });
});
