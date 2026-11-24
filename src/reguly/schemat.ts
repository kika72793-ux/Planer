import { z } from 'zod';
import {
  bledyRodzaju,
  JEDNOSTKI_PROGU,
  OPIS_RODZAJU,
  RODZAJE_REGUL,
  ZAKRES_JEDNOSTKI,
} from './rodzaje';

/**
 * Schemat zestawu reguł (`reguly/*.json`, ADR-029). Przepisy to dane: każdy próg należy do
 * reguły, która ma akt (Dz.U. rok/poz.), jednostkę redakcyjną, dosłowny cytat i daty
 * obowiązywania. Długości w mm, kąty w setnych stopnia — liczby całkowite (ADR-001, ADR-002).
 */

// `jitless`: bez próby `new Function` (E23-07) — CSP bez `'unsafe-eval'` zgłaszałaby ją jako naruszenie.
// Pomiar: walidacja wzorców tak samo szybka jak z JIT (patrz DZIENNIK E23-07).
z.config({ ...z.locales.pl(), jitless: true });

/** Najkrótszy dopuszczalny cytat — odrzuca puste i zastępcze („…”, „TODO”). */
export const MIN_DLUGOSC_CYTATU = 20;

const KLUCZ = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ID_ZESTAWU = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const NUMER_JEDNOSTKI = /^\d+[a-z]*$/;
/** ID zadania z planu, także z literą podzadania (np. `E16-01d`). */
const ZADANIE = /^E\d+-\d{2}[a-z]?$/;

const data = z.iso.date();
const klucz = z.string().regex(KLUCZ, 'Oczekiwano klucza małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);

export const schematAktu = z.strictObject({
  publikator: z.literal('Dz.U.'),
  rok: z.int().min(1918).max(2100),
  pozycja: z.int().min(1),
  tytul: tekst,
});

export const schematJednostkiRedakcyjnej = z
  .strictObject({
    artykul: z.string().regex(NUMER_JEDNOSTKI).optional(),
    paragraf: z.string().regex(NUMER_JEDNOSTKI).optional(),
    ustep: z.string().regex(NUMER_JEDNOSTKI).optional(),
    punkt: z.string().regex(NUMER_JEDNOSTKI).optional(),
    litera: z
      .string()
      .regex(/^[a-z]{1,2}$/)
      .optional(),
  })
  .refine((j) => (j.artykul === undefined) !== (j.paragraf === undefined), {
    message: 'Jednostka redakcyjna wymaga dokładnie jednego: artykułu albo paragrafu.',
  });

export const schematProgu = z
  .strictObject({
    nazwa: klucz,
    /** Liczba całkowita: mm, setne stopnia, mm², sztuki, dni albo punkty bazowe — bez ułamków. */
    wartosc: z.int().min(0),
    /**
     * `dni` — terminy ustawowe (E16-01d, ADR-041); `punkty-bazowe` — stawki, 0…10 000
     * (E17-01d, ADR-042); `lata`, `miesiace` — okresy prawne (E21-03d), całkowite ≥ 0.
     */
    jednostka: z.enum(JEDNOSTKI_PROGU),
  })
  .superRefine((p, ctx) => {
    const zakres = ZAKRES_JEDNOSTKI[p.jednostka];
    if (zakres !== undefined && (p.wartosc < zakres[0] || p.wartosc > zakres[1])) {
      ctx.addIssue({
        code: 'custom',
        path: ['wartosc'],
        message: `Wartość w jednostce „${p.jednostka}” musi być w zakresie ${zakres[0]}…${zakres[1]}.`,
      });
    }
  });

const schematWeryfikacji = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('niezweryfikowana') }),
  z.strictObject({
    status: z.literal('zweryfikowana'),
    data,
    kto: tekst,
    /** Tekst jednolity, z którym porównano cytat i progi. */
    tekstJednolity: schematAktu,
  }),
]);

