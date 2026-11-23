import { z } from 'zod';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { poprawnaData } from './daty';
import { PROCEDURY_BUDOWY, schematOdwolania, wszystkieKroki, type Proces } from './proces';

/**
 * Listy kontrolne budowy jako dane (E21-03a, ADR-049 p. 7–8): indeks 17 etapów
 * (`dane/budowa/listy/indeks.json`) i plik punktów na etap (`dane/budowa/listy/<idEtapu>.json`).
 * Warstwa czysta, moduł leniwy (poza startem: `src/budowa` jest zakazana w grafie startowym).
 * Progi i terminy prawne tylko jako odwołania `{ zestaw, klucz }` do `reguly/` — bez liczb prawnych
 * w danych; liczby w `szczegol` tylko przy punkcie ze źródłem. Treść do czasu recenzji osoby
 * z uprawnieniami budowlanymi ma status `do-recenzji` („wersja robocza”, jak E19).
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);
const dzien = z.string().refine(poprawnaData, 'Oczekiwano daty ISO RRRR-MM-DD.');
const semver = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);

/** Prefiks punktów własnych użytkownika (schemat 18) — dane go nie używają. */
export const PREFIKS_PUNKTU_WLASNEGO = 'moj-';

export const ODPOWIADA = [
  'inwestor',
  'kierownik-budowy',
  'projektant',
  'wykonawca',
  'geodeta',
  'urzad',
  'bank',
] as const;
export const RODZAJE_PUNKTU = ['zadanie', 'odbior', 'decyzja', 'dokument'] as const;

export const schematZrodlaPunktu = z.union([
  /** Źródło z poradnika etapu (`dane/poradniki/<poradnik>.json`, pole `zrodla[].id`). */
  z.strictObject({ poradnik: id, zrodlo: id }),
  /** Źródło własne punktu: https i data dostępu. */
  z.strictObject({
    opis: tekst.max(200),
    url: z.string().regex(/^https:\/\/\S+$/, 'Adres źródła musi zaczynać się od https://.'),
    dostep: dzien,
  }),
]);

export const schematPunktu = z
  .strictObject({
    id: id.refine(
      (v) => !v.startsWith(PREFIKS_PUNKTU_WLASNEGO),
      'Id nie może zaczynać się od „moj-”.',
    ),
    krok: id.optional(),
    grupa: tekst.max(80).optional(),
    tytul: tekst.max(120),
    /** Dla nowicjusza: dlaczego i co grozi, gdy pominiesz. */
    poCo: tekst.max(300),
    /** Dla eksperta: jak sprawdzić, tolerancje, normy. */
    szczegol: tekst.max(600).optional(),
    poziom: z.enum(['podstawowy', 'zaawansowany']),
    krytyczny: z.literal(true).optional(),
    odpowiada: z.enum(ODPOWIADA),
    kiedy: z.enum(['przed', 'w-trakcie', 'po']).optional(),
    procedura: z.array(z.enum(PROCEDURY_BUDOWY)).min(1).optional(),
    /** Krok `reguly/lista-kontrolna.json` (E4-09) — status z `projekt.checklist`. */
    listaKontrolna: id.optional(),
    zrodla: z.array(schematZrodlaPunktu).min(1).optional(),
    odwolania: z.array(schematOdwolania).optional(),
    /**
     * Okres prawny (rękojmia, gwarancja, przegląd) — wartość z reguły `okres-prawny` w `reguly/`
     * (E22-04a); pusty próg → przypomnienie „sprawdź okres w umowie / u prawnika” bez daty.
     * `typ`: `koniec` (domyślnie) — jednorazowy koniec okresu (rękojmia, gwarancja); `cykl` — okres
     * to odstęp między kolejnymi terminami (przeglądy), przypomnienia liczą kolejne terminy.
     */
    okres: schematOdwolania.extend({ typ: z.enum(['koniec', 'cykl']).optional() }).optional(),
    pojecia: z.array(id).optional(),
    pozycjeCennika: z.array(id).optional(),
    rodzaj: z.enum(RODZAJE_PUNKTU).optional(),
    /** Odbiór częściowy: zdjęcie „przed zakryciem” i pole „wpis w dzienniku budowy”. */
    przedZakryciem: z.literal(true).optional(),
    /** Decyzja do podjęcia najpóźniej przed tym krokiem procesu. */
    najpozniejPrzed: id.optional(),
    /** Programy i dotacje: po tej dacie plakietka „sprawdź, czy program trwa”. */
    wazneDo: dzien.optional(),
    /** Źródła sprzeczne albo niepełne — plakietka „do potwierdzenia”. */
    doPotwierdzenia: tekst.max(200).optional(),
    wycofany: z.literal(true).optional(),
  })
  .refine((p) => p.przedZakryciem !== true || (p.rodzaj ?? 'zadanie') === 'odbior', {
    path: ['przedZakryciem'],
    message: 'Pole „przedZakryciem” tylko przy punkcie rodzaju „odbior”.',
  });

