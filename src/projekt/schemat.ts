import * as z from 'zod/mini';
import { czyProsty } from '@/geometria/wielokat';
import { MAKS_WSPOLRZEDNA, PELNY_KAT, TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import { bledyDachu } from './dach';
import {
  MAKS_KONDYGNACJI,
  MIN_KONDYGNACJI,
  poziomyKondygnacji,
  RANGA_KONDYGNACJI,
  type RodzajKondygnacji,
} from './kondygnacje';
import { bledyObrysu, MAKS_BOKOW_OBRYSU, obrysLokalny } from './obrys';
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
 * - budynek ze ścianami może mieć obrys wielokątny `outline` (układ lokalny, obieg przeciwny
 *   do ruchu wskazówek zegara, `size` = obwiednia); brak — prostokąt `size` (ADR-020);
 * - ściana k to bok obrysu od wierzchołka k do k + 1 (prostokąt: 0 = S, 1 = E, 2 = N, 3 = W);
 *   `at` otworu mierzymy od początku boku — od lewego narożnika, patrząc z zewnątrz.
 */

// `jitless`: bez próby `new Function` (E23-07) — CSP bez `'unsafe-eval'` zgłaszałaby ją jako naruszenie.
// Pomiar: walidacja wzorców tak samo szybka jak z JIT (patrz DZIENNIK E23-07).
z.config({ ...z.locales.pl(), jitless: true });

/**
 * Historia wersji schematu (migracje: src/zapis/migracje.ts):
 * - 1 — długości w mm, kąty w setnych stopnia;
 * - 2 — w historii mogą wystąpić operacje insertVertex, removeVertex (E1-06) i setRoad (E1-07);
 * - 3 — dach: kierunek kalenicy (`ridge`, dwuspadowy), spadek (`fall`, jednospadowy) i okna
 *   dachowe (`windows`) — E2-02, ADR-013;
 * - 4 — pozostałe obiekty (garaż, budynek gospodarczy, wiata, altana, taras, podjazd, miejsce
 *   postojowe, szambo, studnia, ogrodzenie) i ich operacje — E2-03, ADR-014;
 * - 5 — wymiary dodane ręcznie (`dimensions`) i ich operacje — E2-07, ADR-017;
 * - 6 — operacja zbiorcza `batch` w historii — E2-09, ADR-019;
 * - 7 — obrys wielokątny budynku (`outline`), ściany numerowane bokami (`walls[].side`
 *   0…n−1, `at` od początku boku w obiegu przeciwnym do zegara), `roof.fall` jako numer boku,
 *   operacja `setOutline` — E2-11, ADR-020;
 * - 8 — zieleń (`tree`, `shrub`) — E3-03, ADR-023;
 * - 9 — operacja `setParcel` (granica z ULDK: `boundary`, `parcelId`, `origin2180`, `north`
 *   jedną zmianą) — E4-02, ADR-028;
 * - 10 — ustalenia planu miejscowego / decyzji WZ (`site.rules.local`, opcjonalne) i operacja
 *   `setLocalPlan` — E4-08, ADR-030;
 * - 11 — wybrane procedury obiektów (`procedures`) i postęp listy kontrolnej (`checklist`),
 *   oba opcjonalne; operacje `setProcedure`, `setChecklistStep` — E4-09, ADR-033;
 * - 12 — ściana działowa (`partition`: łamana `points`, `thickness`, `height`, drzwi `doors`)
 *   i operacje `setDoor`, `removeDoor`; `setFencePath` działa też na ścianie działowej — E8-01;
 * - 13 — kondygnacje domu (`floors` z nadpisaniami pomieszczeń `rooms` i schodami `stairs`),
 *   grubość ścian zewnętrznych domu (`wallThickness`), kondygnacja otworu w ścianie domu
 *   (`opening.floor`) i ściany działowej (`partition.floor`), zawiasy i kierunek otwierania
 *   drzwi (`hinge`, `swing`) — E13-01a, ADR-039;
 * - 14 — meble w kondygnacjach domu (`floors[].furniture`, obowiązkowa tablica, układ lokalny
 *   domu, id we wspólnej przestrzeni nazw domu) i styl wnętrza domu (`interiorStyle`,
 *   opcjonalny) — E15-01a, ADR-040; operacje `setFurniture`, `removeFurniture`,
 *   `setInteriorStyle` — E15-01b (ta sama wersja: etap 15 ma jedno podbicie schematu);
 * - 15 — stan budowy (`construction`, opcjonalny: kroki procesu z datami i statusem, wykonawcy,
 *   wpisy notatnika budowy z id zdjęć — zdjęcia poza plikiem) — E16-01a, ADR-041; operacje
 *   planu budowy, kroków, wykonawców i notatnika — E16-01b (ta sama wersja);
 * - 16 — kosztorys i wydatki (`costs`, opcjonalny: cennik i region, nadpisania cen, stawki VAT,
 *   warianty, budżety etapów, założenia fundamentu, pozycje własne, wydatki z id skanów; kwoty
 *   w groszach) — E17-01a, ADR-042; operacje kosztorysu — E17-01b (ta sama wersja);
 * - 17 — baza cen w kosztorysie (`costs.shops`, `costs.quotes`, `costs.purchases`, wszystkie
 *   opcjonalne; `CenaUzytkownika.quoteId`; kwoty w groszach) — E18-01a, ADR-047;
 * - 18 — stan list kontrolnych budowy (`checks`: odhaczenia punktów z danych i punkty własne),
 *   dane projektu (`info`: nazwa, inwestor, adres, autor, rewizja) i `checkItemId` w wydatkach
 *   i pozycjach własnych — wszystko opcjonalne — E21-02a, ADR-049 p. 9, ADR-050 p. 9;
 * - 19 — budowa dla profesjonalisty (`costs.tranches/loan/changes`, `construction.gaps/weatherReserve`,
 *   `checks.state[*].protocols/repeat/period`, `energy.partitions`) — wszystko opcjonalne —
 *   E22-02a, ADR-051 p. 2.
 */
export const WERSJA_SCHEMATU = 19;

/**
 * Zgodność wsteczna z klasycznym Zod (E23-00): `zod/mini` nie ma `.unwrap()` na opcjonalnym polu
 * ani `.options` na unii rozróżnianej — używają ich moduły i testy spoza startu.
 */
const opcjonalneZUnwrap = <T extends z.core.SomeType>(s: T) =>
  Object.assign(z.optional(s), { unwrap: () => s });
/** `.value` literału (klasyczny Zod je ma) — testy odczytują nim nazwy typów. */
const literal = <const T extends string | number>(wartosc: T) =>
  Object.assign(z.literal(wartosc), { value: wartosc });
const zOpcjami = <T extends z.ZodMiniDiscriminatedUnion>(s: T) =>
  Object.assign(s, { options: s._zod.def.options as T['_zod']['def']['options'] });

/**
 * Obiekt ścisły z parserem JIT (E23-00): `z.strictObject` z `zod/mini` używa wolniejszego parsera
 * bez kompilacji (+40 % czasu walidacji projektu — walidujemy cały projekt po każdej operacji),
 * a klasyczny `zod` — `$ZodObjectJIT`. Ten sam kod walidacji i te same komunikaty, bez reszty
 * klasycznej warstwy (`toJSONSchema`, metody łańcuchowe). `$ZodObjectJIT` przełącza się na zwykły
 * parser tam, gdzie nie wolno `new Function` (np. CSP bez `unsafe-eval`).
 */
// Bez adnotacji TypeScript odrzuca wywołanie funkcji z `asserts`.
const initMini: (inst: z.ZodMiniType, def: z.core.$ZodTypeDef) => void = z.ZodMiniType.init;
const ObiektJit: z.core.$constructor<z.ZodMiniObject> = z.core.$constructor(
  'ObiektJit',
  (inst, def) => {
    z.core.$ZodObjectJIT.init(inst, def as z.core.$ZodObjectDef);
    initMini(inst, def);
    z.core.util.installLazyProp(inst, 'shape', (self) => self._zod.def.shape, false);
  },
);
const strictObject = <T extends z.core.$ZodLooseShape>(shape: T) =>
  new ObiektJit({
    type: 'object',
    shape,
    catchall: z.never(),
  } as never) as unknown as z.ZodMiniObject<z.core.util.Writeable<T>, z.core.$strict>;

const mm = z.int();
/** Współrzędna w lokalnym układzie działki (ADR-009: |x| ≤ 10 km). */
const wspolrzedna = z.int().check(z.minimum(-MAKS_WSPOLRZEDNA), z.maximum(MAKS_WSPOLRZEDNA));
const mmDodatnie = z.int().check(z.positive(), z.maximum(MAKS_WSPOLRZEDNA));
const mmNieujemne = z.int().check(z.nonnegative());
const kat = z.int().check(z.minimum(0), z.maximum(PELNY_KAT - 1));
const nachylenieDachu = z.int().check(z.minimum(0), z.maximum(8999));

export const PunktSchemat = z.tuple([wspolrzedna, wspolrzedna]);
/** Punkt w układzie państwowym EPSG:2180 (mm) — bez limitu lokalnego. */
export const Punkt2180Schemat = z.tuple([mm, mm]);
export const IdSchemat = z
  .string()
  .check(z.regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Identyfikator: małe litery, cyfry i myślniki'));

/** Wierzchołek obrysu budynku w układzie lokalnym (ADR-020): 0…MAKS_WSPOLRZEDNA. */
const PunktObrysuSchemat = z.tuple([
  z.int().check(z.minimum(0), z.maximum(MAKS_WSPOLRZEDNA)),
  z.int().check(z.minimum(0), z.maximum(MAKS_WSPOLRZEDNA)),
]);
const ObrysSchemat = z
  .array(PunktObrysuSchemat)
  .check(z.minLength(3), z.maxLength(MAKS_BOKOW_OBRYSU));

/** Numer boku obrysu (ściany) albo rzutu (spadek dachu): 0…n−1. */
const NumerBokuSchemat = z.int().check(z.minimum(0), z.maximum(MAKS_BOKOW_OBRYSU - 1));

/**
 * Skrzydło drzwi (ADR-039): `hinge` i `swing` tylko w drzwiach i tylko razem (brak obu —
 * przerwa bez skrzydła).
 */
function walidujSkrzydlo(
  o: { hinge?: string | undefined; swing?: string | undefined },
  drzwi: boolean,
  ctx: z.core.$RefinementCtx,
) {
  const jest = o.hinge !== undefined || o.swing !== undefined;
  if (jest && !drzwi) {
    ctx.addIssue({
      code: 'custom',
      message: 'Zawiasy i kierunek otwierania mają tylko drzwi',
      path: [o.hinge !== undefined ? 'hinge' : 'swing'],
    });
  } else if (jest && (o.hinge === undefined || o.swing === undefined)) {
    ctx.addIssue({
      code: 'custom',
      message: 'Drzwi: podaj zawiasy i kierunek otwierania razem albo żadne z nich',
      path: [o.hinge === undefined ? 'hinge' : 'swing'],
    });
  }
}

export const OtworSchemat = strictObject({
  id: IdSchemat,
  kind: z.enum(['window', 'door']),
  /** Odległość od początku ściany (lewy narożnik z zewnątrz) do krawędzi otworu. */
  at: mmNieujemne,
  width: mmDodatnie,
  height: z.optional(mmDodatnie),
  /**
   * Wysokość dolnej krawędzi otworu nad posadzką kondygnacji (parapet); dla parteru — nad
   * terenem (ADR-039).
   */
  sill: z.optional(mmNieujemne),
  /** Kondygnacja domu (id z `floors`) — obowiązkowa w domu, w garażu i budynku gospodarczym brak (od schematu 13). */
  floor: z.optional(IdSchemat),
  /** Drzwi: zawiasy przy początku albo końcu otworu wzdłuż ściany (od schematu 13). */
  hinge: z.optional(z.enum(['start', 'end'])),
  /** Drzwi: otwierane do wnętrza albo na zewnątrz (od schematu 13). */
  swing: z.optional(z.enum(['in', 'out'])),
}).check(z.superRefine((o, ctx) => walidujSkrzydlo(o, o.kind === 'door', ctx)));

export const ScianaSchemat = strictObject({
  /** Numer boku obrysu (ADR-020). */
  side: NumerBokuSchemat,
  openings: z.array(OtworSchemat),
});

/**
 * Okno dachowe (E2-02): prostokąt w **rzucie** w układzie lokalnym domu — `pos` to narożnik
 * o najmniejszych współrzędnych, `size` wymiary rzutu (mm). Musi leżeć w całości na jednej
 * połaci (src/projekt/dach.ts). Na dachu płaskim — świetlik.
 */
export const OknoDachoweSchemat = strictObject({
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
export const DachSchemat = zOpcjami(
  z.discriminatedUnion('type', [
    strictObject({ type: literal('flat'), ...wspolneDachu }),
    /**
     * Jednospadowy: `fall` — numer boku rzutu (ściany skrajnej), w stronę którego dach opada
     * (tam jest okap dolny); prostokąt: 0 = S, 1 = E, 2 = N, 3 = W.
     */
    strictObject({ type: literal('shed'), fall: NumerBokuSchemat, ...wspolneDachu }),
    /** Dwuspadowy: `ridge` — oś lokalna, wzdłuż której biegnie kalenica (x: połacie S i N). */
    strictObject({ type: literal('gable'), ridge: z.enum(['x', 'y']), ...wspolneDachu }),
    strictObject({ type: literal('hip'), ...wspolneDachu }),
  ]),
);

/** Pola wspólne obiektów prostokątnych: narożnik lokalny (0, 0) w `pos`, obrót, rozmiar (ADR-004). */
const prostokatny = {
  id: IdSchemat,
  pos: PunktSchemat,
  rot: kat,
  size: z.tuple([mmDodatnie, mmDodatnie]),
};

type BudynekDoWalidacji = {
  size: [number, number];
  outline?: [number, number][] | undefined;
  height: number;
  walls: z.infer<typeof ScianaSchemat>[];
  /** Tylko dom (od schematu 13); brak — otwory bez kondygnacji. */
  floors?: { id: string; kind: RodzajKondygnacji; height: number; slab: number }[];
};
type ObiektZDachemDoWalidacji = Parameters<typeof bledyDachu>[0];

/**
 * Otwory w ścianach: ściana istnieje (numer < liczby boków), w obrębie ściany (długość
 * rzeczywista — z tolerancją obliczeń, ADR-009), bez nachodzenia w obrębie kondygnacji, nie
 * wyżej niż ściana (dom: poziom kondygnacji + parapet + wysokość ≤ `height`), unikalne id.
 * Dom: każdy otwór na istniejącej kondygnacji; garaż, budynek gospodarczy: bez kondygnacji.
 */
function walidujSciany(
  dom: BudynekDoWalidacji,
  ctx: z.core.$RefinementCtx,
  idOtworow: Set<string>,
) {
  const strony = new Set<number>();
  const n = obrysLokalny(dom).length;
  const poziomy = dom.floors ? poziomyKondygnacji(dom.floors) : [];
  const poziom = new Map(dom.floors?.map((f, i) => [f.id, poziomy[i] ?? 0]));
  dom.walls.forEach((sciana, i) => {
    if (strony.has(sciana.side)) {
      ctx.addIssue({
        code: 'custom',
        message: `Ściana ${sciana.side} występuje dwa razy`,
        path: ['walls', i, 'side'],
      });
    }
    strony.add(sciana.side);
    if (sciana.side >= n) {
      ctx.addIssue({
        code: 'custom',
        message: `Nie ma ściany ${sciana.side} (liczba ścian budynku: ${n})`,
        path: ['walls', i, 'side'],
      });
      return;
    }
    const dlugosc = dlugoscSciany(dom, sciana.side);
    const posortowane = sciana.openings.map((o, j) => ({ o, j })).sort((a, b) => a.o.at - b.o.at);
    // Nachodzenie sprawdzamy w parze (ściana, kondygnacja) — ADR-039.
    const koniecPoprzedniego = new Map<string | undefined, number>();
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
      if (dom.floors && o.floor === undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Otwór w ścianie domu musi mieć kondygnację',
          path: [...sciezka, 'floor'],
        });
      } else if (dom.floors && o.floor !== undefined && !poziom.has(o.floor)) {
        ctx.addIssue({
          code: 'custom',
          message: `Dom nie ma kondygnacji „${o.floor}”`,
          path: [...sciezka, 'floor'],
        });
      } else if (!dom.floors && o.floor !== undefined) {
        ctx.addIssue({
          code: 'custom',
          message: 'Kondygnacje ma tylko dom — otwór w tym budynku nie ma kondygnacji',
          path: [...sciezka, 'floor'],
        });
      }
      if (o.at + o.width > dlugosc + TOLERANCJA_OBLICZEN) {
        ctx.addIssue({
          code: 'custom',
          message: `Otwór wychodzi poza ścianę ${sciana.side} (długość ${Math.floor(dlugosc + TOLERANCJA_OBLICZEN)} mm)`,
          path: [...sciezka, 'width'],
        });
      }
      if (o.at < (koniecPoprzedniego.get(o.floor) ?? -1)) {
        ctx.addIssue({
          code: 'custom',
          message: 'Otwory na ścianie nachodzą na siebie',
          path: [...sciezka, 'at'],
        });
      }
      koniecPoprzedniego.set(
        o.floor,
        Math.max(koniecPoprzedniego.get(o.floor) ?? -1, o.at + o.width),
      );
      const odTerenu = o.floor === undefined ? 0 : (poziom.get(o.floor) ?? 0);
      if (odTerenu + (o.sill ?? 0) + (o.height ?? 0) > dom.height) {
        ctx.addIssue({
          code: 'custom',
          message: 'Otwór jest wyższy niż ściana',
          path: [...sciezka, 'height'],
        });
      }
    }
  });
}

/**
 * Dach: okna dachowe z id unikalnymi w obiekcie, każde w całości na jednej połaci (ADR-013);
 * dach zgodny z obrysem — typ, spadek, okap (ADR-020).
 */
function walidujDach(
  dom: ObiektZDachemDoWalidacji,
  ctx: z.core.$RefinementCtx,
  idOtworow: Set<string>,
) {
  // Okna dachowe: identyfikatory wspólne z otworami w ścianach (jeden budynek — jedna
  // przestrzeń nazw), każde w całości na jednej połaci.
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
  for (const { sciezka, komunikat } of bledyDachu(dom)) {
    ctx.addIssue({ code: 'custom', message: komunikat, path: sciezka });
  }
}

/** Nazwa kondygnacji albo pomieszczenia: 1…40 znaków, nie same odstępy. */
const NazwaSchemat = z.string().check(z.maxLength(40), z.regex(/\S/, 'Nazwa nie może być pusta'));

/** Kolor w zapisie `#rrggbb` (małe litery). */
const KolorSchemat = z
  .string()
  .check(z.regex(/^#[0-9a-f]{6}$/, 'Kolor w zapisie #rrggbb (małe litery)'));

/** Wykończenie powierzchni (ADR-039): materiał z katalogu wykończeń i opcjonalny kolor. */
export const WykonczenieSchemat = strictObject({
  material: IdSchemat,
  color: z.optional(KolorSchemat),
});

/** Funkcje pomieszczenia (`use`). */
export const FUNKCJE_POMIESZCZEN = [
  'living',
  'bedroom',
  'kitchen',
  'bathroom',
  'wc',
  'hall',
  'corridor',
  'utility',
  'storage',
  'office',
  'garage',
  'other',
] as const;
const FunkcjaPomieszczeniaSchemat = z.enum(FUNKCJE_POMIESZCZEN);

/**
 * Nadpisanie pomieszczenia (ADR-039): wielokąty pomieszczeń są pochodne — zapisujemy tylko
 * nazwę, funkcję i wykończenia, przypięte punktem `at` (układ lokalny domu).
 */
export const PomieszczenieSchemat = strictObject({
  id: IdSchemat,
  at: PunktSchemat,
  name: z.optional(NazwaSchemat),
  use: opcjonalneZUnwrap(FunkcjaPomieszczeniaSchemat),
  floorFinish: z.optional(WykonczenieSchemat),
  wallFinish: z.optional(WykonczenieSchemat),
  ceilingFinish: z.optional(WykonczenieSchemat),
});

/**
 * Schody (ADR-039) z tej kondygnacji na następną, w układzie lokalnym domu: `pos` — narożnik
 * startu biegu (pierwsze podniesienie), `rot` — obrót, `width` — szerokość biegu, `risers` —
 * liczba podniesień, `going` — szerokość stopnia na linii ruchu. Zabiegowe i ze spocznikiem
 * (`l`) mają kierunek zakrętu `turn` i liczbę podniesień przed zakrętem `split`.
 */
export const SchodySchemat = strictObject({
  id: IdSchemat,
  pos: PunktSchemat,
  rot: kat,
  kind: z.enum(['straight', 'l', 'winder']),
  width: z.int().check(z.minimum(600), z.maximum(2000)),
  risers: z.int().check(z.minimum(2), z.maximum(30)),
  going: z.int().check(z.minimum(150), z.maximum(400)),
  turn: z.optional(z.enum(['left', 'right'])),
  split: z.optional(z.int().check(z.minimum(1))),
}).check(
  z.superRefine((s, ctx) => {
    if (s.kind === 'straight') {
      for (const pole of ['turn', 'split'] as const) {
        if (s[pole] !== undefined) {
          ctx.addIssue({
            code: 'custom',
            message: 'Schody proste nie mają zakrętu',
            path: [pole],
          });
        }
      }
      return;
    }
    if (s.turn === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Podaj kierunek zakrętu schodów', path: ['turn'] });
    }
    if (s.split === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Podaj liczbę podniesień przed zakrętem',
        path: ['split'],
      });
    } else if (s.split >= s.risers) {
      ctx.addIssue({
        code: 'custom',
        message: `Zakręt musi być przed ostatnim podniesieniem (podniesień: ${s.risers})`,
        path: ['split'],
      });
    }
  }),
);

/** Najwięcej mebli na jednej kondygnacji (ADR-040). */
export const MAKS_MEBLI_KONDYGNACJI = 150;
/** Zakres szerokości i głębokości mebla (mm, ADR-040). */
export const MIN_ROZMIARU_MEBLA = 50;
export const MAKS_ROZMIARU_MEBLA = 6000;
/** Zakres wysokości mebla — górna krawędź nad posadzką (mm, ADR-040). */
export const MIN_WYSOKOSCI_MEBLA = 5;
export const MAKS_WYSOKOSCI_MEBLA = 3500;

const rozmiarMebla = z.int().check(z.minimum(MIN_ROZMIARU_MEBLA), z.maximum(MAKS_ROZMIARU_MEBLA));

/**
 * Mebel (ADR-040) w układzie lokalnym domu: `pos` — narożnik lokalny (0, 0) mebla (oś x wzdłuż
 * szerokości, oś y w głąb, przód = bok y = głębokość), `rot` — obrót wokół `pos`, `size` —
 * migawka wymiarów z katalogu `[szerokość, głębokość, wysokość]`, `color` — barwa elementów
 * kolorowanych, `mirror` — odbicie względem osi x = szerokość/2. Istnienia `catalogId`
 * w katalogu schemat nie sprawdza (plik nie zależy od wersji katalogu).
 */
export const MebelSchemat = strictObject({
  id: IdSchemat,
  catalogId: z
    .string()
    .check(
      z.maxLength(64),
      z.regex(
        /^[a-z0-9]+(-[a-z0-9]+)*$/,
        'Pozycja katalogu: małe litery, cyfry i pojedyncze myślniki',
      ),
    ),
  pos: PunktSchemat,
  rot: kat,
  size: z.tuple([
    rozmiarMebla,
    rozmiarMebla,
    z.int().check(z.minimum(MIN_WYSOKOSCI_MEBLA), z.maximum(MAKS_WYSOKOSCI_MEBLA)),
  ]),
  color: z.optional(KolorSchemat),
  mirror: z.optional(z.boolean()),
});

/**
 * Kondygnacja domu (ADR-039): `height` — wysokość w świetle, `slab` — grubość stropu nad nią.
 * Poziom nie jest zapisywany — wylicza go `poziomyKondygnacji`. Meble `furniture` od schematu 14
 * (ADR-040).
 */
export const KondygnacjaSchemat = strictObject({
  id: IdSchemat,
  name: NazwaSchemat,
  kind: z.enum(['basement', 'ground', 'upper', 'attic']),
  height: z.int().check(z.minimum(1800), z.maximum(6000)),
  slab: z.int().check(z.minimum(0), z.maximum(1000)),
  rooms: z.array(PomieszczenieSchemat),
  stairs: z.array(SchodySchemat),
  furniture: z.array(MebelSchemat).check(z.maxLength(MAKS_MEBLI_KONDYGNACJI)),
});

/**
 * Kondygnacje domu: unikalne id (w domu — w całym projekcie sprawdza `ProjektSchemat`),
 * dokładnie jeden parter, rodzaje od dołu w kolejności piwnice, parter, piętra, poddasze
 * (najwyżej jedno), schody nie na najwyższej kondygnacji; id schodów, nadpisań pomieszczeń
 * i mebli (ADR-040) we wspólnej przestrzeni nazw z otworami i oknami dachowymi.
 */
function walidujKondygnacje(
  floors: readonly z.infer<typeof KondygnacjaSchemat>[],
  ctx: z.core.$RefinementCtx,
  idOtworow: Set<string>,
) {
  const id = new Set<string>();
  let poprzedniaRanga = -1;
  let parterow = 0;
  let poddaszy = 0;
  floors.forEach((f, i) => {
    const sciezka = ['floors', i];
    if (id.has(f.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Powtórzony identyfikator kondygnacji „${f.id}”`,
        path: [...sciezka, 'id'],
      });
    }
    id.add(f.id);
    if (f.kind === 'ground') parterow++;
    if (f.kind === 'attic') poddaszy++;
    const ranga = RANGA_KONDYGNACJI[f.kind];
    if (ranga < poprzedniaRanga) {
      ctx.addIssue({
        code: 'custom',
        message: 'Kondygnacje od dołu: piwnice, parter, piętra, poddasze',
        path: [...sciezka, 'kind'],
      });
    }
    poprzedniaRanga = Math.max(poprzedniaRanga, ranga);
    if (i === floors.length - 1 && f.stairs.length > 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'Schody na najwyższej kondygnacji nie mają dokąd prowadzić',
        path: [...sciezka, 'stairs'],
      });
    }
    const elementy = [
      ...f.stairs.map((s, j) => ({ id: s.id, sciezka: [...sciezka, 'stairs', j, 'id'] })),
      ...f.rooms.map((r, j) => ({ id: r.id, sciezka: [...sciezka, 'rooms', j, 'id'] })),
      ...f.furniture.map((m, j) => ({ id: m.id, sciezka: [...sciezka, 'furniture', j, 'id'] })),
    ];
    for (const e of elementy) {
      if (idOtworow.has(e.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzony identyfikator elementu domu „${e.id}”`,
          path: e.sciezka,
        });
      }
      idOtworow.add(e.id);
    }
  });
  if (parterow !== 1) {
    ctx.addIssue({
      code: 'custom',
      message: `Dom musi mieć dokładnie jeden parter (jest ${parterow})`,
      path: ['floors'],
    });
  }
  if (poddaszy > 1) {
    ctx.addIssue({
      code: 'custom',
      message: 'Dom może mieć najwyżej jedno poddasze',
      path: ['floors'],
    });
  }
}

