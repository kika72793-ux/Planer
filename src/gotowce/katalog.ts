import { z } from 'zod';
import type { Punkt } from '@/geometria/odcinki';
import { jestBudynkiem, maPolozenie, powierzchniaZabudowy, rzutObiektu } from '@/projekt/obiekty';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import { geometriaSchodow } from '@/wnetrza/schody';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { wczytajTekst } from '@/zapis/plik';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { wartoscRekordu } from '@/wspolne/rekord';

/**
 * Katalog gotowych układów domów (E14-01a, ADR-043). Układ to zwykły plik projektu
 * `dane/gotowce/uklady/<id>.planer.json`, opis układu — `dane/gotowce/katalog.json`. Warstwa jest
 * czysta (ESLint zabrania w niej `import()` i `import.meta.glob`), więc dane podaje wywołujący
 * (leniwy kawałek interfejsu): `() => import('@dane/gotowce/katalog.json')` oraz
 * `import.meta.glob('…/uklady/*.planer.json', { query: '?raw', import: 'default' })` bez `eager`.
 */

export const RODZAJE_UKLADU = ['parterowy', 'poddasze', 'pietrowy', 'blizniak'] as const;
export type RodzajUkladu = (typeof RODZAJE_UKLADU)[number];

export const GARAZE = ['brak', 'w-bryle', 'osobny'] as const;
export type RodzajGarazu = (typeof GARAZE)[number];

/** Dopisek obowiązkowy w opisie każdego układu (ADR-043). */
export const DOPISEK_PRZYKLADOWY =
  'Układ przykładowy — nie jest projektem budowlanym; przed budową potrzebny projekt i adaptacja przez uprawnionego projektanta.';

export const MAKS_ROZMIARU_UKLADU = 40 * 1024;
/** ADR-043 szacował 15 kB; 24 opisy z dopiskiem mieszczą się w ok. 21 kB (zmiana do wpisania w ADR). */
export const MAKS_ROZMIARU_KATALOGU = 24 * 1024;

const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const MmNieujemne = z.int().nonnegative();

/** Opis układu; pola liczbowe są pochodne od pliku układu (`podsumowanieUkladu`). */
export const OpisUkladuSchemat = z.strictObject({
  id: Id,
  nazwa: z.string().min(1).max(80),
  opis: z.string().min(1).max(400),
  rodzaj: z.enum(RODZAJE_UKLADU),
  kondygnacje: z.int().min(1),
  sypialnie: MmNieujemne,
  lazienki: MmNieujemne,
  gabinet: z.boolean(),
  garaz: z.enum(GARAZE),
  dach: z.enum(['flat', 'shed', 'gable', 'hip']),
  powierzchniaMm2: z.int().positive(),
  zabudowaMm2: z.int().positive(),
  obwiedniaMm: z.tuple([z.int().positive(), z.int().positive()]),
  zrodlo: z.strictObject({
    rodzaj: z.literal('wlasny'),
    autor: z.literal('Planer Działki'),
    data: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  }),
  zweryfikowane: z.literal(false),
});
export type OpisUkladu = z.infer<typeof OpisUkladuSchemat>;

