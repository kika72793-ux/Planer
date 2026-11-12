import { z } from 'zod';
import { schematOdwolania } from '@/budowa/proces';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { normalizuj } from './normalizuj';

/**
 * Format poradnika i indeksu poradników (E19-01a, ADR-044; indeks pochodzi z E16-01e, ADR-041).
 * Zod wyraża strukturę i powiązania wewnątrz pliku; reguły treści (kwoty, liczby prawne, czas,
 * nazwy firm, sekcje bez treści) sprawdza `sprawdzPoradnik`. Nic tu nie ładuje danych — źródła
 * wstrzykuje `src/app`.
 */

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const slug = z.string().regex(SLUG, 'Oczekiwano slugu małymi literami z łącznikami.');
const tekst = (max: number) => z.string().trim().min(1).max(max);
const data = z.iso.date();

/** Role agentów — nie mogą nadać statusu `gotowy` (test porównuje z `.claude/agents/`). */
export const ROLE_AGENTOW = [
  'architekt',
  'grafik-3d',
  'inzynier-3d',
  'inzynier-backendu',
  'inzynier-geometrii',
  'inzynier-gis',
  'inzynier-interfejsu',
  'inzynier-mobilny',
  'inzynier-regul',
  'inzynier-serwera',
  'inzynier-widoku-2d',
  'inzynier-wnetrz',
  'kierownik-budowy',
  'kosztorysant',
  'projektant-ux',
  'recenzent',
  'redaktor-poradnikow',
  'straznik-przepisow',
  'tester',
] as const;

/** Czy rola to rola agenta (po trim, małych literach i bez polskich znaków). */
export function czyRolaAgenta(rola: string): boolean {
  const n = normalizuj(rola).trim();
  return ROLE_AGENTOW.some((r) => normalizuj(r) === n);
}

/** Nazwy firm i marek niedozwolone w tytułach i tekstach (wspólne z testem indeksu). */
export const WZORZEC_FIRM =
  /\b(castorama|leroy merlin|obi|psb|bricomarch[eé]|mr[oó]wka|ikea|wienerberger|solbet|xella|ytong|silka|knauf|atlas|baumit|fakro|velux|rockwool|isover)\b/i;

export const RODZAJE_ZRODEL = [
  'urzad',
  'akt-prawny',
  'instytucja',
  'uczelnia',
  'norma',
  'branza',
  'producent',
  'forum',
] as const;
export type RodzajZrodla = (typeof RODZAJE_ZRODEL)[number];
/** Rodzaje wiarygodne (wymagane ≥ 1 w poradniku `do-recenzji`). */
const RODZAJE_URZEDOWE: readonly RodzajZrodla[] = [
  'urzad',
  'akt-prawny',
  'instytucja',
  'uczelnia',
  'norma',
];
/** Rodzaje tylko uzupełniające — teza nie może na nich poprzestać. */
const RODZAJE_POMOCNICZE: readonly RodzajZrodla[] = ['forum', 'producent'];

export const STATUSY_PORADNIKA = ['do-recenzji', 'gotowy'] as const;
export const STATUSY_WPISU = ['planowany', ...STATUSY_PORADNIKA] as const;
export type StatusPoradnika = (typeof STATUSY_WPISU)[number];

/** Adres źródła: https, bez danych logowania, bez parametrów śledzących i bez adresu IP. */
function bladAdresu(adres: string): string | null {
  let u: URL;
  try {
    u = new URL(adres);
  } catch {
    return 'Adres źródła nie jest poprawnym adresem URL.';
  }
  if (u.protocol !== 'https:') return 'Adres źródła musi używać https.';
  if (u.username !== '' || u.password !== '') return 'Adres źródła nie może zawierać logowania.';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(u.hostname) || u.hostname.startsWith('['))
    return 'Adres źródła nie może wskazywać adresu IP.';
  for (const k of u.searchParams.keys())
    if (/^(utm_|fbclid$|gclid$)/i.test(k)) return `Adres źródła zawiera parametr śledzący „${k}”.`;
  return null;
}

