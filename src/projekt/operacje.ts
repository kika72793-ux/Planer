import { current, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { obwiednia } from '@/geometria/wielokat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  opiszBledy,
  OperacjaSchemat,
  ProjektSchemat,
  type LiniaZabudowy,
  type Obiekt,
  type Operacja,
  type OperacjaPojedyncza,
  type Projekt,
} from './schemat';
import {
  ATRYBUTY_TYPU,
  jestBudynkiem,
  jestLiniowy,
  maDach,
  maPolozenie,
  maWysokosc,
  NAZWA_TYPU,
  type ObiektTypu,
} from './obiekty';
import { bledyObrysu, czyObrysProstokatny, przeniesOtwory } from './obrys';

enablePatches();

export type KodBleduOperacji =
  | 'niepoprawna-operacja'
  | 'brak-obiektu'
  | 'obiekt-istnieje'
  | 'brak-otworu'
  | 'brak-bramy'
  | 'brak-drzwi'
  | 'brak-wierzcholka'
  | 'niepoprawny-wynik';

export interface BladOperacji {
  kod: KodBleduOperacji;
  komunikaty: string[];
}

/** Zastosowana operacja: nowy projekt i łatki do ponowienia oraz cofnięcia. */
export interface Zmiana {
  op: Operacja;
  projekt: Projekt;
  latki: Patch[];
  latkiOdwrotne: Patch[];
}

