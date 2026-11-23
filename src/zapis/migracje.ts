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

/** Uzupełnia dach z wersji 2 o pola wersji 3; `size` — rozmiar domu (do kierunku kalenicy). */
function dachNa3(roof: unknown, size: unknown): unknown {
  if (!czyObiekt(roof)) return roof;
  const [w, d] = Array.isArray(size) ? size : [];
  const wzdluzX = !(typeof w === 'number' && typeof d === 'number' && d > w);
  return {
    ...roof,
    ...(roof.type === 'gable' && roof.ridge === undefined && { ridge: wzdluzX ? 'x' : 'y' }),
    ...(roof.type === 'shed' && roof.fall === undefined && { fall: 'S' }),
    ...(roof.windows === undefined && { windows: [] }),
  };
}

const obiektNa3 = (o: unknown) =>
  czyObiekt(o) && czyObiekt(o.roof) ? { ...o, roof: dachNa3(o.roof, o.size) } : o;

/**
 * Wersja 2 → 3 (ADR-013): dach dostaje pola zależne od typu i listę okien dachowych —
 * w obiektach i w operacjach historii (`addObject`, `setRoof`), bo historię też waliduje
 * schemat.
 * - dwuspadowy: kalenica wzdłuż dłuższego boku domu (`ridge` „x”, gdy szerokość ≥ głębokości)
 *   — wcześniej kierunku nie zapisywano. Dla `setRoof` w historii rozmiar bierzemy z obecnego
 *   obiektu o tym `id` (rozmiaru z chwili operacji plik nie zawiera); brak obiektu → „x”;
 * - jednospadowy: spadek w stronę ściany S (jedyna konwencja, jaką da się przyjąć bez danych);
 * - każdy dach: `windows: []`.
 */
function z2na3(dane: Dane): Dane {
  const obiekty = dane.objects;
  const rozmiar = (id: unknown) =>
    Array.isArray(obiekty)
      ? obiekty.find((o: unknown) => czyObiekt(o) && o.id === id && o.size !== undefined)?.size
      : undefined;
  const historia = dane.history;
  return {
    ...dane,
    schemaVersion: 3,
    ...(Array.isArray(obiekty) && { objects: obiekty.map(obiektNa3) }),
    ...(Array.isArray(historia) && {
      history: historia.map((wpis: unknown) => {
        if (!czyObiekt(wpis) || !czyObiekt(wpis.op)) return wpis;
        const op = wpis.op;
        if (op.type === 'addObject')
          return { ...wpis, op: { ...op, object: obiektNa3(op.object) } };
        if (op.type === 'setRoof')
          return { ...wpis, op: { ...op, roof: dachNa3(op.roof, rozmiar(op.id)) } };
        return wpis;
      }),
    }),
  };
}

/**
 * Wersja 3 → 4 (ADR-014): nowe rodzaje obiektów i ich operacje. Plik wersji 3 jest poprawnym
 * plikiem wersji 4 — zmienia się tylko numer, żeby starsza aplikacja zgłosiła „nowsza-wersja”
 * zamiast odrzucić plik z nieznanymi obiektami jako uszkodzony.
 */
function z3na4(dane: Dane): Dane {
  return { ...dane, schemaVersion: 4 };
}

/** Wersja 4 → 5 (ADR-017): wymiary dodane ręcznie — dotąd ich nie było, więc pusta lista. */
function z4na5(dane: Dane): Dane {
  // Plik wersji 4 nie ma wymiarów ręcznych — zawsze pusta lista.
  return { ...dane, schemaVersion: 5, dimensions: [] };
}

/**
 * Wersja 5 → 6 (ADR-019): w historii może wystąpić operacja zbiorcza `batch`. Plik wersji 5
 * jest poprawnym plikiem wersji 6 — zmienia się tylko numer (starsza aplikacja zgłosi
 * „nowsza-wersja” zamiast odrzucić plik z nieznaną operacją jako uszkodzony).
 */
function z5na6(dane: Dane): Dane {
  return { ...dane, schemaVersion: 6 };
}

/** Strona ściany ze schematów 1–6 → numer boku prostokąta (ADR-020). */
const BOK_STRONY: Readonly<Record<string, number>> = { S: 0, E: 1, N: 2, W: 3 };

