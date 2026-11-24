import { z } from 'zod';
import {
  MAKS_ROZMIARU_MEBLA,
  MAKS_WYSOKOSCI_MEBLA,
  MIN_ROZMIARU_MEBLA,
  MIN_WYSOKOSCI_MEBLA,
  PomieszczenieSchemat,
} from '@/projekt/schemat';
import type { FunkcjaPomieszczenia } from './funkcje';

/**
 * Katalog mebli (E15-01d, ADR-040): wymiary w mm, bryła proceduralna jako dane, nazwy rodzajowe.
 * Pliki `dane/meble/*.json` ładowane WYŁĄCZNIE dynamicznym `import()` — katalog nie trafia do
 * kawałka startowego. Ten moduł nie importuje ich statycznie. Rodzaje PBR (`rodzaj`) są nazwami
 * z `scena3d/grafika/powierzchnie.ts`; zgodność pilnuje test w `tests/` (warstwa nie importuje sceny).
 */

export const KATEGORIE_MEBLI = [
  'kuchnia',
  'lazienka',
  'sypialnia',
  'salon',
  'jadalnia',
  'przedpokoj',
  'biuro',
] as const;
export type KategoriaMebla = (typeof KATEGORIE_MEBLI)[number];

export const ROLE_KOLORU = ['korpus', 'front', 'blat', 'tapicerka', 'rama'] as const;
export const GRUPY_MEBLI = [
  'meble-kuchenne',
  'meble',
  'agd',
  'sanitariaty',
  'oswietlenie',
] as const;
export const MEDIA_MEBLI = ['woda', 'kanalizacja', 'prad', 'gaz'] as const;

/** Budżet trójkątów na pozycję katalogu (ADR-040). */
export const BUDZET_TROJKATOW = 400;

