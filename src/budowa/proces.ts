import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Szablon procesu budowy (E16-01c, ADR-041): etapy, kroki, czasy typowe, zależności i dokumenty
 * jako dane (`dane/budowa/proces.json`). Warstwa czysta — źródło danych wstrzykuje wywołujący
 * (panel ładuje JSON leniwie). Terminy ustawowe tylko jako odwołania do `reguly/` (ADR-029);
 * w danych procesu nie ma liczb prawnych.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
/** Procedury domu w projekcie (ADR-033) — lokalnie, by nie zależeć od schematu 15. */
export const PROCEDURY_BUDOWY = ['exempt', 'notification', 'permit'] as const;
export type ProceduraBudowy = (typeof PROCEDURY_BUDOWY)[number];

export const schematOdwolania = z.strictObject({
  /** Identyfikator zestawu reguł (np. `PB-PROCEDURY`). */
  zestaw: z.string().regex(/^[A-Z0-9]+(-[A-Z0-9]+)*$/),
  /** Klucz reguły lub wpisu `doUzupelnienia`. */
  klucz: id,
  prog: id.optional(),
});

export const schematDokumentu = z.strictObject({
  id,
  nazwa: tekst,
  kiedy: z.enum(['zawsze', 'zgloszenie', 'pozwolenie', 'zalecany']),
  wydaje: tekst.optional(),
  reguly: z.array(schematOdwolania).optional(),
});

export const schematKrokuProcesu = z
  .strictObject({
    id,
    nazwa: tekst,
    opis: tekst,
    /** Dni kalendarzowe, szacunek („typowo — szacunek”), nie przepis. */
    czasTypowyDni: z.strictObject({ min: z.int().min(0), max: z.int().min(0) }),
    zaleznosci: z.array(id),
    dokumenty: z.array(schematDokumentu),
    listaKontrolna: id.optional(),
    procedura: z.array(z.enum(PROCEDURY_BUDOWY)).min(1).optional(),
    reguly: z.array(schematOdwolania).optional(),
    terminy: z.array(schematOdwolania).optional(),
    wykonawca: tekst.optional(),
    poradnik: id.optional(),
    wycofany: z.boolean().optional(),
  })
  .refine((k) => k.czasTypowyDni.min <= k.czasTypowyDni.max, {
    path: ['czasTypowyDni'],
    message: 'Czas typowy: min musi być ≤ max.',
  });

export const schematEtapuProcesu = z.strictObject({
  id,
  nazwa: tekst,
  opis: tekst,
  kroki: z.array(schematKrokuProcesu).min(1),
  poradnik: id.optional(),
  wycofany: z.boolean().optional(),
});

export const schematProcesu = z.strictObject({
  id,
  nazwa: tekst,
  wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  zrodloCzasu: z.strictObject({ opis: tekst, zweryfikowane: z.boolean() }),
  etapy: z.array(schematEtapuProcesu).min(1),
});

export type Odwolanie = z.infer<typeof schematOdwolania>;
export type Dokument = z.infer<typeof schematDokumentu>;
export type KrokProcesu = z.infer<typeof schematKrokuProcesu>;
export type EtapProcesu = z.infer<typeof schematEtapuProcesu>;
export type Proces = z.infer<typeof schematProcesu>;

/** Kroki w kolejności etapów (porządek etapów = porządek procesu). */
export const wszystkieKroki = (proces: Proces): KrokProcesu[] =>
  proces.etapy.flatMap((e) => e.kroki);

/** Spójność całości: unikalne id, istniejące zależności, bez zależności „w przód” między etapami. */
export function bledyProcesu(proces: Proces): string[] {
  const bledy: string[] = [];
  const etapKroku = new Map<string, number>();
  const etapy = new Set<string>();
  proces.etapy.forEach((e, i) => {
    if (etapy.has(e.id)) bledy.push(`Powtórzony etap „${e.id}”.`);
    etapy.add(e.id);
    for (const k of e.kroki) {
      if (etapKroku.has(k.id)) bledy.push(`Powtórzony krok „${k.id}”.`);
      etapKroku.set(k.id, i);
    }
  });
  proces.etapy.forEach((e, i) => {
    for (const k of e.kroki) {
      for (const z of k.zaleznosci) {
        const etapZ = etapKroku.get(z);
        if (etapZ === undefined) bledy.push(`Krok „${k.id}”: nieznana zależność „${z}”.`);
        else if (z === k.id) bledy.push(`Krok „${k.id}” zależy od samego siebie.`);
        else if (etapZ > i) bledy.push(`Krok „${k.id}”: zależność „${z}” z późniejszego etapu.`);
      }
    }
  });
  return bledy;
}

/**
 * Wczytanie procesu ze wstrzykniętego źródła (np. `() => import('@dane/budowa/proces.json')`).
 * Błąd źródła, schematu albo spójności → `porazka` z listą komunikatów (bez wyjątków).
 */
export async function wczytajProces(
  zrodlo: () => Promise<unknown>,
): Promise<Wynik<Proces, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać procesu budowy.']);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schematProcesu.safeParse(dane);
  if (!w.success) {
    return porazka(w.error.issues.map((i) => `${i.path.join('.') || '(proces)'}: ${i.message}`));
  }
  const bledy = bledyProcesu(w.data);
  return bledy.length > 0 ? porazka(bledy) : sukces(w.data);
}

/**
 * Kroki obowiązujące przy procedurze domu: krok z polem `procedura` tylko przy wskazanej;
 * `procedura` brak (`null`/`undefined`) — wszystkie kroki widoczne (kreator E4-09 jeszcze
 * nie użyty). Kroki wycofane pomijamy.
 */
export function krokiObowiazujace(
  proces: Proces,
  procedura: ProceduraBudowy | null | undefined,
): KrokProcesu[] {
  return wszystkieKroki(proces).filter(
    (k) =>
      k.wycofany !== true &&
      (procedura === null ||
        procedura === undefined ||
        k.procedura === undefined ||
        k.procedura.includes(procedura)),
  );
}
