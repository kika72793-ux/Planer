import { z } from 'zod';
import { czyProsty } from '@/geometria/wielokat';
import { MAKS_WSPOLRZEDNA, PELNY_KAT, TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import { bledyDachu } from '@/projekt/dach';
import {
  MAKS_KONDYGNACJI,
  MIN_KONDYGNACJI,
  poziomyKondygnacji,
  RANGA_KONDYGNACJI,
  type RodzajKondygnacji,
} from '@/projekt/kondygnacje';
import { bledyObrysu, MAKS_BOKOW_OBRYSU, obrysLokalny } from '@/projekt/obrys';
import { dlugoscSciany } from '@/projekt/sciany';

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

z.config(z.locales.pl());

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
 *   opcjonalne; `CenaUzytkownika.quoteId`; kwoty w groszach) — E18-01a, ADR-047.
 * - 18 — (E21-02a/02b) `checks`, `info`, `checkItemId` i operacje list: kopia odpowiada schematowi 18
 *   (te same reguły i komunikaty co `src/projekt/schemat.ts`).
 * - 19 — (E22-02a/02b) kopia odpowiada schematowi 19: transze, kredyt, zmiany, przerwy, rezerwa,
 *   protokoły, powtarzanie, okresy, przegrody i 10 operacji (te same reguły i komunikaty).
 */
export const WERSJA_SCHEMATU = 19;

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
export const Punkt2180Schemat = z.tuple([mm, mm]);
export const IdSchemat = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, 'Identyfikator: małe litery, cyfry i myślniki');

/** Wierzchołek obrysu budynku w układzie lokalnym (ADR-020): 0…MAKS_WSPOLRZEDNA. */
const PunktObrysuSchemat = z.tuple([
  z.int().min(0).max(MAKS_WSPOLRZEDNA),
  z.int().min(0).max(MAKS_WSPOLRZEDNA),
]);
const ObrysSchemat = z.array(PunktObrysuSchemat).min(3).max(MAKS_BOKOW_OBRYSU);

/** Numer boku obrysu (ściany) albo rzutu (spadek dachu): 0…n−1. */
const NumerBokuSchemat = z
  .int()
  .min(0)
  .max(MAKS_BOKOW_OBRYSU - 1);

/**
 * Skrzydło drzwi (ADR-039): `hinge` i `swing` tylko w drzwiach i tylko razem (brak obu —
 * przerwa bez skrzydła).
 */