const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Mm = z.number().int();
const Wektor = z.tuple([Mm, Mm, Mm]);
const Kolor = z.string().regex(/^#[0-9a-f]{6}$/, 'Kolor w zapisie #rrggbb (małe litery)');
const FUNKCJE = PomieszczenieSchemat.shape.use.unwrap().options as readonly FunkcjaPomieszczenia[];

const WspolneElementu = {
  rodzaj: z.string().min(1),
  kolor: Kolor.optional(),
  kolorowana: z.literal(true).optional(),
  wRzucie: z.boolean().optional(),
};

const Prostopadloscian = z.strictObject({
  ksztalt: z.literal('prostopadloscian'),
  od: Wektor,
  do: Wektor,
  ...WspolneElementu,
});

const Walec = z.strictObject({
  ksztalt: z.literal('walec'),
  os: z.enum(['x', 'y', 'z']),
  srodek: z.tuple([Mm, Mm]),
  promien: Mm.positive(),
  od: Mm,
  do: Mm,
  segmenty: z.number().int().min(8).max(24),
  ...WspolneElementu,
});

export const ElementBryly = z
  .discriminatedUnion('ksztalt', [Prostopadloscian, Walec])
  .refine((e) => (e.kolor === undefined) !== (e.kolorowana === undefined), {
    message: 'Element ma dokładnie jedno z: kolor, kolorowana',
  });
export type ElementBryly = z.infer<typeof ElementBryly>;

/** Prostopadłościan osiowy elementu (min, max) w układzie mebla. */
export function obwiedniaElementu(e: ElementBryly): {
  min: [number, number, number];
  max: [number, number, number];
} {
  if (e.ksztalt === 'prostopadloscian') return { min: [...e.od], max: [...e.do] };
  const [a, b] = e.srodek;
  const r = e.promien;
  if (e.os === 'z') return { min: [a - r, b - r, e.od], max: [a + r, b + r, e.do] };
  if (e.os === 'x') return { min: [e.od, a - r, b - r], max: [e.do, a + r, b + r] };
  return { min: [a - r, e.od, b - r], max: [a + r, e.do, b + r] };
}

/** Liczba trójkątów elementu: prostopadłościan 12, walec 4·segmenty. */
export function trojkatyElementu(e: ElementBryly): number {
  return e.ksztalt === 'prostopadloscian' ? 12 : 4 * e.segmenty;
}

export const PozycjaMeblaSchemat = z
  .strictObject({
    id: Id,
    nazwa: z.string().min(1).max(60),
    kategoria: z.enum(KATEGORIE_MEBLI),
    pomieszczenia: z
      .array(z.enum(FUNKCJE as [FunkcjaPomieszczenia, ...FunkcjaPomieszczenia[]]))
      .min(1),
    wymiary: z.tuple([
      Mm.min(MIN_ROZMIARU_MEBLA).max(MAKS_ROZMIARU_MEBLA),
      Mm.min(MIN_ROZMIARU_MEBLA).max(MAKS_ROZMIARU_MEBLA),
      Mm.min(MIN_WYSOKOSCI_MEBLA).max(MAKS_WYSOKOSCI_MEBLA),
    ]),
    bryla: z.array(ElementBryly).min(1),
    kolorDomyslny: Kolor,
    rolaKoloru: z.enum(ROLE_KOLORU),
    strefy: z
      .strictObject({ przod: Id.optional(), boki: Id.optional(), tyl: Id.optional() })
      .optional(),
    przyscienny: z.boolean(),
    kolizje: z.boolean(),
    przeszkoda: z.boolean(),
    grupa: z.enum(GRUPY_MEBLI),
    media: z.array(z.enum(MEDIA_MEBLI)).optional(),
    licencja: z.string().min(1),
    wycofana: z.boolean().optional(),
    zmiennyRozmiar: z.boolean().optional(),
  })
  .superRefine((p, ctx) => {
    const lim: readonly number[] = p.wymiary;
    p.bryla.forEach((e, i) => {
      const { min, max } = obwiedniaElementu(e);
      const poza = min.some(
        (v, k) => v < -1 || (max[k] as number) > (lim[k] as number) + 1 || (max[k] as number) < v,
      );
      if (poza)
        ctx.addIssue({
          code: 'custom',
          message: `Element ${i} poza wymiarami`,
          path: ['bryla', i],
        });
    });
    if (trojkatyMebla(p) > BUDZET_TROJKATOW) {
      ctx.addIssue({
        code: 'custom',
        message: `Ponad ${BUDZET_TROJKATOW} trójkątów`,
        path: ['bryla'],
      });
    }
  });
export type PozycjaMebla = z.infer<typeof PozycjaMeblaSchemat>;

/** Liczba trójkątów bryły pozycji (z danych). */
export function trojkatyMebla(p: Pick<PozycjaMebla, 'bryla'>): number {
  return p.bryla.reduce((s, e) => s + trojkatyElementu(e), 0);
}

export const KatalogMebliSchemat = z
  .strictObject({ opis: z.string(), pozycje: z.array(PozycjaMeblaSchemat).min(1) })
  .superRefine((k, ctx) => {
    const widziane = new Set<string>();
    k.pozycje.forEach((p, i) => {
      if (widziane.has(p.id))
        ctx.addIssue({ code: 'custom', message: `Powtórzone id ${p.id}`, path: ['pozycje', i] });
      widziane.add(p.id);
    });
  });
export type KatalogMebli = z.infer<typeof KatalogMebliSchemat>;

const PozycjaErgonomiiSchemat = z.strictObject({
  rodzaj: z.literal('ergonomia'),
  klucz: Id,
  mm: Mm.min(0).max(3000),
  opis: z.string().min(1),
  zrodlo: z.string().min(1),
  data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  zweryfikowane: z.literal(false),
});
export type PozycjaErgonomii = z.infer<typeof PozycjaErgonomiiSchemat>;

export const ErgonomiaMebliSchemat = z
  .strictObject({ opis: z.string(), pozycje: z.array(PozycjaErgonomiiSchemat).min(1) })
  .superRefine((e, ctx) => {
    if (new Set(e.pozycje.map((p) => p.klucz)).size !== e.pozycje.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzony klucz ergonomii' });
    }
  });
export type ErgonomiaMebli = z.infer<typeof ErgonomiaMebliSchemat>;

/**
 * Źródło danych: wywołujący (leniwy kawałek UI/sceny) podaje `() => import('@dane/meble/….json')`.
 * Warstwa „wnetrza” jest czysta (ESLint zakazuje w niej `import()`), więc sama niczego nie ładuje.
 */
export type ZrodloDanych = () => Promise<{ default: unknown }>;

/** Wczytuje i waliduje katalog ze źródła (dynamiczny import po stronie wywołującego). */
export async function wczytajKatalogMebli(zrodlo: ZrodloDanych): Promise<KatalogMebli> {
  return KatalogMebliSchemat.parse((await zrodlo()).default);
}

/** Wczytuje i waliduje odstępy ergonomiczne (ergonomia — nie przepis). */
export async function wczytajErgonomieMebli(zrodlo: ZrodloDanych): Promise<ErgonomiaMebli> {
  return ErgonomiaMebliSchemat.parse((await zrodlo()).default);
}

export function pozycjaMebla(katalog: KatalogMebli, id: string): PozycjaMebla | undefined {
  return katalog.pozycje.find((p) => p.id === id);
}

/** Pozycje palety (bez wycofanych) w kategorii. */
export function pozycjeKategorii(katalog: KatalogMebli, kategoria: KategoriaMebla): PozycjaMebla[] {
  return katalog.pozycje.filter((p) => p.kategoria === kategoria && !p.wycofana);
}

/** Pozycje zwykle stawiane w pomieszczeniu o danej funkcji (filtr palety, wskazówka). */
export function pozycjeDlaFunkcji(
  katalog: KatalogMebli,
  funkcja: FunkcjaPomieszczenia,
): PozycjaMebla[] {
  return katalog.pozycje.filter((p) => !p.wycofana && p.pomieszczenia.includes(funkcja));
}

/** Odstęp strefy dostępu w mm po kluczu; brak klucza = undefined. */
export function odstepErgonomii(e: ErgonomiaMebli, klucz: string | undefined): number | undefined {
  return klucz === undefined ? undefined : e.pozycje.find((p) => p.klucz === klucz)?.mm;
}
