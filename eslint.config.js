// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Warstwy projektu (docs/DECYZJE.md, ADR-003). Każda warstwa może importować tylko
 * warstwy niższe. Warstwy „czyste” nie znają Reacta ani Three.js, więc da się je
 * testować bez przeglądarki.
 */
const WARSTWY = {
  wspolne: [],
  geometria: ['wspolne'],
  projekt: ['wspolne', 'geometria'],
  zapis: ['wspolne', 'geometria', 'projekt'],
  reguly: ['wspolne', 'geometria', 'projekt'],
  doradca: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis'],
  katalog: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis'],
  widok2d: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis', 'ui'],
  scena3d: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis', 'ui'],
  ui: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis'],
  app: null, // warstwa najwyższa — może importować wszystko
};

const CZYSTE = ['wspolne', 'geometria', 'projekt', 'zapis', 'reguly'];

const WSZYSTKIE = Object.keys(WARSTWY);

/** @param {string} nazwa */
function regulyWarstwy(nazwa) {
  const dozwolone = WARSTWY[nazwa];
  if (dozwolone === null) return [];
  const zakazane = WSZYSTKIE.filter((w) => w !== nazwa && !dozwolone.includes(w));
  /** @type {{regex: string, message: string}[]} */
  const wzorce = [];
  if (zakazane.length > 0) {
    const grupa = zakazane.join('|');
    wzorce.push({
      regex: `^(@/|(\\.\\./)+)(${grupa})(/.*)?$`,
      message: `Warstwa „${nazwa}” nie może importować z: ${zakazane.join(', ')} (ADR-003).`,
    });
  }
  if (CZYSTE.includes(nazwa)) {
    wzorce.push({
      // zustand/vanilla jest dozwolony; „zustand” i „zustand/react” wciągają Reacta.
      regex: '^(react|react-dom|three|@react-three/[^/]+)(/.*)?$|^zustand(/react|/shallow)?$',
      message: `Warstwa „${nazwa}” jest czysta: bez Reacta i Three.js (stan: zustand/vanilla).`,
    });
  }
  return [
    {
      files: [`src/${nazwa}/**/*.{ts,tsx}`],
      rules: {
        'no-restricted-imports': ['error', { patterns: wzorce }],
      },
    },
  ];
}

const warstwy = WSZYSTKIE.flatMap(regulyWarstwy);

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'playwright-report', 'test-results', 'tests/fixtures/eslint'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    languageOptions: {
      ecmaVersion: 2023,
      globals: { ...globals.browser, ...globals.node },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      eqeqeq: ['error', 'always'],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', destructuredArrayIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/**/*.tsx'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  ...warstwy,
);
