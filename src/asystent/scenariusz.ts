/**
 * Format scenariusza asystenta (ADR-046): dane z zamkniętymi listami rodzajów kroków, akcji i warunków.
 * Dane nie zawierają operacji — operację buduje kod. Warstwa czysta, bez `import()`:
 * źródło danych wstrzykuje `app`.
 */
import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { sprawdzScenariusz, type OpcjeSprawdzenia } from './graf';

export const WZORZEC_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const Id = z.string().regex(WZORZEC_ID);

export const RODZAJE_KROKOW = [
  'wybor',
  'dzialka',
  'droga',
  'kreator-domu',
  'uklad',
  'ustawienie',
  'koniec',
] as const;
export const AKCJE = [
  'dzialka-z-ewidencji',
  'dzialka-z-wymiarow',
  'droga',
  'plan-mpzp',
  'plan-wz',
  'bez-zmian',
] as const;
export const WARUNKI = [
  'jest-przykladem',
  'ma-dzialke-z-ewidencji',
  'ma-wlasna-granice',
  'ma-droge',
  'ma-plan-miejscowy',
  'ma-dom',
  'ma-pokoje',
  'ma-plan-budowy',
  'ma-kosztorys',
  'ma-ostrzezenia-regul',
  'ma-stan-list',
  'zestaw-prosty',
  'zestaw-znany',
  'zestaw-pelny',
  'zestaw-niewybrany',
] as const;

export const RodzajKroku = z.enum(RODZAJE_KROKOW);
export const Akcja = z.enum(AKCJE);
export const Warunek = z.enum(WARUNKI);
export type RodzajKroku = z.infer<typeof RodzajKroku>;
export type Akcja = z.infer<typeof Akcja>;
export type Warunek = z.infer<typeof Warunek>;

export const OpcjaSchemat = z.strictObject({
  id: Id,
  etykieta: z.string().min(1).max(80),
  opis: z.string().max(200).optional(),
  akcja: Akcja.optional(),
  nastepny: Id.optional(),
});
export type Opcja = z.infer<typeof OpcjaSchemat>;

export const KrokSchemat = z
  .strictObject({
    id: Id,
    rodzaj: RodzajKroku,
    tresc: z.string().min(1).max(200),
    pomoc: z.string().max(400).optional(),
    pojecia: z.array(Id).max(5).optional(),
    odwolania: z.array(z.string().min(1)).optional(),
    poradnik: Id.optional(),
    pomin: z.array(Warunek).optional(),
    opcje: z.array(OpcjaSchemat).min(2).max(6).optional(),
    nastepny: Id.optional(),
  })
  .refine((k) => k.rodzaj !== 'koniec' || (k.opcje === undefined && k.nastepny === undefined), {
    message: 'krok „koniec” nie ma opcji ani następnego kroku',
  });
export type Krok = z.infer<typeof KrokSchemat>;

export const ScenariuszSchemat = z.strictObject({
  id: Id,
  wersja: z.string().regex(/^\d+\.\d+\.\d+$/),
  zweryfikowane: z.literal(false),
  start: Id,
  kroki: z.array(KrokSchemat).min(1),
});
export type Scenariusz = z.infer<typeof ScenariuszSchemat>;

/** Mapa kroków po id (tablica z danych → `Map`; klucz `constructor` nie trafia w prototyp). */
export function mapaKrokow(s: Scenariusz): Map<string, Krok> {
  const m = new Map<string, Krok>();
  for (const k of s.kroki) if (!m.has(k.id)) m.set(k.id, k);
  return m;
}

/** Schemat + sprawdzenie grafu. Błędy jako lista komunikatów po polsku. */
export function odczytajScenariusz(
  wejscie: unknown,
  opcje: OpcjeSprawdzenia,
): Wynik<Scenariusz, string[]> {
  const p = ScenariuszSchemat.safeParse(wejscie);
  if (!p.success) {
    return porazka(
      p.error.issues.map((i) => `${i.path.map(String).join('.') || 'scenariusz'}: ${i.message}`),
    );
  }
  const bledy = sprawdzScenariusz(p.data, opcje);
  return bledy.length > 0 ? porazka(bledy) : sukces(p.data);
}

/** Wczytanie przez wstrzyknięte źródło (np. dynamiczny import po stronie `app`); także opakowanie `default`. */
export async function wczytajScenariusz(
  zrodlo: () => Promise<unknown>,
  opcje: OpcjeSprawdzenia,
): Promise<Wynik<Scenariusz, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['nie udało się wczytać scenariusza']);
  }
  if (
    typeof surowe === 'object' &&
    surowe !== null &&
    'default' in surowe &&
    !('kroki' in surowe)
  ) {
    surowe = (surowe as { default: unknown }).default;
  }
  return odczytajScenariusz(surowe, opcje);
}