function walidujSkrzydlo(
  o: { hinge?: string | undefined; swing?: string | undefined },
  drzwi: boolean,
  ctx: z.RefinementCtx,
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

export const OtworSchemat = z
  .strictObject({
    id: IdSchemat,
    kind: z.enum(['window', 'door']),
    /** Odległość od początku ściany (lewy narożnik z zewnątrz) do krawędzi otworu. */
    at: mmNieujemne,
    width: mmDodatnie,
    height: mmDodatnie.optional(),
    /**
     * Wysokość dolnej krawędzi otworu nad posadzką kondygnacji (parapet); dla parteru — nad
     * terenem (ADR-039).
     */
    sill: mmNieujemne.optional(),
    /** Kondygnacja domu (id z `floors`) — obowiązkowa w domu, w garażu i budynku gospodarczym brak (od schematu 13). */
    floor: IdSchemat.optional(),
    /** Drzwi: zawiasy przy początku albo końcu otworu wzdłuż ściany (od schematu 13). */
    hinge: z.enum(['start', 'end']).optional(),
    /** Drzwi: otwierane do wnętrza albo na zewnątrz (od schematu 13). */
    swing: z.enum(['in', 'out']).optional(),
  })
  .superRefine((o, ctx) => walidujSkrzydlo(o, o.kind === 'door', ctx));

export const ScianaSchemat = z.strictObject({
  /** Numer boku obrysu (ADR-020). */
  side: NumerBokuSchemat,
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
  /**
   * Jednospadowy: `fall` — numer boku rzutu (ściany skrajnej), w stronę którego dach opada
   * (tam jest okap dolny); prostokąt: 0 = S, 1 = E, 2 = N, 3 = W.
   */
  z.strictObject({ type: z.literal('shed'), fall: NumerBokuSchemat, ...wspolneDachu }),
  /** Dwuspadowy: `ridge` — oś lokalna, wzdłuż której biegnie kalenica (x: połacie S i N). */
  z.strictObject({ type: z.literal('gable'), ridge: z.enum(['x', 'y']), ...wspolneDachu }),
  z.strictObject({ type: z.literal('hip'), ...wspolneDachu }),
]);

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
function walidujSciany(dom: BudynekDoWalidacji, ctx: z.RefinementCtx, idOtworow: Set<string>) {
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
function walidujDach(dom: ObiektZDachemDoWalidacji, ctx: z.RefinementCtx, idOtworow: Set<string>) {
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
const NazwaSchemat = z.string().max(40).regex(/\S/, 'Nazwa nie może być pusta');

/** Kolor w zapisie `#rrggbb` (małe litery). */
const KolorSchemat = z.string().regex(/^#[0-9a-f]{6}$/, 'Kolor w zapisie #rrggbb (małe litery)');

/** Wykończenie powierzchni (ADR-039): materiał z katalogu wykończeń i opcjonalny kolor. */
export const WykonczenieSchemat = z.strictObject({
  material: IdSchemat,
  color: KolorSchemat.optional(),
});

/**
 * Nadpisanie pomieszczenia (ADR-039): wielokąty pomieszczeń są pochodne — zapisujemy tylko
 * nazwę, funkcję i wykończenia, przypięte punktem `at` (układ lokalny domu).
 */
export const PomieszczenieSchemat = z.strictObject({
  id: IdSchemat,
  at: PunktSchemat,
  name: NazwaSchemat.optional(),
  use: z
    .enum([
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
    ])
    .optional(),
  floorFinish: WykonczenieSchemat.optional(),
  wallFinish: WykonczenieSchemat.optional(),
  ceilingFinish: WykonczenieSchemat.optional(),
});

/**
 * Schody (ADR-039) z tej kondygnacji na następną, w układzie lokalnym domu: `pos` — narożnik
 * startu biegu (pierwsze podniesienie), `rot` — obrót, `width` — szerokość biegu, `risers` —
 * liczba podniesień, `going` — szerokość stopnia na linii ruchu. Zabiegowe i ze spocznikiem
 * (`l`) mają kierunek zakrętu `turn` i liczbę podniesień przed zakrętem `split`.
 */
export const SchodySchemat = z
  .strictObject({
    id: IdSchemat,
    pos: PunktSchemat,
    rot: kat,
    kind: z.enum(['straight', 'l', 'winder']),
    width: z.int().min(600).max(2000),
    risers: z.int().min(2).max(30),
    going: z.int().min(150).max(400),
    turn: z.enum(['left', 'right']).optional(),
    split: z.int().min(1).optional(),
  })
  .superRefine((s, ctx) => {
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
  });

/** Najwięcej mebli na jednej kondygnacji (ADR-040). */
export const MAKS_MEBLI_KONDYGNACJI = 150;
/** Zakres szerokości i głębokości mebla (mm, ADR-040). */
export const MIN_ROZMIARU_MEBLA = 50;
export const MAKS_ROZMIARU_MEBLA = 6000;
/** Zakres wysokości mebla — górna krawędź nad posadzką (mm, ADR-040). */
export const MIN_WYSOKOSCI_MEBLA = 5;
export const MAKS_WYSOKOSCI_MEBLA = 3500;

const rozmiarMebla = z.int().min(MIN_ROZMIARU_MEBLA).max(MAKS_ROZMIARU_MEBLA);

/**
 * Mebel (ADR-040) w układzie lokalnym domu: `pos` — narożnik lokalny (0, 0) mebla (oś x wzdłuż
 * szerokości, oś y w głąb, przód = bok y = głębokość), `rot` — obrót wokół `pos`, `size` —
 * migawka wymiarów z katalogu `[szerokość, głębokość, wysokość]`, `color` — barwa elementów
 * kolorowanych, `mirror` — odbicie względem osi x = szerokość/2. Istnienia `catalogId`
 * w katalogu schemat nie sprawdza (plik nie zależy od wersji katalogu).
 */
export const MebelSchemat = z.strictObject({
  id: IdSchemat,
  catalogId: z
    .string()
    .max(64)
    .regex(
      /^[a-z0-9]+(-[a-z0-9]+)*$/,
      'Pozycja katalogu: małe litery, cyfry i pojedyncze myślniki',
    ),
  pos: PunktSchemat,
  rot: kat,
  size: z.tuple([
    rozmiarMebla,
    rozmiarMebla,
    z.int().min(MIN_WYSOKOSCI_MEBLA).max(MAKS_WYSOKOSCI_MEBLA),
  ]),
  color: KolorSchemat.optional(),
  mirror: z.boolean().optional(),
});

/**
 * Kondygnacja domu (ADR-039): `height` — wysokość w świetle, `slab` — grubość stropu nad nią.
 * Poziom nie jest zapisywany — wylicza go `poziomyKondygnacji`. Meble `furniture` od schematu 14
 * (ADR-040).
 */
export const KondygnacjaSchemat = z.strictObject({
  id: IdSchemat,
  name: NazwaSchemat,
  kind: z.enum(['basement', 'ground', 'upper', 'attic']),
  height: z.int().min(1800).max(6000),
  slab: z.int().min(0).max(1000),
  rooms: z.array(PomieszczenieSchemat),
  stairs: z.array(SchodySchemat),
  furniture: z.array(MebelSchemat).max(MAKS_MEBLI_KONDYGNACJI),
});

/**
 * Kondygnacje domu: unikalne id (w domu — w całym projekcie sprawdza `ProjektSchemat`),
 * dokładnie jeden parter, rodzaje od dołu w kolejności piwnice, parter, piętra, poddasze
 * (najwyżej jedno), schody nie na najwyższej kondygnacji; id schodów, nadpisań pomieszczeń
 * i mebli (ADR-040) we wspólnej przestrzeni nazw z otworami i oknami dachowymi.
 */
function walidujKondygnacje(
  floors: readonly z.infer<typeof KondygnacjaSchemat>[],
  ctx: z.RefinementCtx,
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
  outline: ObrysSchemat.optional(),
};

/**
 * Obrys, ściany i dach budynku. Zwraca zbiór id otworów i okien dachowych (do dalszej
 * walidacji) albo null, gdy obrys jest niepoprawny.
 */
function walidujBudynek(
  b: BudynekDoWalidacji & ObiektZDachemDoWalidacji,
  ctx: z.RefinementCtx,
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
  z
    .strictObject({ ...polaBudynku, type: z.literal(typ) })
    .superRefine((b, ctx) => void walidujBudynek(b, ctx));

/**
 * Dom (ADR-039): jak budynek, a do tego grubość ścian zewnętrznych `wallThickness` (ściana do
 * wnętrza od obrysu) i kondygnacje `floors` w kolejności od dołu.
 */
export const DomSchemat = z
  .strictObject({
    ...polaBudynku,
    type: z.literal('house'),
    wallThickness: z.int().min(100).max(1000),
    floors: z.array(KondygnacjaSchemat).min(MIN_KONDYGNACJI).max(MAKS_KONDYGNACJI),
    /** Styl wnętrza domu (ADR-040, id stylu z danych); brak — bez stylu. Od schematu 14. */
    interiorStyle: IdSchemat.optional(),
  })
  .superRefine((b, ctx) => {
    const id = walidujBudynek(b, ctx);
    walidujKondygnacje(b.floors, ctx, id ?? new Set());
  });
export const GarazSchemat = budynek('garage');
export const BudynekGospodarczySchemat = budynek('outbuilding');

/** Wiata: dach na słupach, bez ścian; `parking` — wiata nad miejscem postojowym. */
export const WiataSchemat = z
  .strictObject({
    ...prostokatny,
    type: z.literal('carport'),
    height: mmDodatnie,
    roof: DachSchemat,
    parking: z.boolean(),
  })
  .superRefine((w, ctx) => walidujDach(w, ctx, new Set()));

/** Altana: lekka budowla ogrodowa z dachem, bez ścian w modelu. */
export const AltanaSchemat = z
  .strictObject({
    ...prostokatny,
    type: z.literal('gazebo'),
    height: mmDodatnie,
    roof: DachSchemat,
  })
  .superRefine((a, ctx) => walidujDach(a, ctx, new Set()));

/** Taras: nawierzchnia; `elevation` — wysokość posadzki nad terenem (0 — na gruncie). */
export const TarasSchemat = z.strictObject({
  ...prostokatny,
  type: z.literal('terrace'),
  elevation: mmNieujemne,
});

/** Podjazd (nawierzchnia). */
export const PodjazdSchemat = z.strictObject({ ...prostokatny, type: z.literal('driveway') });

/** Miejsce postojowe na otwartym terenie. */
export const MiejscePostojoweSchemat = z.strictObject({
  ...prostokatny,
  type: z.literal('parking'),
});

/** Obrys okrągły (`shape: 'circle'`, studnia, zieleń) wpisany w kwadrat `size` — boki muszą być równe. */
function walidujKolo(o: { size: [number, number] }, ctx: z.RefinementCtx) {
  if (o.size[0] !== o.size[1]) {
    ctx.addIssue({
      code: 'custom',
      message: 'Obiekt okrągły: szerokość i głębokość (średnica) muszą być równe',
      path: ['size'],
    });
  }
}

/** Szambo (zbiornik bezodpływowy) albo przydomowa oczyszczalnia; pojemność w litrach. */
export const SzamboSchemat = z
  .strictObject({
    ...prostokatny,
    type: z.literal('septic'),
    kind: z.enum(['tank', 'treatment']),
    /** Pojemność w litrach (np. 10 000 = 10 m³). */
    capacity: z.int().positive().max(1_000_000),
    shape: z.enum(['rect', 'circle']),
  })
  .superRefine((o, ctx) => {
    if (o.shape === 'circle') walidujKolo(o, ctx);
  });

/** Studnia (kopana albo wiercona) — obrys okrągły wpisany w `size`. */
export const StudniaSchemat = z
  .strictObject({ ...prostokatny, type: z.literal('well'), kind: z.enum(['dug', 'drilled']) })
  .superRefine(walidujKolo);

/**
 * Drzewo (ADR-023): korona — koło wpisane w `size` (boki równe, jak studnia); `height` —
 * wysokość całkowita od terenu do wierzchołka korony. `rot` nic nie zmienia.
 */
export const DrzewoSchemat = z
  .strictObject({
    ...prostokatny,
    type: z.literal('tree'),
    kind: z.enum(['deciduous', 'conifer']),
    height: z.int().positive().max(60_000),
  })
  .superRefine(walidujKolo);

/** Krzew (ADR-023): koło wpisane w `size`, `height` — wysokość całkowita. */
export const KrzewSchemat = z
  .strictObject({
    ...prostokatny,
    type: z.literal('shrub'),
    height: z.int().positive().max(10_000),
  })
  .superRefine(walidujKolo);

/** Brama (wjazdowa) albo furtka w ogrodzeniu; `at` — odległość od pierwszego punktu wzdłuż linii. */
export const BramaSchemat = z.strictObject({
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
  ctx: z.RefinementCtx,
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
export const OgrodzenieSchemat = z
  .strictObject({
    id: IdSchemat,
    type: z.literal('fence'),
    points: z.array(PunktSchemat).min(2),
    height: mmDodatnie,
    gates: z.array(BramaSchemat),
  })
  .superRefine((o, ctx) =>
    walidujLamana(o.points, o.gates, ctx, {
      pole: 'gates',
      kolejnePunkty: 'Dwa kolejne punkty ogrodzenia w tym samym miejscu',
      przerwyDopelniacz: 'bramy',
      wychodzi: 'Brama wychodzi poza ogrodzenie',
      zalamanie: 'Brama przechodzi przez załamanie ogrodzenia — musi leżeć na jednym odcinku',
      nachodza: 'Bramy nachodzą na siebie',
    }),
  );

/**
 * Drzwi w ścianie działowej (E8-01): przerwa `width` od `at` mm wzdłuż łamanej. Od schematu 13
 * opcjonalne skrzydło (ADR-039): zawiasy `hinge` przy początku albo końcu przerwy wzdłuż
 * łamanej i kierunek otwierania `swing` (w lewo / w prawo względem kierunku łamanej) — oba
 * razem; brak — przerwa bez skrzydła.
 */
export const DrzwiSchemat = z
  .strictObject({
    id: IdSchemat,
    at: mmNieujemne,
    width: mmDodatnie,
    hinge: z.enum(['start', 'end']).optional(),
    swing: z.enum(['left', 'right']).optional(),
  })
  .superRefine((d, ctx) => walidujSkrzydlo(d, true, ctx));

/**
 * Ściana działowa (E8-01) — wnętrze domu: łamana w układzie działki (jak ogrodzenie, bez
 * `pos`/`rot`), grubość i wysokość w mm, drzwi jako przerwy. Nie wlicza się do zabudowy
 * ani do reguł (kategoria `wnetrze`).
 */
export const ScianaDzialowaSchemat = z
  .strictObject({
    id: IdSchemat,
    type: z.literal('partition'),
    points: z.array(PunktSchemat).min(2),
    thickness: z.int().positive().max(1000),
    height: mmDodatnie,
    doors: z.array(DrzwiSchemat),
    /**
     * Kondygnacja domu (id z `floors`, od schematu 13). Brak — parter domu, w którego obrysie
     * leży pierwszy punkt; poza domem — ściana „luźna” (ADR-039).
     */
    floor: IdSchemat.optional(),
  })
  .superRefine((o, ctx) =>
    walidujLamana(o.points, o.doors, ctx, {
      pole: 'doors',
      kolejnePunkty: 'Dwa kolejne punkty ściany działowej w tym samym miejscu',
      przerwyDopelniacz: 'drzwi',
      wychodzi: 'Drzwi wychodzą poza ścianę',
      zalamanie: 'Drzwi przechodzą przez załamanie ściany — muszą leżeć na jednym odcinku',
      nachodza: 'Drzwi nachodzą na siebie',
    }),
  );

/** Wszystkie rodzaje obiektów (ADR-014). */
export const ObiektSchemat = z.discriminatedUnion('type', [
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
]);

/** Udział (np. powierzchni zabudowy) albo wskaźnik intensywności w setnych procenta: 30 % = 3000, 0,6 = 6000. */
const setneProcenta = z.int().min(0).max(10_000);
const intensywnosc = z.int().min(0).max(1_000_000);

/** Linia zabudowy: równoległa do boku granicy `edge`, w odległości `distance` w głąb działki. */
export const LiniaZabudowySchemat = z.strictObject({
  edge: z.int().nonnegative(),
  distance: mmNieujemne.max(MAKS_WSPOLRZEDNA),
});

/**
 * Ustalenia planu miejscowego (MPZP) albo decyzji o warunkach zabudowy (WZ) wpisane z wypisu
 * (E4-08, ADR-030) — działają tylko w tym projekcie. Brak pola = plan nie ustala wartości.
 */
export const PlanMiejscowySchemat = z
  .strictObject({
    kind: z.enum(['MPZP', 'WZ']),
    /** Numer uchwały albo decyzji (tekst z wypisu). */
    reference: z.string().trim().max(200),
    /** Data uchwały / decyzji (RRRR-MM-DD). */
    date: z.iso.date().optional(),
    maxCoverage: setneProcenta.optional(),
    minBiological: setneProcenta.optional(),
    minIntensity: intensywnosc.optional(),
    maxIntensity: intensywnosc.optional(),
    maxHeight: mmDodatnie.optional(),
    minRoofPitch: nachylenieDachu.optional(),
    maxRoofPitch: nachylenieDachu.optional(),
    buildingLines: z.array(LiniaZabudowySchemat),
  })
  .superRefine((p, ctx) => {
    const para = (min: number | undefined, max: number | undefined, sciezka: string) => {
      if (min !== undefined && max !== undefined && min > max) {
        ctx.addIssue({ code: 'custom', message: 'Minimum większe niż maksimum', path: [sciezka] });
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
  });

export const ZasadyDzialkiSchemat = z.strictObject({
  /** Zestaw reguł, np. „WT-2024”. */
  preset: z.string().min(1),
  /** Nadpisania progów z MPZP/WZ: identyfikator reguły → próg w mm. */
  overrides: z.record(z.string(), mm),
  /** Ustalenia MPZP / WZ (od schematu 10). */
  local: PlanMiejscowySchemat.optional(),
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
  });

const ObiektIdSchemat = z.strictObject({ id: IdSchemat });

/** Wymiar dodany ręcznie między dwoma punktami działki (E2-07). */
export const WymiarRecznySchemat = z
  .strictObject({ id: IdSchemat, a: PunktSchemat, b: PunktSchemat })
  .refine((w) => w.a[0] !== w.b[0] || w.a[1] !== w.b[1], {
    message: 'Wymiar musi mieć dwa różne punkty',
    path: ['b'],
  });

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
export const IdZdjeciaSchemat = z.string().regex(/^zdj-[a-z0-9]{12,32}$/, 'Identyfikator zdjęcia');
const TekstSchemat = (maks: number) => z.string().max(maks).regex(/\S/, 'Tekst nie może być pusty');

/** `do` nie wcześniej niż `od` (daty ISO porównywalne jak tekst). */
function walidujZakres(
  od: string | undefined,
  doDnia: string | undefined,
  pole: string,
  ctx: z.RefinementCtx,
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
export const KrokBudowySchemat = z
  .strictObject({
    status: z.enum(['todo', 'doing', 'done', 'skipped']),
    planStart: DzienSchemat.optional(),
    planEnd: DzienSchemat.optional(),
    start: DzienSchemat.optional(),
    end: DzienSchemat.optional(),
    contractorId: IdSchemat.optional(),
    notes: z.string().max(1000).optional(),
    documents: z.array(IdSchemat).max(100).optional(),
    remindOn: DzienSchemat.optional(),
  })
  .superRefine((k, ctx) => {
    walidujZakres(k.planStart, k.planEnd, 'planEnd', ctx);
    walidujZakres(k.start, k.end, 'end', ctx);
    if (k.documents && new Set(k.documents).size !== k.documents.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzony dokument', path: ['documents'] });
    }
  });

/** Wykonawca (ADR-041): nazwa, branża i kontakt (dane osobowe — ostrzeżenie przy eksporcie). */
export const WykonawcaSchemat = z.strictObject({
  id: IdSchemat,
  name: TekstSchemat(120),
  trade: IdSchemat.optional(),
  contact: z.string().max(200).optional(),
});

/** Wpis notatnika budowy (ADR-041): dzień, etap i krok procesu, rodzaj, tekst i id zdjęć. */
export const WpisNotatnikaSchemat = z
  .strictObject({
    id: IdSchemat,
    date: DzienSchemat,
    stageId: IdSchemat,
    stepId: IdSchemat.optional(),
    kind: z.enum(['note', 'decision', 'problem', 'acceptance']),
    text: TekstSchemat(2000),
    photos: z.array(IdZdjeciaSchemat).max(MAKS_ZDJEC_WPISU),
  })
  .superRefine((w, ctx) => {
    if (new Set(w.photos).size !== w.photos.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone zdjęcie', path: ['photos'] });
    }
  });

/** Powtórzone id na liście (także względem `id`) → błąd w ścieżce `[...sciezka, i, 'id']`. */
function walidujUnikalne(
  lista: readonly { id: string }[],
  sciezka: string[],
  ctx: z.RefinementCtx,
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
const rekord = <W extends z.ZodType>(wartosc: W, maks: number) =>
  z.record(IdSchemat, wartosc).refine((r) => Object.keys(r).length <= maks, {
    message: `Najwyżej ${maks} wpisów`,
  });

/** Tekst jednowierszowy bez znaków sterujących (dane projektu, wymagany). */
const TekstJedn = (maks: number) =>
  z
    .string()
    .max(maks)
    .regex(/^(?=.*\S)[^\p{Cc}]*$/u);

const tekstOpc = (maks: number) => z.string().max(maks).optional();
/** Lista identyfikatorów (1…`maks`) bez powtórzeń. */
const listaId = (el: z.ZodType<string>, maks: number) =>
  z
    .array(el)
    .min(1)
    .max(maks)
    .refine((l) => new Set(l).size === l.length);
/** Id elementów listy bez powtórzeń (od schematu 19). */
const unikalneId = (l: readonly { id: string }[]) => new Set(l.map((x) => x.id)).size === l.length;
const calkowita = (min: number, maks: number) => z.int().min(min).max(maks);
const liczbaOd1 = (maks: number) => calkowita(1, maks);
/** Obiekt ma co najmniej jedno pole o wartości innej niż `undefined`. */
const maPole = (o: object) => Object.values(o).some((v) => v !== undefined);
const ZrodloSchemat = z.strictObject({
  url: z
    .string()
    .max(500)
    .regex(/^https:\/\/[^\s\p{Cc}]+$/u),
  note: TekstJedn(200).optional(),
});
export const PrzerwaProjektuSchemat = z.strictObject({
  days: calkowita(0, 365),
  sheet: ZrodloSchemat.optional(),
});

/**
 * Stan budowy w projekcie (ADR-041, od schematu 15): proces (szablon w `dane/budowa`),
 * planowany początek, kroki (klucz — id kroku procesu; brak — nietknięty), wykonawcy i wpisy
 * notatnika. Kroki wskazują tylko istniejących wykonawców.
 */
export const BudowaSchemat = z
  .strictObject({
    processId: IdSchemat,
    start: DzienSchemat.optional(),
    steps: z.record(IdSchemat, KrokBudowySchemat),
    contractors: z.array(WykonawcaSchemat).max(MAKS_WYKONAWCOW),
    journal: z.array(WpisNotatnikaSchemat).max(MAKS_WPISOW_NOTATNIKA),
    gaps: rekord(PrzerwaProjektuSchemat, 200).optional(),
    weatherReserve: liczbaOd1(365).optional(),
  })
  .superRefine((b, ctx) => {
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
  });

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

const kwotaGr = z.int().min(0).max(MAKS_KWOTY_GR);
const stawkaBp = z.int().min(0).max(MAKS_STAWKI_BP);
const zVat = z.boolean();
const idOpc = IdSchemat.optional();
const mmFundamentu = z.int().min(1).max(10_000);

/** Cena wpisana przez użytkownika — nadpisuje cennik (ADR-042). */
export const CenaUzytkownikaSchemat = z.strictObject({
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
const SzablonWyszukiwaniaSchemat = z
  .string()
  .max(300)
  .regex(/^https:\/\/[^\s/]+/, 'Adres musi zaczynać się od https://')
  .refine((t) => !/\s/.test(t), 'Adres nie może zawierać odstępów')
  .refine((t) => t.split('{q}').length === 2, 'Adres musi zawierać dokładnie jedno {q}');

/** Sklep w bazie cen użytkownika (ADR-047). */
export const SklepSchemat = z.strictObject({
  id: IdSchemat,
  name: TekstSchemat(80),
  region: z.enum(REGIONY_KOSZTORYSU),
  kind: z.enum(RODZAJE_SKLEPU),
  searchUrl: SzablonWyszukiwaniaSchemat.optional(),
  delivery: z.strictObject({ amount: kwotaGr, includesVat: zVat }).optional(),
  note: tekstOpc(200),
});

/** Notowanie ceny: kwota w gr > 0 za jednostkę zakupu, z datą i źródłem (ADR-047). */
export const NotowanieSchemat = z.strictObject({
  id: IdSchemat,
  target: z.strictObject({ kind: z.enum(['price-item', 'material']), id: IdSchemat }),
  shopId: IdSchemat,
  amount: kwotaGr.min(1),
  includesVat: zVat,
  unit: z.enum(JEDNOSTKI_ZAKUPU),
  date: DzienSchemat,
  source: z.strictObject({ kind: z.enum(RODZAJE_ZRODLA_CENY), note: tekstOpc(200) }),
  product: tekstOpc(120),
  code: z
    .string()
    .max(40)
    .regex(/^[0-9A-Za-z-]+$/, 'Kod: cyfry, litery i myślnik')
    .optional(),
});

/** Decyzja zakupowa dla materiału: sklep, ilość do kupienia, zużycie i znacznik „kupione”. */
export const ZakupSchemat = z.strictObject({
  shopId: idOpc,
  quantity: z.int().min(0).max(1_000_000_000).optional(),
  usage: z
    .strictObject({
      qty: z.int().min(1).max(1_000_000),
      per: z.int().min(1).max(1_000_000),
    })
    .optional(),
  bought: z.boolean().optional(),
});

/** Pozycja własna kosztorysu: ilość w jednostkach całkowitych (mm, mm², mm³, szt), cena w gr. */
export const PozycjaWlasnaSchemat = z.strictObject({
  id: IdSchemat,
  name: TekstSchemat(120),
  stageId: IdSchemat,
  unit: z.enum(['m', 'm2', 'm3', 'szt', 'kpl']),
  quantity: z.int().min(0).max(MAKS_ILOSCI),
  unitPrice: kwotaGr,
  includesVat: zVat,
  vatKey: idOpc,
  checkItemId: idOpc,
});

/**
 * Wydatek albo zwrot (ADR-042): kwota w gr > 0, etap i krok procesu, dokument i id skanów
 * (≤ 4, skany w magazynie zdjęć poza plikiem). Etapu, kroku i pozycji schemat nie sprawdza.
 */
export const WydatekSchemat = z
  .strictObject({
    id: IdSchemat,
    date: DzienSchemat,
    stageId: IdSchemat,
    stepId: idOpc,
    kind: z.enum(['expense', 'refund']),
    amount: kwotaGr.min(1),
    includesVat: zVat,
    vatKey: idOpc,
    description: TekstSchemat(200),
    payee: tekstOpc(120),
    itemId: idOpc,
    checkItemId: idOpc,
    document: z
      .strictObject({ kind: z.enum(['invoice', 'receipt', 'other']), number: tekstOpc(60) })
      .optional(),
    photos: z.array(IdZdjeciaSchemat).max(MAKS_ZDJEC_WYDATKU),
  })
  .superRefine((w, ctx) => {
    if (new Set(w.photos).size !== w.photos.length) {
      ctx.addIssue({ code: 'custom', message: 'Powtórzone zdjęcie', path: ['photos'] });
    }
  });

/** Założenia fundamentu nadpisane w projekcie (mm): ława i ściana fundamentowa (ADR-042). */
export const ZalozeniaFundamentuSchemat = z.strictObject({
  footingWidth: mmFundamentu,
  footingHeight: mmFundamentu,
  wallHeight: z.int().min(0).max(10_000),
});

/** Transze, rata i zmiany zakresu (od schematu 19). */
const wymagania = calkowita(0, 50);
const kwotaDodatnia = calkowita(1, MAKS_KWOTY_GR);
export const TranszaSchemat = z.strictObject({
  id: IdSchemat,
  name: TekstJedn(120),
  stages: listaId(IdSchemat, 20),
  amount: kwotaDodatnia,
  planOn: DzienSchemat.optional(),
  paidOn: DzienSchemat.optional(),
  notes: tekstOpc(500),
  required: z
    .strictObject({
      invoices: wymagania.optional(),
      photos: wymagania.optional(),
      journal: wymagania.optional(),
      checks: listaId(IdSchemat, 50).optional(),
    })
    .optional(),
  evidence: z
    .strictObject({
      expenses: listaId(IdSchemat, 50).optional(),
      photos: listaId(IdZdjeciaSchemat, 50).optional(),
      checks: listaId(IdSchemat, 50).optional(),
      journal: listaId(IdSchemat, 50).optional(),
    })
    .refine(maPole)
    .optional(),
});
export const KredytSchemat = z.strictObject({
  installment: kwotaDodatnia,
  notes: tekstOpc(200),
});
export const ZmianaZakresuSchemat = z.strictObject({
  id: IdSchemat,
  date: DzienSchemat,
  kind: z.enum(['annex', 'scope']),
  title: TekstJedn(200),
  stageId: idOpc,
  contractorId: idOpc,
  delta: z.int().refine((d) => d !== 0),
  status: z.enum(['proposed', 'accepted', 'rejected']),
  photos: listaId(IdZdjeciaSchemat, 4).optional(),
  notes: tekstOpc(1000),
});

/**
 * Stan kosztorysu w projekcie (ADR-042, od schematu 16): cennik i region, nadpisania cen,
 * stawki VAT (pkt bazowe), warianty, budżety etapów (gr), założenia fundamentu, pozycje własne
 * i wydatki. Przedmiar nie jest zapisywany — liczy się z modelu (`src/koszty`). Id pozycji
 * i wydatków sprawdza `ProjektSchemat` (wspólna przestrzeń z obiektami).
 */
export const KosztorysSchemat = z.strictObject({
  priceSetId: IdSchemat,
  region: z.enum(REGIONY_KOSZTORYSU),
  prices: rekord(CenaUzytkownikaSchemat, MAKS_CEN_UZYTKOWNIKA),
  vatRates: rekord(stawkaBp, MAKS_STAWEK_VAT),
  variants: rekord(IdSchemat, MAKS_WARIANTOW),
  budget: rekord(kwotaGr, MAKS_BUDZETOW_ETAPOW),
  foundation: ZalozeniaFundamentuSchemat.optional(),
  items: z.array(PozycjaWlasnaSchemat).max(MAKS_POZYCJI_WLASNYCH),
  expenses: z.array(WydatekSchemat).max(MAKS_WYDATKOW),
  /** Baza cen (od schematu 17, ADR-047): sklepy, historia notowań, decyzje zakupowe. */
  shops: z.array(SklepSchemat).max(MAKS_SKLEPOW, `Najwyżej ${MAKS_SKLEPOW} sklepów`).optional(),
  quotes: z
    .array(NotowanieSchemat)
    .max(MAKS_NOTOWAN, `Najwyżej ${MAKS_NOTOWAN} notowań`)
    .optional(),
  purchases: rekord(ZakupSchemat, MAKS_ZAKUPOW).optional(),
  tranches: z
    .array(TranszaSchemat)
    .max(50, 'Najwyżej 50 transz')
    .refine(unikalneId, 'Powtórzony identyfikator')
    .optional(),
  loan: KredytSchemat.optional(),
  changes: z
    .array(ZmianaZakresuSchemat)
    .max(200, 'Najwyżej 200 zmian zakresu')
    .refine(unikalneId, 'Powtórzony identyfikator')
    .optional(),
});

/** Operacja: `type` i pola (od E17-01b; krócej w kodzie startowym). */
const operacja = <T extends string, S extends z.ZodRawShape>(type: T, pola: S) =>
  z.strictObject({ type: z.literal(type), ...pola });

/** Kopie schematów list i `info` (E21-02b) — tylko do operacji; pola projektu nadal bez kopii. */
const ZdjeciaPunktu = (maks: number) =>
  z
    .array(IdZdjeciaSchemat)
    .max(maks)
    .refine((l) => new Set(l).size === l.length)
    .optional();
const ProtokolSchemat = z.strictObject({
  id: IdSchemat,
  kind: IdSchemat,
  on: DzienSchemat,
  values: rekord(calkowita(-1e9, 1e9), 30),
  result: z.enum(['pass', 'fail']),
  signedBy: TekstJedn(120).optional(),
  notes: tekstOpc(500),
});
const PowtarzanieSchemat = z.strictObject({ from: DzienSchemat, everyMonths: liczbaOd1(120) });
const OkresSchemat = z.strictObject({ from: DzienSchemat, months: liczbaOd1(600).optional() });
const StanPunktuSchemat = z
  .strictObject({
    status: z.enum(['done', 'na']).optional(),
    on: DzienSchemat.optional(),
    due: DzienSchemat.optional(),
    who: TekstSchemat(80).optional(),
    mine: z.boolean().optional(),
    logbook: z.boolean().optional(),
    notes: TekstSchemat(1000).optional(),
    photos: ZdjeciaPunktu(12),
    coveredPhotos: ZdjeciaPunktu(4),
    protocols: z.array(ProtokolSchemat).min(1).max(10).optional(),
    repeat: PowtarzanieSchemat.optional(),
    period: OkresSchemat.optional(),
  })
  .refine(
    (s) =>
      Object.values(s).some((v) => v !== undefined) &&
      (s.on === undefined || s.status !== undefined),
  );
const IdPunktuWlasnego = z.string().regex(/^moj-[a-z0-9]{6,32}$/);
const PunktWlasnySchemat = z.strictObject({
  id: IdPunktuWlasnego,
  stageId: IdSchemat,
  stepId: IdSchemat.optional(),
  title: TekstSchemat(200),
  why: TekstSchemat(500).optional(),
  kind: z.enum(['task', 'defect', 'decision']).optional(),
});
const TekstJednowierszowy = (maks: number) =>
  z
    .string()
    .max(maks)
    .regex(/^(?=.*\S)[^\p{Cc}]*$/u)
    .optional();
const InfoPolaSchemat = z.strictObject({
  name: TekstJednowierszowy(120),
  investor: TekstJednowierszowy(120),
  address: TekstJednowierszowy(200),
  author: TekstJednowierszowy(120),
  revision: TekstJednowierszowy(40),
});

const ListyKontrolneSchemat = z
  .strictObject({
    state: rekord(StanPunktuSchemat, 1000),
    custom: z.array(PunktWlasnySchemat).max(500, 'Najwyżej 500 własnych punktów'),
  })
  .refine((c) => {
    const id = Object.values(c.state).flatMap((p) => p.protocols?.map((x) => x.id) ?? []);
    return id.length <= 500 && new Set(id).size === id.length;
  }, 'Najwyżej 500 protokołów o różnych id');
const InfoProjektuSchemat = InfoPolaSchemat.refine((o) =>
  Object.values(o).some((v) => v !== undefined),
);

const WarstwaPrzegrodySchemat = z.strictObject({
  name: TekstJedn(80),
  thickness: liczbaOd1(2000),
  lambda: liczbaOd1(5000),
  source: ZrodloSchemat.optional(),
});
const przegrodaOtworu = (k: string) => k === 'window' || k === 'door';
const PrzegrodaSchemat = z
  .strictObject({
    id: IdSchemat,
    kind: z.enum(['wall', 'roof', 'floor-ground', 'ceiling-unheated', 'window', 'door']),
    name: TekstJedn(80),
    objectId: idOpc,
    rs: liczbaOd1(100_000).optional(),
    layers: z.array(WarstwaPrzegrodySchemat).min(1).max(12).optional(),
    uValue: liczbaOd1(10_000).optional(),
  })
  .refine((p) =>
    przegrodaOtworu(p.kind)
      ? p.uValue !== undefined && p.layers === undefined
      : p.layers !== undefined && p.uValue === undefined,
  );
const EnergiaSchemat = z.strictObject({
  partitions: z
    .array(PrzegrodaSchemat)
    .min(1)
    .max(20, 'Najwyżej 20 przegród')
    .refine(unikalneId, 'Powtórzony identyfikator'),
});

/** Operacje zmieniające projekt — jedyna droga zmiany danych (ADR-005). */
/** Operacje pojedyncze (wszystko poza `batch`). */
const OPERACJE_POJEDYNCZE = [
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
    side: NumerBokuSchemat,
    opening: OtworSchemat,
  }),
  /**
   * Obrys budynku (ADR-020): nowy wielokąt albo null — prostokąt obecnego `size`. `size` staje
   * się obwiednią, otwory i spadek dachu są przenoszone (`przeniesOtwory`); otwory, których nie
   * da się przenieść, odrzucają operację.
   */
  ObiektIdSchemat.extend({ type: z.literal('setOutline'), outline: ObrysSchemat.nullable() }),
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
  /**
   * Działka z ewidencji (ULDK, E4-02, ADR-028): nowa granica, identyfikator, punkt zerowy
   * w EPSG:2180 i północ — jedną zmianą; `source` = „uldk”, wskazanie drogi znika (jak
   * w `setBoundary`). Od schematu 9.
   */
  z.strictObject({
    type: z.literal('setParcel'),
    boundary: z.array(PunktSchemat).min(3),
    parcelId: z.string().trim().min(1).max(64),
    origin2180: Punkt2180Schemat,
    north: kat,
  }),
  /** Ustalenia MPZP / WZ albo null — usunięcie (E4-08, ADR-030). Od schematu 10. */
  z.strictObject({ type: z.literal('setLocalPlan'), plan: PlanMiejscowySchemat.nullable() }),
  /** Procedura wybrana przez użytkownika dla obiektu albo null — brak wyboru (E4-09). */
  z.strictObject({
    type: z.literal('setProcedure'),
    objectId: IdSchemat,
    procedure: ProceduraSchemat.nullable(),
  }),
  /** Krok listy kontrolnej oznaczony jako zrobiony albo nie (E4-09). */
  z.strictObject({ type: z.literal('setChecklistStep'), step: IdSchemat, done: z.boolean() }),
  /**
   * Plan budowy (ADR-041, od schematu 15): tworzy `construction` z pustymi listami albo zmienia
   * proces i dzień startu (brak `start` — bez dnia startu); null usuwa cały stan budowy
   * (zdjęcia zostają w magazynie przeglądarki — cofnij je odzyskuje).
   */
  z.strictObject({
    type: z.literal('setConstructionPlan'),
    plan: z.strictObject({ processId: IdSchemat, start: DzienSchemat.optional() }).nullable(),
  }),
  /** Cały rekord kroku procesu (jak `setLocalPlan`); null — krok nietknięty. */
  z.strictObject({
    type: z.literal('setConstructionStep'),
    stepId: IdSchemat,
    step: KrokBudowySchemat.nullable(),
  }),
  /** Wykonawca: dodaje albo zastępuje po `id`. */
  z.strictObject({ type: z.literal('setContractor'), contractor: WykonawcaSchemat }),
  /** Usuwa wykonawcę; kroki, które go wskazywały, tracą `contractorId`. */
  z.strictObject({ type: z.literal('removeContractor'), contractorId: IdSchemat }),
  /** Wpis notatnika budowy: dodaje albo zastępuje po `id` (w miejscu listy). */
  z.strictObject({ type: z.literal('setJournalEntry'), entry: WpisNotatnikaSchemat }),
  /** Usuwa wpis notatnika (zdjęć z magazynu nie usuwa — cofnij musi je odzyskać). */
  z.strictObject({ type: z.literal('removeJournalEntry'), entryId: IdSchemat }),
  /**
   * Kosztorys (ADR-042, od schematu 16): tworzy `costs` z pustymi rekordami i listami albo
   * zmienia cennik i region (reszta zostaje); null usuwa cały kosztorys (skany zostają).
   */
  operacja('setCostPlan', {
    plan: KosztorysSchemat.pick({ priceSetId: true, region: true }).nullable(),
  }),
  /** Cena użytkownika pozycji cennika; null — wróć do cennika. */
  operacja('setPriceOverride', { itemId: IdSchemat, price: CenaUzytkownikaSchemat.nullable() }),
  /** Stawka VAT (pkt bazowe) wpisana przez użytkownika; null — stawka z reguł albo brak. */
  operacja('setVatRate', { key: IdSchemat, rate: stawkaBp.nullable() }),
  /** Wybrany wariant grupy; null — wariant domyślny z danych. */
  operacja('setCostVariant', { groupId: IdSchemat, variantId: IdSchemat.nullable() }),
  /** Plan etapu podany ręcznie (gr); null — plan z kosztorysu. */
  operacja('setStageBudget', { stageId: IdSchemat, amount: kwotaGr.nullable() }),
  /** Założenia fundamentu; null — założenia z danych. */
  operacja('setFoundationAssumptions', { foundation: ZalozeniaFundamentuSchemat.nullable() }),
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
  operacja('setPurchase', { materialId: IdSchemat, purchase: ZakupSchemat.nullable() }),
  /** Import bazy cen: dodaje albo zastępuje po id (jedna operacja, jeden wpis historii). */
  operacja('mergePriceBook', {
    shops: z.array(SklepSchemat).max(MAKS_SKLEPOW, `Najwyżej ${MAKS_SKLEPOW} sklepów`),
    quotes: z.array(NotowanieSchemat).max(MAKS_NOTOWAN, `Najwyżej ${MAKS_NOTOWAN} notowań`),
  }),
  operacja('setCheckState', { itemId: IdSchemat, state: StanPunktuSchemat.nullable() }),
  operacja('setCustomCheck', { check: PunktWlasnySchemat }),
  operacja('removeCustomCheck', { id: IdPunktuWlasnego }),
  // Schemat 19 (E22-02b): zamrożona kopia nie ma pól schematu 19 — operacje są tu tylko po nazwie,
  // żeby lista wariantów w komunikacie unii była taka sama jak w schemacie produkcyjnym.
  operacja('setTranche', { tranche: TranszaSchemat }),
  operacja('removeTranche', { id: IdSchemat }),
  operacja('setLoan', { loan: KredytSchemat.nullable() }),
  operacja('setScopeChange', { change: ZmianaZakresuSchemat }),
  operacja('removeScopeChange', { id: IdSchemat }),
  operacja('setTechGap', { gapId: IdSchemat, gap: PrzerwaProjektuSchemat.nullable() }),
  operacja('setWeatherReserve', { days: liczbaOd1(365).nullable() }),
  operacja('setPartition', { partition: PrzegrodaSchemat }),
  operacja('removePartition', { id: IdSchemat }),
  operacja('setEnergy', { energy: z.null() }),
  operacja('setChecks', { checks: z.null() }),
  operacja('setProjectInfo', { info: InfoPolaSchemat.nullable() }),
  /** Bok od drogi (numer boku granicy) albo null — działka bez wskazanej drogi. */
  z.strictObject({ type: z.literal('setRoad'), edge: z.int().nonnegative().nullable() }),
  /**
   * Ogrodzenie albo ściana działowa (od schematu 12): nowa linia łamana (bramy / drzwi
   * zostają — poprawność sprawdza schemat).
   */
  ObiektIdSchemat.extend({ type: z.literal('setFencePath'), points: z.array(PunktSchemat).min(2) }),
  /** Brama/furtka: dodaje albo zastępuje (to samo `id`). */
  z.strictObject({ type: z.literal('setGate'), objectId: IdSchemat, gate: BramaSchemat }),
  z.strictObject({ type: z.literal('removeGate'), objectId: IdSchemat, gateId: IdSchemat }),
  /** Drzwi w ścianie działowej: dodaje albo zastępuje (to samo `id`). Od schematu 12. */
  z.strictObject({ type: z.literal('setDoor'), objectId: IdSchemat, door: DrzwiSchemat }),
  z.strictObject({ type: z.literal('removeDoor'), objectId: IdSchemat, doorId: IdSchemat }),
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
  z.strictObject({
    type: z.literal('setFloor'),
    objectId: IdSchemat,
    floor: KondygnacjaSchemat.omit({ rooms: true, stairs: true, furniture: true }),
    index: z.int().nonnegative().max(MAKS_KONDYGNACJI).optional(),
  }),
  /**
   * Usuwa kondygnację z zawartością: otwory, schody, nadpisania pomieszczeń, meble (ADR-040)
   * i ściany działowe z tym `floor`; parteru nie usuwa (ADR-039).
   */
  z.strictObject({ type: z.literal('removeFloor'), objectId: IdSchemat, floorId: IdSchemat }),
  /** Kondygnacja ściany działowej albo null — reguła domyślna (ADR-039). */
  z.strictObject({
    type: z.literal('setPartitionFloor'),
    id: IdSchemat,
    floor: IdSchemat.nullable(),
  }),
  /** Schody: dodaje albo zastępuje po `id` — także przeniesienie na inną kondygnację. */
  z.strictObject({
    type: z.literal('setStairs'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    stairs: SchodySchemat,
  }),
  z.strictObject({ type: z.literal('removeStairs'), objectId: IdSchemat, stairsId: IdSchemat }),
  /** Nadpisanie pomieszczenia: dodaje albo zastępuje po `id` (także na innej kondygnacji). */
  z.strictObject({
    type: z.literal('setRoom'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    room: PomieszczenieSchemat,
  }),
  z.strictObject({ type: z.literal('removeRoom'), objectId: IdSchemat, roomId: IdSchemat }),
  /**
   * Mebel (ADR-040): dodaje albo zastępuje po `id` — także przeniesienie na inną kondygnację
   * (przesunięcie, obrót, kolor, odbicie: jedna operacja na upuszczenie). Od schematu 14.
   */
  z.strictObject({
    type: z.literal('setFurniture'),
    objectId: IdSchemat,
    floorId: IdSchemat,
    furniture: MebelSchemat,
  }),
  z.strictObject({
    type: z.literal('removeFurniture'),
    objectId: IdSchemat,
    furnitureId: IdSchemat,
  }),
  /** Styl wnętrza domu (ADR-040); null — bez stylu. Od schematu 14. */
  z.strictObject({
    type: z.literal('setInteriorStyle'),
    objectId: IdSchemat,
    style: IdSchemat.nullable(),
  }),
  z.strictObject({ type: z.literal('addDimension'), dimension: WymiarRecznySchemat }),
  z.strictObject({ type: z.literal('removeDimension'), id: IdSchemat }),
  ObiektIdSchemat.extend({
    type: z.literal('setAttributes'),
    attributes: z
      .strictObject({
        parking: z.boolean(),
        // Rodzaje drzewa (`deciduous`, `conifer`) — od schematu 8 (E3-03, ADR-023).
        kind: z.enum(['tank', 'treatment', 'dug', 'drilled', 'deciduous', 'conifer']),
        capacity: z.int().positive().max(1_000_000),
        shape: z.enum(['rect', 'circle']),
        elevation: mmNieujemne,
        // Grubość ściany działowej — od schematu 12 (E8-01).
        thickness: z.int().positive().max(1000),
        // Grubość ścian zewnętrznych domu — od schematu 13 (ADR-039); zakres sprawdza DomSchemat.
        wallThickness: z.int().positive().max(1000),
      })
      .partial()
      .refine((a) => Object.keys(a).length > 0, 'Podaj co najmniej jeden atrybut'),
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
  z.strictObject({
    type: z.literal('batch'),
    ops: z.array(OperacjaPojedynczaSchemat).min(1).max(MAKS_OPERACJI_ZBIORCZEJ),
  }),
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
    dimensions: z.array(WymiarRecznySchemat),
    history: z.array(WpisHistoriiSchemat),
    /** Procedury wybrane przez użytkownika: id obiektu → procedura (od schematu 11). */
    procedures: z.record(IdSchemat, ProceduraSchemat).optional(),
    /** Identyfikatory zrobionych kroków listy kontrolnej, bez powtórzeń (od schematu 11). */
    checklist: z.array(IdSchemat).optional(),
    /** Stan budowy (ADR-041, od schematu 15); brak — bez planu budowy. */
    construction: BudowaSchemat.optional(),
    /** Kosztorys i wydatki (ADR-042, od schematu 16); brak — bez kosztorysu. */
    costs: KosztorysSchemat.optional(),
    /** Stan list kontrolnych budowy (ADR-049, od schematu 18). */
    checks: ListyKontrolneSchemat.optional(),
    /** Dane projektu (ADR-050, od schematu 18). */
    info: InfoProjektuSchemat.optional(),
    /** Przegrody do liczenia U (od schematu 19, ADR-051). */
    energy: EnergiaSchemat.optional(),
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
  });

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
export type ZalozeniaFundamentu = z.infer<typeof ZalozeniaFundamentuSchemat>;
export type RegionKosztorysu = (typeof REGIONY_KOSZTORYSU)[number];
export type Wykonczenie = z.infer<typeof WykonczenieSchemat>;
export type ProceduraProjektu = z.infer<typeof ProceduraSchemat>;

/** Zamienia błędy Zod na czytelne komunikaty ze ścieżką pola, np. „site.boundary[1][0]: …”. */
export function opiszBledy(blad: z.ZodError): string[] {
  return blad.issues.map((problem) => {
    const sciezka = problem.path
      .map((s, i) => (typeof s === 'number' ? `[${s}]` : `${i === 0 ? '' : '.'}${String(s)}`))
      .join('');
    return sciezka ? `${sciezka}: ${problem.message}` : problem.message;
  });
}
