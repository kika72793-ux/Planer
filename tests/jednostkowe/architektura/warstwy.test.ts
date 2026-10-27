import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

// Sprawdza, że ESLint pilnuje granic warstw (ADR-003). Kod jest lintowany
// „w miejscu” wskazanym przez filePath, bez tworzenia plików.
const eslint = new ESLint();

async function bledyImportu(plik: string, kod: string): Promise<string[]> {
  const [wynik] = await eslint.lintText(kod, { filePath: plik });
  return (wynik?.messages ?? [])
    .filter((m) => m.ruleId === 'no-restricted-imports')
    .map((m) => m.message);
}

describe('granice warstw', () => {
  it.each(['geometria', 'projekt', 'zapis', 'reguly', 'wspolne'])(
    'warstwa czysta %s nie może importować Reacta ani Three.js',
    async (warstwa) => {
      const kod = `import { useState } from 'react';\nimport * as T from 'three';\nexport const x = [useState, T];\n`;
      expect(await bledyImportu(`src/${warstwa}/plik.ts`, kod)).toHaveLength(2);
    },
  );

  it('warstwa czysta może używać zustand/vanilla, ale nie zustand z Reactem', async () => {
    const dozwolony = `import { createStore } from 'zustand/vanilla';\nexport const s = createStore;\n`;
    const zakazany = `import { create } from 'zustand';\nexport const s = create;\n`;
    expect(await bledyImportu('src/projekt/magazyn.ts', dozwolony)).toHaveLength(0);
    expect(await bledyImportu('src/projekt/magazyn.ts', zakazany)).toHaveLength(1);
  });

  it('geometria nie importuje warstw wyższych (alias i ścieżka względna)', async () => {
    const kod = `import { a } from '@/projekt/schemat';\nimport { b } from '../app/App';\nexport const x = [a, b];\n`;
    expect(await bledyImportu('src/geometria/plik.ts', kod)).toHaveLength(2);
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

  it('app może importować wszystko', async () => {
    const kod = `import { a } from '@/projekt/x';\nimport { b } from '@/scena3d/y';\nimport { useState } from 'react';\nexport const x = [a, b, useState];\n`;
    expect(await bledyImportu('src/app/App.tsx', kod)).toHaveLength(0);
  });
});
