import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { schematZrodlaPrzerwy } from './przerwy';

/**
 * Rodzaje protokołów prób (E22-04a, ADR-051 p. 8): pola z jednostką z zamkniętej listy, wartości
 * całkowite. Dane NIE zawierają wymaganych wartości z norm — `min`/`max` to tylko granice
 * wiarygodności wpisu. Wynik „pozytywny/negatywny” wpisuje podpisujący; aplikacja nie ocenia.
 * Warstwa czysta; źródło wstrzykuje wywołujący (osobny leniwy `import()` w `src/app`).
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
const semver = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);

/** Zamknięta lista jednostek (ADR-051 p. 8); `stC` = stopnie Celsjusza, całkowite. */
export const JEDNOSTKI_POMIARU = [
  'kPa',
  'Pa',
  'min',
  's',
  'ms',
  'mA',
  'V',
  'mOhm',
  'kOhm',
  'stC',
  'szt',
  /** Bez jednostki — tylko dla pól „tak-nie”. */
  'brak',
] as const;
export type JednostkaPomiaru = (typeof JEDNOSTKI_POMIARU)[number];

const granica = z.int().min(-1_000_000_000).max(1_000_000_000);

export const schematPolaProtokolu = z
  .strictObject({
    id,
    nazwa: tekst.max(120),
    jednostka: z.enum(JEDNOSTKI_POMIARU),
    /** `tak-nie`: wpis 0 albo 1, jednostka `brak`, bez `min`/`max`. */
    rodzaj: z.enum(['liczba', 'tak-nie']),
    min: granica.optional(),
    max: granica.optional(),
  })
  .refine((p) => p.rodzaj !== 'tak-nie' || (p.min === undefined && p.max === undefined), {
    message: 'Pole „tak-nie” nie ma granic min/max.',
  })
  .refine((p) => p.rodzaj !== 'tak-nie' || p.jednostka === 'brak', {
    message: 'Pole „tak-nie” ma jednostkę „brak”.',
  })
  .refine((p) => p.rodzaj === 'tak-nie' || p.jednostka !== 'brak', {
    message: 'Jednostka „brak” tylko dla pola „tak-nie”.',
  })
  .refine((p) => p.min === undefined || p.max === undefined || p.min <= p.max, {
    message: 'Granica min nie może przekraczać max.',
  });

export const schematRodzajuProtokolu = z
  .strictObject({
    id,
    nazwa: tekst.max(120),
    opis: tekst.max(300),
    /** Id punktów list kontrolnych, przy których można dodać protokół. */
    punkty: z.array(id).min(1),
    pola: z.array(schematPolaProtokolu).min(1).max(30),
    zrodla: z.array(schematZrodlaPrzerwy).min(1).optional(),
    doUzupelnienia: tekst.max(300).optional(),
  })
  .refine((r) => (r.zrodla === undefined) === (r.doUzupelnienia !== undefined), {
    message: 'Rodzaj protokołu: albo źródło, albo „doUzupelnienia”.',
  })
  .refine((r) => new Set(r.pola.map((p) => p.id)).size === r.pola.length, {
    message: 'Powtórzone id pola.',
  })
  .refine((r) => new Set(r.punkty).size === r.punkty.length, {
    message: 'Powtórzone id punktu.',
  });

export const schematDanychProtokolow = z
  .strictObject({
    wersja: semver,
    status: z.enum(['do-recenzji', 'zrecenzowane']),
    rodzaje: z.array(schematRodzajuProtokolu).min(1),
  })
  .refine((d) => new Set(d.rodzaje.map((r) => r.id)).size === d.rodzaje.length, {
    path: ['rodzaje'],
    message: 'Powtórzone id rodzaju.',
  });

export type PoleProtokolu = z.infer<typeof schematPolaProtokolu>;
export type RodzajProtokolu = z.infer<typeof schematRodzajuProtokolu>;
export type DaneProtokolow = z.infer<typeof schematDanychProtokolow>;

/** Id punktów z danych, których nie ma w podanych listach (`punktyList` = wszystkie id punktów). */
export function bledyProtokolow(dane: DaneProtokolow, punktyList: ReadonlySet<string>): string[] {
  const bledy: string[] = [];
  for (const r of dane.rodzaje) {
    for (const p of r.punkty) {
      if (!punktyList.has(p)) bledy.push(`Rodzaj „${r.id}”: nieznany punkt listy „${p}”.`);
    }
  }
  return bledy;
}

type Zrodlo = () => Promise<unknown>;

/** Wczytanie danych protokołów ze wstrzykniętego źródła (`() => import('@dane/budowa/protokoly.json')`). */
export async function wczytajProtokoly(zrodlo: Zrodlo): Promise<Wynik<DaneProtokolow, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać rodzajów protokołów.']);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schematDanychProtokolow.safeParse(dane);
  return w.success
    ? sukces(w.data)
    : porazka(w.error.issues.map((i) => `${i.path.join('.') || '(protokoły)'}: ${i.message}`));
}

/** Rodzaje protokołów dostępne przy punkcie listy (kolejność jak w danych). */
export function rodzajeDlaPunktu(dane: DaneProtokolow, idPunktu: string): RodzajProtokolu[] {
  return dane.rodzaje.filter((r) => r.punkty.includes(idPunktu));
}

/** Minimalny kształt protokołu do walidacji (zgodny z `Protokol` z projektu). */
export interface WpisProtokolu {
  kind: string;
  values: Readonly<Record<string, number>>;
}

/**
 * Sprawdza wpis względem rodzaju: pola z danych, wartości całkowite, `tak-nie` = 0/1, granice
 * wiarygodności `min`/`max`. Nie ocenia wyniku próby — to robi podpisujący.
 */
export function walidujProtokol(
  rodzaj: RodzajProtokolu,
  protokol: WpisProtokolu,
): Wynik<WpisProtokolu, string[]> {
  const bledy: string[] = [];
  if (protokol.kind !== rodzaj.id) {
    bledy.push(`Rodzaj protokołu „${protokol.kind}” nie pasuje do „${rodzaj.id}”.`);
  }
  const pola = new Map(rodzaj.pola.map((p) => [p.id, p]));
  const wpisy = Object.entries(protokol.values);
  if (wpisy.length === 0) bledy.push('Wpisz co najmniej jedną wartość.');
  for (const [klucz, wartosc] of wpisy) {
    const pole = pola.get(klucz);
    if (pole === undefined) {
      bledy.push(`Nieznane pole „${klucz}”.`);
    } else if (!Number.isInteger(wartosc)) {
      bledy.push(`${pole.nazwa}: wpisz liczbę całkowitą w ${pole.jednostka}.`);
    } else if (pole.rodzaj === 'tak-nie') {
      if (wartosc !== 0 && wartosc !== 1)
        bledy.push(`${pole.nazwa}: wybierz tak (1) albo nie (0).`);
    } else if (pole.min !== undefined && wartosc < pole.min) {
      bledy.push(`${pole.nazwa}: wartość poniżej ${pole.min} ${pole.jednostka} — sprawdź wpis.`);
    } else if (pole.max !== undefined && wartosc > pole.max) {
      bledy.push(`${pole.nazwa}: wartość powyżej ${pole.max} ${pole.jednostka} — sprawdź wpis.`);
    }
  }
  return bledy.length === 0 ? sukces(protokol) : porazka(bledy);
}