const naBok = (strona: unknown) =>
  typeof strona === 'string' && strona in BOK_STRONY ? BOK_STRONY[strona] : strona;

/** Liczbowy rozmiar [w, d] albo undefined. */
function rozmiar7(size: unknown): [number, number] | undefined {
  if (!Array.isArray(size)) return undefined;
  const [w, d] = size as unknown[];
  return typeof w === 'number' && typeof d === 'number' ? [w, d] : undefined;
}

/**
 * Otwór na ścianie N lub W: `at` liczony dotąd od narożnika o mniejszej współrzędnej, teraz od
 * początku boku w obiegu przeciwnym do zegara — `at' = długość − at − width`. Bez liczbowych
 * danych albo przy wyniku < 0 — bez zmian (odrzuci to walidacja).
 */
function otworNa7(otwor: unknown, strona: unknown, size: [number, number] | undefined): unknown {
  if (!czyObiekt(otwor) || !size || (strona !== 'N' && strona !== 'W')) return otwor;
  const { at, width } = otwor;
  if (typeof at !== 'number' || typeof width !== 'number') return otwor;
  const nowe = (strona === 'N' ? size[0] : size[1]) - at - width;
  return nowe >= 0 ? { ...otwor, at: nowe } : otwor;
}

function scianaNa7(sciana: unknown, size: [number, number] | undefined): unknown {
  if (!czyObiekt(sciana)) return sciana;
  return {
    ...sciana,
    side: naBok(sciana.side),
    ...(Array.isArray(sciana.openings) && {
      openings: sciana.openings.map((o: unknown) => otworNa7(o, sciana.side, size)),
    }),
  };
}

const dachNa7 = (roof: unknown) =>
  czyObiekt(roof) && roof.type === 'shed' ? { ...roof, fall: naBok(roof.fall) } : roof;

function obiektNa7(o: unknown): unknown {
  if (!czyObiekt(o)) return o;
  const size = rozmiar7(o.size);
  return {
    ...o,
    ...(o.roof !== undefined && { roof: dachNa7(o.roof) }),
    ...(Array.isArray(o.walls) && { walls: o.walls.map((s: unknown) => scianaNa7(s, size)) }),
  };
}

/**
 * Wersja 6 → 7 (ADR-020): ściany numerowane bokami obrysu. W obiektach `walls[].side`
 * S/E/N/W → 0–3, a dla N i W `at` liczony od drugiego końca (`at' = w − at − width` dla N,
 * `d − at − width` dla W) — otwory zostają w tych samych miejscach. Jednospadowy `fall`
 * S/E/N/W → 0–3. Historia: `addObject` jak obiekt, `setOpening` — strona i `at` według
 * obecnego rozmiaru obiektu `objectId` (rozmiaru z chwili operacji plik nie zawiera; obiektu
 * już nie ma — tylko strona), `setRoof` — `fall`, `batch` — te same reguły wewnątrz.
 * `outline` nie powstaje.
 */
function z6na7(dane: Dane): Dane {
  const obiekty = dane.objects;
  const rozmiar = (id: unknown) =>
    Array.isArray(obiekty)
      ? rozmiar7(
          (obiekty.find((o: unknown) => czyObiekt(o) && o.id === id) as Dane | undefined)?.size,
        )
      : undefined;
  const operacjaNa7 = (op: unknown): unknown => {
    if (!czyObiekt(op)) return op;
    switch (op.type) {
      case 'addObject':
        return { ...op, object: obiektNa7(op.object) };
      case 'setOpening':
        return {
          ...op,
          side: naBok(op.side),
          opening: otworNa7(op.opening, op.side, rozmiar(op.objectId)),
        };
      case 'setRoof':
        return { ...op, roof: dachNa7(op.roof) };
      case 'batch':
        return Array.isArray(op.ops) ? { ...op, ops: op.ops.map(operacjaNa7) } : op;
      default:
        return op;
    }
  };
  const historia = dane.history;
  return {
    ...dane,
    schemaVersion: 7,
    ...(Array.isArray(obiekty) && { objects: obiekty.map(obiektNa7) }),
    ...(Array.isArray(historia) && {
      history: historia.map((wpis: unknown) =>
        czyObiekt(wpis) ? { ...wpis, op: operacjaNa7(wpis.op) } : wpis,
      ),
    }),
  };
}

