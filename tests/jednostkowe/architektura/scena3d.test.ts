import { readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';

// Statyczne sprawdzenia granic sceny 3D (E3-01, ADR-021): scena tylko czyta projekt, mm → m
// tylko w uklad.ts, Three.js tylko w src/scena3d, hak testowy nie trafia do builda produkcyjnego.
const KORZEN = fileURLToPath(new URL('../../../', import.meta.url));
const SRC = join(KORZEN, 'src');

function pliki(katalog: string): string[] {
  return readdirSync(katalog, { withFileTypes: true }).flatMap((w) =>
    w.isDirectory()
      ? pliki(join(katalog, w.name))
      : /\.(ts|tsx)$/.test(w.name)
        ? [join(katalog, w.name)]
        : [],
  );
}

interface Import {
  plik: string;
  zrodlo: string;
  dynamiczny: boolean;
}

/** Wszystkie importy (statyczne, `export … from`, dynamiczne `import('…')`) pliku. */
function importy(plik: string): Import[] {
  const tekst = readFileSync(plik, 'utf8');
  const wynik: Import[] = [];
  for (const m of tekst.matchAll(/(?:^|[\s;])(?:import|export)\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g))
    wynik.push({ plik, zrodlo: m[1] ?? '', dynamiczny: false });
  for (const m of tekst.matchAll(/(?:^|[\s;])import\s*['"]([^'"]+)['"]/g))
    wynik.push({ plik, zrodlo: m[1] ?? '', dynamiczny: false });
  for (const m of tekst.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g))
    wynik.push({ plik, zrodlo: m[1] ?? '', dynamiczny: true });
  return wynik;
}

const wzgl = (p: string) => relative(KORZEN, p);
const wszystkie = pliki(SRC);
const scena = wszystkie.filter((p) => wzgl(p).startsWith('src/scena3d/'));
const poza = wszystkie.filter((p) => !wzgl(p).startsWith('src/scena3d/'));

describe('scena 3D — granice (E3-01)', () => {
  it('znajduje pliki sceny (test nie jest pusty)', () => {
    expect(scena.length).toBeGreaterThanOrEqual(10);
    expect(scena.flatMap(importy).length).toBeGreaterThan(20);
  });

  it('wykrywa importy w obu zapisach (kontrola samego skanera)', () => {
    const probka = join(SRC, 'app/Widok3D.tsx');
    const zrodla = importy(probka);
    expect(zrodla).toContainEqual({ plik: probka, zrodlo: '@/scena3d/Scena3D', dynamiczny: true });
    expect(zrodla.some((i) => i.zrodlo === 'react' && !i.dynamiczny)).toBe(true);
  });

  it('nie importuje magazynu, operacji, historii ani zapisu (tylko czyta projekt)', () => {
    const zakazane =
      /(^|\/)(projekt\/(magazyn|operacje|historia)|zapis(\/|$)|app(\/|$))|^\.\.?\/.*(magazyn|operacje|historia)/;
    const zle = scena
      .flatMap(importy)
      .filter((i) => zakazane.test(i.zrodlo.replace(/^@\//, '')))
      .map((i) => `${wzgl(i.plik)} → ${i.zrodlo}`);
    expect(zle).toEqual([]);
  });

  it('importuje z warstwy projekt tylko typy i dane tylko do odczytu (bez importu wartości operacji)', () => {
    const zle = scena
      .flatMap((p) =>
        readFileSync(p, 'utf8')
          .split('\n')
          .filter((l) => /from\s*'@\/projekt\//.test(l) && !/^import type /.test(l))
          .map((l) => `${wzgl(p)}: ${l.trim()}`),
      )
      // Dozwolone: stałe/funkcje czytające projekt (np. obiekty, sciany) — nie magazyn/operacje.
      .filter((l) => /magazyn|operacje|historia|schowek|otwory/.test(l));
    expect(zle).toEqual([]);
  });

  it('nie wywołuje metod zapisu magazynu (wykonaj, sprobuj, cofnij, ponow, zapisz)', () => {
    const zle = scena
      .filter((p) => /\.(wykonaj|sprobuj|cofnij|ponow|getState)\s*\(/.test(readFileSync(p, 'utf8')))
      .map(wzgl);
    expect(zle).toEqual([]);
  });

  it('mmNaM używane tylko w src/scena3d/uklad.ts', () => {
    const uzycia = scena
      .filter((p) => /\bmmNaM\b/.test(readFileSync(p, 'utf8')))
      .map((p) => wzgl(p));
    expect(uzycia).toEqual(['src/scena3d/uklad.ts']);
  });

  it('Three.js i @react-three importowane tylko w src/scena3d', () => {
    const zle = poza
      .flatMap(importy)
      .filter((i) => /^(three|@react-three\/)/.test(i.zrodlo))
      .map((i) => `${wzgl(i.plik)} → ${i.zrodlo}`);
    expect(zle).toEqual([]);
  });

  it('poza sceną jedyny import sceny to leniwy import("@/scena3d/Scena3D") w Widok3D.tsx', () => {
    const doSceny = poza
      .flatMap(importy)
      .filter((i) => /scena3d/.test(i.zrodlo))
      .map((i) => ({ plik: wzgl(i.plik), zrodlo: i.zrodlo, dynamiczny: i.dynamiczny }));
    expect(doSceny).toEqual([
      { plik: 'src/app/Widok3D.tsx', zrodlo: '@/scena3d/Scena3D', dynamiczny: true },
    ]);
  });
});

describe('build produkcyjny', () => {
  // Jeden rzeczywisty `vite build` (kilkanaście sekund) do katalogu tymczasowego — nie rusza
  // `dist/`, którego używa Playwright (`--mode e2e`). Hak `__scena` ma być tylko w trybie e2e.
  it('zwykły vite build nie zawiera haków e2e (__scena, __PLANER_*, planer:blad-renderu), a scena jest osobnym kawałkiem', async () => {
    const wyjscie = mkdtempSync(join(tmpdir(), 'planer-build-'));
    try {
      await build({
        root: KORZEN,
        mode: 'production',
        logLevel: 'silent',
        build: {
          outDir: wyjscie,
          emptyOutDir: true,
          sourcemap: false,
          reportCompressedSize: false,
        },
      });
      const js = readdirSync(join(wyjscie, 'assets')).filter((n) => n.endsWith('.js'));
      expect(js.length).toBeGreaterThanOrEqual(2);
      const zawiera = js.filter((n) =>
        readFileSync(join(wyjscie, 'assets', n), 'utf8').includes('__scena'),
      );
      expect(zawiera).toEqual([]);
      // Pozostałe haki e2e (lista z `grep __PLANER_ src`) też są usuwane z builda produkcyjnego.
      const hakiE2e = ['__PLANER_', 'planer:blad-renderu'];
      const wszystkieHaki = readdirSync(wyjscie, { recursive: true, withFileTypes: true })
        .filter((w) => w.isFile() && /\.(js|html|css)$/.test(w.name))
        .flatMap((w) => {
          const tekst = readFileSync(join(w.parentPath, w.name), 'utf8');
          return hakiE2e.filter((h) => tekst.includes(h)).map((h) => `${w.name}: ${h}`);
        });
      expect(wszystkieHaki).toEqual([]);
      expect(js.some((n) => n.startsWith('Scena3D-'))).toBe(true);
    } finally {
      rmSync(wyjscie, { recursive: true, force: true });
    }
  }, 240_000);
});
