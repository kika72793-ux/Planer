import { z } from 'zod';
import type { Projekt } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { poprawnaData } from './daty';
import { wszystkieKroki, type Proces } from './proces';

/**
 * Przerwy technologiczne (E22-01a, ADR-051 p. 6): pary kroków `po` → `przed` z rodzajem i opisem
 * (`dane/budowa/przerwy.json`). Liczba dni i warunek temperatury tylko ze źródłem (karta techniczna
 * albo https + data dostępu) — bez źródła `doUzupelnienia`, a przerwa bez wartości jest pomijana,
 * więc harmonogram wygląda jak przed etapem. Przerwa wpisana w projekcie z karty technicznej
 * (`construction.gaps`) ma pierwszeństwo przed danymi. Warstwa czysta; źródło wstrzykuje wywołujący.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
const dzien = z.string().refine(poprawnaData, 'Oczekiwano daty ISO RRRR-MM-DD.');
const semver = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);

export const RODZAJE_PRZERW = ['schniecie', 'dojrzewanie', 'osiadanie', 'inne'] as const;
export type RodzajPrzerwy = (typeof RODZAJE_PRZERW)[number];

/** Źródło wartości: karta techniczna materiału albo publikacja pod adresem https z datą dostępu. */
export const schematZrodlaPrzerwy = z
  .strictObject({
    opis: tekst.max(200),
    karta: z.literal(true).optional(),
    url: z
      .string()
      .regex(/^https:\/\/\S+$/, 'Adres źródła musi zaczynać się od https://.')
      .optional(),
    dostep: dzien.optional(),
  })
  .refine((z_) => z_.karta === true || (z_.url !== undefined && z_.dostep !== undefined), {
    message: 'Źródło: karta techniczna albo adres https z datą dostępu.',
  });

const zrodla = z.array(schematZrodlaPrzerwy).min(1);

export const schematWarunkuTemperatury = z
  .strictObject({
    /** Miesiące (1–12), w których warunek ma znaczenie — tylko ze źródłem. */
    miesiace: z.array(z.int().min(1).max(12)).min(1).max(12).optional(),
    zrodla: zrodla.optional(),
    doUzupelnienia: tekst.max(200).optional(),
  })
  .refine((w) => (w.zrodla === undefined) === (w.doUzupelnienia !== undefined), {
    message: 'Warunek temperatury: albo źródło, albo „doUzupelnienia”.',
  })
  .refine((w) => w.miesiace === undefined || w.zrodla !== undefined, {
    message: 'Miesiące warunku temperatury wymagają źródła.',
  })
  .refine((w) => w.miesiace === undefined || new Set(w.miesiace).size === w.miesiace.length, {
    message: 'Miesiące bez powtórzeń.',
  });

export const schematPrzerwy = z
  .strictObject({
    id,
    po: id,
    przed: id,
    rodzaj: z.enum(RODZAJE_PRZERW),
    opis: tekst.max(300),
    dni: z.int().min(0).max(365).optional(),
    zrodla: zrodla.optional(),
    doUzupelnienia: tekst.max(200).optional(),
    warunekTemperatury: schematWarunkuTemperatury.optional(),
  })
  .refine((p) => p.po !== p.przed, { message: 'Przerwa łączy dwa różne kroki.' })
  .refine((p) => p.dni === undefined || p.zrodla !== undefined, {
    message: 'Liczba dni tylko ze źródłem.',
  })
  .refine((p) => p.dni !== undefined || p.doUzupelnienia !== undefined, {
    message: 'Przerwa bez dni wymaga „doUzupelnienia”.',
  });

export const schematDanychPrzerw = z.strictObject({
  wersja: semver,
  data: dzien,
  status: z.enum(['do-recenzji', 'zrecenzowane']),
  przerwy: z.array(schematPrzerwy),
});

export type ZrodloPrzerwy = z.infer<typeof schematZrodlaPrzerwy>;
export type PrzerwaDanych = z.infer<typeof schematPrzerwy>;
export type DanePrzerw = z.infer<typeof schematDanychPrzerw>;