/**
 * Wersja 7 → 8 (ADR-023): nowe typy obiektów — drzewo `tree` i krzew `shrub`. Plik wersji 7
 * jest poprawnym plikiem wersji 8 — zmienia się tylko numer (starsza aplikacja zgłosi
 * „nowsza-wersja” zamiast odrzucić plik z nieznanym obiektem jako uszkodzony).
 */
function z7na8(dane: Dane): Dane {
  return { ...dane, schemaVersion: 8 };
}

/**
 * Wersja 8 → 9 (ADR-028): w historii może wystąpić operacja `setParcel` (import granicy
 * z ULDK). Plik wersji 8 jest poprawnym plikiem wersji 9 — zmienia się tylko numer (starsza
 * aplikacja zgłosi „nowsza-wersja” zamiast odrzucić plik z nieznaną operacją jako uszkodzony).
 */
function z8na9(dane: Dane): Dane {
  return { ...dane, schemaVersion: 9 };
}

/**
 * Wersja 9 → 10 (ADR-030): opcjonalne `site.rules.local` (ustalenia MPZP/WZ) i operacja
 * `setLocalPlan`. Plik wersji 9 jest poprawnym plikiem wersji 10 — zmienia się tylko numer.
 */
function z9na10(dane: Dane): Dane {
  return { ...dane, schemaVersion: 10 };
}

/**
 * Wersja 10 → 11 (ADR-033): opcjonalne `procedures` i `checklist` oraz operacje `setProcedure`,
 * `setChecklistStep`. Plik wersji 10 jest poprawnym plikiem wersji 11 — zmienia się tylko numer.
 */
function z10na11(dane: Dane): Dane {
  return { ...dane, schemaVersion: 11 };
}

/**
 * Wersja 11 → 12 (E8-01): ściana działowa (`partition`) i operacje `setDoor`, `removeDoor`.
 * Plik wersji 11 jest poprawnym plikiem wersji 12 — zmienia się tylko numer.
 */
function z11na12(dane: Dane): Dane {
  return { ...dane, schemaVersion: 12 };
}

/** Wysokość w świetle kondygnacji w schemacie 13 (ADR-039) — stałe zamrożone z migracją. */
const MIN_WYSOKOSCI_KONDYGNACJI_13 = 1800;
const MAKS_WYSOKOSCI_KONDYGNACJI_13 = 6000;

/** Wszystkie identyfikatory (`id` na dowolnej głębokości) — do unikania kolizji. */
function zbierzId(x: unknown, zbior: Set<string>): Set<string> {
  if (Array.isArray(x)) for (const e of x) zbierzId(e, zbior);
  else if (czyObiekt(x)) {
    if (typeof x.id === 'string') zbior.add(x.id);
    for (const v of Object.values(x)) zbierzId(v, zbior);
  }
  return zbior;
}

/**
 * Dom z wersji 12 → 13: grubość ścian 400 mm (dotąd stała sceny), jeden „Parter” o wysokości
 * w świetle równej wysokości ścian (przycięta do 1800…6000 mm — granic schematu 13) i
 * kondygnacja `idParteru` w każdym otworze. Pola już obecne zostają.
 */
function domNa13(dom: Dane, idParteru: string): Dane {
  const wysokosc =
    typeof dom.height === 'number' && Number.isFinite(dom.height)
      ? Math.min(Math.max(dom.height, MIN_WYSOKOSCI_KONDYGNACJI_13), MAKS_WYSOKOSCI_KONDYGNACJI_13)
      : dom.height;
  return {
    ...dom,
    ...(dom.wallThickness === undefined && { wallThickness: 400 }),
    ...(dom.floors === undefined && {
      floors: [
        {
          id: idParteru,
          name: 'Parter',
          kind: 'ground',
          height: wysokosc,
          slab: 0,
          rooms: [],
          stairs: [],
        },
      ],
    }),
    ...(Array.isArray(dom.walls) && {
      walls: dom.walls.map((s: unknown) =>
        czyObiekt(s) && Array.isArray(s.openings)
          ? { ...s, openings: s.openings.map((o: unknown) => otworNa13(o, idParteru)) }
          : s,
      ),
    }),
  };
}

