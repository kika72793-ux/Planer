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

/** Pakiety, których warstwy czyste nie mogą używać: React, Three.js, zustand poza /vanilla. */
const ZAKAZANE_PAKIETY =
  '^(react|react-dom)(/.*)?$|^three(-[^/]+)?(/.*)?$|^@react-three/.+$|^zustand(?!/vanilla$)(/.*)?$';

/** Ścieżka do jednej z warstw: alias „@/…”, względna „../…” albo przez „src/…”. */
const sciezkaDoWarstw = (warstwy) => `^(@/|(\\.\\./)+(src/)?)(${warstwy.join('|')})(/.*)?$`;

/** Wyrażenie regularne jako literał dla selektora esquery (ukośniki trzeba poprzedzić „\”). */
const doSelektora = (wyrazenie) => `/${wyrazenie.replaceAll('/', '\\/')}/`;

/** @param {string} nazwa */
function regulyWarstwy(nazwa) {
  const dozwolone = WARSTWY[nazwa];
  if (dozwolone === null) return [];
  const zakazane = WSZYSTKIE.filter((w) => w !== nazwa && !dozwolone.includes(w));
  const czysta = CZYSTE.includes(nazwa);
  const komunikatWarstw = `Warstwa „${nazwa}” nie może importować z: ${zakazane.join(', ')} (ADR-003).`;
  const komunikatCzystej = `Warstwa „${nazwa}” jest czysta: bez Reacta, JSX i Three.js (stan: zustand/vanilla).`;

  /** @type {{regex: string, message: string}[]} */
  const wzorce = [];
  /** @type {{selector: string, message: string}[]} */
  const skladnia = [];
  if (zakazane.length > 0) {
    wzorce.push({ regex: sciezkaDoWarstw(zakazane), message: komunikatWarstw });
    skladnia.push({
      selector: `ImportExpression[source.value=${doSelektora(sciezkaDoWarstw(zakazane))}]`,
      message: komunikatWarstw,
    });
  }
  if (czysta) {
    wzorce.push({ regex: ZAKAZANE_PAKIETY, message: komunikatCzystej });
    skladnia.push(
      { selector: 'ImportExpression', message: `${komunikatCzystej} Bez importów dynamicznych.` },
      { selector: 'JSXElement, JSXFragment', message: komunikatCzystej },
    );
  }
  return [
    {
      files: [`src/${nazwa}/**/*.{ts,tsx}`],
      rules: {
        'no-restricted-imports': ['error', { patterns: wzorce }],
        'no-restricted-syntax': ['error', ...skladnia],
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
