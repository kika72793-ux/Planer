import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { wszystkieKroki, type Proces } from './proces';

/**
 * Mapowanie procesu na części modelu 3D (E16-03a, ADR-041) jako dane
 * (`dane/budowa/model-3d.json`). Nazwy części to tekst — zgodność z `NazwaCzesci` sceny pilnuje
 * test w `tests/` (warstwa `budowa` nie importuje sceny). `fundamenty` to nowa część (E16-03b).
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID);

export const ELEWACJE = ['surowa', 'gotowa'] as const;
export const WNETRZA = ['surowe', 'tynk', 'gotowe'] as const;
export type Elewacja = (typeof ELEWACJE)[number];
export type Wnetrze = (typeof WNETRZA)[number];

export const schematKrokuModelu = z.strictObject({
  krok: id,
  /** Części siatki, które krok „stawia” (po jego zakończeniu; przy przyroście — stopniowo). */
  czesci: z.array(id),
  /** Zakres kondygnacji kroku: `parter`, `wyzsze` (ponad parterem); brak — wszystkie. */
  kondygnacje: z.enum(['parter', 'wyzsze']).optional(),
  /** W toku kroku widać ⌈p · n⌉ kondygnacji z zakresu (p — postęp w czasie planu). */
  przyrost: z.literal('kondygnacje').optional(),
  wyglad: z
    .strictObject({ elewacja: z.enum(ELEWACJE).optional(), wnetrze: z.enum(WNETRZA).optional() })
    .optional(),
});

export const schematModelu3d = z.strictObject({
  id,
  wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  proces: id,
  kroki: z.array(schematKrokuModelu),
  /** Typ obiektu → krok, po którym obiekt jest widoczny. */
  obiekty: z.record(id, id),
  /** Typy budynków widocznych według części kroków (jak dom). */
  razemZDomem: z.array(id),
  fundament: z.strictObject({
    odsadzkaMm: z.int().min(0),
    wysokoscNadTerenemMm: z.int().min(0),
    opis: z.string().min(1),
    zweryfikowane: z.boolean(),
  }),
});

export type KrokModelu = z.infer<typeof schematKrokuModelu>;
export type Model3d = z.infer<typeof schematModelu3d>;

/** Spójność z procesem: kroki istnieją i są unikalne, typy obiektów nie powtarzają się. */
export function bledyModelu(model: Model3d, proces: Proces): string[] {
  const bledy: string[] = [];
  const znane = new Set(wszystkieKroki(proces).map((k) => k.id));
  if (model.proces !== proces.id) bledy.push(`Model dotyczy innego procesu („${model.proces}”).`);
  const widziane = new Set<string>();
  for (const k of model.kroki) {
    if (!znane.has(k.krok)) bledy.push(`Nieznany krok „${k.krok}”.`);
    if (widziane.has(k.krok)) bledy.push(`Powtórzony krok „${k.krok}”.`);
    widziane.add(k.krok);
  }
  for (const [typ, krok] of Object.entries(model.obiekty)) {
    if (!znane.has(krok)) bledy.push(`Obiekt „${typ}”: nieznany krok „${krok}”.`);
    if (model.razemZDomem.includes(typ)) bledy.push(`Typ „${typ}” jest dwukrotnie przypisany.`);
  }
  return bledy;
}

/** Wczytanie modelu ze wstrzykniętego źródła (jak `wczytajProces`); błędy jako lista komunikatów. */
export async function wczytajModel3d(
  zrodlo: () => Promise<unknown>,
  proces: Proces,
): Promise<Wynik<Model3d, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać modelu 3D budowy.']);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schematModelu3d.safeParse(dane);
  if (!w.success) {
    return porazka(w.error.issues.map((i) => `${i.path.join('.') || '(model)'}: ${i.message}`));
  }
  const bledy = bledyModelu(w.data, proces);
  return bledy.length > 0 ? porazka(bledy) : sukces(w.data);
}