/** Przerwa uwzględniana w harmonogramie. */
export interface PrzerwaObowiazujaca {
  po: string;
  przed: string;
  dni: number;
  /** `dane` — wartość ze źródłem w danych; `karta` — wpis użytkownika z karty technicznej. */
  zrodlo: 'dane' | 'karta';
  /** Miesiące warunku temperatury ze źródłem (informacja `sezon-zimowy`). */
  miesiace?: readonly number[];
}

/** Spójność z procesem: unikalne id, istniejące kroki, `przed` zależy (pośrednio) od `po`. */
export function bledyPrzerw(dane: DanePrzerw, proces: Proces): string[] {
  const bledy: string[] = [];
  const kroki = new Map(wszystkieKroki(proces).map((k) => [k.id, k]));
  const zaleznyOd = (od: string, cel: string, odwiedzone = new Set<string>()): boolean => {
    for (const z_ of kroki.get(od)?.zaleznosci ?? []) {
      if (z_ === cel) return true;
      if (!odwiedzone.has(z_)) {
        odwiedzone.add(z_);
        if (zaleznyOd(z_, cel, odwiedzone)) return true;
      }
    }
    return false;
  };
  const widziane = new Set<string>();
  for (const p of dane.przerwy) {
    if (widziane.has(p.id)) bledy.push(`Powtórzona przerwa „${p.id}”.`);
    widziane.add(p.id);
    for (const k of [p.po, p.przed]) {
      if (!kroki.has(k)) bledy.push(`Przerwa „${p.id}”: nieznany krok „${k}”.`);
    }
    if (kroki.has(p.po) && kroki.has(p.przed) && !zaleznyOd(p.przed, p.po)) {
      bledy.push(`Przerwa „${p.id}”: „${p.przed}” nie zależy od „${p.po}”.`);
    }
  }
  return bledy;
}

/**
 * Wczytanie przerw ze wstrzykniętego źródła (np. `() => import('@dane/budowa/przerwy.json')`).
 * Z `proces` sprawdza też spójność z krokami. Błąd → `porazka` z listą komunikatów.
 */
export async function wczytajPrzerwy(
  zrodlo: () => Promise<unknown>,
  proces?: Proces,
): Promise<Wynik<DanePrzerw, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać przerw technologicznych.']);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schematDanychPrzerw.safeParse(dane);
  if (!w.success) {
    return porazka(w.error.issues.map((i) => `${i.path.join('.') || '(przerwy)'}: ${i.message}`));
  }
  const bledy = proces === undefined ? [] : bledyPrzerw(w.data, proces);
  return bledy.length > 0 ? porazka(bledy) : sukces(w.data);
}

/**
 * Przerwy do harmonogramu: wartość z projektu (`construction.gaps[id].days`) wygrywa z danymi;
 * przerwa z danych bez `dni` i bez wpisu w projekcie jest pominięta. Wpis projektu dla id spoza
 * danych jest ignorowany (nie znamy kroków). Brak danych — pusta mapa.
 */
export function przerwyObowiazujace(
  dane: DanePrzerw | null | undefined,
  projekt: Projekt,
): Map<string, PrzerwaObowiazujaca> {
  const wynik = new Map<string, PrzerwaObowiazujaca>();
  const zProjektu = projekt.construction?.gaps;
  for (const p of dane?.przerwy ?? []) {
    const wpis =
      zProjektu === undefined
        ? undefined
        : Object.hasOwn(zProjektu, p.id)
          ? zProjektu[p.id]
          : undefined;
    const dni = wpis?.days ?? p.dni;
    if (dni === undefined) continue;
    const miesiace =
      p.warunekTemperatury?.zrodla === undefined ? undefined : p.warunekTemperatury.miesiace;
    wynik.set(p.id, {
      po: p.po,
      przed: p.przed,
      dni,
      zrodlo: wpis === undefined ? 'dane' : 'karta',
      ...(miesiace === undefined ? {} : { miesiace }),
    });
  }
  return wynik;
}
