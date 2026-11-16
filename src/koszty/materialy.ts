import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { KLUCZE_STAWEK_VAT } from './cennik';
import { MIARY_ELEMENTU, RODZAJE_ELEMENTOW } from './jednostki';
import { linkSprawdz } from './linkiSklepow';

/**
 * Materiały, normy zużycia i szablony linków jako dane (E18-02a, ADR-047):
 * `dane/ceny/materialy.json` i `dane/ceny/sklepy.json`. Warstwa czysta — źródło wstrzykuje
 * wywołujący (leniwy `import()`). Norma zużycia istnieje tylko ze źródłem (https + data
 * dostępu); bez źródła brak `zuzycie` i wpis w `doUzupelnienia`. Bez cen i bez pobierania stron.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

export const JEDNOSTKI_ZAKUPU = ['szt', 'opak', 'kg', 't', 'm', 'm2', 'm3', 'l', 'kpl'] as const;
export type JednostkaZakupu = (typeof JEDNOSTKI_ZAKUPU)[number];

const schematZrodlaNormy = z.strictObject({
  opis: tekst,
  url: z.url().refine((u) => u.startsWith('https://'), 'Źródło normy wymaga adresu https.'),
  /** Data, kiedy źródło obejrzano. */
  dostep: z.iso.date(),
});

/** Zużycie: `ilosc` materiału (w jednostce zakupu) na `na` jednostek miary elementu. */
const schematZuzycia = z.strictObject({
  ilosc: z.int().positive(),
  na: z.int().positive(),
  zrodlo: schematZrodlaNormy,
});

export const schematZrodlaMaterialu = z.strictObject({
  element: z.enum(RODZAJE_ELEMENTOW),
  dopasowanie: z
    .strictObject({
      wykonczenie: id.optional(),
      catalogId: id.optional(),
      kategoria: id.optional(),
      rodzajOtworu: z.enum(['window', 'door']).optional(),
    })
    .optional(),
  miara: z.enum(['dlugoscMm', 'poleMm2', 'objetoscMm3', 'sztuki']),
  zuzycie: schematZuzycia.optional(),
});

export const schematMaterialu = z.strictObject({
  /** Kontrakt: odwołują się do niego zakupy użytkownika (`purchases`). */
  id,
  nazwa: tekst,
  jednostkaZakupu: z.enum(JEDNOSTKI_ZAKUPU),
  stawkaVat: z.enum(KLUCZE_STAWEK_VAT),
  /** Fraza wyszukiwania w sklepie — bez marek. */
  fraza: tekst,
  zrodla: z.array(schematZrodlaMaterialu).min(1),
  /** Naddatek w punktach bazowych (100 = 1 %). */
  zapasBp: z.int().min(0).max(10_000).optional(),
  pozycjaCennika: id.optional(),
});

export const schematZestawuMaterialow = z.strictObject({
  id,
  nazwa: tekst,
  wersja: z.string().regex(SEMVER),
  zweryfikowane: z.boolean(),
  opis: tekst,
  materialy: z.array(schematMaterialu),
  doUzupelnienia: z.array(z.strictObject({ klucz: id, opis: tekst })),
});

export const schematSklepu = z.strictObject({ id, nazwa: tekst, szablon: tekst });

export const schematZestawuSklepow = z.strictObject({
  id,
  wersja: z.string().regex(SEMVER),
  opis: tekst,
  sklepy: z.array(schematSklepu),
});

export type Material = z.infer<typeof schematMaterialu>;
export type ZestawMaterialow = z.infer<typeof schematZestawuMaterialow>;
export type SzablonSklepu = z.infer<typeof schematSklepu>;
export type ZestawSklepow = z.infer<typeof schematZestawuSklepow>;

/** Klucz wpisu `doUzupelnienia` dla normy materiału na element. */
export const kluczBrakuNormy = (materialId: string, element: string): string =>
  `${materialId}-${element}`;