export const schematZrodla = z.strictObject({
  id: slug,
  tytul: tekst(200),
  wydawca: tekst(100),
  rodzaj: z.enum(RODZAJE_ZRODEL),
  url: z
    .string()
    .max(500)
    .superRefine((a, ctx) => {
      const b = bladAdresu(a);
      if (b) ctx.addIssue({ code: 'custom', message: b });
    }),
  dostep: data,
  licencja: tekst(40).optional(),
});

const idyZrodel = z
  .array(slug)
  .min(1)
  .refine((t) => new Set(t).size === t.length, {
    message: 'Powtórzone źródło w tezie.',
  });

export const schematTezy = z.strictObject({ tekst: tekst(400), zrodla: idyZrodel });

export const schematCytatu = z.strictObject({
  tekst: tekst(200),
  zrodlo: slug,
  miejsce: tekst(100).optional(),
});

export const schematRecenzji = z.strictObject({ rola: tekst(80), data, zakres: tekst(200) });

const schematPytania = z.strictObject({
  tekst: tekst(200),
  zrodla: z.array(slug).optional(),
});

const schematSekcji = z.strictObject({
  co: z.array(schematTezy).max(20),
  poCo: z.array(schematTezy).max(20),
  czesteBledy: z.array(schematTezy).max(20),
  plusyMinusy: z.strictObject({
    plusy: z.array(schematTezy).max(20),
    minusy: z.array(schematTezy).max(20),
    warianty: z.array(slug).optional(),
  }),
  pytaniaDoWykonawcy: z.array(schematPytania).max(20),
});

const semver = z.string().regex(/^\d+\.\d+\.\d+$/, 'Oczekiwano wersji x.y.z.');

export const schematPoradnika = z
  .strictObject({
    slug,
    tytul: tekst(100),
    /** Identyfikator etapu procesu. */
    etap: slug,
    kroki: z.array(slug).optional(),
    wersja: semver,
    /** Data ostatniej zmiany treści. */
    data,
    autor: z.strictObject({ rola: z.literal('redaktor-poradnikow') }),
    status: z.enum(STATUSY_PORADNIKA),
    recenzja: z.array(schematRecenzji).max(10).optional(),
    zrodla: z.array(schematZrodla).max(40),
    cytaty: z.array(schematCytatu).max(3).optional(),
    sekcje: schematSekcji,
    odwolania: z.array(schematOdwolania).optional(),
    pojecia: z.array(slug).optional(),
    doUzupelnienia: z.array(z.strictObject({ klucz: slug, opis: tekst(300) })).max(40),
  })
  .superRefine((p, ctx) => {
    const blad = (message: string) => ctx.addIssue({ code: 'custom', message });
    const zrodla = new Map<string, RodzajZrodla>();
    for (const z of p.zrodla) {
      if (zrodla.has(z.id)) blad(`Powtórzony identyfikator źródła „${z.id}”.`);
      zrodla.set(z.id, z.rodzaj);
      if (z.dostep > p.data)
        blad(`Data dostępu źródła „${z.id}” jest późniejsza niż data poradnika.`);
    }
    const uzyte = new Set<string>();
    const s = p.sekcje;
    const tezy = [
      ...s.co,
      ...s.poCo,
      ...s.czesteBledy,
      ...s.plusyMinusy.plusy,
      ...s.plusyMinusy.minusy,
    ];
    for (const t of tezy) {
      for (const id of t.zrodla) {
        uzyte.add(id);
        if (!zrodla.has(id)) blad(`Teza wskazuje nieznane źródło „${id}”.`);
      }
      const rodzaje = t.zrodla.map((id) => zrodla.get(id)).filter((r) => r !== undefined);
      if (rodzaje.length > 0 && rodzaje.every((r) => RODZAJE_POMOCNICZE.includes(r)))
        blad('Teza opiera się tylko na źródle uzupełniającym (forum, producent).');
    }
    for (const q of s.pytaniaDoWykonawcy)
      for (const id of q.zrodla ?? []) {
        uzyte.add(id);
        if (!zrodla.has(id)) blad(`Pytanie wskazuje nieznane źródło „${id}”.`);
      }
    for (const c of p.cytaty ?? []) {
      uzyte.add(c.zrodlo);
      const r = zrodla.get(c.zrodlo);
      if (r === undefined) blad(`Cytat wskazuje nieznane źródło „${c.zrodlo}”.`);
      else if (r === 'forum') blad('Z forów nie cytujemy.');
    }
    for (const id of zrodla.keys()) if (!uzyte.has(id)) blad(`Źródło „${id}” nie jest użyte.`);
    if (p.zrodla.length < 3) blad('Poradnik wymaga co najmniej 3 źródeł.');
    if (p.zrodla.length > 0 && !p.zrodla.some((z) => RODZAJE_URZEDOWE.includes(z.rodzaj)))
      blad('Poradnik wymaga co najmniej jednego źródła urzędowego, instytucjonalnego lub normy.');
    if (p.status === 'gotowy') {
      const r = p.recenzja ?? [];
      if (!r.some((x) => !czyRolaAgenta(x.rola) && x.data >= p.data))
        blad(
          'Status „gotowy” wymaga recenzji człowieka (rola spoza agentów, data ≥ data poradnika).',
        );
    }
  });