export const schematListyEtapu = z
  .strictObject({
    etap: id,
    wersja: semver,
    data: dzien,
    status: z.enum(['do-recenzji', 'gotowy']),
    recenzja: z.strictObject({ kto: tekst.max(120), data: dzien }).optional(),
    punkty: z.array(schematPunktu).min(1),
  })
  .refine((l) => l.status !== 'gotowy' || l.recenzja !== undefined, {
    path: ['recenzja'],
    message: 'Lista ze statusem „gotowy” wymaga wpisu recenzji.',
  });

export const schematEtapuIndeksu = z.strictObject({
  id,
  nazwa: tekst.max(80),
  opis: tekst.max(300),
  /** `proces` — etap procesu (id = id etapu `proces.json`); `lista` — etap tylko list. */
  rodzaj: z.enum(['proces', 'lista']),
});

export const schematIndeksuList = z
  .strictObject({
    wersja: semver,
    etapy: z.array(schematEtapuIndeksu).min(1),
  })
  .refine((i) => new Set(i.etapy.map((e) => e.id)).size === i.etapy.length, {
    path: ['etapy'],
    message: 'Powtórzone id etapu w indeksie.',
  });

export type ZrodloPunktu = z.infer<typeof schematZrodlaPunktu>;
export type PunktListy = z.infer<typeof schematPunktu>;
export type ListaEtapu = z.infer<typeof schematListyEtapu>;
export type EtapIndeksu = z.infer<typeof schematEtapuIndeksu>;
export type IndeksList = z.infer<typeof schematIndeksuList>;

/** Spójność indeksu z procesem: etapy `proces` = niewycofane etapy procesu w tej samej kolejności. */
export function bledyIndeksu(indeks: IndeksList, proces: Proces): string[] {
  const bledy: string[] = [];
  const procesowe = indeks.etapy.filter((e) => e.rodzaj === 'proces').map((e) => e.id);
  const wProcesie = proces.etapy.filter((e) => e.wycofany !== true).map((e) => e.id);
  if (procesowe.join() !== wProcesie.join()) {
    bledy.push('Etapy indeksu typu „proces” różnią się od etapów procesu (zestaw lub kolejność).');
  }
  const idProcesu = new Set(proces.etapy.map((e) => e.id));
  for (const e of indeks.etapy) {
    if (e.rodzaj === 'lista' && idProcesu.has(e.id)) {
      bledy.push(`Etap listy „${e.id}” koliduje z etapem procesu.`);
    }
  }
  return bledy;
}

/** Spójność listy etapu z procesem: etap w indeksie, kroki należą do etapu, `najpozniejPrzed` istnieje. */
export function bledyListy(lista: ListaEtapu, indeks: IndeksList, proces: Proces): string[] {
  const bledy: string[] = [];
  const wpis = indeks.etapy.find((e) => e.id === lista.etap);
  if (wpis === undefined) bledy.push(`Etap „${lista.etap}” nie występuje w indeksie list.`);
  const etapProcesu = proces.etapy.find((e) => e.id === lista.etap);
  const krokiEtapu = new Set(etapProcesu?.kroki.map((k) => k.id));
  const wszystkie = new Set(wszystkieKroki(proces).map((k) => k.id));
  const unikalne = new Set<string>();
  for (const p of lista.punkty) {
    if (unikalne.has(p.id)) bledy.push(`Powtórzony punkt „${p.id}”.`);
    unikalne.add(p.id);
    if (p.krok !== undefined) {
      if (wpis?.rodzaj === 'lista') bledy.push(`Punkt „${p.id}”: etap list nie ma kroków.`);
      else if (!krokiEtapu.has(p.krok)) {
        bledy.push(`Punkt „${p.id}”: krok „${p.krok}” nie należy do etapu „${lista.etap}”.`);
      }
    }
    if (p.najpozniejPrzed !== undefined && !wszystkie.has(p.najpozniejPrzed)) {
      bledy.push(`Punkt „${p.id}”: nieznany krok „${p.najpozniejPrzed}” w „najpozniejPrzed”.`);
    }
  }
  return bledy;
}