const otworNa13 = (o: unknown, idParteru: string) =>
  czyObiekt(o) && o.floor === undefined ? { ...o, floor: idParteru } : o;

/** Id parteru już zapisanego w domu (dane 13) albo undefined. */
function zapisanyParter(dom: Dane): string | undefined {
  if (!Array.isArray(dom.floors)) return undefined;
  const parter = dom.floors.find((f: unknown) => czyObiekt(f) && f.kind === 'ground') as
    Dane | undefined;
  return typeof parter?.id === 'string' ? parter.id : undefined;
}

/**
 * Wersja 12 → 13 (ADR-039): kondygnacje domu. Każdy dom dostaje `wallThickness: 400` i jedną
 * kondygnację „Parter” (`kind: 'ground'`, `height` = wysokość domu, `slab: 0`) o id
 * „<id domu>-parter” — przy kolizji z innym id w projekcie „-2”, „-3”… (w kolejności obiektów);
 * otwory w ścianach domu dostają `floor` parteru. Ściany działowe — bez `floor` (reguła
 * domyślna; migracja nie liczy geometrii). Historia: `addObject` z domem i `setOpening` na
 * domu (także w `batch`) — te same pola; typ obiektu `setOpening` z `objects`, a gdy obiektu
 * już nie ma — z `addObject` w historii, w ostateczności przyjmujemy dom i „<objectId>-parter”.
 */
function z12na13(dane: Dane): Dane {
  const obiekty = Array.isArray(dane.objects) ? dane.objects : undefined;
  const zajete = zbierzId([dane.objects, dane.dimensions], new Set());
  const parterDomu = new Map<unknown, string>();
  const typObiektu = new Map<unknown, unknown>();
  const noweObiekty = obiekty?.map((o: unknown) => {
    if (!czyObiekt(o)) return o;
    if (!typObiektu.has(o.id)) typObiektu.set(o.id, o.type);
    if (o.type !== 'house') return o;
    let id = zapisanyParter(o);
    if (id === undefined) {
      const baza = `${String(o.id)}-parter`;
      id = baza;
      for (let n = 2; zajete.has(id); n++) id = `${baza}-${n}`;
      zajete.add(id);
    }
    if (!parterDomu.has(o.id)) parterDomu.set(o.id, id);
    return domNa13(o, id);
  });
  const historia = Array.isArray(dane.history) ? dane.history : undefined;
  for (const wpis of historia ?? []) {
    const op = czyObiekt(wpis) ? wpis.op : undefined;
    const dodane = czyObiekt(op)
      ? op.type === 'batch' && Array.isArray(op.ops)
        ? op.ops
        : [op]
      : [];
    for (const d of dodane) {
      if (czyObiekt(d) && d.type === 'addObject' && czyObiekt(d.object)) {
        if (!typObiektu.has(d.object.id)) typObiektu.set(d.object.id, d.object.type);
      }
    }
  }
  const parter = (id: unknown) => parterDomu.get(id) ?? `${String(id)}-parter`;
  const operacjaNa13 = (op: unknown): unknown => {
    if (!czyObiekt(op)) return op;
    switch (op.type) {
      case 'addObject':
        return czyObiekt(op.object) && op.object.type === 'house'
          ? {
              ...op,
              object: domNa13(op.object, zapisanyParter(op.object) ?? parter(op.object.id)),
            }
          : op;
      case 'setOpening': {
        const typ = typObiektu.get(op.objectId) ?? 'house';
        return typ === 'house'
          ? { ...op, opening: otworNa13(op.opening, parter(op.objectId)) }
          : op;
      }
      case 'batch':
        return Array.isArray(op.ops) ? { ...op, ops: op.ops.map(operacjaNa13) } : op;
      default:
        return op;
    }
  };
  return {
    ...dane,
    schemaVersion: 13,
    ...(noweObiekty && { objects: noweObiekty }),
    ...(historia && {
      history: historia.map((wpis: unknown) =>
        czyObiekt(wpis) ? { ...wpis, op: operacjaNa13(wpis.op) } : wpis,
      ),
    }),
  };
}