const SEKCJE = [
  ['co', 'sekcja-co'],
  ['poCo', 'sekcja-po-co'],
  ['czesteBledy', 'sekcja-czeste-bledy'],
] as const;

const WZORCE_TEKSTU: readonly [RegExp, string][] = [
  [/(?<![\p{L}])(zł|pln|eur|złotych|złote)(?![\p{L}])|€/iu, 'kwota (zł/PLN/EUR/€)'],
  [/§/, 'znak paragrafu'],
  [/(?<![\p{L}])art\.?\s*\d/iu, 'numer artykułu'],
  [/Dz\.\s*U\./, 'odwołanie do Dziennika Ustaw'],
  [/<\/?[a-z]/i, 'znacznik HTML'],
  [/\]\(/, 'odnośnik markdown'],
  [/\d\s*(dni|dzień|dnia|tygodn\p{L}*|miesi\p{L}*|tyg)(?![\p{L}])/iu, 'liczba z jednostką czasu'],
];
const ZDANIE_PRAWNE = /przepis|wymaga|ustaw|rozporządz|norm[aęyąie]|\bWT\b/iu;

export type Poradnik = z.infer<typeof schematPoradnika>;
export type Zrodlo = z.infer<typeof schematZrodla>;
export type Teza = z.infer<typeof schematTezy>;
export type Cytat = z.infer<typeof schematCytatu>;

/** Reguły treści jednego tekstu (kwoty, liczby prawne, czas, HTML, firmy) — wspólne z słownikiem. */
export function bledyTekstu(gdzie: string, t: string): string[] {
  const bledy: string[] = [];
  for (const [wzorzec, opis] of WZORCE_TEKSTU)
    if (wzorzec.test(t)) bledy.push(`${gdzie}: niedozwolona treść — ${opis}.`);
  if (WZORZEC_FIRM.test(t)) bledy.push(`${gdzie}: nazwa firmy lub marki.`);
  for (const zdanie of t.split(/[.!?]+/))
    if (ZDANIE_PRAWNE.test(zdanie) && /\d/.test(zdanie))
      bledy.push(`${gdzie}: liczba w zdaniu o przepisach (liczby prawne tylko w regułach).`);
  return bledy;
}

