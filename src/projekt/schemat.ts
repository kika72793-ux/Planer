import { z } from 'zod';
import { czyProsty } from '@/geometria/wielokat';
import { MAKS_WSPOLRZEDNA, PELNY_KAT } from '@/wspolne/jednostki';
import { bledyOkienDachowych } from './dach';
import { dlugoscSciany } from './sciany';

/**
 * Schemat pliku projektu (docs/DECYZJE.md: ADR-001, ADR-002, ADR-004).
 *
 * Konwencje:
 * - wszystkie długości to liczby całkowite w milimetrach, kąty — w setnych stopnia;
 * - lokalny układ działki: x w prawo, y w górę, początek w pierwszym narożniku granicy;
 *   `site.north` to kąt od osi +y do północy geograficznej, zgodnie z ruchem wskazówek zegara;
 * - `pos` obiektu to jego lokalny narożnik (0, 0) — obiekt obraca się o `rot` wokół tego
 *   punktu (przeciwnie do ruchu wskazówek zegara);
 * - ściany domu w układzie lokalnym: S (y = 0), E (x = szerokość), N (y = głębokość),
 *   W (x = 0); `at` otworu mierzymy od narożnika o mniejszej współrzędnej.
 */

z.config(z.locales.pl());

/**
 * Historia wersji schematu (migracje: src/zapis/migracje.ts):
 * - 1 — długości w mm, kąty w setnych stopnia;
 * - 2 — w historii mogą wystąpić operacje insertVertex, removeVertex (E1-06) i setRoad (E1-07);
 * - 3 — dach: kierunek kalenicy (`ridge`, dwuspadowy), spadek (`fall`, jednospadowy) i okna
 *   dachowe (`windows`) — E2-02, ADR-013.
 */
export const WERSJA_SCHEMATU = 3;

const mm = z.int();
/** Współrzędna w lokalnym układzie działki (ADR-009: |x| ≤ 10 km). */
const wspolrzedna = z.int().min(-MAKS_WSPOLRZEDNA).max(MAKS_WSPOLRZEDNA);
const mmDodatnie = z.int().positive().max(MAKS_WSPOLRZEDNA);
const mmNieujemne = z.int().nonnegative();
const kat = z
  .int()
  .min(0)
  .max(PELNY_KAT - 1);
const nachylenieDachu = z.int().min(0).max(8999);

export const PunktSchemat = z.tuple([wspolrzedna, wspolrzedna]);
/** Punkt w układzie państwowym EPSG:2180 (mm) — bez limitu lokalnego. */
const Punkt2180Schemat = z.tuple([mm, mm]);
export const IdSchemat = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Identyfikator: małe litery, cyfry i myślniki');

export const StronaScianySchemat = z.enum(['N', 'E', 'S', 'W']);

export const OtworSchemat = z.strictObject({
  id: IdSchemat,
  kind: z.enum(['window', 'door']),
  /** Odległość od narożnika ściany do krawędzi otworu. */
  at: mmNieujemne,
  width: mmDodatnie,
  height: mmDodatnie.optional(),
  /** Wysokość dolnej krawędzi otworu nad terenem (parapet). */
  sill: mmNieujemne.optional(),
});

export const ScianaSchemat = z.strictObject({
  side: StronaScianySchemat,
  openings: z.array(OtworSchemat),
});

/**
 * Okno dachowe (E2-02): prostokąt w **rzucie** w układzie lokalnym domu — `pos` to narożnik
 * o najmniejszych współrzędnych, `size` wymiary rzutu (mm). Musi leżeć w całości na jednej
 * połaci (src/projekt/dach.ts). Na dachu płaskim — świetlik.
 */
export const OknoDachoweSchemat = z.strictObject({
  id: IdSchemat,
  pos: PunktSchemat,
  size: z.tuple([mmDodatnie, mmDodatnie]),
});

const wspolneDachu = {
  pitch: nachylenieDachu,
  /** Wysięg okapu poza ściany (poziomo, mm) — jednakowy z każdej strony. */
  overhang: mmNieujemne,
  windows: z.array(OknoDachoweSchemat),
};

/**
 * Dach (ADR-013). Kalenica dachu czterospadowego biegnie wzdłuż dłuższego boku obrysu okapu
 * (przy kwadracie — dach namiotowy), więc nie ma osobnego pola.
 */
export const DachSchemat = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('flat'), ...wspolneDachu }),
  /** Jednospadowy: `fall` — ściana, w stronę której dach opada (tam jest okap dolny). */
  z.strictObject({ type: z.literal('shed'), fall: StronaScianySchemat, ...wspolneDachu }),
  /** Dwuspadowy: `ridge` — oś lokalna, wzdłuż której biegnie kalenica (x: połacie S i N). */
  z.strictObject({ type: z.literal('gable'), ridge: z.enum(['x', 'y']), ...wspolneDachu }),
  z.strictObject({ type: z.literal('hip'), ...wspolneDachu }),
]);