/** Pola wspólne budynków ze ścianami i dachem (ADR-012, ADR-014, ADR-020). */
const polaBudynku = {
  ...prostokatny,
  height: mmDodatnie,
  roof: DachSchemat,
  walls: z.array(ScianaSchemat),
  /** Obrys wielokątny (ADR-020); brak — prostokąt `size`. */
  outline: z.optional(ObrysSchemat),
};

/**
 * Obrys, ściany i dach budynku. Zwraca zbiór id otworów i okien dachowych (do dalszej
 * walidacji) albo null, gdy obrys jest niepoprawny.
 */
function walidujBudynek(
  b: BudynekDoWalidacji & ObiektZDachemDoWalidacji,
  ctx: z.core.$RefinementCtx,
): Set<string> | null {
  if (b.outline) {
    const bledy = bledyObrysu(b.outline, b.size);
    for (const message of bledy) ctx.addIssue({ code: 'custom', message, path: ['outline'] });
    // Ściany i dach liczone z niepoprawnego obrysu dałyby tylko dalsze, mylące błędy.
    if (bledy.length > 0) return null;
  }
  const id = new Set<string>();
  walidujSciany(b, ctx, id);
  walidujDach(b, ctx, id);
  return id;
}

/** Garaż, budynek gospodarczy: ściany i dach, jedna kondygnacja domyślna bez pola (ADR-039). */
const budynek = <T extends 'garage' | 'outbuilding'>(typ: T) =>
  strictObject({ ...polaBudynku, type: literal(typ) }).check(
    z.superRefine((b, ctx) => void walidujBudynek(b, ctx)),
  );