const WZORCE_OPISU: readonly [RegExp, string][] = [
  [/\.(json|ts|tsx|md|py)(?![\p{L}\d])/iu, 'nazwa pliku'],
  [/(?<![\p{L}\d])(dane|reguly|src|tests|docs)\//iu, 'ścieżka katalogu'],
  [/(?<![\p{L}])j\.\s?w\./iu, 'skrót „j.w.”'],
  [/z sesji/iu, 'odwołanie do sesji pracy'],
];

/** Reguły opisu wpisu `doUzupelnienia`: jak treść + brak ścieżek, plików i odwołań do pracy agentów. */
export function bledyOpisu(gdzie: string, t: string): string[] {
  const bledy = bledyTekstu(gdzie, t);
  for (const [wzorzec, opis] of WZORCE_OPISU)
    if (wzorzec.test(t)) bledy.push(`${gdzie}: niedozwolona treść — ${opis}.`);
  return bledy;
}

/** Reguły treści niewyrażalne w Zod. Pusta lista = poradnik poprawny. */
export function sprawdzPoradnik(p: Poradnik): string[] {
  const bledy: string[] = [];
  const s = p.sekcje;
  const teksty: [string, string][] = [['tytuł', p.tytul]];
  const dodaj = (nazwa: string, tezy: readonly Teza[]) =>
    tezy.forEach((t, i) => teksty.push([`${nazwa}[${i}]`, t.tekst]));
  dodaj('co', s.co);
  dodaj('poCo', s.poCo);
  dodaj('czesteBledy', s.czesteBledy);
  dodaj('plusy', s.plusyMinusy.plusy);
  dodaj('minusy', s.plusyMinusy.minusy);
  s.pytaniaDoWykonawcy.forEach((q, i) => teksty.push([`pytanie[${i}]`, q.tekst]));
  const cytaty = p.cytaty ?? [];
  for (const [gdzie, t] of teksty) bledy.push(...bledyTekstu(gdzie, t));
  for (const [i, c] of cytaty.entries())
    for (const [wzorzec, opis] of WZORCE_TEKSTU)
      if (wzorzec.test(c.tekst)) bledy.push(`cytat[${i}]: niedozwolona treść — ${opis}.`);
  const znaki =
    teksty.reduce((n, [, t]) => n + t.length, 0) + cytaty.reduce((n, c) => n + c.tekst.length, 0);
  const wCytatach = cytaty.reduce((n, c) => n + c.tekst.length, 0);
  if (wCytatach * 10 > znaki) bledy.push('Cytaty przekraczają 10 % znaków tekstu poradnika.');
  for (const d of p.doUzupelnienia) bledy.push(...bledyOpisu(`doUzupelnienia/${d.klucz}`, d.opis));
  const klucze = new Set(p.doUzupelnienia.map((d) => d.klucz));
  const puste: [string, number, string][] = [
    ...SEKCJE.map(([n, k]) => [n, s[n].length, k] as [string, number, string]),
    ['plusy', s.plusyMinusy.plusy.length, 'sekcja-plusy'],
    ['minusy', s.plusyMinusy.minusy.length, 'sekcja-minusy'],
    ['pytaniaDoWykonawcy', s.pytaniaDoWykonawcy.length, 'sekcja-pytania'],
  ];
  for (const [nazwa, ile, klucz] of puste)
    if (ile === 0 && !klucze.has(klucz))
      bledy.push(`Sekcja „${nazwa}” jest pusta i nie ma wpisu doUzupelnienia „${klucz}”.`);
  return bledy;
}

/** Wczytanie surowego pliku: struktura (Zod), potem reguły treści. Błąd jako `Wynik`. */
export function przeczytajPoradnik(surowy: unknown): Wynik<Poradnik> {
  const w = schematPoradnika.safeParse(surowy);
  if (!w.success) return porazka(w.error.issues.map((i) => i.message).join(' | '));
  const bledy = sprawdzPoradnik(w.data);
  return bledy.length > 0 ? porazka(bledy.join(' | ')) : sukces(w.data);
}

export const schematWpisuPoradnika = z.strictObject({
  slug,
  tytul: tekst(100),
  /** Identyfikator etapu procesu. */
  etap: slug,
  /** `planowany` ⇔ brak pliku treści; status w indeksie = status w pliku. */
  status: z.enum(STATUSY_WPISU),
  krotko: tekst(200).optional(),
  slowa: z.array(tekst(40)).max(20).optional(),
  /** Grupy wariantów materiałowych (`dane/ceny/warianty.json`) — odnośnik w porównaniu wariantów. */
  warianty: z.array(slug).max(20).optional(),
});

export const schematIndeksuPoradnikow = z
  .strictObject({
    wersja: z.string().min(1),
    /** Pełne zastrzeżenie pokazywane nad każdym poradnikiem (wpisuje redaktor, E19-01c). */
    zastrzezenie: tekst(400),
    poradniki: z.array(schematWpisuPoradnika),
  })
  .superRefine((i, ctx) => {
    const slugi = i.poradniki.map((p) => p.slug);
    if (new Set(slugi).size !== slugi.length)
      ctx.addIssue({ code: 'custom', message: 'Powtórzony slug w indeksie.' });
  });

export type WpisPoradnika = z.infer<typeof schematWpisuPoradnika>;
export type IndeksPoradnikow = z.infer<typeof schematIndeksuPoradnikow>;
