import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * Kawałek startowy (E17-00, ADR-021/ADR-042): z `src/app/main.tsx` przez importy STATYCZNE nie wolno
 * dojść do kosztorysu (`src/koszty/*`) ani do danych cen (`@dane/ceny/*`) — wchodzą tylko leniwie
 * (dynamiczny `import()` w panelu). To samo dotyczy katalogu mebli i procesu budowy.
 */
const KORZEN = fileURLToPath(new URL('../../../', import.meta.url));
const SRC = join(KORZEN, 'src');

const ROZSZERZENIA = ['.ts', '.tsx', '.json', '/index.ts', '/index.tsx'];

function rozwiaz(zrodlo: string, od: string): string | null {
  let baza: string;
  if (zrodlo.startsWith('@/')) baza = join(SRC, zrodlo.slice(2));
  else if (zrodlo.startsWith('@dane/')) baza = join(KORZEN, 'dane', zrodlo.slice(6));
  else if (zrodlo.startsWith('@reguly-dane/')) baza = join(KORZEN, 'reguly', zrodlo.slice(13));
  else if (zrodlo.startsWith('.')) baza = resolve(dirname(od), zrodlo);
  else return null;
  for (const r of ['', ...ROZSZERZENIA]) {
    const kandydat = baza + r;
    if (existsSync(kandydat) && /\.(tsx?|json)$/.test(kandydat)) return kandydat;
  }
  return null;
}

/** Importy statyczne pliku (bez `import type` i bez dynamicznych `import('…')`). */
function statyczne(plik: string): string[] {
  if (!/\.tsx?$/.test(plik)) return [];
  const tekst = readFileSync(plik, 'utf8');
  const wynik: string[] = [];
  for (const m of tekst.matchAll(
    /(?:^|[\s;])(import|export)(\s+type)?\s[^'"`;]*?from\s*['"]([^'"]+)['"]/g,
  )) {
    if (!m[2]) wynik.push(m[3] ?? '');
  }
  for (const m of tekst.matchAll(/(?:^|[\s;])import\s*['"]([^'"]+)['"]/g)) wynik.push(m[1] ?? '');
  return wynik;
}

/** Wszystkie pliki osiągalne z `wejscie` przez importy statyczne. */
function osiagalne(wejscie: string): Set<string> {
  const widziane = new Set<string>();
  const stos = [wejscie];
  while (stos.length > 0) {
    const plik = stos.pop() as string;
    if (widziane.has(plik)) continue;
    widziane.add(plik);
    for (const z of statyczne(plik)) {
      const cel = rozwiaz(z, plik);
      if (cel) stos.push(cel);
    }
  }
  return widziane;
}

const start = [...osiagalne(join(SRC, 'app/main.tsx'))].map((p) => relative(KORZEN, p));