export const schematReguly = z
  .strictObject({
    /** Unikalny w zestawie — jedna wersja reguły w czasie. */
    id: klucz,
    /** Reguła logiczna; jej wersje (różne daty) mają ten sam klucz. */
    klucz,
    nazwa: tekst,
    /** Oceniacz silnika i wymagane progi/warunki (`rodzaje.ts`, ADR-031). */
    rodzaj: z.enum(RODZAJE_REGUL),
    /** Waga niespełnienia: błąd albo ostrzeżenie (np. miejsca postojowe). */
    waga: z.enum(['blad', 'ostrzezenie']).default('blad'),
    akt: schematAktu,
    jednostka: schematJednostkiRedakcyjnej,
    /** Dosłowny fragment tekstu jednolitego. */
    cytat: z.string().trim().min(MIN_DLUGOSC_CYTATU),
    progi: z.array(schematProgu),
    warunki: z
      .record(klucz, z.union([z.string(), z.boolean(), z.int(), z.array(z.string())]))
      .default({}),
    obowiazujeOd: data,
    /** Ostatni dzień obowiązywania (włącznie); `null` — bez końca. */
    obowiazujeDo: data.nullable(),
    weryfikacja: schematWeryfikacji,
    uwagi: z.string().optional(),
  })
  .superRefine((r, ctx) => {
    if (r.obowiazujeDo !== null && r.obowiazujeDo < r.obowiazujeOd) {
      ctx.addIssue({
        code: 'custom',
        path: ['obowiazujeDo'],
        message: 'Data „obowiązuje do” wcześniejsza niż „obowiązuje od”.',
      });
    }
    const nazwy = new Set<string>();
    for (const [i, p] of r.progi.entries()) {
      if (nazwy.has(p.nazwa)) {
        ctx.addIssue({
          code: 'custom',
          path: ['progi', i, 'nazwa'],
          message: `Powtórzony próg „${p.nazwa}”.`,
        });
      }
      nazwy.add(p.nazwa);
    }
    for (const b of bledyRodzaju(r)) {
      ctx.addIssue({ code: 'custom', path: b.sciezka, message: b.komunikat });
    }
  });

/**
 * Akt reguły zaplanowanej: tytuł znany, rok i pozycja Dz.U. tekstu jednolitego — `null`,
 * dopóki nie zostaną wpisane z publikatora (nie z pamięci ani z omówień).
 */
export const schematAktuDoUzupelnienia = z.strictObject({
  publikator: z.literal('Dz.U.'),
  rok: z.int().min(1918).max(2100).nullable(),
  pozycja: z.int().min(1).nullable(),
  tytul: tekst,
});

/** Próg zaplanowany: nazwa i jednostka bez wartości — wartość tylko z tekstu jednolitego. */
const schematProguDoWpisania = z.strictObject({
  nazwa: klucz,
  jednostka: z.enum(JEDNOSTKI_PROGU),
});

export const schematDoUzupelnienia = z
  .strictObject({
    klucz,
    opis: tekst,
    zadanie: z.string().regex(ZADANIE),
    /** Pola E17-01d (opcjonalne — starsze zestawy ich nie mają). */
    akt: schematAktuDoUzupelnienia.optional(),
    rodzaj: z.enum(RODZAJE_REGUL).optional(),
    /** Gdzie potwierdzić w tekście jednolitym; `jednostka: null` — numer do ustalenia. */
    miejsce: z
      .strictObject({
        jednostka: schematJednostkiRedakcyjnej.nullable(),
        doPotwierdzenia: tekst,
      })
      .optional(),
    progiDoWpisania: z.array(schematProguDoWpisania).optional(),
    /**
     * Rozbieżność źródeł (E21-03d): opis słowny, co się różni — bez liczb; rozstrzyga redaktor
     * z tekstu jednolitego.
     */
    rozbieznosc: tekst.optional(),
    /** `null` — data do uzupełnienia z tekstu jednolitego. */
    obowiazujeOd: data.nullable().optional(),
    obowiazujeDo: data.nullable().optional(),
  })
  .superRefine((d, ctx) => {
    if (d.progiDoWpisania === undefined) return;
    if (d.rodzaj === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['rodzaj'],
        message: 'Progi do wpisania wymagają rodzaju reguły.',
      });
      return;
    }
    const opis = OPIS_RODZAJU[d.rodzaj];
    const dozwolone: Record<string, string> = { ...opis.progi, ...opis.progiOpcjonalne };
    const nazwy = new Set<string>();
    for (const [i, p] of d.progiDoWpisania.entries()) {
      if (dozwolone[p.nazwa] !== p.jednostka) {
        ctx.addIssue({
          code: 'custom',
          path: ['progiDoWpisania', i],
          message: `Rodzaj „${d.rodzaj}” nie ma progu „${p.nazwa}” w ${p.jednostka}.`,
        });
      }
      if (nazwy.has(p.nazwa)) {
        ctx.addIssue({
          code: 'custom',
          path: ['progiDoWpisania', i, 'nazwa'],
          message: `Powtórzony próg „${p.nazwa}”.`,
        });
      }
      nazwy.add(p.nazwa);
    }
  });