/** Sprawdza, czy operacja ma do czego się odnieść — przed zmianą, z czytelnym komunikatem. */
function sprawdzOdniesienia(projekt: Projekt, op: OperacjaPojedyncza): BladOperacji | null {
  const obiekt = (id: string) => projekt.objects.find((o) => o.id === id);
  switch (op.type) {
    case 'addObject':
      return obiekt(op.object.id)
        ? { kod: 'obiekt-istnieje', komunikaty: [`Obiekt „${op.object.id}” już istnieje`] }
        : null;
    case 'setOpening':
    case 'removeOpening': {
      const o = obiekt(op.objectId);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.objectId}”`] };
      if (!jestBudynkiem(o)) return nieObsluguje(o, 'nie ma ścian z otworami');
      if (
        op.type === 'removeOpening' &&
        !o.walls.some((s) => s.openings.some((x) => x.id === op.openingId))
      ) {
        return { kod: 'brak-otworu', komunikaty: [`Nie ma otworu „${op.openingId}”`] };
      }
      return null;
    }
    case 'setOutline': {
      const o = obiekt(op.id);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.id}”`] };
      if (!jestBudynkiem(o)) return nieObsluguje(o, 'nie ma ścian — obrys mają tylko budynki');
      if (op.outline) {
        // `size` wyniku to obwiednia — tu sprawdzamy sam kształt (rozmiar zgodny z założenia).
        const { max } = obwiednia(op.outline);
        const bledy = bledyObrysu(op.outline, max);
        if (bledy.length > 0) return { kod: 'niepoprawna-operacja', komunikaty: bledy };
      }
      const { nieprzeniesione } = przeniesOtwory(o, op.outline);
      if (nieprzeniesione.length === 0) return null;
      return {
        kod: 'niepoprawna-operacja',
        komunikaty: [
          nieprzeniesione.length === 1
            ? `Otwór ${nieprzeniesione[0]} nie leży na ścianie nowego obrysu`
            : `Otwory ${nieprzeniesione.join(', ')} nie leżą na ścianach nowego obrysu`,
        ],
      };
    }
    case 'setGate':
    case 'removeGate': {
      const o = obiekt(op.objectId);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.objectId}”`] };
      if (o.type !== 'fence') return nieObsluguje(o, 'nie jest ogrodzeniem');
      if (op.type === 'removeGate' && !o.gates.some((b) => b.id === op.gateId)) {
        return { kod: 'brak-bramy', komunikaty: [`Nie ma bramy „${op.gateId}”`] };
      }
      return null;
    }
    case 'setDoor':
    case 'removeDoor': {
      const o = obiekt(op.objectId);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.objectId}”`] };
      if (o.type !== 'partition') return nieObsluguje(o, 'nie jest ścianą działową');
      if (op.type === 'removeDoor' && !o.doors.some((d) => d.id === op.doorId)) {
        return { kod: 'brak-drzwi', komunikaty: [`Nie ma drzwi „${op.doorId}”`] };
      }
      return null;
    }
    case 'setVertex':
      return op.index < projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica ma ${projekt.site.boundary.length} wierzchołków`],
          };
    case 'insertVertex':
      return op.index <= projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica ma ${projekt.site.boundary.length} wierzchołków`],
          };
    case 'removeVertex':
      if (op.index >= projekt.site.boundary.length) {
        return {
          kod: 'brak-wierzcholka',
          komunikaty: [`Granica ma ${projekt.site.boundary.length} wierzchołków`],
        };
      }
      return projekt.site.boundary.length > 3
        ? null
        : {
            kod: 'niepoprawna-operacja',
            komunikaty: ['Granica musi mieć co najmniej 3 wierzchołki'],
          };
    case 'setBoundary':
    case 'setParcel':
    case 'setLocalPlan':
    case 'setChecklistStep':
      return null;
    case 'setProcedure':
      return obiekt(op.objectId)
        ? null
        : { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.objectId}”`] };
    case 'addDimension':
      return projekt.dimensions.some((w) => w.id === op.dimension.id)
        ? { kod: 'obiekt-istnieje', komunikaty: [`Wymiar „${op.dimension.id}” już istnieje`] }
        : null;
    case 'removeDimension':
      return projekt.dimensions.some((w) => w.id === op.id)
        ? null
        : { kod: 'brak-obiektu', komunikaty: [`Nie ma wymiaru „${op.id}”`] };
    case 'setRoad':
      return op.edge === null || op.edge < projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica ma ${projekt.site.boundary.length} boków`],
          };
    default: {
      const o = obiekt(op.id);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.id}”`] };
      switch (op.type) {
        case 'move':
        case 'rotate':
          return maPolozenie(o)
            ? null
            : nieObsluguje(o, 'nie ma położenia ani rozmiaru — zmień jego punkty');
        case 'resize':
          if (!maPolozenie(o)) {
            return nieObsluguje(o, 'nie ma położenia ani rozmiaru — zmień jego punkty');
          }
          // Rozmiar budynku z obrysem to obwiednia obrysu (ADR-020) — zmienia go setOutline.
          // Obrys będący prostokątem kanonicznym `size` traktujemy jak prostokąt.
          return jestBudynkiem(o) && !czyObrysProstokatny(o)
            ? nieObsluguje(o, 'ma obrys wielokątny — zmień wymiary kształtu')
            : null;
        case 'setHeight':
          return maWysokosc(o) ? null : nieObsluguje(o, 'nie ma wysokości');
        case 'setRoof':
          return maDach(o) ? null : nieObsluguje(o, 'nie ma dachu');
        case 'setFencePath':
          return jestLiniowy(o)
            ? null
            : nieObsluguje(o, 'nie jest ogrodzeniem ani ścianą działową');
        case 'setAttributes': {
          const ma = ATRYBUTY_TYPU[o.type] ?? [];
          const obce = Object.keys(op.attributes).filter((k) => !ma.includes(k));
          if (obce.length === 0) return null;
          return nieObsluguje(
            o,
            ma.length > 0
              ? `nie ma atrybutu ${obce.join(', ')} (ma: ${ma.join(', ')})`
              : 'nie ma atrybutów do ustawienia',
          );
        }
        default:
          return null;
      }
    }
  }
}

/** Operacja nie dotyczy tego rodzaju obiektu (np. dach ogrodzenia). */
function nieObsluguje(o: Obiekt, powod: string): BladOperacji {
  return {
    kod: 'niepoprawna-operacja',
    komunikaty: [`Obiekt „${o.id}” (${NAZWA_TYPU[o.type]}) ${powod}`],
  };
}

function znajdz(draft: Draft<Projekt>, id: string): Draft<Obiekt> {
  const o = draft.objects.find((x) => x.id === id);
  // Odniesienia sprawdza sprawdzOdniesienia — tu brak obiektu to błąd programisty.
  if (!o) throw new Error(`Nie ma obiektu „${id}”`);
  return o;
}

/** Obiekt, który według sprawdzOdniesienia ma daną cechę — inaczej błąd programisty. */
function znajdzZ<T extends Obiekt>(
  draft: Draft<Projekt>,
  id: string,
  czy: (o: Obiekt) => o is T,
): Draft<T> {
  const o = znajdz(draft, id);
  if (!czy(o as Obiekt)) throw new Error(`Obiekt „${id}” nie obsługuje tej operacji`);
  return o as Draft<T>;
}

const jestOgrodzeniem = (o: Obiekt): o is ObiektTypu<'fence'> => o.type === 'fence';
const jestScianaDzialowa = (o: Obiekt): o is ObiektTypu<'partition'> => o.type === 'partition';

/**
 * Linie zabudowy po usunięciu wierzchołka `index` z granicy o `n` wierzchołkach: boki
 * index − 1 i index łączą się (jak droga); gdy oba miały linię, zostaje dalsza od boku
 * (bardziej wymagająca).
 */
function scalLinieZabudowy(linie: LiniaZabudowy[], index: number, n: number): LiniaZabudowy[] {
  const nowyBok = (bok: number) => {
    if (index === 0) return bok === 0 || bok === n - 1 ? n - 2 : bok - 1;
    return bok >= index ? bok - 1 : bok;
  };
  const wynik = new Map<number, LiniaZabudowy>();
  for (const l of linie) {
    const edge = nowyBok(l.edge);
    const poprzednia = wynik.get(edge);
    if (!poprzednia || l.distance > poprzednia.distance) wynik.set(edge, { ...l, edge });
  }
  return [...wynik.values()].sort((a, b) => a.edge - b.edge);
}

/** Usuwa wybraną procedurę obiektu; puste `procedures` znika z projektu. */
function usunProcedure(draft: Draft<Projekt>, id: string): void {
  if (!draft.procedures) return;
  const reszta = Object.entries(draft.procedures).filter(([k]) => k !== id);
  if (reszta.length > 0) draft.procedures = Object.fromEntries(reszta);
  else delete draft.procedures;
}

function wykonajNaSzkicu(draft: Draft<Projekt>, op: OperacjaPojedyncza): void {
  switch (op.type) {
    case 'move':
      znajdzZ(draft, op.id, maPolozenie).pos = op.to;
      return;
    case 'rotate':
      znajdzZ(draft, op.id, maPolozenie).rot = op.rot;
      return;
    case 'resize': {
      const o = znajdzZ(draft, op.id, maPolozenie);
      o.size = op.size;
      // Jedna postać prostokąta (ADR-020): kanoniczny `outline` znika przy zmianie rozmiaru.
      if ('outline' in o) delete o.outline;
      return;
    }
    case 'setHeight':
      znajdzZ(draft, op.id, maWysokosc).height = op.height;
      return;
    case 'setRoof':
      znajdzZ(draft, op.id, maDach).roof = op.roof;
      return;
    case 'setFencePath':
      znajdzZ(draft, op.id, jestLiniowy).points = op.points;
      return;
    case 'setGate': {
      const o = znajdzZ(draft, op.objectId, jestOgrodzeniem);
      o.gates = [...o.gates.filter((b) => b.id !== op.gate.id), op.gate];
      return;
    }
    case 'removeGate': {
      const o = znajdzZ(draft, op.objectId, jestOgrodzeniem);
      o.gates = o.gates.filter((b) => b.id !== op.gateId);
      return;
    }
    case 'setDoor': {
      const o = znajdzZ(draft, op.objectId, jestScianaDzialowa);
      o.doors = [...o.doors.filter((d) => d.id !== op.door.id), op.door];
      return;
    }
    case 'removeDoor': {
      const o = znajdzZ(draft, op.objectId, jestScianaDzialowa);
      o.doors = o.doors.filter((d) => d.id !== op.doorId);
      return;
    }
    case 'setAttributes':
      // Atrybuty sprawdza sprawdzOdniesienia (ATRYBUTY_TYPU); wartości — walidacja wyniku.
      Object.assign(znajdz(draft, op.id), op.attributes);
      return;
    case 'addObject':
      draft.objects.push(op.object);
      return;
    case 'removeObject':
      draft.objects = draft.objects.filter((o) => o.id !== op.id);
      // Wybrana procedura znika razem z obiektem (ADR-033).
      usunProcedure(draft, op.id);
      return;
    case 'setOpening': {
      const dom = znajdzZ(draft, op.objectId, jestBudynkiem);
      // Otwór o tym samym id zastępujemy — także gdy przenosimy go na inną ścianę.
      for (const sciana of dom.walls) {
        sciana.openings = sciana.openings.filter((o) => o.id !== op.opening.id);
      }
      let sciana = dom.walls.find((s) => s.side === op.side);
      if (!sciana) {
        dom.walls.push({ side: op.side, openings: [] });
        sciana = dom.walls[dom.walls.length - 1];
      }
      // Otwór w domu bez kondygnacji trafia na parter (ADR-039: w danych `floor` jest
      // obowiązkowe; operacje sprzed przełącznika kondygnacji go nie podają).
      const parter =
        dom.type === 'house' && op.opening.floor === undefined
          ? (dom.floors.find((f) => f.kind === 'ground') ?? dom.floors[0])?.id
          : undefined;
      sciana?.openings.push(parter === undefined ? op.opening : { ...op.opening, floor: parter });
      return;
    }
    case 'setOutline': {
      const b = znajdzZ(draft, op.id, jestBudynkiem);
      const wynik = przeniesOtwory(current(b), op.outline);
      if (wynik.outline) b.outline = wynik.outline;
      else delete b.outline;
      b.size = wynik.size;
      b.walls = wynik.walls;
      if (b.roof.type === 'shed' && wynik.fall !== undefined) b.roof.fall = wynik.fall;
      return;
    }
    case 'removeOpening': {
      const dom = znajdzZ(draft, op.objectId, jestBudynkiem);
      for (const sciana of dom.walls) {
        sciana.openings = sciana.openings.filter((o) => o.id !== op.openingId);
      }
      return;
    }
    case 'setVertex':
      draft.site.boundary[op.index] = op.point;
      return;
    case 'insertVertex': {
      draft.site.boundary.splice(op.index, 0, op.point);
      // Bok index − 1 dzieli się na dwa; droga na nim zostaje na pierwszej części,
      // dalsze boki przesuwają numerację o 1.
      const droga = draft.site.road;
      if (droga && droga.edge >= op.index) droga.edge += 1;
      // Linie zabudowy (ADR-030) — tak samo jak droga.
      for (const l of draft.site.rules.local?.buildingLines ?? []) {
        if (l.edge >= op.index) l.edge += 1;
      }
      return;
    }
    case 'removeVertex': {
      const n = draft.site.boundary.length;
      draft.site.boundary.splice(op.index, 1);
      // Boki index − 1 i index łączą się w jeden; droga na którymkolwiek z nich przechodzi na
      // scalony bok (dla index = 0 to nowy ostatni bok n − 2).
      const droga = draft.site.road;
      if (droga) {
        if (op.index === 0)
          droga.edge = droga.edge === 0 || droga.edge === n - 1 ? n - 2 : droga.edge - 1;
        else if (droga.edge >= op.index) droga.edge -= 1;
      }
      const plan = draft.site.rules.local;
      if (plan) plan.buildingLines = scalLinieZabudowy(plan.buildingLines, op.index, n);
      return;
    }
    case 'setBoundary':
      draft.site.boundary = op.boundary;
      // Boki nowej granicy nie odpowiadają starym (inna liczba, kolejność, położenie), więc
      // stare wskazanie drogi wskazywałoby przypadkowy bok — użytkownik wskazuje go od nowa.
      delete draft.site.road;
      // Granica narysowana ręcznie nie pochodzi już z ewidencji (recenzja E4-02). parcelId
      // i origin2180 zostają: układ lokalny się nie przesuwa, numer działki jest informacją.
      if (draft.site.source === 'uldk') draft.site.source = 'manual';
      // Linie zabudowy są przypięte do boków — jak droga, wskazuje się je od nowa (ADR-030).
      if (draft.site.rules.local) draft.site.rules.local.buildingLines = [];
      return;
    case 'setParcel':
      draft.site.source = 'uldk';
      draft.site.parcelId = op.parcelId;
      draft.site.origin2180 = op.origin2180;
      draft.site.boundary = op.boundary;
      draft.site.north = op.north;
      delete draft.site.road;
      if (draft.site.rules.local) draft.site.rules.local.buildingLines = [];
      return;
    case 'setLocalPlan':
      if (op.plan === null) delete draft.site.rules.local;
      else draft.site.rules.local = op.plan;
      return;
    case 'setRoad':
      if (op.edge === null) delete draft.site.road;
      else draft.site.road = { edge: op.edge };
      return;
    case 'setProcedure':
      if (op.procedure === null) {
        usunProcedure(draft, op.objectId);
      } else {
        draft.procedures = { ...draft.procedures, [op.objectId]: op.procedure };
      }
      return;
    case 'setChecklistStep': {
      const kroki = (draft.checklist ?? []).filter((k) => k !== op.step);
      if (op.done) kroki.push(op.step);
      if (kroki.length > 0) draft.checklist = kroki;
      else delete draft.checklist;
      return;
    }
    case 'addDimension':
      draft.dimensions.push(op.dimension);
      return;
    case 'removeDimension':
      draft.dimensions = draft.dimensions.filter((w) => w.id !== op.id);
      return;
  }
}

/**
 * Stosuje operację do projektu. Operacja jest walidowana (Zod), a wynik musi przejść
 * pełną walidację projektu — inaczej zwracamy błąd, a projekt pozostaje bez zmian.
 * Każda udana operacja trafia do `history` projektu.
 */
export function zastosuj(
  projekt: Projekt,
  operacja: unknown,
  czas: Date = new Date(),
): Wynik<Zmiana, BladOperacji> {
  const parsowanie = OperacjaSchemat.safeParse(operacja);
  if (!parsowanie.success) {
    return porazka({ kod: 'niepoprawna-operacja', komunikaty: opiszBledy(parsowanie.error) });
  }
  const op = parsowanie.data;
  const pojedyncze = op.type === 'batch' ? op.ops : [op];
  if (op.type !== 'batch') {
    const odniesienia = sprawdzOdniesienia(projekt, op);
    if (odniesienia) return porazka(odniesienia);
  }

  let bladPodczas: BladOperacji | null = null;
  const [nowy, latki, latkiOdwrotne] = produceWithPatches(projekt, (draft) => {
    for (const [i, p] of pojedyncze.entries()) {
      // W operacji zbiorczej odniesienia sprawdzamy na stanie po poprzednich operacjach.
      const odniesienia = op.type === 'batch' ? sprawdzOdniesienia(current(draft), p) : null;
      if (odniesienia) {
        bladPodczas = {
          ...odniesienia,
          komunikaty: odniesienia.komunikaty.map((k) => `Operacja ${i + 1}: ${k}`),
        };
        return;
      }
      wykonajNaSzkicu(draft, p);
    }
    draft.history.push({ op, time: czas.toISOString() });
  });
  if (bladPodczas) return porazka(bladPodczas);

  const walidacja = ProjektSchemat.safeParse(nowy);
  if (!walidacja.success) {
    return porazka({ kod: 'niepoprawny-wynik', komunikaty: opiszBledy(walidacja.error) });
  }
  return sukces({ op, projekt: nowy, latki, latkiOdwrotne });
}
