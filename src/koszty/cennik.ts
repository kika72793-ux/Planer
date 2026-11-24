import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  JEDNOSTKI_CENNIKA,
  RODZAJE_ELEMENTOW,
  jednostkaPasujeDoElementu,
  type RodzajElementu,
} from './jednostki';
import type { ZalozeniaPrzedmiaru } from './przedmiar';

/**
 * Cennik i założenia przedmiaru jako dane (E17-02a, ADR-042): `dane/ceny/cennik.json`
 * i `dane/ceny/zalozenia.json`. Warstwa czysta — źródło danych wstrzykuje wywołujący (panel
 * ładuje JSON leniwie). Bez cen „z pamięci”: lista `ceny` pozycji może być pusta (brak ceny),
 * a cena `poglądowa` wymaga opisu źródła i jest pokazywana z plakietką.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);

/** Największa kwota w danych: 10¹¹ gr (1 mld zł). */
export const MAKS_KWOTA_GR = 100_000_000_000;

/** Region ceny: cała Polska albo kod TERYT województwa (parzyste 02…32). */
export const REGIONY = [
  'PL',
  ...Array.from({ length: 16 }, (_, i) => String((i + 1) * 2).padStart(2, '0')),
] as const;

export const PLAKIETKA_POGLADOWA = 'przykładowa — sprawdź';

export const KLUCZE_STAWEK_VAT = ['vat-podstawowa', 'vat-obnizona-budownictwo'] as const;
export const RODZAJE_POZYCJI = ['material', 'robocizna', 'komplet'] as const;

export const schematCeny = z
  .strictObject({
    kwotaGr: z.int().min(0).max(MAKS_KWOTA_GR),
    zawieraVat: z.boolean(),
    region: z.enum(REGIONY),
    data: z.iso.date(),
    zrodlo: z.strictObject({
      rodzaj: z.enum(['poglądowa', 'cennik', 'uzytkownicy', 'partner']),
      opis: tekst.optional(),
      url: z.url().optional(),
      licencja: tekst.optional(),
    }),
  })
  .refine((c) => c.zrodlo.rodzaj !== 'poglądowa' || c.zrodlo.opis !== undefined, {
    path: ['zrodlo', 'opis'],
    message: 'Cena poglądowa wymaga opisu źródła.',
  });

export const schematPozycjiCennika = z.strictObject({
  id,
  nazwa: tekst,
  element: z.enum(RODZAJE_ELEMENTOW),
  dopasowanie: z
    .strictObject({
      wykonczenie: id.optional(),
      catalogId: id.optional(),
      kategoria: id.optional(),
      rodzajOtworu: z.enum(['window', 'door']).optional(),
    })
    .optional(),
  jednostka: z.enum(JEDNOSTKI_CENNIKA),
  rodzaj: z.enum(RODZAJE_POZYCJI),
  /** Id etapu z `dane/budowa/proces.json`. */
  etap: id,
  stawkaVat: z.enum(KLUCZE_STAWEK_VAT),
  /** Naddatek w punktach bazowych (100 = 1 %), „typowo”. */
  zapasBp: z.int().min(0).max(10_000).optional(),
  ceny: z.array(schematCeny),
  wycofana: z.boolean().optional(),
  /** Pozycja wariantu materiałowego: liczona tylko, gdy wybiera ją wariant (`warianty.json`). */
  wariant: z.boolean().optional(),
});

export const schematCennika = z.strictObject({
  id,
  nazwa: tekst,
  wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  waluta: z.literal('PLN'),
  opis: tekst,
  pozycje: z.array(schematPozycjiCennika),
  doUzupelnienia: z.array(z.strictObject({ klucz: id, opis: tekst })),
});

export const schematZalozen = z.strictObject({
  id,
  wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  zweryfikowane: z.boolean(),
  uwaga: tekst,
  lawaSzerokoscMm: z.int().positive(),
  lawaWysokoscMm: z.int().positive(),
  scianaFundamentowaGruboscMm: z.int().positive(),
  scianaFundamentowaWysokoscMm: z.int().positive(),
  gruboscScianBudynkowMm: z.int().positive(),
});

export type Cena = z.infer<typeof schematCeny>;
export type PozycjaCennika = z.infer<typeof schematPozycjiCennika>;
export type Cennik = z.infer<typeof schematCennika>;
export type Zalozenia = z.infer<typeof schematZalozen>;

/** Plakietka do pokazania przy cenie (tylko poglądowa), inaczej `null`. */
export const plakietkaCeny = (c: Cena): string | null =>
  c.zrodlo.rodzaj === 'poglądowa' ? PLAKIETKA_POGLADOWA : null;

/** Założenia w kształcie, jakiego oczekuje `przedmiar`. */
export const zalozeniaPrzedmiaru = (z: Zalozenia): ZalozeniaPrzedmiaru => ({
  lawaSzerokoscMm: z.lawaSzerokoscMm,
  lawaWysokoscMm: z.lawaWysokoscMm,
  scianaFundamentowaGruboscMm: z.scianaFundamentowaGruboscMm,
  scianaFundamentowaWysokoscMm: z.scianaFundamentowaWysokoscMm,
  gruboscScianBudynkowMm: z.gruboscScianBudynkowMm,
});

/**
 * Spójność cennika: unikalne id, jednostka zgodna z miarą elementu, a gdy podano `etapy`
 * (niewycofane etapy procesu) — znany etap pozycji.
 */
export function bledyCennika(cennik: Cennik, etapy?: readonly string[]): string[] {
  const bledy: string[] = [];
  const widziane = new Set<string>();
  for (const p of cennik.pozycje) {
    if (widziane.has(p.id)) bledy.push(`Powtórzone id pozycji „${p.id}”.`);
    widziane.add(p.id);
    if (!jednostkaPasujeDoElementu(p.jednostka, p.element)) {
      bledy.push(`Pozycja „${p.id}”: jednostka „${p.jednostka}” nie pasuje do „${p.element}”.`);
    }
    if (etapy && !etapy.includes(p.etap)) {
      bledy.push(`Pozycja „${p.id}”: nieznany etap „${p.etap}”.`);
    }
  }
  return bledy;
}

/** Rodzaje elementów bez żadnej niewycofanej pozycji materiału lub kompletu. */
export function elementyBezPozycji(cennik: Cennik): RodzajElementu[] {
  return RODZAJE_ELEMENTOW.filter(
    (e) =>
      !cennik.pozycje.some(
        (p) => p.element === e && p.wycofana !== true && p.rodzaj !== 'robocizna',
      ),
  );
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

/**
 * Wczytanie cennika ze wstrzykniętego źródła (np. `() => import('@dane/ceny/cennik.json')`).
 * Błąd źródła, schematu albo spójności → `porazka` z listą komunikatów (bez wyjątków).
 */
export async function wczytajCennik(
  zrodlo: () => Promise<unknown>,
  etapy?: readonly string[],
): Promise<Wynik<Cennik, string[]>> {
  const w = await wczytaj(zrodlo, schematCennika, 'cennik');
  if (!w.ok) return w;
  const bledy = bledyCennika(w.wartosc, etapy);
  return bledy.length > 0 ? porazka(bledy) : w;
}

/** Wczytanie założeń przedmiaru ze wstrzykniętego źródła. */
export const wczytajZalozenia = (zrodlo: () => Promise<unknown>) =>
  wczytaj(zrodlo, schematZalozen, 'założenia');