/**
 * Dom (ADR-039): jak budynek, a do tego grubość ścian zewnętrznych `wallThickness` (ściana do
 * wnętrza od obrysu) i kondygnacje `floors` w kolejności od dołu.
 */
export const DomSchemat = strictObject({
  ...polaBudynku,
  type: literal('house'),
  wallThickness: z.int().check(z.minimum(100), z.maximum(1000)),
  floors: z
    .array(KondygnacjaSchemat)
    .check(z.minLength(MIN_KONDYGNACJI), z.maxLength(MAKS_KONDYGNACJI)),
  /** Styl wnętrza domu (ADR-040, id stylu z danych); brak — bez stylu. Od schematu 14. */
  interiorStyle: z.optional(IdSchemat),
}).check(
  z.superRefine((b, ctx) => {
    const id = walidujBudynek(b, ctx);
    walidujKondygnacje(b.floors, ctx, id ?? new Set());
  }),
);
export const GarazSchemat = budynek('garage');
export const BudynekGospodarczySchemat = budynek('outbuilding');

/** Wiata: dach na słupach, bez ścian; `parking` — wiata nad miejscem postojowym. */
export const WiataSchemat = strictObject({
  ...prostokatny,
  type: literal('carport'),
  height: mmDodatnie,
  roof: DachSchemat,
  parking: z.boolean(),
}).check(z.superRefine((w, ctx) => walidujDach(w, ctx, new Set())));

/** Altana: lekka budowla ogrodowa z dachem, bez ścian w modelu. */
export const AltanaSchemat = strictObject({
  ...prostokatny,
  type: literal('gazebo'),
  height: mmDodatnie,
  roof: DachSchemat,
}).check(z.superRefine((a, ctx) => walidujDach(a, ctx, new Set())));

/** Taras: nawierzchnia; `elevation` — wysokość posadzki nad terenem (0 — na gruncie). */
export const TarasSchemat = strictObject({
  ...prostokatny,
  type: literal('terrace'),
  elevation: mmNieujemne,
});

/** Podjazd (nawierzchnia). */
export const PodjazdSchemat = strictObject({ ...prostokatny, type: literal('driveway') });

/** Miejsce postojowe na otwartym terenie. */
export const MiejscePostojoweSchemat = strictObject({
  ...prostokatny,
  type: literal('parking'),
});

/** Obrys okrągły (`shape: 'circle'`, studnia, zieleń) wpisany w kwadrat `size` — boki muszą być równe. */
function walidujKolo(o: { size: [number, number] }, ctx: z.core.$RefinementCtx) {
  if (o.size[0] !== o.size[1]) {
    ctx.addIssue({
      code: 'custom',
      message: 'Obiekt okrągły: szerokość i głębokość (średnica) muszą być równe',
      path: ['size'],
    });
  }
}

/** Szambo (zbiornik bezodpływowy) albo przydomowa oczyszczalnia; pojemność w litrach. */
export const SzamboSchemat = strictObject({
  ...prostokatny,
  type: literal('septic'),
  kind: z.enum(['tank', 'treatment']),
  /** Pojemność w litrach (np. 10 000 = 10 m³). */
  capacity: z.int().check(z.positive(), z.maximum(1_000_000)),
  shape: z.enum(['rect', 'circle']),
}).check(
  z.superRefine((o, ctx) => {
    if (o.shape === 'circle') walidujKolo(o, ctx);
  }),
);

/** Studnia (kopana albo wiercona) — obrys okrągły wpisany w `size`. */
export const StudniaSchemat = strictObject({
  ...prostokatny,
  type: literal('well'),
  kind: z.enum(['dug', 'drilled']),
}).check(z.superRefine(walidujKolo));

/**
 * Drzewo (ADR-023): korona — koło wpisane w `size` (boki równe, jak studnia); `height` —
 * wysokość całkowita od terenu do wierzchołka korony. `rot` nic nie zmienia.
 */
export const DrzewoSchemat = strictObject({
  ...prostokatny,
  type: literal('tree'),
  kind: z.enum(['deciduous', 'conifer']),
  height: z.int().check(z.positive(), z.maximum(60_000)),
}).check(z.superRefine(walidujKolo));

/** Krzew (ADR-023): koło wpisane w `size`, `height` — wysokość całkowita. */
export const KrzewSchemat = strictObject({
  ...prostokatny,
  type: literal('shrub'),
  height: z.int().check(z.positive(), z.maximum(10_000)),
}).check(z.superRefine(walidujKolo));

/** Brama (wjazdowa) albo furtka w ogrodzeniu; `at` — odległość od pierwszego punktu wzdłuż linii. */
export const BramaSchemat = strictObject({
  id: IdSchemat,
  kind: z.enum(['gate', 'wicket']),
  at: mmNieujemne,
  width: mmDodatnie,
});

interface Przerwa {
  id: string;
  at: number;
  width: number;
}

/** Nazwy w komunikatach walidacji przerw w łamanej (brama w ogrodzeniu, drzwi w ścianie). */
interface NazwyLamanej {
  pole: string;
  kolejnePunkty: string;
  /** Np. „bramy” w „Powtórzony identyfikator bramy”. */
  przerwyDopelniacz: string;
  /** Np. „Brama wychodzi poza ogrodzenie”. */
  wychodzi: string;
  zalamanie: string;
  nachodza: string;
}

/**
 * Wspólna walidacja łamanej z przerwami (ogrodzenie z bramami, ściana działowa z drzwiami):
 * brak powtórzonych punktów, przerwa w granicach linii, na jednym odcinku, bez nakładania.
 */
