import { enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  opiszBledy,
  OperacjaSchemat,
  ProjektSchemat,
  type Dom,
  type Operacja,
  type Projekt,
} from './schemat';

enablePatches();

export type KodBleduOperacji =
  | 'niepoprawna-operacja'
  | 'brak-obiektu'
  | 'obiekt-istnieje'
  | 'brak-otworu'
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
function sprawdzOdniesienia(projekt: Projekt, op: Operacja): BladOperacji | null {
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
      if (
        op.type === 'removeOpening' &&
        !o.walls.some((s) => s.openings.some((x) => x.id === op.openingId))
      ) {
        return { kod: 'brak-otworu', komunikaty: [`Nie ma otworu „${op.openingId}”`] };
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
      return null;
    case 'setRoad':
      return op.edge === null || op.edge < projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica ma ${projekt.site.boundary.length} boków`],
          };
    default:
      return obiekt(op.id)
        ? null
        : { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.id}”`] };
  }
}

function znajdzDom(draft: Draft<Projekt>, id: string): Draft<Dom> {
  const o = draft.objects.find((x) => x.id === id);
  // Odniesienia sprawdza sprawdzOdniesienia — tu brak obiektu to błąd programisty.
  if (!o) throw new Error(`Nie ma obiektu „${id}”`);
  return o;
}

function wykonajNaSzkicu(draft: Draft<Projekt>, op: Operacja): void {
  switch (op.type) {
    case 'move':
      znajdzDom(draft, op.id).pos = op.to;
      return;
    case 'rotate':
      znajdzDom(draft, op.id).rot = op.rot;
      return;
    case 'resize':
      znajdzDom(draft, op.id).size = op.size;
      return;
    case 'setHeight':
      znajdzDom(draft, op.id).height = op.height;
      return;
    case 'setRoof':
      znajdzDom(draft, op.id).roof = op.roof;
      return;
    case 'addObject':
      draft.objects.push(op.object);
      return;
    case 'removeObject':
      draft.objects = draft.objects.filter((o) => o.id !== op.id);
      return;
    case 'setOpening': {
      const dom = znajdzDom(draft, op.objectId);
      // Otwór o tym samym id zastępujemy — także gdy przenosimy go na inną ścianę.
      for (const sciana of dom.walls) {
        sciana.openings = sciana.openings.filter((o) => o.id !== op.opening.id);
      }
      let sciana = dom.walls.find((s) => s.side === op.side);
      if (!sciana) {
        dom.walls.push({ side: op.side, openings: [] });
        sciana = dom.walls[dom.walls.length - 1];
      }
      sciana?.openings.push(op.opening);
      return;
    }
    case 'removeOpening': {
      const dom = znajdzDom(draft, op.objectId);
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
      return;
    }
    case 'setBoundary':
      draft.site.boundary = op.boundary;
      // Boki nowej granicy nie odpowiadają starym (inna liczba, kolejność, położenie), więc
      // stare wskazanie drogi wskazywałoby przypadkowy bok — użytkownik wskazuje go od nowa.
      delete draft.site.road;
      return;
    case 'setRoad':
      if (op.edge === null) delete draft.site.road;
      else draft.site.road = { edge: op.edge };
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
  const odniesienia = sprawdzOdniesienia(projekt, op);
  if (odniesienia) return porazka(odniesienia);

  const [nowy, latki, latkiOdwrotne] = produceWithPatches(projekt, (draft) => {
    wykonajNaSzkicu(draft, op);
    draft.history.push({ op, time: czas.toISOString() });
  });

  const walidacja = ProjektSchemat.safeParse(nowy);
  if (!walidacja.success) {
    return porazka({ kod: 'niepoprawny-wynik', komunikaty: opiszBledy(walidacja.error) });
  }
  return sukces({ op, projekt: nowy, latki, latkiOdwrotne });
}
