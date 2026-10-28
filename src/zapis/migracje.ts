import { mNaMm, stopnieNaSetne } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { WERSJA_SCHEMATU } from '@/projekt/schemat';

/**
 * Migracje pliku projektu: MIGRACJE[n] zamienia dane z wersji n na n+1 (ADR-006).
 *
 * Zasady:
 * - migracja działa na surowych danych (unknown) i nie zakłada ich poprawności —
 *   poprawność sprawdza schemat po ostatniej migracji;
 * - migracji nigdy nie zmieniamy po wydaniu; błąd naprawia kolejna migracja;
 * - każda migracja ma test na pliku w starym formacie (tests/wzorcowe).
 */

type Dane = Record<string, unknown>;
type Migracja = (dane: Dane) => Dane;

function czyObiekt(x: unknown): x is Dane {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

const metry = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? mNaMm(x) : x);
const stopnie = (x: unknown) =>
  typeof x === 'number' && Number.isFinite(x) ? stopnieNaSetne(x) : x;
const punktWMetrach = (p: unknown) => (Array.isArray(p) ? p.map(metry) : p);

/**
 * Wersja 0 — format z pierwotnej specyfikacji MVP: długości w metrach (liczby
 * zmiennoprzecinkowe), kąty w stopniach, bez pola `history`.
 */
function z0na1(dane: Dane): Dane {
  const site = czyObiekt(dane.site) ? dane.site : {};
  const rules = czyObiekt(site.rules) ? site.rules : undefined;
  const overrides = rules && czyObiekt(rules.overrides) ? rules.overrides : undefined;
  const obiekty = Array.isArray(dane.objects) ? dane.objects : [];
  return {
    ...dane,
    schemaVersion: 1,
    units: 'mm',
    site: {
      ...site,
      boundary: Array.isArray(site.boundary) ? site.boundary.map(punktWMetrach) : site.boundary,
      north: stopnie(site.north ?? 0),
      // Progi z MPZP/WZ były w metrach, jak wszystkie długości w wersji 0.
      ...(rules && {
        rules: {
          ...rules,
          ...(overrides && {
            overrides: Object.fromEntries(Object.entries(overrides).map(([k, v]) => [k, metry(v)])),
          }),
        },
      }),
    },
    objects: obiekty.map((o: unknown) => {
      if (!czyObiekt(o)) return o;
      const roof = czyObiekt(o.roof) ? o.roof : undefined;
      const walls = Array.isArray(o.walls) ? o.walls : [];
      return {
        ...o,
        pos: punktWMetrach(o.pos),
        rot: stopnie(o.rot ?? 0),
        size: punktWMetrach(o.size),
        height: metry(o.height),
        ...(roof && {
          roof: { ...roof, pitch: stopnie(roof.pitch), overhang: metry(roof.overhang ?? 0) },
        }),
        walls: walls.map((w: unknown) => {
          if (!czyObiekt(w) || !Array.isArray(w.openings)) return w;
          return {
            ...w,
            openings: w.openings.map((x: unknown) =>
              czyObiekt(x)
                ? {
                    ...x,
                    at: metry(x.at),
                    width: metry(x.width),
                    ...(x.height !== undefined && { height: metry(x.height) }),
                    ...(x.sill !== undefined && { sill: metry(x.sill) }),
                  }
                : x,
            ),
          };
        }),
      };
    }),
    history: [],
  };
}

/**
 * Wersja 1 — jak 2, ale bez operacji insertVertex/removeVertex/setRoad w historii. Plik wersji 1 jest
 * więc poprawnym plikiem wersji 2; zmienia się tylko numer — tak, by starsza aplikacja nie
 * próbowała wczytać historii z operacjami, których nie zna (zgłosi „nowsza-wersja”).
 */
function z1na2(dane: Dane): Dane {
  return { ...dane, schemaVersion: 2 };
}

/**
 * Wersja 2 → 3 (ADR-013): dach dostaje pola zależne od typu i listę okien dachowych.
 * - dwuspadowy: kalenica wzdłuż dłuższego boku domu (`ridge` „x”, gdy szerokość ≥ głębokości)
 *   — tak wyglądała większość domów, a wcześniej kierunku nie zapisywano;
 * - jednospadowy: spadek w stronę ściany S (jedyna konwencja, jaką da się przyjąć bez danych);
 * - każdy dach: `windows: []`.
 */
function z2na3(dane: Dane): Dane {
  const obiekty = dane.objects;
  return {
    ...dane,
    schemaVersion: 3,
    ...(Array.isArray(obiekty) && {
      objects: obiekty.map((o: unknown) => {
        if (!czyObiekt(o) || !czyObiekt(o.roof)) return o;
        const roof = o.roof;
        const size = Array.isArray(o.size) ? o.size : [];
        const [w, d] = size;
        const wzdluzX = !(typeof w === 'number' && typeof d === 'number' && d > w);
        return {
          ...o,
          roof: {
            ...roof,
            ...(roof.type === 'gable' &&
              roof.ridge === undefined && { ridge: wzdluzX ? 'x' : 'y' }),
            ...(roof.type === 'shed' && roof.fall === undefined && { fall: 'S' }),
            ...(roof.windows === undefined && { windows: [] }),
          },
        };
      }),
    }),
  };
}

export const MIGRACJE: Readonly<Record<number, Migracja>> = { 0: z0na1, 1: z1na2, 2: z2na3 };

export interface WynikMigracji {
  dane: unknown;
  /** Wersje, z których migrowano, np. [0] dla migracji 0 → 1. Pusta — plik był aktualny. */
  zastosowane: number[];
}

export interface BladMigracji {
  /**
   * `nowsza-wersja` — plik jest poprawny, tylko ta wersja aplikacji go nie zna (np. po
   * wycofaniu wdrożenia). Takiego projektu nie wolno traktować jak uszkodzonego.
   */
  kod: 'nie-obiekt' | 'nieznana-wersja' | 'nowsza-wersja' | 'brak-migracji';
  komunikat: string;
}

const blad = (kod: BladMigracji['kod'], komunikat: string) => porazka({ kod, komunikat });

/** Doprowadza surowe dane do aktualnej wersji schematu. Brak `schemaVersion` = wersja 0. */
export function migruj(
  dane: unknown,
  migracje: Readonly<Record<number, Migracja>> = MIGRACJE,
  docelowa: number = WERSJA_SCHEMATU,
): Wynik<WynikMigracji, BladMigracji> {
  if (!czyObiekt(dane)) {
    return blad('nie-obiekt', 'Plik nie zawiera projektu (oczekiwano obiektu JSON)');
  }
  const wersja = dane.schemaVersion ?? 0;
  if (typeof wersja !== 'number' || !Number.isInteger(wersja) || wersja < 0) {
    return blad('nieznana-wersja', `Nieznana wersja pliku: ${JSON.stringify(wersja)}`);
  }
  if (wersja > docelowa) {
    return blad(
      'nowsza-wersja',
      `Projekt pochodzi z nowszej wersji aplikacji (schemat ${wersja}, obsługiwany ${docelowa}). Odśwież aplikację.`,
    );
  }
  let biezace: Dane = dane;
  const zastosowane: number[] = [];
  for (let v = wersja; v < docelowa; v++) {
    const migracja = migracje[v];
    if (!migracja) return blad('brak-migracji', `Brak migracji ze schematu ${v} do ${v + 1}`);
    biezace = migracja(biezace);
    zastosowane.push(v);
  }
  return sukces({ dane: biezace, zastosowane });
}
