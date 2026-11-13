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
  // Klienci usług zewnętrznych przez nasze api/ (ULDK — E4-01, ADR-027).
  uslugi: ['wspolne'],
  // Kondygnacje, pomieszczenia, schody, meble (etap 13, ADR-039) — warstwa czysta.
  wnetrza: ['wspolne', 'geometria', 'projekt'],
  // Proces budowy, harmonogram, notatnik budowy (etap 16, ADR-041) — warstwa czysta.
  budowa: ['wspolne', 'geometria', 'projekt', 'reguly'],
  // Przedmiar, kosztorys, budżet i wydatki (etap 17, ADR-042) — warstwa czysta.
  koszty: ['wspolne', 'geometria', 'projekt', 'reguly', 'wnetrza', 'budowa'],
  // Gotowe układy domów: katalog, dopasowanie do działki, kreator (etap 14, ADR-043) — warstwa czysta.
  gotowce: ['wspolne', 'geometria', 'projekt', 'zapis', 'reguly', 'wnetrza'],
  // Poradniki i słownik pojęć (etap 19, ADR-044) — warstwa czysta, importowana tylko przez `app`.
  wiedza: ['wspolne', 'geometria', 'projekt', 'reguly', 'budowa'],
  // Geoportal: układ 2180, kafle, NMT, warstwice, plan miejscowy (etap 11, ADR-045) — warstwa czysta.
  gis: ['wspolne', 'geometria', 'projekt'],
  // Asystent „krok po kroku”: scenariusze i silnik rozmowy (etap 12, ADR-046) — warstwa czysta, tylko `app`.
  asystent: ['wspolne', 'geometria', 'projekt', 'reguly'],
  widok2d: [
    'wspolne',
    'geometria',
    'projekt',
    'reguly',
    'zapis',
    'wnetrza',
    'budowa',
    'koszty',
    'gotowce',
    'gis',
    'ui',
  ],
  scena3d: ['wspolne', 'geometria', 'projekt', 'reguly', 'zapis', 'wnetrza', 'budowa', 'gis', 'ui'],
  ui: [
    'wspolne',
    'geometria',
    'projekt',
    'reguly',
    'zapis',
    'wnetrza',
    'budowa',
    'koszty',
    'gotowce',
  ],
  app: null, // warstwa najwyższa — może importować wszystko
};

const CZYSTE = [
  'wspolne',
  'geometria',
  'projekt',
  'zapis',
  'reguly',
  'wnetrza',
  'budowa',
  'koszty',
  'gotowce',
  'wiedza',
  'gis',
  'asystent',
];

const WSZYSTKIE = Object.keys(WARSTWY);

/** Pakiety, których warstwy czyste nie mogą używać: React, Three.js, zustand poza /vanilla. */
const ZAKAZANE_PAKIETY =
  '^(react|react-dom)(/.*)?$|^three(-[^/]+)?(/.*)?$|^@react-three/.+$|^zustand(?!/vanilla$)(/.*)?$';

/**
 * Ścieżka do jednej z warstw: alias „@/…”, względna „../…” albo przez „src/…”. Ścieżki „../”
 * są i tak zakazane w src (SCIEZKA_NIEZNORMALIZOWANA) — ten wzorzec daje czytelniejszy komunikat.
 */
const sciezkaDoWarstw = (warstwy) => `^(@/|(\\.\\./)+(src/)?)(${warstwy.join('|')})(/.*)?$`;

/**
 * Ścieżka niedozwolona w src — wszystko, co nie jest „@/warstwa/…” ani „./plik”:
 * wyjście w górę („../…” — także poza repozytorium, np. „../../../Planer/src/app/App”),
 * ścieżka od korzenia („/src/…”), pusty segment („@//app”), „./..”, albo segment „.”/„..” po
 * zwykłym segmencie („./geometria/../ui”, „@/geometria/../ui”). TypeScript i Vite takie
 * ścieżki rozwiązują, a reguła warstw sprawdza tekst ścieżki — więc inne warstwy importujemy
 * tylko przez alias „@/…”.
 */
const SCIEZKA_NIEZNORMALIZOWANA = '^\\.\\./|^/|//|^\\./\\.\\.?/|(^|/)[^./][^/]*/(.*/)?\\.\\.?(/|$)';

/** Rozszerzenia plików objętych regułami warstw. */
const PLIKI = '{ts,tsx,mts,cts,js,jsx,mjs,cjs}';

/** Wyrażenie regularne jako literał dla selektora esquery (ukośniki trzeba poprzedzić „\”). */
const doSelektora = (wyrazenie) => `/${wyrazenie.replaceAll('/', '\\/')}/`;