/** Id punktów unikalne globalnie (między plikami etapów). */
export function bledyZbioruList(listy: readonly ListaEtapu[]): string[] {
  const widziane = new Map<string, string>();
  const bledy: string[] = [];
  for (const l of listy) {
    for (const p of l.punkty) {
      const wczesniej = widziane.get(p.id);
      if (wczesniej !== undefined)
        bledy.push(`Punkt „${p.id}” powtórzony w „${wczesniej}” i „${l.etap}”.`);
      else widziane.set(p.id, l.etap);
    }
  }
  return bledy;
}

type Zrodlo = () => Promise<unknown>;

const dane = (surowe: unknown): unknown =>
  typeof surowe === 'object' && surowe !== null && 'default' in surowe
    ? (surowe as { default: unknown }).default
    : surowe;

const komunikaty = (e: z.ZodError, korzen: string): string[] =>
  e.issues.map((i) => `${i.path.join('.') || korzen}: ${i.message}`);

/**
 * Źródła plików etapów wstrzykuje wywołujący (warstwa czysta nie ma importów dynamicznych — ESLint):
 * np. `{ 'stan-zero': () => import('@dane/budowa/listy/stan-zero.json'), … }` w `src/app`,
 * osobny leniwy kawałek na plik. Klucz = id etapu z indeksu.
 */
export type ZrodlaList = Readonly<Record<string, Zrodlo>>;

/** Wczytanie indeksu ze wstrzykniętego źródła (np. `() => import('@dane/budowa/listy/indeks.json')`). */
export async function wczytajIndeksList(zrodlo: Zrodlo): Promise<Wynik<IndeksList, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać indeksu list kontrolnych.']);
  }
  const w = schematIndeksuList.safeParse(dane(surowe));
  return w.success ? sukces(w.data) : porazka(komunikaty(w.error, '(indeks)'));
}

/** Wczytanie listy jednego etapu ze źródeł; plik musi dotyczyć żądanego etapu. */
export async function wczytajListeEtapu(
  idEtapu: string,
  zrodla: ZrodlaList,
): Promise<Wynik<ListaEtapu, string[]>> {
  const zrodlo = zrodla[idEtapu];
  if (zrodlo === undefined) return porazka([`Nieznany etap list „${idEtapu}”.`]);
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka([`Nie udało się wczytać listy etapu „${idEtapu}”.`]);
  }
  const w = schematListyEtapu.safeParse(dane(surowe));
  if (!w.success) return porazka(komunikaty(w.error, `(${idEtapu})`));
  if (w.data.etap !== idEtapu) {
    return porazka([`Plik etapu „${idEtapu}” dotyczy etapu „${w.data.etap}”.`]);
  }
  return sukces(w.data);
}

/** Wszystkie listy w kolejności indeksu; pierwszy błąd przerywa (z listą komunikatów). */
export async function wczytajWszystkieListy(
  indeks: IndeksList,
  zrodla: ZrodlaList,
): Promise<Wynik<ListaEtapu[], string[]>> {
  const wyniki = await Promise.all(indeks.etapy.map((e) => wczytajListeEtapu(e.id, zrodla)));
  const listy: ListaEtapu[] = [];
  for (const w of wyniki) {
    if (!w.ok) return w;
    listy.push(w.wartosc);
  }
  const bledy = bledyZbioruList(listy);
  return bledy.length > 0 ? porazka(bledy) : sukces(listy);
}
