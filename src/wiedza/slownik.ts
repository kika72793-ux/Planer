import { z } from 'zod';
import { schematOdwolania } from '@/budowa/proces';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { normalizuj } from './normalizuj';
import {
  bledyOpisu,
  bledyTekstu,
  czyRolaAgenta,
  schematRecenzji,
  schematZrodla,
  type RodzajZrodla,
} from './poradnik';

/**
 * Słownik pojęć (E19-02a, ADR-044): hasło = termin, synonimy, krótka definicja własnymi słowami
 * ze źródłem (te same reguły co teza poradnika), powiązania z poradnikami i regułami.
 * Hasło bez sprawdzonego źródła ma status `do-uzupelnienia` i wpis `doUzupelnienia`.
 */

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Oczekiwano slugu małymi literami z łącznikami.');
const tekst = (max: number) => z.string().trim().min(1).max(max);
const POMOCNICZE: readonly RodzajZrodla[] = ['forum', 'producent'];

export const STATUSY_HASLA = ['do-uzupelnienia', 'do-recenzji', 'gotowy'] as const;

export const schematHasla = z.strictObject({
  id: slug,
  termin: tekst(60),
  skrot: tekst(20).optional(),
  synonimy: z.array(tekst(60)).max(5).optional(),
  definicja: z
    .strictObject({
      tekst: tekst(300),
      zrodla: z
        .array(slug)
        .min(1)
        .refine((t) => new Set(t).size === t.length, { message: 'Powtórzone źródło w definicji.' }),
    })
    .optional(),
  poradniki: z.array(slug).max(10).optional(),
  odwolania: z.array(schematOdwolania).optional(),
  status: z.enum(STATUSY_HASLA),
  recenzja: z.array(schematRecenzji).max(10).optional(),
});

export const schematSlownika = z
  .strictObject({
    id: z.literal('slownik-pl'),
    wersja: z.string().regex(/^\d+\.\d+\.\d+$/, 'Oczekiwano wersji x.y.z.'),
    data: z.iso.date(),
    autor: z.strictObject({ rola: z.literal('redaktor-poradnikow') }),
    zrodla: z.array(schematZrodla).max(200),
    hasla: z.array(schematHasla).max(500),
    doUzupelnienia: z.array(z.strictObject({ klucz: slug, opis: tekst(300) })).max(500),
  })
  .superRefine((s, ctx) => {
    const blad = (message: string) => ctx.addIssue({ code: 'custom', message });
    const rodzaje = new Map<string, RodzajZrodla>();
    for (const z of s.zrodla) {
      if (rodzaje.has(z.id)) blad(`Powtórzony identyfikator źródła „${z.id}”.`);
      rodzaje.set(z.id, z.rodzaj);
      if (z.dostep > s.data)
        blad(`Data dostępu źródła „${z.id}” jest późniejsza niż data słownika.`);
    }
    const klucze = new Set(s.doUzupelnienia.map((d) => d.klucz));
    const ids = new Set<string>();
    const terminy = new Set<string>();
    const uzyte = new Set<string>();
    for (const h of s.hasla) {
      if (ids.has(h.id)) blad(`Powtórzone hasło „${h.id}”.`);
      ids.add(h.id);
      for (const t of [h.termin, ...(h.skrot === undefined ? [] : [h.skrot])]) {
        const n = normalizuj(t).trim();
        if (terminy.has(n)) blad(`Termin lub skrót „${t}” powtarza się po normalizacji.`);
        terminy.add(n);
      }
      if (h.status === 'do-uzupelnienia') {
        if (h.definicja !== undefined)
          blad(`Hasło „${h.id}” do uzupełnienia nie ma mieć definicji.`);
        if (!klucze.has(`haslo-${h.id}`))
          blad(`Hasło „${h.id}” wymaga wpisu doUzupelnienia „haslo-${h.id}”.`);
      } else if (h.definicja === undefined)
        blad(`Hasło „${h.id}” w statusie „${h.status}” wymaga definicji.`);
      for (const id of h.definicja?.zrodla ?? []) {
        uzyte.add(id);
        const r = rodzaje.get(id);
        if (r === undefined) blad(`Definicja „${h.id}” wskazuje nieznane źródło „${id}”.`);
        else if (POMOCNICZE.includes(r))
          blad(`Definicja „${h.id}” opiera się tylko na źródle uzupełniającym.`);
      }
      if (h.status === 'gotowy' && !(h.recenzja ?? []).some((x) => !czyRolaAgenta(x.rola)))
        blad(`Hasło „${h.id}”: status „gotowy” wymaga recenzji człowieka.`);
    }
    for (const id of rodzaje.keys()) if (!uzyte.has(id)) blad(`Źródło „${id}” nie jest użyte.`);
  });

export type Haslo = z.infer<typeof schematHasla>;
export type Slownik = z.infer<typeof schematSlownika>;

/** Reguły treści (kwoty, liczby prawne, czas, firmy) dla terminów, synonimów i definicji. */
export function sprawdzSlownik(s: Slownik): string[] {
  const bledy: string[] = [];
  for (const h of s.hasla) {
    bledy.push(...bledyTekstu(`${h.id}/termin`, h.termin));
    for (const y of h.synonimy ?? []) bledy.push(...bledyTekstu(`${h.id}/synonim`, y));
    if (h.definicja !== undefined)
      bledy.push(...bledyTekstu(`${h.id}/definicja`, h.definicja.tekst));
  }
  for (const d of s.doUzupelnienia) bledy.push(...bledyOpisu(`doUzupelnienia/${d.klucz}`, d.opis));
  return bledy;
}

/** Wczytanie surowego słownika: Zod, potem reguły treści; błąd jako `Wynik`. */
export function przeczytajSlownik(surowy: unknown): Wynik<Slownik> {
  const w = schematSlownika.safeParse(surowy);
  if (!w.success) return porazka(w.error.issues.map((i) => i.message).join(' | '));
  const bledy = sprawdzSlownik(w.data);
  return bledy.length > 0 ? porazka(bledy.join(' | ')) : sukces(w.data);
}

const mapy = new WeakMap<Slownik, Map<string, Haslo>>();

/** Hasło po id (przez `Map` — `constructor` i `__proto__` dają `null`). */
export function hasloPojecia(slownik: Slownik, id: string): Haslo | null {
  let m = mapy.get(slownik);
  if (m === undefined) {
    m = new Map(slownik.hasla.map((h) => [h.id, h]));
    mapy.set(slownik, m);
  }
  return m.get(id) ?? null;
}