function walidujLamana(
  points: readonly (readonly [number, number])[],
  przerwy: readonly Przerwa[],
  ctx: z.core.$RefinementCtx,
  n: NazwyLamanej,
): void {
  // Początki odcinków wzdłuż linii: [0, d1, d1 + d2, …, długość].
  const naroza = [0];
  points.forEach((p, i) => {
    const q = points[i + 1];
    if (!q) return;
    if (p[0] === q[0] && p[1] === q[1]) {
      ctx.addIssue({ code: 'custom', message: n.kolejnePunkty, path: ['points', i + 1] });
    }
    naroza.push((naroza.at(-1) ?? 0) + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  const dlugosc = naroza.at(-1) ?? 0;
  const id = new Set<string>();
  const posortowane = przerwy.map((b, j) => ({ b, j })).sort((a, b) => a.b.at - b.b.at);
  let koniec = -1;
  for (const { b, j } of posortowane) {
    if (id.has(b.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Powtórzony identyfikator ${n.przerwyDopelniacz} „${b.id}”`,
        path: [n.pole, j, 'id'],
      });
    }
    id.add(b.id);
    // Długość linii jest rzeczywista (ADR-009): porównujemy z tolerancją obliczeń.
    if (b.at + b.width > dlugosc + TOLERANCJA_OBLICZEN) {
      ctx.addIssue({
        code: 'custom',
        message: `${n.wychodzi} (długość ${Math.floor(dlugosc)} mm)`,
        path: [n.pole, j, 'width'],
      });
    }
    // Przerwa jest prosta — nie może przechodzić przez załamanie linii (ADR-014).
    const nadZalamaniem = naroza.some(
      (k) => k > b.at + TOLERANCJA_OBLICZEN && k < b.at + b.width - TOLERANCJA_OBLICZEN,
    );
    if (nadZalamaniem && b.at + b.width <= dlugosc + TOLERANCJA_OBLICZEN) {
      ctx.addIssue({
        code: 'custom',
        message: n.zalamanie,
        path: [n.pole, j, 'at'],
      });
    }
    if (b.at < koniec) {
      ctx.addIssue({
        code: 'custom',
        message: n.nachodza,
        path: [n.pole, j, 'at'],
      });
    }
    koniec = Math.max(koniec, b.at + b.width);
  }
}

/** Ogrodzenie: linia łamana w układzie działki (bez `pos`/`rot`), z bramami i furtkami. */
export const OgrodzenieSchemat = strictObject({
  id: IdSchemat,
  type: literal('fence'),
  points: z.array(PunktSchemat).check(z.minLength(2)),
  height: mmDodatnie,
  gates: z.array(BramaSchemat),
}).check(
  z.superRefine((o, ctx) =>
    walidujLamana(o.points, o.gates, ctx, {
      pole: 'gates',
      kolejnePunkty: 'Dwa kolejne punkty ogrodzenia w tym samym miejscu',
      przerwyDopelniacz: 'bramy',
      wychodzi: 'Brama wychodzi poza ogrodzenie',
      zalamanie: 'Brama przechodzi przez załamanie ogrodzenia — musi leżeć na jednym odcinku',
      nachodza: 'Bramy nachodzą na siebie',
    }),
  ),
);

/**
 * Drzwi w ścianie działowej (E8-01): przerwa `width` od `at` mm wzdłuż łamanej. Od schematu 13
 * opcjonalne skrzydło (ADR-039): zawiasy `hinge` przy początku albo końcu przerwy wzdłuż
 * łamanej i kierunek otwierania `swing` (w lewo / w prawo względem kierunku łamanej) — oba
 * razem; brak — przerwa bez skrzydła.
 */
export const DrzwiSchemat = strictObject({
  id: IdSchemat,
  at: mmNieujemne,
  width: mmDodatnie,
  hinge: z.optional(z.enum(['start', 'end'])),
  swing: z.optional(z.enum(['left', 'right'])),
}).check(z.superRefine((d, ctx) => walidujSkrzydlo(d, true, ctx)));

/**
 * Ściana działowa (E8-01) — wnętrze domu: łamana w układzie działki (jak ogrodzenie, bez
 * `pos`/`rot`), grubość i wysokość w mm, drzwi jako przerwy. Nie wlicza się do zabudowy
 * ani do reguł (kategoria `wnetrze`).
 */
export const ScianaDzialowaSchemat = strictObject({
  id: IdSchemat,
  type: literal('partition'),
  points: z.array(PunktSchemat).check(z.minLength(2)),
  thickness: z.int().check(z.positive(), z.maximum(1000)),
  height: mmDodatnie,
  doors: z.array(DrzwiSchemat),
  /**
   * Kondygnacja domu (id z `floors`, od schematu 13). Brak — parter domu, w którego obrysie
   * leży pierwszy punkt; poza domem — ściana „luźna” (ADR-039).
   */
  floor: z.optional(IdSchemat),
}).check(
  z.superRefine((o, ctx) =>
    walidujLamana(o.points, o.doors, ctx, {
      pole: 'doors',
      kolejnePunkty: 'Dwa kolejne punkty ściany działowej w tym samym miejscu',
      przerwyDopelniacz: 'drzwi',
      wychodzi: 'Drzwi wychodzą poza ścianę',
      zalamanie: 'Drzwi przechodzą przez załamanie ściany — muszą leżeć na jednym odcinku',
      nachodza: 'Drzwi nachodzą na siebie',
    }),
  ),
);

/** Wszystkie rodzaje obiektów (ADR-014). */
export const ObiektSchemat = zOpcjami(
  z.discriminatedUnion('type', [
    DomSchemat,
    GarazSchemat,
    BudynekGospodarczySchemat,
    WiataSchemat,
    AltanaSchemat,
    TarasSchemat,
    PodjazdSchemat,
    MiejscePostojoweSchemat,
    SzamboSchemat,
    StudniaSchemat,
    DrzewoSchemat,
    KrzewSchemat,
    OgrodzenieSchemat,
    ScianaDzialowaSchemat,
  ]),
);

/** Udział (np. powierzchni zabudowy) albo wskaźnik intensywności w setnych procenta: 30 % = 3000, 0,6 = 6000. */
const setneProcenta = z.int().check(z.minimum(0), z.maximum(10_000));
const intensywnosc = z.int().check(z.minimum(0), z.maximum(1_000_000));

/** Linia zabudowy: równoległa do boku granicy `edge`, w odległości `distance` w głąb działki. */
export const LiniaZabudowySchemat = strictObject({
  edge: z.int().check(z.nonnegative()),
  distance: mmNieujemne.check(z.maximum(MAKS_WSPOLRZEDNA)),
});

/**
 * Ustalenia planu miejscowego (MPZP) albo decyzji o warunkach zabudowy (WZ) wpisane z wypisu
 * (E4-08, ADR-030) — działają tylko w tym projekcie. Brak pola = plan nie ustala wartości.
 */
export const PlanMiejscowySchemat = strictObject({
  kind: z.enum(['MPZP', 'WZ']),
  /** Numer uchwały albo decyzji (tekst z wypisu). */
  reference: z.string().check(z.trim(), z.maxLength(200)),
  /** Data uchwały / decyzji (RRRR-MM-DD). */
  date: z.optional(z.iso.date()),
  maxCoverage: z.optional(setneProcenta),
  minBiological: z.optional(setneProcenta),
  minIntensity: z.optional(intensywnosc),
  maxIntensity: z.optional(intensywnosc),
  maxHeight: z.optional(mmDodatnie),
  minRoofPitch: z.optional(nachylenieDachu),
  maxRoofPitch: z.optional(nachylenieDachu),
  buildingLines: z.array(LiniaZabudowySchemat),
}).check(
  z.superRefine((p, ctx) => {
    const para = (min: number | undefined, max: number | undefined, sciezka: string) => {
      if (min !== undefined && max !== undefined && min > max) {
        ctx.addIssue({
          code: 'custom',
          message: 'Minimum większe niż maksimum',
          path: [sciezka],
        });
      }
    };
    para(p.minIntensity, p.maxIntensity, 'minIntensity');
    para(p.minRoofPitch, p.maxRoofPitch, 'minRoofPitch');
    const boki = new Set<number>();
    p.buildingLines.forEach((l, i) => {
      if (boki.has(l.edge)) {
        ctx.addIssue({
          code: 'custom',
          message: `Dwie linie zabudowy przy boku ${l.edge}`,
          path: ['buildingLines', i, 'edge'],
        });
      }
      boki.add(l.edge);
    });
  }),
);

export const ZasadyDzialkiSchemat = strictObject({
  /** Zestaw reguł, np. „WT-2024”. */
  preset: z.string().check(z.minLength(1)),
  /** Nadpisania progów z MPZP/WZ: identyfikator reguły → próg w mm. */
  overrides: z.record(z.string(), mm),
  /** Ustalenia MPZP / WZ (od schematu 10). */
  local: z.optional(PlanMiejscowySchemat),
});

export const DzialkaSchemat = strictObject({
  source: z.enum(['demo', 'manual', 'uldk']),
  /** Identyfikator działki z ewidencji (TERYT), np. „141201_1.0001.4769”. */
  parcelId: z.optional(z.string().check(z.minLength(1))),
  /** Położenie lokalnego punktu (0, 0) w EPSG:2180, w mm. */
  origin2180: z.optional(Punkt2180Schemat),
  boundary: z.array(PunktSchemat).check(z.minLength(3)),
  north: kat,
  /** Indeks boku granicy (od wierzchołka `edge` do następnego) przy drodze. */
  road: z.optional(strictObject({ edge: z.int().check(z.nonnegative()) })),
  rules: ZasadyDzialkiSchemat,
}).check(
  z.superRefine((dzialka, ctx) => {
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
    dzialka.rules.local?.buildingLines.forEach((l, i) => {
      if (l.edge >= n) {
        ctx.addIssue({
          code: 'custom',
          message: `Działka ma ${n} boków — nie ma boku ${l.edge}`,
          path: ['rules', 'local', 'buildingLines', i, 'edge'],
        });
      }
    });
    if (dzialka.source === 'uldk' && (!dzialka.parcelId || !dzialka.origin2180)) {
      ctx.addIssue({
        code: 'custom',
        message: 'Działka z ULDK musi mieć parcelId i origin2180',
        path: ['source'],
      });
    }
  }),
);

const ObiektIdSchemat = strictObject({ id: IdSchemat });

/** Wymiar dodany ręcznie między dwoma punktami działki (E2-07). */
export const WymiarRecznySchemat = strictObject({
  id: IdSchemat,
  a: PunktSchemat,
  b: PunktSchemat,
}).check(
  z.refine((w) => w.a[0] !== w.b[0] || w.a[1] !== w.b[1], {
    message: 'Wymiar musi mieć dwa różne punkty',
    path: ['b'],
  }),
);

/** Procedura obiektu (ADR-033): bez formalności / zgłoszenie / pozwolenie. */
export const ProceduraSchemat = z.enum(['exempt', 'notification', 'permit']);

/** Najwięcej wykonawców i wpisów notatnika budowy (ADR-041). */
export const MAKS_WYKONAWCOW = 50;
export const MAKS_WPISOW_NOTATNIKA = 1000;
/** Najwięcej zdjęć jednego wpisu notatnika (ADR-041). */
export const MAKS_ZDJEC_WPISU = 12;

/** Dzień kalendarzowy `RRRR-MM-DD` bez czasu i strefy — dzień lokalny użytkownika (ADR-041). */
const DzienSchemat = z.iso.date();
/** Id zdjęcia w magazynie przeglądarki (losowe, globalnie unikalne; zdjęcia nie są w pliku). */
export const IdZdjeciaSchemat = z
  .string()
  .check(z.regex(/^zdj-[a-z0-9]{12,32}$/, 'Identyfikator zdjęcia'));
const TekstSchemat = (maks: number) =>
  z.string().check(z.maxLength(maks), z.regex(/\S/, 'Tekst nie może być pusty'));

/** `do` nie wcześniej niż `od` (daty ISO porównywalne jak tekst). */
function walidujZakres(
  od: string | undefined,
  doDnia: string | undefined,
  pole: string,
  ctx: z.core.$RefinementCtx,
) {
  if (od !== undefined && doDnia !== undefined && doDnia < od) {
    ctx.addIssue({ code: 'custom', message: 'Koniec przed początkiem', path: [pole] });
  }
}

/**
 * Stan kroku procesu budowy (ADR-041): status, daty planu i faktyczne, wykonawca, notatki,
 * zebrane dokumenty (id z procesu, bez powtórzeń) i dzień przypomnienia. Istnienia kroku
 * i dokumentów w procesie schemat nie sprawdza (dane procesu mogą się zmienić).
 */
export const KrokBudowySchemat = strictObject({
  status: z.enum(['todo', 'doing', 'done', 'skipped']),
  planStart: z.optional(DzienSchemat),
  planEnd: z.optional(DzienSchemat),
  start: z.optional(DzienSchemat),
  end: z.optional(DzienSchemat),
  contractorId: z.optional(IdSchemat),
  notes: z.optional(z.string().check(z.maxLength(1000))),
  documents: z.optional(z.array(IdSchemat).check(z.maxLength(100))),
  remindOn: z.optional(DzienSchemat),
}).check(
  z.superRefine((k, ctx) => {
    walidujZakres(k.planStart, k.planEnd, 'planEnd', ctx);
    walidujZakres(k.start, k.end, 'end', ctx);
    if (k.documents && new Set(k.documents).size !== k.documents.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzony dokument', path: ['documents'] });
    }
  }),
);

/** Wykonawca (ADR-041): nazwa, branża i kontakt (dane osobowe — ostrzeżenie przy eksporcie). */
export const WykonawcaSchemat = strictObject({
  id: IdSchemat,
  name: TekstSchemat(120),
  trade: z.optional(IdSchemat),
  contact: z.optional(z.string().check(z.maxLength(200))),
});

/** Wpis notatnika budowy (ADR-041): dzień, etap i krok procesu, rodzaj, tekst i id zdjęć. */
export const WpisNotatnikaSchemat = strictObject({
  id: IdSchemat,
  date: DzienSchemat,
  stageId: IdSchemat,
  stepId: z.optional(IdSchemat),
  kind: z.enum(['note', 'decision', 'problem', 'acceptance']),
  text: TekstSchemat(2000),
  photos: z.array(IdZdjeciaSchemat).check(z.maxLength(MAKS_ZDJEC_WPISU)),
}).check(
  z.superRefine((w, ctx) => {
    if (new Set(w.photos).size !== w.photos.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone zdjęcie', path: ['photos'] });
    }
  }),
);

/** Powtórzone id na liście (także względem `id`) → błąd w ścieżce `[...sciezka, i, 'id']`. */
function walidujUnikalne(
  lista: readonly { id: string }[],
  sciezka: string[],
  ctx: z.core.$RefinementCtx,
  id = new Set<string>(),
) {
  lista.forEach((x, i) => {
    if (id.has(x.id)) {
      ctx.addIssue({
        code: 'custom',
        message: `Powtórzony identyfikator „${x.id}”`,
        path: [...sciezka, i, 'id'],
      });
    }
    id.add(x.id);
  });
  return id;
}

/** Rekord o najwyżej `maks` kluczach (Zod nie ma limitu długości rekordu). */
const rekord = <W extends z.ZodMiniType>(wartosc: W, maks: number) =>
  z.record(IdSchemat, wartosc).check(
    z.refine((r) => Object.keys(r).length <= maks, {
      message: `Najwyżej ${maks} wpisów`,
    }),
  );

/** Tekst jednowierszowy bez znaków sterujących (dane projektu). */
const TekstJednowierszowy = (maks: number) =>
  z.string().check(z.maxLength(maks), z.regex(/^(?=.*\S)[^\p{Cc}]*$/u));

const tekstOpc = (maks: number) => z.optional(z.string().check(z.maxLength(maks)));
/** Lista identyfikatorów (1…`maks`) bez powtórzeń. */
const listaId = (el: z.ZodMiniType<string>, maks: number) =>
  z.array(el).check(
    z.minLength(1),
    z.maxLength(maks),
    z.refine((l) => new Set(l).size === l.length),
  );
/** Id elementów listy bez powtórzeń (od schematu 19). */
const unikalneId = z.refine<readonly { id: string }[]>(
  (l: readonly { id: string }[]) => new Set(l.map((x) => x.id)).size === l.length,
  'Powtórzony identyfikator',
);
const calkowita = (min: number, maks: number) => z.int().check(z.minimum(min), z.maximum(maks));
const liczbaOd1 = (maks: number) => calkowita(1, maks);
/** Źródło z karty producenta: adres https (bez białych znaków i znaków sterujących) i uwaga. */
const ZrodloSchemat = strictObject({
  url: z.string().check(z.maxLength(500), z.regex(/^https:\/\/[^\s\p{Cc}]+$/u)),
  note: z.optional(TekstJednowierszowy(200)),
});
/** Przerwa technologiczna wpisana w projekcie z karty technicznej (od schematu 19, ADR-051 p. 2). */
export const PrzerwaProjektuSchemat = strictObject({
  days: calkowita(0, 365),
  sheet: z.optional(ZrodloSchemat),
});

/**
 * Stan budowy w projekcie (ADR-041, od schematu 15): proces (szablon w `dane/budowa`),
 * planowany początek, kroki (klucz — id kroku procesu; brak — nietknięty), wykonawcy i wpisy
 * notatnika. Kroki wskazują tylko istniejących wykonawców.
 */
export const BudowaSchemat = strictObject({
  processId: IdSchemat,
  start: z.optional(DzienSchemat),
  steps: z.record(IdSchemat, KrokBudowySchemat),
  contractors: z.array(WykonawcaSchemat).check(z.maxLength(MAKS_WYKONAWCOW)),
  journal: z.array(WpisNotatnikaSchemat).check(z.maxLength(MAKS_WPISOW_NOTATNIKA)),
  /** Przerwy z kart technicznych (od schematu 19): id przerwy z danych → dni; istnienia nie sprawdzamy. */
  gaps: z.optional(rekord(PrzerwaProjektuSchemat, 200)),
  /** Rezerwa pogodowa w dniach (od schematu 19). */
  weatherReserve: z.optional(liczbaOd1(365)),
}).check(
  z.superRefine((b, ctx) => {
    const wykonawcy = walidujUnikalne(b.contractors, ['contractors'], ctx);
    walidujUnikalne(b.journal, ['journal'], ctx);
    for (const [krok, k] of Object.entries(b.steps)) {
      if (k.contractorId !== undefined && !wykonawcy.has(k.contractorId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Nie ma wykonawcy „${k.contractorId}”`,
          path: ['steps', krok, 'contractorId'],
        });
      }
    }
  }),
);