/**
 * Spójność zestawu: unikalne id, miara dozwolona dla elementu, istniejąca pozycja cennika
 * (gdy podano `pozycje`), `doUzupelnienia` dokładnie dla źródeł bez normy.
 */
export function bledyMaterialow(zestaw: ZestawMaterialow, pozycje?: readonly string[]): string[] {
  const bledy: string[] = [];
  const widziane = new Set<string>();
  const braki = new Set<string>();
  for (const m of zestaw.materialy) {
    if (widziane.has(m.id)) bledy.push(`Powtórzone id materiału „${m.id}”.`);
    widziane.add(m.id);
    if (pozycje && m.pozycjaCennika !== undefined && !pozycje.includes(m.pozycjaCennika)) {
      bledy.push(`Materiał „${m.id}”: nieznana pozycja cennika „${m.pozycjaCennika}”.`);
    }
    for (const z of m.zrodla) {
      if (!MIARY_ELEMENTU[z.element].includes(z.miara)) {
        bledy.push(`Materiał „${m.id}”: miara „${z.miara}” nie pasuje do „${z.element}”.`);
      }
      if (z.zuzycie === undefined) braki.add(kluczBrakuNormy(m.id, z.element));
    }
  }
  const wpisy = new Set<string>();
  for (const d of zestaw.doUzupelnienia) {
    if (wpisy.has(d.klucz)) bledy.push(`Powtórzony wpis doUzupelnienia „${d.klucz}”.`);
    wpisy.add(d.klucz);
    if (!braki.has(d.klucz)) bledy.push(`Wpis doUzupelnienia „${d.klucz}” bez brakującej normy.`);
  }
  for (const k of braki) {
    if (!wpisy.has(k)) bledy.push(`Brak wpisu doUzupelnienia dla normy „${k}”.`);
  }
  return bledy;
}

/** Spójność sklepów: unikalne id i szablon przyjęty przez `linkSprawdz`. */
export function bledySklepow(zestaw: ZestawSklepow): string[] {
  const bledy: string[] = [];
  const widziane = new Set<string>();
  for (const s of zestaw.sklepy) {
    if (widziane.has(s.id)) bledy.push(`Powtórzone id sklepu „${s.id}”.`);
    widziane.add(s.id);
    const w = linkSprawdz(s.szablon, 'test');
    if (!w.ok) bledy.push(`Sklep „${s.id}”: ${w.blad}`);
  }
  return bledy;
}

async function wczytaj<T>(
  zrodlo: () => Promise<unknown>,
  schemat: z.ZodType<T>,
  nazwa: string,
): Promise<Wynik<T, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka([`Nie udało się wczytać: ${nazwa}.`]);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schemat.safeParse(dane);
  return w.success
    ? sukces(w.data)
    : porazka(w.error.issues.map((i) => `${i.path.join('.') || `(${nazwa})`}: ${i.message}`));
}

/** Wczytanie materiałów (np. `() => import('@dane/ceny/materialy.json')`); `pozycje` — id z cennika. */
export async function wczytajMaterialy(
  zrodlo: () => Promise<unknown>,
  pozycje?: readonly string[],
): Promise<Wynik<ZestawMaterialow, string[]>> {
  const w = await wczytaj(zrodlo, schematZestawuMaterialow, 'materiały');
  if (!w.ok) return w;
  const bledy = bledyMaterialow(w.wartosc, pozycje);
  return bledy.length > 0 ? porazka(bledy) : w;
}

/** Wczytanie szablonów sklepów (lista może być pusta). */
export async function wczytajSklepy(
  zrodlo: () => Promise<unknown>,
): Promise<Wynik<ZestawSklepow, string[]>> {
  const w = await wczytaj(zrodlo, schematZestawuSklepow, 'sklepy');
  if (!w.ok) return w;
  const bledy = bledySklepow(w.wartosc);
  return bledy.length > 0 ? porazka(bledy) : w;
}