/** Dom z wersji 13 → 14: każda kondygnacja dostaje pustą listę mebli. Pola już obecne zostają. */
function domNa14(dom: unknown): unknown {
  if (!czyObiekt(dom) || dom.type !== 'house' || !Array.isArray(dom.floors)) return dom;
  return {
    ...dom,
    floors: dom.floors.map((f: unknown) =>
      czyObiekt(f) && f.furniture === undefined ? { ...f, furniture: [] } : f,
    ),
  };
}

/**
 * Wersja 13 → 14 (ADR-040): meble w kondygnacjach domu. Każda kondygnacja każdego domu dostaje
 * `furniture: []`; `interiorStyle` nie powstaje (brak = jak w v13). Historia: `addObject`
 * z domem (także w `batch`) — to samo; `setFloor` bez zmian (meble pominięte w operacji).
 */
function z13na14(dane: Dane): Dane {
  const operacjaNa14 = (op: unknown): unknown => {
    if (!czyObiekt(op)) return op;
    if (op.type === 'addObject') {
      const object = domNa14(op.object);
      return object === op.object ? op : { ...op, object };
    }
    if (op.type === 'batch' && Array.isArray(op.ops))
      return { ...op, ops: op.ops.map(operacjaNa14) };
    return op;
  };
  return {
    ...dane,
    schemaVersion: 14,
    ...(Array.isArray(dane.objects) && { objects: dane.objects.map(domNa14) }),
    ...(Array.isArray(dane.history) && {
      history: dane.history.map((wpis: unknown) =>
        czyObiekt(wpis) ? { ...wpis, op: operacjaNa14(wpis.op) } : wpis,
      ),
    }),
  };
}

/**
 * Wersja 14 → 15 (ADR-041): opcjonalny stan budowy `construction` (brak = brak planu). Plik
 * wersji 14 jest poprawnym plikiem wersji 15 — zmienia się tylko numer, historia bez zmian.
 */
function z14na15(dane: Dane): Dane {
  return { ...dane, schemaVersion: 15 };
}

/**
 * Wersja 15 → 16 (ADR-042): opcjonalny kosztorys `costs` (brak = brak kosztorysu). Plik
 * wersji 15 jest poprawnym plikiem wersji 16 — zmienia się tylko numer, historia bez zmian.
 */
function z15na16(dane: Dane): Dane {
  return { ...dane, schemaVersion: 16 };
}

/**
 * Wersja 16 → 17 (ADR-047): opcjonalna baza cen w kosztorysie (`costs.shops`, `quotes`,
 * `purchases`, `CenaUzytkownika.quoteId`). Plik wersji 16 jest poprawnym plikiem wersji 17 —
 * zmienia się tylko numer, historia bez zmian.
 */
function z16na17(dane: Dane): Dane {
  return { ...dane, schemaVersion: 17 };
}

/**
 * Wersja 17 → 18 (ADR-049 p. 9, ADR-050 p. 9): opcjonalne `checks` (stan list kontrolnych),
 * `info` (dane projektu) i `checkItemId` w wydatkach i pozycjach własnych. Plik wersji 17 jest
 * poprawnym plikiem wersji 18 — zmienia się tylko numer, historia bez zmian.
 */
function z17na18(dane: Dane): Dane {
  return { ...dane, schemaVersion: 18 };
}

/**
 * Wersja 18 → 19 (ADR-051 p. 2): opcjonalne transze, kredyt i zmiany w `costs`, przerwy i rezerwa
 * w `construction`, protokoły, powtarzanie i okresy w stanie punktów, `energy`. Plik wersji 18
 * jest poprawnym plikiem wersji 19 — zmienia się tylko numer, historia bez zmian.
 */
function z18na19(dane: Dane): Dane {
  return { ...dane, schemaVersion: 19 };
}

export const MIGRACJE: Readonly<Record<number, Migracja>> = {
  0: z0na1,
  1: z1na2,
  2: z2na3,
  3: z3na4,
  4: z4na5,
  5: z5na6,
  6: z6na7,
  7: z7na8,
  8: z8na9,
  9: z9na10,
  10: z10na11,
  11: z11na12,
  12: z12na13,
  13: z13na14,
  14: z14na15,
  15: z15na16,
  16: z16na17,
  17: z17na18,
  18: z18na19,
};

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