export const KatalogGotowcowSchemat = z
  .strictObject({
    id: z.literal('gotowce'),
    wersja: z.string().regex(/^\d+\.\d+\.\d+$/),
    uklady: z.array(OpisUkladuSchemat).min(1),
  })
  .superRefine((k, ctx) => {
    const widziane = new Set<string>();
    k.uklady.forEach((u, i) => {
      if (widziane.has(u.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzony identyfikator układu „${u.id}”`,
          path: ['uklady', i, 'id'],
        });
      }
      widziane.add(u.id);
    });
  });
export type KatalogGotowcow = z.infer<typeof KatalogGotowcowSchemat>;

/** Źródło `katalog.json`: `() => import('@dane/gotowce/katalog.json')`. */
export type ZrodloKatalogu = () => Promise<{ default: unknown }>;
/** Źródła plików układów (wynik `import.meta.glob` z `?raw`): ścieżka → leniwy odczyt tekstu. */
export type ZrodlaUkladow = Readonly<Record<string, () => Promise<string>>>;

export async function wczytajKatalogGotowcow(zrodlo: ZrodloKatalogu): Promise<KatalogGotowcow> {
  return KatalogGotowcowSchemat.parse((await zrodlo()).default);
}

/**
 * Wczytuje układ tą samą drogą co plik użytkownika (`wczytajTekst`: migracje i walidacja).
 * Niczego nie rzuca: nieznany id, brak sieci i uszkodzony plik dają komunikat.
 */
export async function wczytajUklad(
  id: string,
  zrodla: ZrodlaUkladow,
): Promise<Wynik<Projekt, string>> {
  if (!Id.safeParse(id).success) return porazka(`Niepoprawny identyfikator układu „${id}”`);
  const sciezka = Object.keys(zrodla).find((k) => k.endsWith(`/${id}.planer.json`));
  const odczyt = sciezka === undefined ? undefined : wartoscRekordu(zrodla, sciezka);
  if (odczyt === undefined) return porazka(`Nie ma układu „${id}”`);
  let tekst: string;
  try {
    tekst = await odczyt();
  } catch {
    return porazka(`Nie udało się pobrać układu „${id}” — sprawdź połączenie i spróbuj ponownie`);
  }
  const wynik = wczytajTekst(tekst);
  return wynik.ok ? sukces(wynik.wartosc.projekt) : porazka(wynik.blad.komunikat);
}

export interface PodsumowanieUkladu {
  kondygnacje: number;
  sypialnie: number;
  lazienki: number;
  gabinet: boolean;
  garaz: RodzajGarazu;
  dach: OpisUkladu['dach'];
  /** Suma pól pomieszczeń wszystkich kondygnacji bez garażu (mm², orientacyjnie). */
  powierzchniaMm2: number;
  zabudowaMm2: number;
  obwiedniaMm: [number, number];
}

/** Obwiednia punktów; zera, gdy punktów nie ma (projekt bez budynków). */
function obwiednia(punkty: readonly Punkt[]) {
  if (punkty.length === 0) return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const xs = punkty.map((p) => p[0]);
  const ys = punkty.map((p) => p[1]);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

const domy = (projekt: Projekt): Dom[] =>
  projekt.objects.filter((o): o is Dom => o.type === 'house');

/** Pola pochodne opisu układu — katalog trzyma je tylko po to, by filtry działały bez wczytania plików. */
export function podsumowanieUkladu(projekt: Projekt): PodsumowanieUkladu {
  const pokoje = domy(projekt).flatMap((dom) =>
    dom.floors.flatMap((f) => pomieszczeniaKondygnacji(projekt, dom.id, f.id).pomieszczenia),
  );
  const uzycie = (p: (typeof pokoje)[number]) => p.nadpisanie?.use;
  const o = obwiednia(projekt.objects.filter(jestBudynkiem).flatMap((b) => rzutObiektu(b)));
  const wGarazu = pokoje.some((p) => uzycie(p) === 'garage');
  return {
    kondygnacje: Math.max(0, ...domy(projekt).map((d) => d.floors.length)),
    sypialnie: pokoje.filter((p) => uzycie(p) === 'bedroom').length,
    lazienki: pokoje.filter((p) => uzycie(p) === 'bathroom').length,
    gabinet: pokoje.some((p) => uzycie(p) === 'office'),
    garaz: wGarazu
      ? 'w-bryle'
      : projekt.objects.some((o) => o.type === 'garage')
        ? 'osobny'
        : 'brak',
    dach: domy(projekt)[0]?.roof.type ?? 'flat',
    powierzchniaMm2: pokoje.reduce((s, p) => s + (uzycie(p) === 'garage' ? 0 : p.poleMm2), 0),
    zabudowaMm2: powierzchniaZabudowy(projekt),
    obwiedniaMm: [Math.round(o.maxX - o.minX), Math.round(o.maxY - o.minY)],
  };
}

/** Obiekty układu do wstawienia na działkę (wszystkie: dom lub domy, ściany działowe, garaż, taras). */
export function obiektyUkladu(projekt: Projekt): Obiekt[] {
  return [...projekt.objects];
}

export interface RzutUkladu {
  /** Wymiary obwiedni budynków (mm); współrzędne poniżej leżą w (0, 0)–(szerokosc, glebokosc). */
  szerokoscMm: number;
  glebokoscMm: number;
  budynki: Punkt[][];
  /** Łamane ścian działowych kondygnacji. */
  sciany: Punkt[][];
  pokoje: { klucz: string; nazwa: string; wielokat: Punkt[] }[];
  /** Otwory w stropie nad schodami tej kondygnacji. */
  schody: Punkt[][];
}

/**
 * Rzut kondygnacji `floorId` do miniatury: model liczony z danych, nie obrazek. Współrzędne
 * przesunięte tak, by obwiednia budynków zaczynała się w (0, 0). Pusty rzut, gdy nie ma kondygnacji.
 */
export function rzutUkladu(projekt: Projekt, floorId: string): RzutUkladu {
  const budynki = projekt.objects.filter(jestBudynkiem).filter(maPolozenie);
  const { minX, minY, maxX, maxY } = obwiednia(budynki.flatMap((o) => rzutObiektu(o)));
  const przesun = (p: Punkt): Punkt => [Math.round(p[0] - minX) + 0, Math.round(p[1] - minY) + 0];
  const dom = domy(projekt).find((d) => d.floors.some((f) => f.id === floorId));
  const kondygnacja = dom?.floors.find((f) => f.id === floorId);
  const naDzialke = ukladDomu(dom ?? { pos: [0, 0], rot: 0 }).naDzialke;
  return {
    szerokoscMm: Math.round(maxX - minX),
    glebokoscMm: Math.round(maxY - minY),
    budynki: budynki.map((o) => rzutObiektu(o).map(przesun)),
    sciany: projekt.objects.flatMap((o) =>
      o.type === 'partition' && kondygnacjaSciany(o, projekt.objects) === floorId
        ? [o.points.map(przesun)]
        : [],
    ),
    pokoje: pomieszczeniaKondygnacji(projekt, dom?.id ?? '', floorId).pomieszczenia.map((p) => ({
      klucz: p.klucz,
      nazwa: p.nazwa,
      wielokat: p.wielokat.map((q) => przesun(naDzialke(q))),
    })),
    schody: kondygnacja
      ? kondygnacja.stairs.map((s) =>
          geometriaSchodow(s, kondygnacja.height + kondygnacja.slab).otwor.map((q) =>
            przesun(naDzialke(q)),
          ),
        )
      : [],
  };
}