export const DomSchemat = z
  .strictObject({
    id: IdSchemat,
    type: z.literal('house'),
    pos: PunktSchemat,
    rot: kat,
    size: z.tuple([mmDodatnie, mmDodatnie]),
    height: mmDodatnie,
    roof: DachSchemat,
    walls: z.array(ScianaSchemat),
  })
  .superRefine((dom, ctx) => {
    const strony = new Set<string>();
    const idOtworow = new Set<string>();
    dom.walls.forEach((sciana, i) => {
      if (strony.has(sciana.side)) {
        ctx.addIssue({
          code: 'custom',
          message: `Ściana ${sciana.side} występuje dwa razy`,
          path: ['walls', i, 'side'],
        });
      }
      strony.add(sciana.side);
      const dlugosc = dlugoscSciany(dom.size, sciana.side);
      const posortowane = sciana.openings.map((o, j) => ({ o, j })).sort((a, b) => a.o.at - b.o.at);
      let koniecPoprzedniego = -1;
      for (const { o, j } of posortowane) {
        const sciezka = ['walls', i, 'openings', j];
        if (idOtworow.has(o.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Powtórzony identyfikator otworu „${o.id}”`,
            path: [...sciezka, 'id'],
          });
        }
        idOtworow.add(o.id);
        if (o.at + o.width > dlugosc) {
          ctx.addIssue({
            code: 'custom',
            message: `Otwór wychodzi poza ścianę ${sciana.side} (długość ${dlugosc} mm)`,
            path: [...sciezka, 'width'],
          });
        }
        if (o.at < koniecPoprzedniego) {
          ctx.addIssue({
            code: 'custom',
            message: 'Otwory na ścianie nachodzą na siebie',
            path: [...sciezka, 'at'],
          });
        }
        koniecPoprzedniego = Math.max(koniecPoprzedniego, o.at + o.width);
        if ((o.sill ?? 0) + (o.height ?? 0) > dom.height) {
          ctx.addIssue({
            code: 'custom',
            message: 'Otwór jest wyższy niż ściana',
            path: [...sciezka, 'height'],
          });
        }
      }
    });
    // Okna dachowe: identyfikatory wspólne z otworami w ścianach (jeden dom — jedna przestrzeń
    // nazw), każde w całości na jednej połaci.
    dom.roof.windows.forEach((okno, j) => {
      const sciezka = ['roof', 'windows', j];
      if (idOtworow.has(okno.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzony identyfikator otworu „${okno.id}”`,
          path: [...sciezka, 'id'],
        });
      }
      idOtworow.add(okno.id);
    });
    for (const { indeks, komunikat } of bledyOkienDachowych(dom)) {
      ctx.addIssue({ code: 'custom', message: komunikat, path: ['roof', 'windows', indeks] });
    }
  });

export const ObiektSchemat = z.discriminatedUnion('type', [DomSchemat]);

export const ZasadyDzialkiSchemat = z.strictObject({
  /** Zestaw reguł, np. „WT-2024”. */
  preset: z.string().min(1),
  /** Nadpisania progów z MPZP/WZ: identyfikator reguły → próg w mm. */
  overrides: z.record(z.string(), mm),
});

export const DzialkaSchemat = z
  .strictObject({
    source: z.enum(['demo', 'manual', 'uldk']),
    /** Identyfikator działki z ewidencji (TERYT), np. „141201_1.0001.4769”. */
    parcelId: z.string().min(1).optional(),
    /** Położenie lokalnego punktu (0, 0) w EPSG:2180, w mm. */
    origin2180: Punkt2180Schemat.optional(),
    boundary: z.array(PunktSchemat).min(3),
    north: kat,
    /** Indeks boku granicy (od wierzchołka `edge` do następnego) przy drodze. */
    road: z.strictObject({ edge: z.int().nonnegative() }).optional(),
    rules: ZasadyDzialkiSchemat,
  })
  .superRefine((dzialka, ctx) => {
    const n = dzialka.boundary.length;
    let powtorzone = false;
    dzialka.boundary.forEach(([x, y], i) => {
      const [nx, ny] = dzialka.boundary[(i + 1) % n] ?? [x, y];
      if (x === nx && y === ny) {
        powtorzone = true;
        ctx.addIssue({
          code: 'custom',
          message: 'Dwa kolejne wierzchołki granicy są w tym samym miejscu',
          path: ['boundary', (i + 1) % n],
        });
      }
    });
    // Powtórzone sąsiednie wierzchołki zgłasza pętla wyżej — tu tylko pozostałe przypadki.
    if (n >= 3 && !powtorzone && !czyProsty(dzialka.boundary)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Granica działki przecina się sama ze sobą albo ma zerowe pole',
        path: ['boundary'],
      });
    }
    if (dzialka.road && dzialka.road.edge >= n) {
      ctx.addIssue({
        code: 'custom',
        message: `Działka ma ${n} boków — nie ma boku ${dzialka.road.edge}`,
        path: ['road', 'edge'],
      });
    }
    if (dzialka.source === 'uldk' && (!dzialka.parcelId || !dzialka.origin2180)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Działka z ULDK musi mieć parcelId i origin2180',
        path: ['source'],
      });
    }
  });