/** Limity kosztorysu w projekcie (ADR-042). */
export const MAKS_CEN_UZYTKOWNIKA = 1000;
export const MAKS_STAWEK_VAT = 10;
export const MAKS_WARIANTOW = 50;
export const MAKS_BUDZETOW_ETAPOW = 50;
export const MAKS_POZYCJI_WLASNYCH = 200;
export const MAKS_WYDATKOW = 2000;
export const MAKS_ZDJEC_WYDATKU = 4;
/** Najwyższa kwota w danych: 10¹¹ gr = 1 mld zł (ADR-042). */
export const MAKS_KWOTY_GR = 100_000_000_000;
/** Najwyższa ilość pozycji własnej (mm, mm², mm³ albo sztuki): 10¹⁵ (ADR-042). */
export const MAKS_ILOSCI = 1_000_000_000_000_000;
/** Stawka VAT w punktach bazowych: 0…10 000 (100 % = 10 000, ADR-042). */
export const MAKS_STAWKI_BP = 10_000;
/** Region cen: cała Polska albo kod TERYT województwa (02…32, parzyste) — ADR-042. */
export const REGIONY_KOSZTORYSU = [
  'PL',
  '02',
  '04',
  '06',
  '08',
  '10',
  '12',
  '14',
  '16',
  '18',
  '20',
  '22',
  '24',
  '26',
  '28',
  '30',
  '32',
] as const;

const kwotaGr = z.int().check(z.minimum(0), z.maximum(MAKS_KWOTY_GR));
const stawkaBp = z.int().check(z.minimum(0), z.maximum(MAKS_STAWKI_BP));
const zVat = z.boolean();
const idOpc = z.optional(IdSchemat);
/** Id punktu listy kontrolnej (z danych albo własnego `moj-…`) powiązany z wydatkiem lub pozycją. */
const checkItemId = idOpc;
const mmFundamentu = z.int().check(z.minimum(1), z.maximum(10_000));

/** Cena wpisana przez użytkownika — nadpisuje cennik (ADR-042). */
export const CenaUzytkownikaSchemat = strictObject({
  amount: kwotaGr,
  includesVat: zVat,
  date: DzienSchemat,
  source: tekstOpc(200),
  note: tekstOpc(500),
  /** Notowanie, z którego powstało nadpisanie (od schematu 17; istnienia nie sprawdzamy). */
  quoteId: idOpc,
});

export const MAKS_SKLEPOW = 12;
export const MAKS_NOTOWAN = 2000;
export const MAKS_ZAKUPOW = 500;
/** Jednostki zakupu w bazie cen (ADR-047). */
export const JEDNOSTKI_ZAKUPU = ['szt', 'opak', 'kg', 't', 'm', 'm2', 'm3', 'l', 'kpl'] as const;
export const RODZAJE_SKLEPU = ['store', 'wholesale', 'online', 'other'] as const;
export const RODZAJE_ZRODLA_CENY = [
  'receipt',
  'shelf',
  'website',
  'offer',
  'phone',
  'other',
] as const;

/** Szablon linku „sprawdź w sklepie”: https, ≤ 300 znaków, dokładnie jedno `{q}`. */
const SzablonWyszukiwaniaSchemat = z.string().check(
  z.maxLength(300),
  z.regex(/^https:\/\/[^\s/]+/, 'Adres musi zaczynać się od https://'),
  z.refine((t) => !/\s/.test(t), 'Adres nie może zawierać odstępów'),
  z.refine((t) => t.split('{q}').length === 2, 'Adres musi zawierać dokładnie jedno {q}'),
);

/** Sklep w bazie cen użytkownika (ADR-047). */
export const SklepSchemat = strictObject({
  id: IdSchemat,
  name: TekstSchemat(80),
  region: z.enum(REGIONY_KOSZTORYSU),
  kind: z.enum(RODZAJE_SKLEPU),
  searchUrl: z.optional(SzablonWyszukiwaniaSchemat),
  delivery: z.optional(strictObject({ amount: kwotaGr, includesVat: zVat })),
  note: tekstOpc(200),
});

/** Notowanie ceny: kwota w gr > 0 za jednostkę zakupu, z datą i źródłem (ADR-047). */
export const NotowanieSchemat = strictObject({
  id: IdSchemat,
  target: strictObject({ kind: z.enum(['price-item', 'material']), id: IdSchemat }),
  shopId: IdSchemat,
  amount: kwotaGr.check(z.minimum(1)),
  includesVat: zVat,
  unit: z.enum(JEDNOSTKI_ZAKUPU),
  date: DzienSchemat,
  source: strictObject({ kind: z.enum(RODZAJE_ZRODLA_CENY), note: tekstOpc(200) }),
  product: tekstOpc(120),
  code: z.optional(
    z.string().check(z.maxLength(40), z.regex(/^[0-9A-Za-z-]+$/, 'Kod: cyfry, litery i myślnik')),
  ),
});

/** Decyzja zakupowa dla materiału: sklep, ilość do kupienia, zużycie i znacznik „kupione”. */
export const ZakupSchemat = strictObject({
  shopId: idOpc,
  quantity: z.optional(z.int().check(z.minimum(0), z.maximum(1_000_000_000))),
  usage: z.optional(
    strictObject({
      qty: z.int().check(z.minimum(1), z.maximum(1_000_000)),
      per: z.int().check(z.minimum(1), z.maximum(1_000_000)),
    }),
  ),
  bought: z.optional(z.boolean()),
});

/** Pozycja własna kosztorysu: ilość w jednostkach całkowitych (mm, mm², mm³, szt), cena w gr. */
export const PozycjaWlasnaSchemat = strictObject({
  id: IdSchemat,
  name: TekstSchemat(120),
  stageId: IdSchemat,
  unit: z.enum(['m', 'm2', 'm3', 'szt', 'kpl']),
  quantity: z.int().check(z.minimum(0), z.maximum(MAKS_ILOSCI)),
  unitPrice: kwotaGr,
  includesVat: zVat,
  vatKey: idOpc,
  /** Punkt listy kontrolnej (od schematu 18); `moj-…` musi istnieć w `checks.custom`. */
  checkItemId,
});

/**
 * Wydatek albo zwrot (ADR-042): kwota w gr > 0, etap i krok procesu, dokument i id skanów
 * (≤ 4, skany w magazynie zdjęć poza plikiem). Etapu, kroku i pozycji schemat nie sprawdza.
 */
export const WydatekSchemat = strictObject({
  id: IdSchemat,
  date: DzienSchemat,
  stageId: IdSchemat,
  stepId: idOpc,
  kind: z.enum(['expense', 'refund']),
  amount: kwotaGr.check(z.minimum(1)),
  includesVat: zVat,
  vatKey: idOpc,
  description: TekstSchemat(200),
  payee: tekstOpc(120),
  itemId: idOpc,
  /** Punkt listy kontrolnej (od schematu 18); `moj-…` musi istnieć w `checks.custom`. */
  checkItemId,
  document: z.optional(
    strictObject({ kind: z.enum(['invoice', 'receipt', 'other']), number: tekstOpc(60) }),
  ),
  photos: z.array(IdZdjeciaSchemat).check(z.maxLength(MAKS_ZDJEC_WYDATKU)),
}).check(
  z.superRefine((w, ctx) => {
    if (new Set(w.photos).size !== w.photos.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone zdjęcie', path: ['photos'] });
    }
  }),
);

/** Założenia fundamentu nadpisane w projekcie (mm): ława i ściana fundamentowa (ADR-042). */
export const ZalozeniaFundamentuSchemat = strictObject({
  footingWidth: mmFundamentu,
  footingHeight: mmFundamentu,
  wallHeight: z.int().check(z.minimum(0), z.maximum(10_000)),
});

/** Obiekt ma co najmniej jedno pole o wartości innej niż `undefined`. */
const maPole = (o: object) => Object.values(o).some((v) => v !== undefined);

/** Dowody i wymagania transzy (od schematu 19): listy niepuste, bez powtórzeń; istnienia nie sprawdzamy (ADR-051 p. 4). */
const wymagania = calkowita(0, 50);
const kwotaDodatnia = calkowita(1, MAKS_KWOTY_GR);
/**
 * Transza kredytu (od schematu 19, ADR-051 p. 2): etapy, kwota w groszach, daty, wymagane
 * i zebrane dowody. Odwołań (etapy, dowody) nie sprawdzamy i nie czyścimy kaskadą.
 */
