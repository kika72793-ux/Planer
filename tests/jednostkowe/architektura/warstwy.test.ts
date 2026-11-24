import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Sprawdza, że ESLint pilnuje granic warstw (ADR-003). Kod jest lintowany
// „w miejscu” wskazanym przez filePath, bez tworzenia plików.
const eslint = new ESLint();

async function bledyImportu(plik: string, kod: string): Promise<string[]> {
  const [wynik] = await eslint.lintText(kod, { filePath: plik });
  return (wynik?.messages ?? [])
    .filter((m) => m.ruleId === 'no-restricted-imports' || m.ruleId === 'no-restricted-syntax')
    .map((m) => m.message);
}

describe('granice warstw', () => {
  it.each([
    'geometria',
    'projekt',
    'zapis',
    'reguly',
    'wspolne',
    'wnetrza',
    'budowa',
    'koszty',
    'gotowce',
    'wiedza',
    'gis',
    'asystent',
  ])('warstwa czysta %s nie może importować Reacta ani Three.js', async (warstwa) => {
    const kod = `import { useState } from 'react';\nimport * as T from 'three';\nexport const x = [useState, T];\n`;
    expect(await bledyImportu(`src/${warstwa}/plik.ts`, kod)).toHaveLength(2);
  });

  it('budowa nie może importować sceny, rzutu ani interfejsu (ADR-041)', async () => {
    const kod = `import { a } from '@/scena3d/x';\nimport { b } from '@/widok2d/y';\nimport { c } from '@/ui/z';\nexport const x = [a, b, c];\n`;
    expect(await bledyImportu('src/budowa/plik.ts', kod)).toHaveLength(3);
  });

  it('koszty nie mogą importować sceny, rzutu, interfejsu ani zapisu (ADR-042)', async () => {
    const kod = `import { a } from '@/scena3d/x';\nimport { b } from '@/widok2d/y';\nimport { c } from '@/ui/z';\nimport { d } from '@/zapis/w';\nexport const x = [a, b, c, d];\n`;
    expect(await bledyImportu('src/koszty/plik.ts', kod)).toHaveLength(4);
  });

  it('koszty mogą importować budowę i wnętrza (ADR-042)', async () => {
    const kod = `import { a } from '@/budowa/x';\nimport { b } from '@/wnetrza/y';\nexport const x = [a, b];\n`;
    expect(await bledyImportu('src/koszty/plik.ts', kod)).toHaveLength(0);
  });

  it('asystent nie może importować zapisu, wnętrz, budowy, kosztów, gotowców ani interfejsu (ADR-046)', async () => {
    const kod = `import { a } from '@/zapis/x';\nimport { b } from '@/wnetrza/y';\nimport { c } from '@/budowa/z';\nimport { d } from '@/koszty/w';\nimport { e } from '@/gotowce/v';\nimport { f } from '@/ui/u';\nexport const x = [a, b, c, d, e, f];\n`;
    expect(await bledyImportu('src/asystent/plik.ts', kod)).toHaveLength(6);
  });

  it('ui, widok2d i scena3d nie importują asystenta — tylko app (ADR-046)', async () => {
    const kod = `import { a } from '@/asystent/x';\nexport const x = a;\n`;
    for (const w of ['ui', 'widok2d', 'scena3d']) {
      expect(await bledyImportu(`src/${w}/plik.ts`, kod)).toHaveLength(1);
    }
  });

  it('gis nie może importować reguł, wnętrz, budowy, zapisu ani interfejsu (ADR-045)', async () => {
    const kod = `import { a } from '@/reguly/x';\nimport { b } from '@/wnetrza/y';\nimport { c } from '@/budowa/z';\nimport { d } from '@/zapis/w';\nimport { e } from '@/ui/v';\nexport const x = [a, b, c, d, e];\n`;
    expect(await bledyImportu('src/gis/plik.ts', kod)).toHaveLength(5);
  });

  it('ui nie importuje gis — tylko widok2d, scena3d i app (ADR-045)', async () => {
    const kod = `import { a } from '@/gis/x';\nexport const x = a;\n`;
    expect(await bledyImportu('src/ui/plik.ts', kod)).toHaveLength(1);
    expect(await bledyImportu('src/widok2d/plik.ts', kod)).toHaveLength(0);
    expect(await bledyImportu('src/scena3d/plik.ts', kod)).toHaveLength(0);
  });

  it('wiedza nie może importować sceny, rzutu, interfejsu, kosztów, gotowców ani zapisu (ADR-044)', async () => {
    const kod = `import { a } from '@/scena3d/x';\nimport { b } from '@/widok2d/y';\nimport { c } from '@/ui/z';\nimport { d } from '@/koszty/w';\nimport { e } from '@/gotowce/v';\nimport { f } from '@/zapis/u';\nexport const x = [a, b, c, d, e, f];\n`;
    expect(await bledyImportu('src/wiedza/plik.ts', kod)).toHaveLength(6);
  });

  it('ui, widok2d i scena3d nie importują wiedzy — tylko app (ADR-044)', async () => {
    const kod = `import { a } from '@/wiedza/x';\nexport const x = a;\n`;
    for (const w of ['ui', 'widok2d', 'scena3d']) {
      expect(await bledyImportu(`src/${w}/plik.ts`, kod)).toHaveLength(1);
    }
  });

  it('gotowce nie mogą importować sceny, rzutu, interfejsu, kosztów ani budowy (ADR-043)', async () => {
    const kod = `import { a } from '@/scena3d/x';\nimport { b } from '@/widok2d/y';\nimport { c } from '@/ui/z';\nimport { d } from '@/koszty/w';\nimport { e } from '@/budowa/v';\nexport const x = [a, b, c, d, e];\n`;
    expect(await bledyImportu('src/gotowce/plik.ts', kod)).toHaveLength(5);
  });

  it('scena3d nie importuje kosztów (ADR-042, odstępstwa)', async () => {
    const kod = `import { a } from '@/koszty/x';\nexport const x = a;\n`;
    expect(await bledyImportu('src/scena3d/plik.ts', kod)).toHaveLength(1);
  });

  it('warstwa czysta może używać zustand/vanilla, ale nie zustand z Reactem', async () => {
    const dozwolony = `import { createStore } from 'zustand/vanilla';\nexport const s = createStore;\n`;
    const zakazany = `import { create } from 'zustand';\nexport const s = create;\n`;
    expect(await bledyImportu('src/projekt/magazyn.ts', dozwolony)).toHaveLength(0);
    expect(await bledyImportu('src/projekt/magazyn.ts', zakazany)).toHaveLength(1);
  });

  it('geometria nie importuje warstw wyższych (alias i ścieżka względna)', async () => {
    const alias = `import { a } from '@/projekt/schemat';\nexport const x = a;\n`;
    const wzgledna = `import { b } from '../app/App';\nexport const x = b;\n`;
    expect(await bledyImportu('src/geometria/plik.ts', alias)).toHaveLength(1);
    // „../” jest zakazane samo w sobie, a dodatkowo wskazuje warstwę wyższą — dwa komunikaty.
    expect(await bledyImportu('src/geometria/plik.ts', wzgledna)).toHaveLength(2);
  });

  it('wspolne nie importuje żadnej innej warstwy', async () => {
    const kod = `import { a } from '@/geometria/x';\nexport const x = a;\n`;
    expect(await bledyImportu('src/wspolne/plik.ts', kod)).toHaveLength(1);
  });

  it('projekt może importować wspolne i geometrię', async () => {
    const kod = `import { a } from '@/wspolne/x';\nimport { b } from '@/geometria/y';\nexport const x = [a, b];\n`;
    expect(await bledyImportu('src/projekt/plik.ts', kod)).toHaveLength(0);
  });

  it('widok 2D i scena 3D nie importują warstwy app', async () => {
    const kod = `import { App } from '@/app/App';\nexport const x = App;\n`;
    expect(await bledyImportu('src/widok2d/Rzut.tsx', kod)).toHaveLength(1);
    expect(await bledyImportu('src/scena3d/Scena.tsx', kod)).toHaveLength(1);
  });

  // Przypadki znalezione w recenzji etapu 0.
  it.each([
    ['import dynamiczny Reacta', `export const r = () => import('react');\n`],
    ['import dynamiczny warstwy wyższej', `export const a = () => import('@/app/App');\n`],
    [
      'zustand/react/shallow',
      `import { useShallow } from 'zustand/react/shallow';\nexport const x = useShallow;\n`,
    ],
    ['zustand/traditional', `import * as z from 'zustand/traditional';\nexport const x = z;\n`],
    ['three-stdlib', `import * as t from 'three-stdlib';\nexport const x = t;\n`],
    [
      'three/addons',
      `import * as t from 'three/addons/controls/OrbitControls.js';\nexport const x = t;\n`,
    ],
    [
      'ścieżka przez src z podkatalogu',
      `import { App } from '../../../src/app/App';\nexport const x = App;\n`,
    ],
  ])('warstwa czysta: %s jest blokowany', async (_, kod) => {
    expect((await bledyImportu('src/geometria/pod/plik.ts', kod)).length).toBeGreaterThan(0);
  });

  it('warstwa czysta: JSX jest blokowany (wciąga react/jsx-runtime)', async () => {
    const kod = `export const x = <div />;\nexport const y = <></>;\n`;
    expect(await bledyImportu('src/projekt/plik.tsx', kod)).toHaveLength(2);
  });

  it('warstwa wyższa: import dynamiczny niedozwolonej warstwy jest blokowany, dozwolonej — nie', async () => {
    expect(
      await bledyImportu('src/widok2d/a.tsx', `export const a = () => import('@/app/App');\n`),
    ).toHaveLength(1);
    expect(
      await bledyImportu('src/app/a.tsx', `export const a = () => import('@/scena3d/Scena');\n`),
    ).toHaveLength(0);
  });

  // Przypadki znalezione w drugiej recenzji (W3).
  it.each([
    ['./../ui/x', `import { x } from './../ui/x';\nexport const y = x;\n`],
    ['../geometria/../ui/x', `import { x } from '../geometria/../ui/x';\nexport const y = x;\n`],
    ['@/geometria/../ui/x', `import { x } from '@/geometria/../ui/x';\nexport const y = x;\n`],
    ['import typu', `export type Y = import('@/ui/x').X;\n`],
  ])('warstwa projekt: obejście „%s” jest blokowane', async (_, kod) => {
    expect((await bledyImportu('src/projekt/a.ts', kod)).length).toBeGreaterThan(0);
  });

  // Przypadki znalezione w trzeciej recenzji.
  it.each([
    ['.././app/autozapis'],
    ['..//app/autozapis'],
    ['@//app/autozapis'],
    ['.././../src/app/autozapis'],
    ['/src/app/autozapis'],
  ])('warstwa geometria: obejście „%s” jest blokowane', async (sciezka) => {
    const kod = `import { a } from '${sciezka}';\nexport const x = a;\n`;
    expect((await bledyImportu('src/geometria/x.ts', kod)).length).toBeGreaterThan(0);
  });

  it.each(['src/geometria/x.ts', 'src/ui/x.tsx'])(
    'import.meta.glob jest blokowany (%s)',
    async (plik) => {
      const kod = `export const m = import.meta.glob('../app/*.ts', { eager: true });\n`;
      expect((await bledyImportu(plik, kod)).length).toBeGreaterThan(0);
    },
  );

  // Przypadki znalezione w czwartej recenzji.
  it.each([
    ['src/ui/x.tsx', `export const a = () => import('.././app/autozapis');\n`],
    ['src/widok2d/x.tsx', `export const a = () => import('..//app/autozapis');\n`],
    ['src/scena3d/x.tsx', `export const a = () => import('../geometria/../app/autozapis');\n`],
    ['src/doradca/x.ts', `export const a = () => import('./../app/autozapis');\n`],
    ['src/app/x.tsx', `export const a = () => import('.././ui/x');\n`],
    ['src/geometria/x.ts', `export type T = import('.././app/autozapis').A;\n`],
    ['src/app/x.ts', `export type T = import('..//ui/x').A;\n`],
    [
      'src/geometria/x.ts',
      `export const w = new Worker(new URL('../app/autozapis.ts', import.meta.url));\n`,
    ],
    ['src/ui/x.ts', `export const w = new URL('../app/x.ts', import.meta.url);\n`],
  ])('%s: obejście jest blokowane (%s)', async (plik, kod) => {
    expect((await bledyImportu(plik, kod)).length).toBeGreaterThan(0);
  });

  it.each([
    ['szablon z aliasem', 'export const a = () => import(`@/widok2d/x`);\n'],
    ['szablon ze ścieżką względną', 'export const a = () => import(`../widok2d/x`);\n'],
    ['wyrażenie', `const s = '@/widok2d/x';\nexport const a = () => import(s);\n`],
  ])('warstwa ui: import dynamiczny bez literału (%s) jest blokowany', async (_, kod) => {
    expect((await bledyImportu('src/ui/a.tsx', kod)).length).toBeGreaterThan(0);
  });

  it.each(['js', 'mts', 'cts', 'jsx'])(
    'pliki .%s w warstwach też są sprawdzane',
    async (rozszerzenie) => {
      const kod = `import { a } from '@/app/App';\nexport const x = a;\n`;
      expect(await bledyImportu(`src/geometria/plik.${rozszerzenie}`, kod)).not.toHaveLength(0);
    },
  );

  it('komentarze wyłączające reguły są ignorowane', async () => {
    const kod = `// eslint-disable-next-line no-restricted-imports\nimport { a } from '@/app/App';\nexport const x = a;\n`;
    expect(await bledyImportu('src/geometria/plik.ts', kod)).toHaveLength(1);
  });

  it('ścieżki „./” w obrębie warstwy i alias do warstwy niższej są dozwolone', async () => {
    const kod = `import { a } from './odcinki';\nimport { c } from './pod/plik';\nimport { b } from '@/wspolne/jednostki';\nexport const x = [a, b, c];\n`;
    expect(await bledyImportu('src/geometria/plik.ts', kod)).toHaveLength(0);
  });

  // 5. recenzja (W1): „../” wychodzące ponad repozytorium omijało wzorzec warstw.
  it.each([
    ['../wspolne/jednostki'],
    ['../../../Planer/src/app/App'],
    ['../../Planer/src/app/App'],
    ['../../src/app/App'],
  ])('ścieżka „%s” jest zakazana w każdej warstwie (także w app)', async (sciezka) => {
    const statyczny = `import { a } from '${sciezka}';\nexport const x = a;\n`;
    const dynamiczny = `export const a = () => import('${sciezka}');\n`;
    const typu = `export type T = import('${sciezka}').A;\n`;
    for (const plik of ['src/geometria/plik.ts', 'src/ui/a.tsx', 'src/app/x.tsx']) {
      expect(await bledyImportu(plik, statyczny)).not.toHaveLength(0);
      expect(await bledyImportu(plik, dynamiczny)).not.toHaveLength(0);
      expect(await bledyImportu(plik, typu)).not.toHaveLength(0);
    }
  });

  it('app może importować wszystko', async () => {
    const kod = `import { a } from '@/projekt/x';\nimport { b } from '@/scena3d/y';\nimport { useState } from 'react';\nexport const x = [a, b, useState];\n`;
    expect(await bledyImportu('src/app/App.tsx', kod)).toHaveLength(0);
  });
});