function nakladajaSie(a: Regula, b: Regula): boolean {
  const koniecA = a.obowiazujeDo ?? '9999-12-31';
  const koniecB = b.obowiazujeDo ?? '9999-12-31';
  return a.obowiazujeOd <= koniecB && b.obowiazujeOd <= koniecA;
}

export const schematZestawu = z
  .strictObject({
    id: z.string().regex(ID_ZESTAWU),
    nazwa: tekst,
    wersja: z.string().regex(SEMVER, 'Oczekiwano wersji w formacie semver (np. 1.2.0).'),
    /** Dzień stanu prawnego, według którego sprawdzono zestaw; `null` — nieustalony. */
    stanPrawnyNa: data.nullable(),
    /** Teksty jednolite, z których wzięto cytaty i progi. */
    tekstyJednolite: z.array(schematAktu),
    /** Reguły zaplanowane, jeszcze bez cytatów i progów — zestaw jest wtedy niekompletny. */
    doUzupelnienia: z.array(schematDoUzupelnienia),
    reguly: z.array(schematReguly),
  })
  .superRefine((zestaw, ctx) => {
    const planowane = new Set<string>();
    for (const [i, d] of zestaw.doUzupelnienia.entries()) {
      if (planowane.has(d.klucz)) {
        ctx.addIssue({
          code: 'custom',
          path: ['doUzupelnienia', i, 'klucz'],
          message: `Powtórzony klucz do uzupełnienia „${d.klucz}”.`,
        });
      }
      planowane.add(d.klucz);
    }
    const idy = new Set<string>();
    for (const [i, r] of zestaw.reguly.entries()) {
      if (idy.has(r.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['reguly', i, 'id'],
          message: `Powtórzony identyfikator reguły „${r.id}”.`,
        });
      }
      idy.add(r.id);
      for (const wczesniejsza of zestaw.reguly.slice(0, i)) {
        if (wczesniejsza.klucz === r.klucz && nakladajaSie(wczesniejsza, r)) {
          ctx.addIssue({
            code: 'custom',
            path: ['reguly', i, 'obowiazujeOd'],
            message: `Wersje reguły „${r.klucz}” (${wczesniejsza.id}, ${r.id}) obowiązują w tym samym czasie.`,
          });
        }
      }
    }
    const zweryfikowane = zestaw.reguly.some((r) => r.weryfikacja.status === 'zweryfikowana');
    if (zweryfikowane && (zestaw.stanPrawnyNa === null || zestaw.tekstyJednolite.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['stanPrawnyNa'],
        message:
          'Zestaw ze zweryfikowanymi regułami wymaga „stanu prawnego na” i tekstów jednolitych.',
      });
    }
  });

/** Nadpisanie progu wartością z wypisu MPZP albo decyzji WZ — tylko w danym projekcie. */
export const schematNadpisania = z.strictObject({
  klucz,
  prog: klucz,
  wartosc: z.int().min(0),
  jednostka: z.enum(['mm', 'setne-stopnia']),
  zrodlo: z.strictObject({
    rodzaj: z.enum(['MPZP', 'WZ']),
    /** Np. numer uchwały albo decyzji. */
    oznaczenie: tekst,
    data,
  }),
});

export type Akt = z.infer<typeof schematAktu>;
export type JednostkaRedakcyjna = z.infer<typeof schematJednostkiRedakcyjnej>;
export type Prog = z.infer<typeof schematProgu>;
export type DoUzupelnienia = z.infer<typeof schematDoUzupelnienia>;
export type Regula = z.infer<typeof schematReguly>;
export type Zestaw = z.infer<typeof schematZestawu>;
export type Nadpisanie = z.infer<typeof schematNadpisania>;