export const TranszaSchemat = strictObject({
  id: IdSchemat,
  name: TekstJednowierszowy(120),
  stages: listaId(IdSchemat, 20),
  amount: kwotaDodatnia,
  planOn: z.optional(DzienSchemat),
  paidOn: z.optional(DzienSchemat),
  notes: tekstOpc(500),
  required: z.optional(
    strictObject({
      invoices: z.optional(wymagania),
      photos: z.optional(wymagania),
      journal: z.optional(wymagania),
      checks: z.optional(listaId(IdSchemat, 50)),
    }),
  ),
  evidence: z.optional(
    strictObject({
      expenses: z.optional(listaId(IdSchemat, 50)),
      photos: z.optional(listaId(IdZdjeciaSchemat, 50)),
      checks: z.optional(listaId(IdSchemat, 50)),
      journal: z.optional(listaId(IdSchemat, 50)),
    }).check(z.refine(maPole)),
  ),
});

/** Rata wpisana przez użytkownika (od schematu 19): bez oprocentowania i banku. */
export const KredytSchemat = strictObject({
  installment: kwotaDodatnia,
  notes: tekstOpc(200),
});

/** Zmiana zakresu lub aneks (od schematu 19): `delta` w groszach brutto, ≠ 0, |delta| ≤ 2⁵³−1. */
export const ZmianaZakresuSchemat = strictObject({
  id: IdSchemat,
  date: DzienSchemat,
  kind: z.enum(['annex', 'scope']),
  title: TekstJednowierszowy(200),
  stageId: idOpc,
  contractorId: idOpc,
  delta: z.int().check(z.refine((d) => d !== 0)),
  status: z.enum(['proposed', 'accepted', 'rejected']),
  photos: z.optional(listaId(IdZdjeciaSchemat, 4)),
  notes: tekstOpc(1000),
});

/**
 * Stan kosztorysu w projekcie (ADR-042, od schematu 16): cennik i region, nadpisania cen,
 * stawki VAT (pkt bazowe), warianty, budżety etapów (gr), założenia fundamentu, pozycje własne
 * i wydatki. Przedmiar nie jest zapisywany — liczy się z modelu (`src/koszty`). Id pozycji
 * i wydatków sprawdza `ProjektSchemat` (wspólna przestrzeń z obiektami).
 */
export const KosztorysSchemat = strictObject({
  priceSetId: IdSchemat,
  region: z.enum(REGIONY_KOSZTORYSU),
  prices: rekord(CenaUzytkownikaSchemat, MAKS_CEN_UZYTKOWNIKA),
  vatRates: rekord(stawkaBp, MAKS_STAWEK_VAT),
  variants: rekord(IdSchemat, MAKS_WARIANTOW),
  budget: rekord(kwotaGr, MAKS_BUDZETOW_ETAPOW),
  foundation: z.optional(ZalozeniaFundamentuSchemat),
  items: z.array(PozycjaWlasnaSchemat).check(z.maxLength(MAKS_POZYCJI_WLASNYCH)),
  expenses: z.array(WydatekSchemat).check(z.maxLength(MAKS_WYDATKOW)),
  /** Baza cen (od schematu 17, ADR-047): sklepy, historia notowań, decyzje zakupowe. */
  shops: z.optional(
    z.array(SklepSchemat).check(z.maxLength(MAKS_SKLEPOW, `Najwyżej ${MAKS_SKLEPOW} sklepów`)),
  ),
  quotes: z.optional(
    z.array(NotowanieSchemat).check(z.maxLength(MAKS_NOTOWAN, `Najwyżej ${MAKS_NOTOWAN} notowań`)),
  ),
  purchases: z.optional(rekord(ZakupSchemat, MAKS_ZAKUPOW)),
  /** Transze kredytu, rata i zmiany zakresu (od schematu 19, ADR-051 p. 2). */
  tranches: z.optional(
    z.array(TranszaSchemat).check(z.maxLength(50, 'Najwyżej 50 transz'), unikalneId),
  ),
  loan: z.optional(KredytSchemat),
  changes: z.optional(
    z.array(ZmianaZakresuSchemat).check(z.maxLength(200, 'Najwyżej 200 zmian zakresu'), unikalneId),
  ),
});

/** Limity stanu list kontrolnych (ADR-049 p. 9). */
export const MAKS_STANOW_PUNKTOW = 1000;
export const MAKS_PUNKTOW_WLASNYCH = 500;
export const MAKS_ZDJEC_PUNKTU = 12;
export const MAKS_ZDJEC_PRZED_ZAKRYCIEM = 4;
export const RODZAJE_PUNKTU_WLASNEGO = ['task', 'defect', 'decision'] as const;

const ZdjeciaPunktuSchemat = (maks: number) =>
  z.optional(
    z.array(IdZdjeciaSchemat).check(
      z.maxLength(maks),
      z.refine((l) => new Set(l).size === l.length),
    ),
  );

/** Protokół próby (od schematu 19): wartości całkowite w jednostkach z danych, wynik wpisuje podpisujący. */
export const ProtokolSchemat = strictObject({
  id: IdSchemat,
  kind: IdSchemat,
  on: DzienSchemat,
  values: rekord(calkowita(-1e9, 1e9), 30),
  result: z.enum(['pass', 'fail']),
  signedBy: z.optional(TekstJednowierszowy(120)),
  notes: tekstOpc(500),
});
/** Powtarzanie przypomnienia: co `everyMonths` miesięcy od dnia `from` (od schematu 19). */
export const PowtarzanieSchemat = strictObject({ from: DzienSchemat, everyMonths: liczbaOd1(120) });
/** Okres (rękojmia, gwarancja) od dnia `from`; bez `months` — próg z `reguly/` (od schematu 19). */
export const OkresSchemat = strictObject({
  from: DzienSchemat,
  months: z.optional(liczbaOd1(600)),
});

/**
 * Stan jednego punktu listy (od schematu 18): co najmniej jedno pole, `on` tylko przy `status`.
 * Brak wpisu = punkt do zrobienia, nietknięty. `who` i `notes` to potencjalne dane osobowe.
 */
export const StanPunktuSchemat = strictObject({
  status: z.optional(z.enum(['done', 'na'])),
  on: z.optional(DzienSchemat),
  due: z.optional(DzienSchemat),
  who: z.optional(TekstSchemat(80)),
  mine: z.optional(z.boolean()),
  logbook: z.optional(z.boolean()),
  notes: z.optional(TekstSchemat(1000)),
  photos: ZdjeciaPunktuSchemat(MAKS_ZDJEC_PUNKTU),
  coveredPhotos: ZdjeciaPunktuSchemat(MAKS_ZDJEC_PRZED_ZAKRYCIEM),
  protocols: z.optional(z.array(ProtokolSchemat).check(z.minLength(1), z.maxLength(10))),
  repeat: z.optional(PowtarzanieSchemat),
  period: z.optional(OkresSchemat),
}).check(z.refine((s) => maPole(s) && (s.on === undefined || s.status !== undefined)));

/** Punkt własny użytkownika: `moj-` + 6…32 znaków; `defect` = usterka (lista „po budowie”). */
export const PunktWlasnySchemat = strictObject({
  id: z.string().check(z.regex(/^moj-[a-z0-9]{6,32}$/)),
  stageId: IdSchemat,
  stepId: idOpc,
  title: TekstSchemat(200),
  why: z.optional(TekstSchemat(500)),
  kind: z.optional(z.enum(RODZAJE_PUNKTU_WLASNEGO)),
});

/**
 * Stan list kontrolnych (od schematu 18), pole najwyższego poziomu niezależne od `construction`.
 * Istnienia punktów z danych schemat nie sprawdza (dane się zmieniają). Pusty kontener usuwa
 * operacja (odhacz + odznacz = plik jak przed).
 */
export const ListyKontrolneSchemat = strictObject({
  state: rekord(StanPunktuSchemat, MAKS_STANOW_PUNKTOW),
  // Unikalność id sprawdza `ProjektSchemat` (`walidujUnikalne`).
  custom: z
    .array(PunktWlasnySchemat)
    .check(
      z.maxLength(MAKS_PUNKTOW_WLASNYCH, `Najwyżej ${MAKS_PUNKTOW_WLASNYCH} własnych punktów`),
    ),
}).check(
  // Schemat 19: protokołów najwyżej 500 w projekcie, id unikalne.
  z.refine((c) => {
    const id = Object.values(c.state).flatMap((p) => p.protocols?.map((x) => x.id) ?? []);
    return id.length <= 500 && new Set(id).size === id.length;
  }, 'Najwyżej 500 protokołów o różnych id'),
);

/**
 * Dane projektu (od schematu 18, ADR-050 p. 9): co najmniej jedno pole. `investor`, `address`
 * i `author` to dane osobowe (ostrzeżenie przy zapisie i udostępnieniu pliku).
 */
const InfoPolaSchemat = strictObject({
  name: z.optional(TekstJednowierszowy(120)),
  investor: z.optional(TekstJednowierszowy(120)),
  address: z.optional(TekstJednowierszowy(200)),
  author: z.optional(TekstJednowierszowy(120)),
  revision: z.optional(TekstJednowierszowy(40)),
});
export const InfoProjektuSchemat = InfoPolaSchemat.check(z.refine(maPole));

/** Warstwa przegrody (od schematu 19): grubość w mm, λ w mW/(m·K) — liczby całkowite (ADR-051 p. 2). */
export const WarstwaPrzegrodySchemat = strictObject({
  name: TekstJednowierszowy(80),
  thickness: liczbaOd1(2000),
  lambda: liczbaOd1(5000),
  source: z.optional(ZrodloSchemat),
});
const przegrodaOtworu = (k: string) => k === 'window' || k === 'door';
/**
 * Przegroda do liczenia U (od schematu 19): okno i drzwi mają `uValue` (mW/(m²·K), z karty
 * producenta) i nie mają warstw; pozostałe mają warstwy i nie mają `uValue`.
 */
export const PrzegrodaSchemat = strictObject({
  id: IdSchemat,
  kind: z.enum(['wall', 'roof', 'floor-ground', 'ceiling-unheated', 'window', 'door']),
  name: TekstJednowierszowy(80),
  objectId: idOpc,
  rs: z.optional(liczbaOd1(100_000)),
  layers: z.optional(z.array(WarstwaPrzegrodySchemat).check(z.minLength(1), z.maxLength(12))),
  uValue: z.optional(liczbaOd1(10_000)),
}).check(
  z.refine((p) =>
    przegrodaOtworu(p.kind)
      ? p.uValue !== undefined && p.layers === undefined
      : p.layers !== undefined && p.uValue === undefined,
  ),
);
/** Przegrody energetyczne (od schematu 19): od 1 do 20; pustą energię usuwa operacja. */
export const EnergiaSchemat = strictObject({
  partitions: z
    .array(PrzegrodaSchemat)
    .check(z.minLength(1), z.maxLength(20, 'Najwyżej 20 przegród'), unikalneId),
});

/** Operacja: `type` i pola (od E17-01b; krócej w kodzie startowym). */
const operacja = <T extends string, S extends z.core.$ZodLooseShape>(type: T, pola: S) =>
  strictObject({ type: literal(type), ...pola });