/** Wspólne dla wszystkich warstw: ścieżka nieznormalizowana w imporcie dynamicznym i typu. */
const skladniaNormalizacji = () => {
  const sciezka = doSelektora(SCIEZKA_NIEZNORMALIZOWANA);
  return [
    { selector: `ImportExpression[source.value=${sciezka}]`, message: KOMUNIKAT_SCIEZKI },
    { selector: `TSImportType Literal[value=${sciezka}]`, message: KOMUNIKAT_SCIEZKI },
  ];
};

const KOMUNIKAT_SCIEZKI =
  'Importuj przez „@/warstwa/…” albo „./plik” — bez „../” i bez „.”/„..” w środku ścieżki (ADR-003).';

/** @param {string} nazwa */
function regulyWarstwy(nazwa) {
  const dozwolone = WARSTWY[nazwa];
  if (dozwolone === null) {
    return [
      {
        files: [`src/${nazwa}/**/*.${PLIKI}`],
        rules: {
          'no-restricted-imports': [
            'error',
            { patterns: [{ regex: SCIEZKA_NIEZNORMALIZOWANA, message: KOMUNIKAT_SCIEZKI }] },
          ],
          'no-restricted-syntax': ['error', ...skladniaNormalizacji()],
        },
      },
    ];
  }
  const zakazane = WSZYSTKIE.filter((w) => w !== nazwa && !dozwolone.includes(w));
  const czysta = CZYSTE.includes(nazwa);
  const komunikatWarstw = `Warstwa „${nazwa}” nie może importować z: ${zakazane.join(', ')} (ADR-003).`;
  const komunikatCzystej = `Warstwa „${nazwa}” jest czysta: bez Reacta, JSX i Three.js (stan: zustand/vanilla).`;

  /** @type {{regex: string, message: string}[]} */
  const wzorce = [{ regex: SCIEZKA_NIEZNORMALIZOWANA, message: KOMUNIKAT_SCIEZKI }];
  /** @type {{selector: string, message: string}[]} */
  const skladnia = [...skladniaNormalizacji()];
  if (zakazane.length > 0) {
    const sciezka = doSelektora(sciezkaDoWarstw(zakazane));
    wzorce.push({ regex: sciezkaDoWarstw(zakazane), message: komunikatWarstw });
    skladnia.push(
      { selector: `ImportExpression[source.value=${sciezka}]`, message: komunikatWarstw },
      // Import typu: export type X = import('@/ui/x').Y
      { selector: `TSImportType Literal[value=${sciezka}]`, message: komunikatWarstw },
      // new URL('…', import.meta.url) — Vite dołącza wskazany moduł (np. new Worker(new URL(…))).
      {
        selector:
          "NewExpression[callee.name='URL'] > MemberExpression[object.type='MetaProperty'][property.name='url']",
        message: `${komunikatWarstw} Bez new URL(…, import.meta.url).`,
      },
      // import.meta.glob (Vite) — ścieżki we wzorcu omijają reguły importów.
      {
        selector: "MemberExpression[object.type='MetaProperty'][property.name='glob']",
        message: `${komunikatWarstw} Bez import.meta.glob.`,
      },
      // Import dynamiczny ze ścieżką, której nie da się sprawdzić (szablon, zmienna).
      {
        selector: "ImportExpression[source.type!='Literal']",
        message: `${komunikatWarstw} Import dynamiczny tylko ze stałą ścieżką.`,
      },
    );
  }
  if (czysta) {
    wzorce.push({ regex: ZAKAZANE_PAKIETY, message: komunikatCzystej });
    skladnia.push(
      { selector: 'ImportExpression', message: `${komunikatCzystej} Bez importów dynamicznych.` },
      { selector: 'JSXElement, JSXFragment', message: komunikatCzystej },
      {
        selector: `TSImportType Literal[value=${doSelektora(ZAKAZANE_PAKIETY)}]`,
        message: komunikatCzystej,
      },
    );
  }
  return [
    {
      files: [`src/${nazwa}/**/*.${PLIKI}`],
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
  // Komentarze „eslint-disable” nie działają — reguł (zwłaszcza warstw) nie wyłączamy (CLAUDE.md).
  { linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' } },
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
  // api/ (funkcje serwerowe): bez Reacta i Three.js, z src/ tylko wspólne (ADR-027).
  {
    files: ['api/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { regex: ZAKAZANE_PAKIETY, message: 'api/ nie używa Reacta ani Three.js (ADR-027).' },
            {
              regex: '^(@/|(\\.\\./)+src/)(?!wspolne/)',
              message: 'api/ importuje z src/ tylko warstwę wspolne (ADR-027).',
            },
          ],
        },
      ],
    },
  },
);