describe('kawałek startowy — zakazane statyczne importy (E17-00)', () => {
  it('graf startowy jest niepusty i zawiera rzut 2D (kontrola skanera)', () => {
    expect(start.length).toBeGreaterThan(30);
    expect(start).toContain('src/widok2d/Rzut.tsx');
  });

  it('nie sięga do kosztorysu (src/koszty) ani do danych cen (dane/ceny)', () => {
    expect(start.filter((p) => /^src\/koszty\//.test(p) || /^dane\/ceny\//.test(p))).toEqual([]);
  });

  it('nie sięga do katalogu mebli, procesu budowy ani poradników (dane leniwe)', () => {
    expect(
      start.filter((p) => /^dane\/(meble|budowa|poradniki)\//.test(p) || /^src\/budowa\//.test(p)),
    ).toEqual([]);
  });

  it('nie sięga do gotowych układów (src/gotowce, dane/gotowce) — ADR-043', () => {
    expect(
      start.filter((p) => /^src\/gotowce\//.test(p) || /^dane\/(gotowce|scenariusze)\//.test(p)),
    ).toEqual([]);
  });

  it('nie sięga do przekształceń projektu (src/projekt/przeksztalcenia.ts)', () => {
    expect(start.filter((p) => /^src\/projekt\/przeksztalcenia\.ts$/.test(p))).toEqual([]);
  });

  it('nie sięga do poradników i słownika (src/wiedza, okno poradników, Pojecie) — ADR-044', () => {
    expect(
      start.filter(
        (p) =>
          /^src\/wiedza\//.test(p) ||
          /^src\/app\/Poradniki[^/]*\.tsx$/.test(p) ||
          /^src\/app\/Pojecie\.tsx$/.test(p),
      ),
    ).toEqual([]);
  });

  it('nie sięga do geoportalu (src/gis, dane/gis, panele i warstwy geoportalu, pomiar) — ADR-045', () => {
    expect(
      start.filter(
        (p) =>
          /^src\/gis\//.test(p) ||
          /^dane\/gis\//.test(p) ||
          /^src\/app\/[^/]*Geoportal[^/]*\.tsx$/.test(p) ||
          /^src\/app\/magazynGis\.ts$/.test(p) ||
          /^src\/widok2d\/WarstwaGeoportalu\.tsx$/.test(p) ||
          /^src\/widok2d\/pomiar[^/]*\.ts$/.test(p),
      ),
    ).toEqual([]);
  });

  it('nie sięga do asystenta (src/asystent, panel asystenta, pomoc paneli) — ADR-046', () => {
    expect(
      start.filter(
        (p) =>
          /^src\/asystent\//.test(p) ||
          /^src\/app\/Asystent[^/]*\.tsx$/.test(p) ||
          /^src\/app\/(asystentUi|daneAsystenta)\.ts$/.test(p) ||
          /^src\/app\/PomocPanelu\.tsx$/.test(p),
      ),
    ).toEqual([]);
  });

  it('nie sięga do paneli cen i listy zakupów (E18) — ADR-047', () => {
    expect(
      start.filter(
        (p) =>
          /^src\/app\/PanelCen[^/]*\.tsx$/.test(p) ||
          /^src\/app\/ListaZakupow[^/]*\.tsx$/.test(p) ||
          /^src\/app\/(cenyUi|daneCen)\.ts$/.test(p) ||
          /^src\/widok2d\/listaZakupowPdf\.ts$/.test(p),
      ),
    ).toEqual([]);
  });

  it('nie sięga do list kontrolnych budowy (dane list, panel, okno funkcji, zestawy, PDF) — E21, ADR-049', () => {
    expect(
      start.filter(
        (p) =>
          /^dane\/budowa\/listy\//.test(p) ||
          /^src\/app\/PanelList[^/]*\.tsx$/.test(p) ||
          /^src\/app\/OknoFunkcji[^/]*\.tsx$/.test(p) ||
          /^src\/app\/funkcjeZestawy\.ts$/.test(p) ||
          /^src\/app\/listyUi\.ts$/.test(p) ||
          /^src\/widok2d\/listyPdf\.ts$/.test(p),
      ),
    ).toEqual([]);
  });

  it('Zod w starcie tylko w wersji „zod/mini” — klasyczny „zod” zostaje w kawałkach leniwych (E23-00, ADR-050)', () => {
    const importy = (plik: string) =>
      statyczne(join(KORZEN, plik)).filter((z) => z === 'zod' || z.startsWith('zod/'));
    const klasyczne = start.filter((p) => importy(p).some((z) => z !== 'zod/mini'));
    expect(klasyczne).toEqual([]);
    // Kontrola skanera: schemat projektu jest w starcie i importuje „zod/mini”.
    expect(importy('src/projekt/schemat.ts')).toEqual(['zod/mini']);
  });

  it('nie sięga do usuwania danych, przypomnienia o zapisie, trwałości, zapisu bez historii, ekranu błędu i kopii projektu (E23)', () => {
    expect(
      start.filter(
        (p) =>
          /^src\/app\/(UsunDane|usunDane)[^/]*\.tsx?$/.test(p) ||
          /^src\/app\/PrzypomnienieZapisu[^/]*\.tsx?$/.test(p) ||
          /^src\/app\/trwalosc\.ts$/.test(p) ||
          /^src\/zapis\/bezHistorii\.ts$/.test(p) ||
          /^src\/app\/EkranBledu[^/]*\.tsx?$/.test(p) ||
          /^src\/app\/kopiaProjektu[^/]*\.tsx?$/.test(p) ||
          /^src\/app\/zgodaBezKopii[^/]*\.tsx?$/.test(p),
      ),
    ).toEqual([]);
  });

  it('skaner wykrywa zakazany import (próbka)', () => {
    // Plik leniwy ma statyczny import danych — gdyby trafił do startu, test wyżej by to wykrył.
    const panel = join(SRC, 'app/PanelPlanuBudowy.tsx');
    expect(osiagalne(panel).size).toBeGreaterThan(5);
    expect([...osiagalne(panel)].some((p) => /^src\/budowa\//.test(relative(KORZEN, p)))).toBe(
      true,
    );
  });
});