/** Operacje zmieniające projekt — jedyna droga zmiany danych (ADR-005). */
/** Operacje pojedyncze (wszystko poza `batch`). */
const OPERACJE_POJEDYNCZE = [
  z.extend(ObiektIdSchemat, { type: literal('move'), to: PunktSchemat }),
  z.extend(ObiektIdSchemat, { type: literal('rotate'), rot: kat }),
  z.extend(ObiektIdSchemat, { type: literal('resize'), size: z.tuple([mmDodatnie, mmDodatnie]) }),
  z.extend(ObiektIdSchemat, { type: literal('setHeight'), height: mmDodatnie }),
  z.extend(ObiektIdSchemat, { type: literal('setRoof'), roof: DachSchemat }),
  z.extend(ObiektIdSchemat, { type: literal('removeObject') }),
  strictObject({ type: literal('addObject'), object: ObiektSchemat }),
  strictObject({
    type: literal('setOpening'),
    objectId: IdSchemat,
    side: NumerBokuSchemat,
    opening: OtworSchemat,
  }),
  /**
   * Obrys budynku (ADR-020): nowy wielokąt albo null — prostokąt obecnego `size`. `size` staje
   * się obwiednią, otwory i spadek dachu są przenoszone (`przeniesOtwory`); otwory, których nie
   * da się przenieść, odrzucają operację.
   */
  z.extend(ObiektIdSchemat, { type: literal('setOutline'), outline: z.nullable(ObrysSchemat) }),
  strictObject({ type: literal('removeOpening'), objectId: IdSchemat, openingId: IdSchemat }),
  strictObject({
    type: literal('setVertex'),
    index: z.int().check(z.nonnegative()),
    point: PunktSchemat,
  }),
  /** Wstawia wierzchołek na pozycji `index` (dzieli bok index − 1). */
  strictObject({
    type: literal('insertVertex'),
    index: z.int().check(z.positive()),
    point: PunktSchemat,
  }),
  /** Usuwa wierzchołek (scala dwa sąsiednie boki); granica musi zachować 3 wierzchołki. */
  strictObject({ type: literal('removeVertex'), index: z.int().check(z.nonnegative()) }),
  /** Nowa granica; wskazanie drogi znika — boki nowej granicy nie odpowiadają starym. */
  strictObject({
    type: literal('setBoundary'),
    boundary: z.array(PunktSchemat).check(z.minLength(3)),
  }),
  /**
   * Działka z ewidencji (ULDK, E4-02, ADR-028): nowa granica, identyfikator, punkt zerowy
   * w EPSG:2180 i północ — jedną zmianą; `source` = „uldk”, wskazanie drogi znika (jak
   * w `setBoundary`). Od schematu 9.
   */
  strictObject({
    type: literal('setParcel'),
    boundary: z.array(PunktSchemat).check(z.minLength(3)),
    parcelId: z.string().check(z.trim(), z.minLength(1), z.maxLength(64)),
    origin2180: Punkt2180Schemat,
    north: kat,
  }),
  /** Ustalenia MPZP / WZ albo null — usunięcie (E4-08, ADR-030). Od schematu 10. */
  strictObject({ type: literal('setLocalPlan'), plan: z.nullable(PlanMiejscowySchemat) }),
  /** Procedura wybrana przez użytkownika dla obiektu albo null — brak wyboru (E4-09). */
  strictObject({
    type: literal('setProcedure'),
    objectId: IdSchemat,
    procedure: z.nullable(ProceduraSchemat),
  }),
  /** Krok listy kontrolnej oznaczony jako zrobiony albo nie (E4-09). */
  strictObject({ type: literal('setChecklistStep'), step: IdSchemat, done: z.boolean() }),
  /**
   * Plan budowy (ADR-041, od schematu 15): tworzy `construction` z pustymi listami albo zmienia
   * proces i dzień startu (brak `start` — bez dnia startu); null usuwa cały stan budowy
   * (zdjęcia zostają w magazynie przeglądarki — cofnij je odzyskuje).
   */
  strictObject({
    type: literal('setConstructionPlan'),
    plan: z.nullable(strictObject({ processId: IdSchemat, start: z.optional(DzienSchemat) })),
  }),
  /** Cały rekord kroku procesu (jak `setLocalPlan`); null — krok nietknięty. */
  strictObject({
    type: literal('setConstructionStep'),
    stepId: IdSchemat,
    step: z.nullable(KrokBudowySchemat),
  }),
  /** Wykonawca: dodaje albo zastępuje po `id`. */
  strictObject({ type: literal('setContractor'), contractor: WykonawcaSchemat }),
  /** Usuwa wykonawcę; kroki, które go wskazywały, tracą `contractorId`. */
  strictObject({ type: literal('removeContractor'), contractorId: IdSchemat }),
  /** Wpis notatnika budowy: dodaje albo zastępuje po `id` (w miejscu listy). */
  strictObject({ type: literal('setJournalEntry'), entry: WpisNotatnikaSchemat }),
  /** Usuwa wpis notatnika (zdjęć z magazynu nie usuwa — cofnij musi je odzyskać). */
  strictObject({ type: literal('removeJournalEntry'), entryId: IdSchemat }),
  /**
   * Kosztorys (ADR-042, od schematu 16): tworzy `costs` z pustymi rekordami i listami albo
   * zmienia cennik i region (reszta zostaje); null usuwa cały kosztorys (skany zostają).
   */
  operacja('setCostPlan', {
    plan: z.nullable(z.pick(KosztorysSchemat, { priceSetId: true, region: true })),
  }),
  /** Cena użytkownika pozycji cennika; null — wróć do cennika. */
  operacja('setPriceOverride', { itemId: IdSchemat, price: z.nullable(CenaUzytkownikaSchemat) }),
  /** Stawka VAT (pkt bazowe) wpisana przez użytkownika; null — stawka z reguł albo brak. */
  operacja('setVatRate', { key: IdSchemat, rate: z.nullable(stawkaBp) }),
  /** Wybrany wariant grupy; null — wariant domyślny z danych. */
  operacja('setCostVariant', { groupId: IdSchemat, variantId: z.nullable(IdSchemat) }),
  /** Plan etapu podany ręcznie (gr); null — plan z kosztorysu. */
  operacja('setStageBudget', { stageId: IdSchemat, amount: z.nullable(kwotaGr) }),
  /** Założenia fundamentu; null — założenia z danych. */
  operacja('setFoundationAssumptions', { foundation: z.nullable(ZalozeniaFundamentuSchemat) }),
  /** Pozycja własna: dodaje albo zastępuje po `id` (w miejscu listy). */
  operacja('setCostItem', { item: PozycjaWlasnaSchemat }),
  /** Usuwa pozycję własną; wydatki, które ją wskazywały, tracą `itemId`. */
  operacja('removeCostItem', { itemId: IdSchemat }),
  /** Wydatek: dodaje albo zastępuje po `id` (w miejscu listy). */
  operacja('setExpense', { expense: WydatekSchemat }),
  /** Usuwa wydatek (skanów z magazynu nie usuwa — cofnij musi je odzyskać). */
  operacja('removeExpense', { expenseId: IdSchemat }),
  /** Sklep bazy cen (ADR-047): dodaje albo zastępuje po `id`. */
  operacja('setShop', { shop: SklepSchemat }),
  /** Usuwa sklep wraz z jego notowaniami; zakupy tracą `shopId` tego sklepu. */
  operacja('removeShop', { shopId: IdSchemat }),
  /** Notowanie ceny: dodaje albo zastępuje po `id` (sklep musi istnieć). */
  operacja('setPriceQuote', { quote: NotowanieSchemat }),
  /** Usuwa notowanie (bez kaskady — `quoteId` w nadpisaniu zostaje). */
  operacja('removePriceQuote', { quoteId: IdSchemat }),
  /** Decyzja zakupowa materiału; null — usuń decyzję. */
  operacja('setPurchase', { materialId: IdSchemat, purchase: z.nullable(ZakupSchemat) }),
  /** Import bazy cen: dodaje albo zastępuje po id (jedna operacja, jeden wpis historii). */
  operacja('mergePriceBook', {
    shops: z
      .array(SklepSchemat)
      .check(z.maxLength(MAKS_SKLEPOW, `Najwyżej ${MAKS_SKLEPOW} sklepów`)),
    quotes: z
      .array(NotowanieSchemat)
      .check(z.maxLength(MAKS_NOTOWAN, `Najwyżej ${MAKS_NOTOWAN} notowań`)),
  }),
  /**
   * Stan punktu listy kontrolnej (ADR-049 p. 10, od schematu 18): punkt z danych albo własny
   * (`moj-…` musi istnieć); null usuwa wpis. Tworzy `checks`, pusty kontener znika.
   */
  operacja('setCheckState', { itemId: IdSchemat, state: z.nullable(StanPunktuSchemat) }),
  /** Punkt własny: dodaje albo zastępuje po `id` (w miejscu listy). */
  operacja('setCustomCheck', { check: PunktWlasnySchemat }),
  /** Usuwa punkt własny: jego stan i `checkItemId` w wydatkach oraz pozycjach własnych. */
  operacja('removeCustomCheck', { id: PunktWlasnySchemat.shape.id }),
  /**
   * Budowa dla profesjonalisty (ADR-051 p. 3, od schematu 19): transza i zmiana zakresu —
   * dodaje albo zastępuje po `id` (wymaga kosztorysu); kredyt, przerwa z karty (klucz z danych),
   * rezerwa pogodowa — null usuwa; przegroda tworzy `energy`, ostatnia usunięta — usuwa je.
   */
  operacja('setTranche', { tranche: TranszaSchemat }),
  operacja('removeTranche', { id: IdSchemat }),
  operacja('setLoan', { loan: z.nullable(KredytSchemat) }),
  operacja('setScopeChange', { change: ZmianaZakresuSchemat }),
  operacja('removeScopeChange', { id: IdSchemat }),
  operacja('setTechGap', { gapId: IdSchemat, gap: z.nullable(PrzerwaProjektuSchemat) }),
  operacja('setWeatherReserve', { days: z.nullable(liczbaOd1(365)) }),
  operacja('setPartition', { partition: PrzegrodaSchemat }),
  operacja('removePartition', { id: IdSchemat }),
  /** Usuwa wszystkie przegrody (`energy`) — tylko null. */
  operacja('setEnergy', { energy: z.null() }),
  /** „Wyczyść listy” — tylko null (w UI po migawce `przed-wyczyszczeniem-list`). */
  operacja('setChecks', { checks: z.null() }),
  /**
   * Dane projektu (ADR-050 p. 9, od schematu 18): pola nieobecne są usuwane, pusty obiekt albo
   * null — brak `info`.
   */
  operacja('setProjectInfo', { info: z.nullable(InfoPolaSchemat) }),
  /** Bok od drogi (numer boku granicy) albo null — działka bez wskazanej drogi. */
  strictObject({ type: literal('setRoad'), edge: z.nullable(z.int().check(z.nonnegative())) }),
  /**
   * Ogrodzenie albo ściana działowa (od schematu 12): nowa linia łamana (bramy / drzwi
   * zostają — poprawność sprawdza schemat).
   */
  z.extend(ObiektIdSchemat, {
    type: literal('setFencePath'),
    points: z.array(PunktSchemat).check(z.minLength(2)),
  }),
  /** Brama/furtka: dodaje albo zastępuje (to samo `id`). */
  strictObject({ type: literal('setGate'), objectId: IdSchemat, gate: BramaSchemat }),
  strictObject({ type: literal('removeGate'), objectId: IdSchemat, gateId: IdSchemat }),
  /** Drzwi w ścianie działowej: dodaje albo zastępuje (to samo `id`). Od schematu 12. */
  strictObject({ type: literal('setDoor'), objectId: IdSchemat, door: DrzwiSchemat }),
  strictObject({ type: literal('removeDoor'), objectId: IdSchemat, doorId: IdSchemat }),
  /**
   * Atrybuty zależne od typu obiektu (wiata: `parking`, szambo: `kind`/`capacity`/`shape`,
   * studnia: `kind`, drzewo: `kind`, taras: `elevation`, ściana działowa: `thickness`, dom:
   * `wallThickness`). Atrybut, którego typ nie ma, odrzuca walidacja wyniku.
   */
  /**
   * Kondygnacja domu (ADR-039): dodaje albo zastępuje po `id`. Przy zastąpieniu `rooms`,
   * `stairs` i `furniture` (ADR-040) zostają, przy dodaniu — puste. `index` tylko przy dodaniu
   * (brak — miejsce według rodzaju). Od schematu 13.
   */
  strictObject({
    type: literal('setFloor'),
    objectId: IdSchemat,
    floor: z.omit(KondygnacjaSchemat, { rooms: true, stairs: true, furniture: true }),
    index: z.optional(z.int().check(z.nonnegative(), z.maximum(MAKS_KONDYGNACJI))),
  }),
  /**
   * Usuwa kondygnację z zawartością: otwory, schody, nadpisania pomieszczeń, meble (ADR-040)
   * i ściany działowe z tym `floor`; parteru nie usuwa (ADR-039).
   */
  strictObject({ type: literal('removeFloor'), objectId: IdSchemat, floorId: IdSchemat }),
  /** Kondygnacja ściany działowej albo null — reguła domyślna (ADR-039). */
  strictObject({
    type: literal('setPartitionFloor'),
    id: IdSchemat,
    floor: z.nullable(IdSchemat),
  }),
  /** Schody: dodaje albo zastępuje po `id` — także przeniesienie na inną kondygnację. */
  strictObject({
    type: literal('setStairs'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    stairs: SchodySchemat,
  }),
  strictObject({ type: literal('removeStairs'), objectId: IdSchemat, stairsId: IdSchemat }),
  /** Nadpisanie pomieszczenia: dodaje albo zastępuje po `id` (także na innej kondygnacji). */
  strictObject({
    type: literal('setRoom'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    room: PomieszczenieSchemat,
  }),
  strictObject({ type: literal('removeRoom'), objectId: IdSchemat, roomId: IdSchemat }),
  /**
   * Mebel (ADR-040): dodaje albo zastępuje po `id` — także przeniesienie na inną kondygnację
   * (przesunięcie, obrót, kolor, odbicie: jedna operacja na upuszczenie). Od schematu 14.
   */
  strictObject({
    type: literal('setFurniture'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    furniture: MebelSchemat,
  }),
  strictObject({
    type: literal('removeFurniture'),
    objectId: IdSchemat,
    furnitureId: IdSchemat,
  }),
  /** Styl wnętrza domu (ADR-040); null — bez stylu. Od schematu 14. */
  strictObject({
    type: literal('setInteriorStyle'),
    objectId: IdSchemat,
    style: z.nullable(IdSchemat),
  }),
  strictObject({ type: literal('addDimension'), dimension: WymiarRecznySchemat }),
  strictObject({ type: literal('removeDimension'), id: IdSchemat }),
  z.extend(ObiektIdSchemat, {
    type: literal('setAttributes'),
    attributes: z
      .partial(
        strictObject({
          parking: z.boolean(),
          // Rodzaje drzewa (`deciduous`, `conifer`) — od schematu 8 (E3-03, ADR-023).
          kind: z.enum(['tank', 'treatment', 'dug', 'drilled', 'deciduous', 'conifer']),
          capacity: z.int().check(z.positive(), z.maximum(1_000_000)),
          shape: z.enum(['rect', 'circle']),
          elevation: mmNieujemne,
          // Grubość ściany działowej — od schematu 12 (E8-01).
          thickness: z.int().check(z.positive(), z.maximum(1000)),
          // Grubość ścian zewnętrznych domu — od schematu 13 (ADR-039); zakres sprawdza DomSchemat.
          wallThickness: z.int().check(z.positive(), z.maximum(1000)),
        }),
      )
      .check(z.refine((a) => Object.keys(a).length > 0, 'Podaj co najmniej jeden atrybut')),
  }),
] as const;

export const OperacjaPojedynczaSchemat = z.discriminatedUnion('type', [...OPERACJE_POJEDYNCZE]);

/** Najwięcej operacji w jednej operacji `batch` (ADR-019). */
export const MAKS_OPERACJI_ZBIORCZEJ = 1000;

export const OperacjaSchemat = z.discriminatedUnion('type', [
  ...OPERACJE_POJEDYNCZE,
  /**
   * Kilka operacji jako jedna zmiana (E2-09, ADR-019): wykonywane po kolei, walidacja wyniku
   * po wszystkich, jedna pozycja w historii — „cofnij” cofa całość (np. usunięcie albo
   * wklejenie kilku obiektów). Bez zagnieżdżania.
   */
  strictObject({
    type: literal('batch'),
    ops: z
      .array(OperacjaPojedynczaSchemat)
      .check(z.minLength(1), z.maxLength(MAKS_OPERACJI_ZBIORCZEJ)),
  }),
]);

export const WpisHistoriiSchemat = strictObject({
  op: OperacjaSchemat,
  time: z.iso.datetime(),
});

export const ProjektSchemat = strictObject({
  schemaVersion: literal(WERSJA_SCHEMATU),
  units: literal('mm'),
  site: DzialkaSchemat,
  objects: z.array(ObiektSchemat),
  dimensions: z.array(WymiarRecznySchemat),
  history: z.array(WpisHistoriiSchemat),
  /** Procedury wybrane przez użytkownika: id obiektu → procedura (od schematu 11). */
  procedures: z.optional(z.record(IdSchemat, ProceduraSchemat)),
  /** Identyfikatory zrobionych kroków listy kontrolnej, bez powtórzeń (od schematu 11). */
  checklist: z.optional(z.array(IdSchemat)),
  /** Stan budowy (ADR-041, od schematu 15); brak — bez planu budowy. */
  construction: z.optional(BudowaSchemat),
  /** Kosztorys i wydatki (ADR-042, od schematu 16); brak — bez kosztorysu. */
  costs: z.optional(KosztorysSchemat),
  /** Stan list kontrolnych budowy (ADR-049, od schematu 18); brak — wszystkie punkty nietknięte. */
  checks: z.optional(ListyKontrolneSchemat),
  /** Dane projektu: nazwa, inwestor, adres, autor, rewizja (ADR-050, od schematu 18). */
  info: z.optional(InfoProjektuSchemat),
  /** Przegrody do liczenia U (od schematu 19, ADR-051). */
  energy: z.optional(EnergiaSchemat),
}).check(
  z.superRefine((projekt, ctx) => {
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
    // Kondygnacje: id unikalne w całym projekcie — ściana działowa wskazuje kondygnację bez
    // wskazania domu (ADR-039).
    const kondygnacje = new Set<string>();
    projekt.objects.forEach((o, i) => {
      if (o.type !== 'house') return;
      o.floors.forEach((f, j) => {
        if (kondygnacje.has(f.id) && !o.floors.slice(0, j).some((g) => g.id === f.id)) {
          ctx.addIssue({
            code: 'custom',
            message: `Powtórzony identyfikator kondygnacji „${f.id}”`,
            path: ['objects', i, 'floors', j, 'id'],
          });
        }
        kondygnacje.add(f.id);
      });
    });
    projekt.objects.forEach((o, i) => {
      if (o.type === 'partition' && o.floor !== undefined && !kondygnacje.has(o.floor)) {
        ctx.addIssue({
          code: 'custom',
          message: `Nie ma kondygnacji „${o.floor}”`,
          path: ['objects', i, 'floor'],
        });
      }
    });
    const idWymiarow = new Set<string>();
    projekt.dimensions.forEach((w, i) => {
      if (idWymiarow.has(w.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzony identyfikator wymiaru „${w.id}”`,
          path: ['dimensions', i, 'id'],
        });
      }
      idWymiarow.add(w.id);
    });
    for (const idObiektu of Object.keys(projekt.procedures ?? {})) {
      if (!id.has(idObiektu)) {
        ctx.addIssue({
          code: 'custom',
          message: `Procedura dla nieistniejącego obiektu „${idObiektu}”`,
          path: ['procedures', idObiektu],
        });
      }
    }
    // Pozycje własne i wydatki: id unikalne razem i względem obiektów (ADR-042).
    if (projekt.costs) {
      const idKosztow = new Set(id);
      walidujUnikalne(projekt.costs.items, ['costs', 'items'], ctx, idKosztow);
      walidujUnikalne(projekt.costs.expenses, ['costs', 'expenses'], ctx, idKosztow);
      // Sklepy i notowania (ADR-047): wspólna przestrzeń id; sklep notowania musi istnieć.
      walidujUnikalne(projekt.costs.shops ?? [], ['costs', 'shops'], ctx, idKosztow);
      walidujUnikalne(projekt.costs.quotes ?? [], ['costs', 'quotes'], ctx, idKosztow);
      const sklepy = new Set((projekt.costs.shops ?? []).map((x) => x.id));
      (projekt.costs.quotes ?? []).forEach((n, i) => {
        if (!sklepy.has(n.shopId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Nie ma sklepu „${n.shopId}”`,
            path: ['costs', 'quotes', i, 'shopId'],
          });
        }
      });
    }
    // Powiązanie z punktem własnym (ADR-049 p. 9): `moj-…` musi istnieć w `checks.custom`.
    const wlasne = walidujUnikalne(projekt.checks?.custom ?? [], ['checks', 'custom'], ctx);
    for (const lista of ['items', 'expenses'] as const) {
      projekt.costs?.[lista].forEach(({ checkItemId: punkt }, i) => {
        if (punkt?.startsWith('moj-') && !wlasne.has(punkt)) {
          ctx.addIssue({
            code: 'custom',
            message: `Nie ma punktu własnego „${punkt}”`,
            path: ['costs', lista, i, 'checkItemId'],
          });
        }
      });
    }
    const kroki = projekt.checklist ?? [];
    if (new Set(kroki).size !== kroki.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'Powtórzony krok listy kontrolnej',
        path: ['checklist'],
      });
    }
  }),
);