const ObiektIdSchemat = z.strictObject({ id: IdSchemat });

/** Operacje zmieniające projekt — jedyna droga zmiany danych (ADR-005). */
export const OperacjaSchemat = z.discriminatedUnion('type', [
  ObiektIdSchemat.extend({ type: z.literal('move'), to: PunktSchemat }),
  ObiektIdSchemat.extend({ type: z.literal('rotate'), rot: kat }),
  ObiektIdSchemat.extend({ type: z.literal('resize'), size: z.tuple([mmDodatnie, mmDodatnie]) }),
  ObiektIdSchemat.extend({ type: z.literal('setHeight'), height: mmDodatnie }),
  ObiektIdSchemat.extend({ type: z.literal('setRoof'), roof: DachSchemat }),
  ObiektIdSchemat.extend({ type: z.literal('removeObject') }),
  z.strictObject({ type: z.literal('addObject'), object: ObiektSchemat }),
  z.strictObject({
    type: z.literal('setOpening'),
    objectId: IdSchemat,
    side: StronaScianySchemat,
    opening: OtworSchemat,
  }),
  z.strictObject({ type: z.literal('removeOpening'), objectId: IdSchemat, openingId: IdSchemat }),
  z.strictObject({
    type: z.literal('setVertex'),
    index: z.int().nonnegative(),
    point: PunktSchemat,
  }),
  /** Wstawia wierzchołek na pozycji `index` (dzieli bok index − 1). */
  z.strictObject({
    type: z.literal('insertVertex'),
    index: z.int().positive(),
    point: PunktSchemat,
  }),
  /** Usuwa wierzchołek (scala dwa sąsiednie boki); granica musi zachować 3 wierzchołki. */
  z.strictObject({ type: z.literal('removeVertex'), index: z.int().nonnegative() }),
  /** Nowa granica; wskazanie drogi znika — boki nowej granicy nie odpowiadają starym. */
  z.strictObject({
    type: z.literal('setBoundary'),
    boundary: z.array(PunktSchemat).min(3),
  }),
  /** Bok od drogi (numer boku granicy) albo null — działka bez wskazanej drogi. */
  z.strictObject({ type: z.literal('setRoad'), edge: z.int().nonnegative().nullable() }),
]);

export const WpisHistoriiSchemat = z.strictObject({
  op: OperacjaSchemat,
  time: z.iso.datetime(),
});

export const ProjektSchemat = z
  .strictObject({
    schemaVersion: z.literal(WERSJA_SCHEMATU),
    units: z.literal('mm'),
    site: DzialkaSchemat,
    objects: z.array(ObiektSchemat),
    history: z.array(WpisHistoriiSchemat),
  })
  .superRefine((projekt, ctx) => {
    const id = new Set<string>();
    projekt.objects.forEach((o, i) => {
      if (id.has(o.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzony identyfikator obiektu „${o.id}”`,
          path: ['objects', i, 'id'],
        });
      }
      id.add(o.id);
    });
  });

export type Punkt = z.infer<typeof PunktSchemat>;
export type StronaSciany = z.infer<typeof StronaScianySchemat>;
export type Otwor = z.infer<typeof OtworSchemat>;
export type Sciana = z.infer<typeof ScianaSchemat>;
export type Dach = z.infer<typeof DachSchemat>;
export type Dom = z.infer<typeof DomSchemat>;
export type Obiekt = z.infer<typeof ObiektSchemat>;
export type Dzialka = z.infer<typeof DzialkaSchemat>;
export type Operacja = z.infer<typeof OperacjaSchemat>;
export type WpisHistorii = z.infer<typeof WpisHistoriiSchemat>;
export type Projekt = z.infer<typeof ProjektSchemat>;

/** Zamienia błędy Zod na czytelne komunikaty ze ścieżką pola, np. „site.boundary[1][0]: …”. */
export function opiszBledy(blad: z.ZodError): string[] {
  return blad.issues.map((problem) => {
    const sciezka = problem.path
      .map((s, i) => (typeof s === 'number' ? `[${s}]` : `${i === 0 ? '' : '.'}${String(s)}`))
      .join('');
    return sciezka ? `${sciezka}: ${problem.message}` : problem.message;
  });
}