export type Punkt = z.infer<typeof PunktSchemat>;
export type Otwor = z.infer<typeof OtworSchemat>;
export type Sciana = z.infer<typeof ScianaSchemat>;
export type Dach = z.infer<typeof DachSchemat>;
export type Dom = z.infer<typeof DomSchemat>;
export type Brama = z.infer<typeof BramaSchemat>;
export type Drzwi = z.infer<typeof DrzwiSchemat>;
export type WymiarReczny = z.infer<typeof WymiarRecznySchemat>;
export type Obiekt = z.infer<typeof ObiektSchemat>;
export type Dzialka = z.infer<typeof DzialkaSchemat>;
export type PlanMiejscowy = z.infer<typeof PlanMiejscowySchemat>;
export type LiniaZabudowy = z.infer<typeof LiniaZabudowySchemat>;
export type Operacja = z.infer<typeof OperacjaSchemat>;
export type OperacjaPojedyncza = z.infer<typeof OperacjaPojedynczaSchemat>;
export type WpisHistorii = z.infer<typeof WpisHistoriiSchemat>;
export type Projekt = z.infer<typeof ProjektSchemat>;
export type Kondygnacja = z.infer<typeof KondygnacjaSchemat>;
export type Schody = z.infer<typeof SchodySchemat>;
export type Pomieszczenie = z.infer<typeof PomieszczenieSchemat>;
export type Mebel = z.infer<typeof MebelSchemat>;
export type Budowa = z.infer<typeof BudowaSchemat>;
export type KrokBudowy = z.infer<typeof KrokBudowySchemat>;
export type Wykonawca = z.infer<typeof WykonawcaSchemat>;
export type WpisNotatnika = z.infer<typeof WpisNotatnikaSchemat>;
export type Kosztorys = z.infer<typeof KosztorysSchemat>;
export type Sklep = z.infer<typeof SklepSchemat>;
export type Notowanie = z.infer<typeof NotowanieSchemat>;
export type Zakup = z.infer<typeof ZakupSchemat>;
export type JednostkaZakupu = (typeof JEDNOSTKI_ZAKUPU)[number];
export type CenaUzytkownika = z.infer<typeof CenaUzytkownikaSchemat>;
export type PozycjaWlasna = z.infer<typeof PozycjaWlasnaSchemat>;
export type Wydatek = z.infer<typeof WydatekSchemat>;
export type StanPunktu = z.infer<typeof StanPunktuSchemat>;
export type PunktWlasny = z.infer<typeof PunktWlasnySchemat>;
export type ListyKontrolne = z.infer<typeof ListyKontrolneSchemat>;
export type InfoProjektu = z.infer<typeof InfoProjektuSchemat>;
export type Transza = z.infer<typeof TranszaSchemat>;
export type Kredyt = z.infer<typeof KredytSchemat>;
export type ZmianaZakresu = z.infer<typeof ZmianaZakresuSchemat>;
export type PrzerwaProjektu = z.infer<typeof PrzerwaProjektuSchemat>;
export type Protokol = z.infer<typeof ProtokolSchemat>;
export type Powtarzanie = z.infer<typeof PowtarzanieSchemat>;
export type Okres = z.infer<typeof OkresSchemat>;
export type Przegroda = z.infer<typeof PrzegrodaSchemat>;
export type WarstwaPrzegrody = z.infer<typeof WarstwaPrzegrodySchemat>;
export type Energia = z.infer<typeof EnergiaSchemat>;
export type ZalozeniaFundamentu = z.infer<typeof ZalozeniaFundamentuSchemat>;
export type RegionKosztorysu = (typeof REGIONY_KOSZTORYSU)[number];
export type Wykonczenie = z.infer<typeof WykonczenieSchemat>;
export type ProceduraProjektu = z.infer<typeof ProceduraSchemat>;

/** Zamienia błędy Zod na czytelne komunikaty ze ścieżką pola, np. „site.boundary[1][0]: …”. */
export function opiszBledy(blad: z.core.$ZodError): string[] {
  return blad.issues.map((problem) => {
    const sciezka = problem.path
      .map((s, i) => (typeof s === 'number' ? `[${s}]` : `${i === 0 ? '' : '.'}${String(s)}`))
      .join('');
    return sciezka ? `${sciezka}: ${problem.message}` : problem.message;
  });
}
