import { current, enablePatches, produceWithPatches, type Draft, type Patch } from 'immer';
import { obwiednia } from '@/geometria/wielokat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  opiszBledy,
  OperacjaSchemat,
  ProjektSchemat,
  type Dom,
  type Kondygnacja,
  type LiniaZabudowy,
  type Obiekt,
  type Operacja,
  type OperacjaPojedyncza,
  type Projekt,
  MAKS_MEBLI_KONDYGNACJI,
  MAKS_WPISOW_NOTATNIKA,
  MAKS_WYKONAWCOW,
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
import { MAKS_KONDYGNACJI, RANGA_KONDYGNACJI } from './kondygnacje';
import { bledyObrysu, czyObrysProstokatny, przeniesOtwory } from './obrys';

enablePatches();

export type KodBleduOperacji =
  | 'niepoprawna-operacja'
  | 'brak-obiektu'
  | 'obiekt-istnieje'
  | 'brak-otworu'
  | 'brak-bramy'
  | 'brak-drzwi'
  | 'brak-kondygnacji'
  | 'brak-schodow'
  | 'brak-pomieszczenia'
  | 'brak-mebla'
  | 'brak-planu-budowy'
  | 'brak-wykonawcy'
  | 'brak-wpisu'
  | 'brak-punktu'
  | 'brak-kosztorysu'
  | 'brak-w-kosztorysie'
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
  if (jestBazyCen(op)) return sprawdzBazeCen(projekt, op);
  if (jestKosztorysu(op)) return sprawdzKosztorys(projekt, op);
  if (jestSchematu19(op)) return sprawdzSchemat19(projekt, op);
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
      // ADR-039: otwór w domu zawsze na wskazanej kondygnacji.
      if (op.type === 'setOpening' && o.type === 'house') {
        if (op.opening.floor === undefined) {
          return {
            kod: 'niepoprawna-operacja',
            komunikaty: ['Otwór w ścianie domu: podaj kondygnację (floor)'],
          };
        }
        const brak = brakKondygnacji(o, op.opening.floor);
        if (brak) return brak;
      }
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
    case 'setFloor':
    case 'removeFloor':
    case 'setStairs':
    case 'removeStairs':
    case 'setRoom':
    case 'removeRoom':
    case 'setFurniture':
    case 'removeFurniture':
    case 'setInteriorStyle':
      return sprawdzKondygnacje(projekt, op);
    case 'setPartitionFloor': {
      const o = obiekt(op.id);
      if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.id}”`] };
      if (o.type !== 'partition') return nieObsluguje(o, 'nie jest ścianą działową');
      const istnieje = projekt.objects.some(
        (d) => d.type === 'house' && d.floors.some((f) => f.id === op.floor),
      );
      return op.floor === null || istnieje
        ? null
        : { kod: 'brak-kondygnacji', komunikaty: [`Nie ma kondygnacji „${op.floor}”`] };
    }
    case 'setVertex':
      return op.index < projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica — liczba wierzchołków: ${projekt.site.boundary.length}`],
          };
    case 'insertVertex':
      return op.index <= projekt.site.boundary.length
        ? null
        : {
            kod: 'brak-wierzcholka',
            komunikaty: [`Granica — liczba wierzchołków: ${projekt.site.boundary.length}`],
          };
    case 'removeVertex':
      if (op.index >= projekt.site.boundary.length) {
        return {
          kod: 'brak-wierzcholka',
          komunikaty: [`Granica — liczba wierzchołków: ${projekt.site.boundary.length}`],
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
    case 'setConstructionPlan':
      return null;
    case 'setConstructionStep':
    case 'setContractor':
    case 'removeContractor':
    case 'setJournalEntry':
    case 'removeJournalEntry':
      return sprawdzBudowe(projekt, op);
    case 'setProjectInfo':
    case 'setChecks':
      return null;
    case 'setCheckState':
    case 'setCustomCheck':
    case 'removeCustomCheck':
      return sprawdzListy(projekt, op);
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

type OperacjaKondygnacji = Extract<
  OperacjaPojedyncza,
  {
    type:
      | 'setFloor'
      | 'removeFloor'
      | 'setStairs'
      | 'removeStairs'
      | 'setRoom'
      | 'removeRoom'
      | 'setFurniture'
      | 'removeFurniture'
      | 'setInteriorStyle';
  }
>;

const brakKondygnacji = (dom: Dom, floorId: string): BladOperacji | null =>
  dom.floors.some((f) => f.id === floorId)
    ? null
    : { kod: 'brak-kondygnacji', komunikaty: [`Dom „${dom.id}” nie ma kondygnacji „${floorId}”`] };

/**
 * Odniesienia operacji na kondygnacjach, schodach, pomieszczeniach (ADR-039), meblach i stylu
 * wnętrza domu (ADR-040).
 */
function sprawdzKondygnacje(projekt: Projekt, op: OperacjaKondygnacji): BladOperacji | null {
  const o = projekt.objects.find((x) => x.id === op.objectId);
  if (!o) return { kod: 'brak-obiektu', komunikaty: [`Nie ma obiektu „${op.objectId}”`] };
  if (o.type !== 'house') {
    return nieObsluguje(
      o,
      op.type === 'setInteriorStyle'
        ? 'nie ma stylu wnętrza — ma go tylko dom'
        : 'nie ma kondygnacji — mają je tylko domy',
    );
  }
  const blad = (komunikat: string): BladOperacji => ({
    kod: 'niepoprawna-operacja',
    komunikaty: [komunikat],
  });
  switch (op.type) {
    case 'setFloor': {
      const istnieje = o.floors.some((f) => f.id === op.floor.id);
      const inny = projekt.objects.find(
        (d) => d.type === 'house' && d.id !== o.id && d.floors.some((f) => f.id === op.floor.id),
      );
      if (inny) return blad(`Kondygnacja „${op.floor.id}” należy do domu „${inny.id}”`);
      if (istnieje && op.index !== undefined) {
        return blad('Miejsce (index) podaje się tylko przy dodaniu kondygnacji');
      }
      if (!istnieje && o.floors.length >= MAKS_KONDYGNACJI) {
        return blad(`Dom może mieć najwyżej ${MAKS_KONDYGNACJI} kondygnacji`);
      }
      if (op.index !== undefined && op.index > o.floors.length) {
        return blad(`Dom ma ${o.floors.length} kondygnacji — nie ma miejsca ${op.index}`);
      }
      return null;
    }
    case 'removeFloor': {
      const f = o.floors.find((x) => x.id === op.floorId);
      if (!f) return brakKondygnacji(o, op.floorId);
      return f.kind === 'ground' ? blad('Parteru nie można usunąć') : null;
    }
    case 'setStairs':
    case 'setRoom':
      return brakKondygnacji(o, op.floorId);
    case 'removeStairs':
      return o.floors.some((f) => f.stairs.some((x) => x.id === op.stairsId))
        ? null
        : { kod: 'brak-schodow', komunikaty: [`Nie ma schodów „${op.stairsId}”`] };
    case 'removeRoom':
      return o.floors.some((f) => f.rooms.some((x) => x.id === op.roomId))
        ? null
        : { kod: 'brak-pomieszczenia', komunikaty: [`Nie ma pomieszczenia „${op.roomId}”`] };
    case 'setFurniture': {
      const f = o.floors.find((x) => x.id === op.floorId);
      if (!f) return brakKondygnacji(o, op.floorId);
      const inne = f.furniture.filter((m) => m.id !== op.furniture.id).length;
      return inne >= MAKS_MEBLI_KONDYGNACJI
        ? blad(`Kondygnacja „${f.name}” ma już ${MAKS_MEBLI_KONDYGNACJI} mebli — więcej się nie da`)
        : null;
    }
    case 'removeFurniture':
      return o.floors.some((f) => f.furniture.some((m) => m.id === op.furnitureId))
        ? null
        : { kod: 'brak-mebla', komunikaty: [`Nie ma mebla „${op.furnitureId}”`] };
    case 'setInteriorStyle':
      return null;
  }
}

type OperacjaBudowy = Extract<
  OperacjaPojedyncza,
  {
    type:
      | 'setConstructionStep'
      | 'setContractor'
      | 'removeContractor'
      | 'setJournalEntry'
      | 'removeJournalEntry';
  }
>;

/**
 * Odniesienia operacji stanu budowy (ADR-041): plan istnieje, wykonawca i wpis istnieją,
 * limity list — przed zmianą, z czytelnym komunikatem.
 */
function sprawdzBudowe(projekt: Projekt, op: OperacjaBudowy): BladOperacji | null {
  const b = projekt.construction;
  if (!b) return { kod: 'brak-planu-budowy', komunikaty: ['Najpierw utwórz plan budowy'] };
  const jestWykonawca = (id: string) => b.contractors.some((w) => w.id === id);
  const brakWykonawcy = (id: string): BladOperacji => ({
    kod: 'brak-wykonawcy',
    komunikaty: [`Nie ma wykonawcy „${id}”`],
  });
  const zaDuzo = (komunikat: string): BladOperacji => ({
    kod: 'niepoprawna-operacja',
    komunikaty: [komunikat],
  });
  switch (op.type) {
    case 'setConstructionStep': {
      const id = op.step?.contractorId;
      return id !== undefined && !jestWykonawca(id) ? brakWykonawcy(id) : null;
    }
    case 'setContractor':
      return !jestWykonawca(op.contractor.id) && b.contractors.length >= MAKS_WYKONAWCOW
        ? zaDuzo(`Plan budowy ma już ${MAKS_WYKONAWCOW} wykonawców — więcej się nie da`)
        : null;
    case 'removeContractor':
      return jestWykonawca(op.contractorId) ? null : brakWykonawcy(op.contractorId);
    case 'setJournalEntry':
      return !b.journal.some((w) => w.id === op.entry.id) &&
        b.journal.length >= MAKS_WPISOW_NOTATNIKA
        ? zaDuzo(`Notatnik ma już ${MAKS_WPISOW_NOTATNIKA} wpisów — więcej się nie da`)
        : null;
    case 'removeJournalEntry':
      return b.journal.some((w) => w.id === op.entryId)
        ? null
        : { kod: 'brak-wpisu', komunikaty: [`Nie ma wpisu notatnika „${op.entryId}”`] };
  }
}

type OperacjaListy = Extract<
  OperacjaPojedyncza,
  { type: 'setCheckState' | 'setCustomCheck' | 'removeCustomCheck' }
>;

/**
 * Odniesienia operacji list kontrolnych (ADR-049 p. 10): stan punktu własnego i jego usunięcie
 * wymagają istnienia punktu. Limity (1000 stanów, 500 własnych) sprawdza pełna walidacja wyniku.
 */
function sprawdzListy(projekt: Projekt, op: OperacjaListy): BladOperacji | null {
  const id = op.type === 'setCheckState' ? op.itemId : op.type === 'removeCustomCheck' ? op.id : '';
  // Usunięcie wpisu stanu (null) nie wymaga punktu: plik może mieć stan „osierocony” (bez custom).
  if (op.type === 'setCheckState' && op.state === null) return null;
  return (op.type === 'removeCustomCheck' || id.startsWith('moj-')) &&
    !projekt.checks?.custom.some((p) => p.id === id)
    ? { kod: 'brak-punktu', komunikaty: [`Nie ma punktu własnego „${id}”`] }
    : null;
}

/** Zmiana list kontrolnych na szkicu; pusty kontener `checks` znika (odhacz + odznacz = jak przed). */
function wykonajListy(draft: Draft<Projekt>, op: OperacjaListy): void {
  const k = (draft.checks ??= { state: {}, custom: [] });
  switch (op.type) {
    case 'setCheckState':
      if (op.state === null) Reflect.deleteProperty(k.state, op.itemId);
      else k.state[op.itemId] = op.state;
      break;
    case 'setCustomCheck':
      ustawPoId(k.custom, op.check);
      break;
    case 'removeCustomCheck':
      k.custom = k.custom.filter((p) => p.id !== op.id);
      Reflect.deleteProperty(k.state, op.id);
      for (const lista of [draft.costs?.items, draft.costs?.expenses]) {
        for (const e of lista ?? []) if (e.checkItemId === op.id) delete e.checkItemId;
      }
      break;
  }
  if (k.custom.length === 0 && Object.keys(k.state).length === 0) delete draft.checks;
}

/**
 * Operacje kosztorysu (ADR-042) według tabeli zamiast osobnych przypadków (mniej kodu
 * startowego): [pole `costs` (null — sam kosztorys), a, b].
 * - rekord (`prices`, `vatRates`, `variants`, `budget`; null — `foundation`): a — pole klucza
 *   operacji (dla null — stały klucz), b — pole wartości; wartość null usuwa klucz;
 * - lista (`items`, `expenses`): a — pole elementu (dodaje albo zastępuje po `id`), a gdy jest
 *   b — pole id elementu do usunięcia, b to nazwa elementu w komunikacie.
 * Limity rekordów i list sprawdza pełna walidacja wyniku (`ProjektSchemat`) — przy przekroczeniu
 * operacja jest odrzucona, a projekt zostaje bez zmian.
 */
const KOSZTORYS_OPERACJI = {
  setPriceOverride: ['prices', 'itemId', 'price'],
  setVatRate: ['vatRates', 'key', 'rate'],
  setCostVariant: ['variants', 'groupId', 'variantId'],
  setStageBudget: ['budget', 'stageId', 'amount'],
  setFoundationAssumptions: [null, 'foundation', 'foundation'],
  setCostItem: ['items', 'item'],
  setExpense: ['expenses', 'expense'],
  removeCostItem: ['items', 'itemId', 'pozycji'],
  removeExpense: ['expenses', 'expenseId', 'wydatku'],
} as const;

type OperacjaKosztorysu = Extract<
  OperacjaPojedyncza,
  { type: keyof typeof KOSZTORYS_OPERACJI | 'setCostPlan' }
>;
/** Pola operacji i kosztorysu po nazwie z tabeli — kształt zapewnia schemat. */
type Pola = Record<string, unknown>;
type Lista = { id: string }[];

const jestKosztorysu = (op: OperacjaPojedyncza): op is OperacjaKosztorysu =>
  op.type in KOSZTORYS_OPERACJI || op.type === 'setCostPlan';

/**
 * Odniesienia operacji kosztorysu (ADR-042): kosztorys istnieje (poza `setCostPlan`), usuwana
 * pozycja własna i wydatek istnieją — przed zmianą, z czytelnym komunikatem.
 */
function sprawdzKosztorys(projekt: Projekt, op: OperacjaKosztorysu): BladOperacji | null {
  const k = projekt.costs as unknown as Pola | undefined;
  if (op.type === 'setCostPlan') return null;
  if (!k) return { kod: 'brak-kosztorysu', komunikaty: ['Najpierw utwórz kosztorys'] };
  const [pole, a, b] = KOSZTORYS_OPERACJI[op.type];
  const lista = pole && k[pole];
  const id = (op as unknown as Pola)[a];
  return Array.isArray(lista) && b && !lista.some((e: Lista[number]) => e.id === id)
    ? { kod: 'brak-w-kosztorysie', komunikaty: [`Nie ma ${b} „${String(id)}”`] }
    : null;
}

/** Zmiana kosztorysu na szkicu — odniesienia sprawdził już `sprawdzKosztorys`. */
function wykonajKosztorys(draft: Draft<Projekt>, op: OperacjaKosztorysu): void {
  if (op.type === 'setCostPlan') {
    if (op.plan === null) delete draft.costs;
    else {
      draft.costs ??= {
        ...op.plan,
        prices: {},
        vatRates: {},
        variants: {},
        budget: {},
        items: [],
        expenses: [],
      };
      Object.assign(draft.costs, op.plan);
    }
    return;
  }
  const k = draft.costs;
  if (!k) throw new Error('Brak kosztorysu');
  const [pole, a, b] = KOSZTORYS_OPERACJI[op.type];
  const o = op as unknown as Pola;
  const kp = k as unknown as Pola;
  const cel = (pole ? kp[pole] : kp) as Pola;
  if (!Array.isArray(cel)) {
    const klucz = (pole ? o[a] : a) as string;
    if (o[b as string] === null) Reflect.deleteProperty(cel, klucz);
    else cel[klucz] = o[b as string];
  } else if (b) {
    kp[pole as string] = cel.filter((e: Lista[number]) => e.id !== o[a]);
    // Kaskada: wydatki tracą wskazanie usuniętej pozycji (ADR-042).
    for (const e of k.expenses) if (e.itemId === o[a]) delete e.itemId;
  } else ustawPoId(cel as Lista, o[a] as Lista[number]);
}

/**
 * Operacje schematu 19 (ADR-051 p. 3) według tabeli: [kontener, pole]. Kontenery `costs`
 * i `construction` muszą istnieć, `energy` powstaje z pierwszą przegrodą; puste pole i pusty
 * kontener znikają. Rodzaj wynika z operacji: `remove…` (pole `id`) — usunięcie z listy,
 * `gapId` — klucz rekordu, wartość z `id` — element listy (dodaje albo zastępuje), inna — wartość;
 * null usuwa. Odwołań (etapy, dowody, wykonawcy) nie sprawdzamy ani nie kaskadujemy (ADR-051
 * p. 4); limity — pełna walidacja wyniku.
 */
const SCHEMAT_19 = {
  setTranche: ['costs', 'tranches', 'tranche'],
  setLoan: ['costs', 'loan', 'loan'],
  setScopeChange: ['costs', 'changes', 'change'],
  setTechGap: ['construction', 'gaps', 'gap'],
  setWeatherReserve: ['construction', 'weatherReserve', 'days'],
  setPartition: ['energy', 'partitions', 'partition'],
} as const;

const BRAK_KONTENERA: Record<string, readonly [KodBleduOperacji, string]> = {
  costs: ['brak-kosztorysu', 'Najpierw utwórz kosztorys'],
  construction: ['brak-planu-budowy', 'Najpierw utwórz plan budowy'],
};

type OperacjaSchematu19 = Extract<
  OperacjaPojedyncza,
  {
    type:
      keyof typeof SCHEMAT_19 | `remove${'Tranche' | 'ScopeChange' | 'Partition'}` | 'setEnergy';
  }
>;

/** Wiersz tabeli operacji: usunięcia (`removeX`) dzielą wiersz z `setX`. */
const wiersz = (op: Exclude<OperacjaSchematu19, { type: 'setEnergy' }>) =>
  SCHEMAT_19[op.type.replace('remove', 'set') as keyof typeof SCHEMAT_19];

const jestSchematu19 = (op: OperacjaPojedyncza): op is OperacjaSchematu19 =>
  op.type.replace('remove', 'set') in SCHEMAT_19 || op.type === 'setEnergy';

/** Kontener istnieje (poza `energy`), a usuwany element — na liście. */
function sprawdzSchemat19(projekt: Projekt, op: OperacjaSchematu19): BladOperacji | null {
  if (op.type === 'setEnergy') return null;
  const [kont, pole] = wiersz(op);
  const k = (projekt as unknown as Record<string, Pola | undefined>)[kont];
  const brak = BRAK_KONTENERA[kont];
  if (!k && brak) return { kod: brak[0], komunikaty: [brak[1]] };
  return 'id' in op && !(k?.[pole] as Lista | undefined)?.some((e) => e.id === op.id)
    ? { kod: 'niepoprawna-operacja', komunikaty: [`Nie ma „${op.id}”`] }
    : null;
}

/** Zmiana na szkicu — odniesienia sprawdził już `sprawdzSchemat19`. */
function wykonajSchemat19(draft: Draft<Projekt>, op: OperacjaSchematu19): void {
  if (op.type === 'setEnergy') {
    delete draft.energy;
    return;
  }
  const [kont, pole, nazwa] = wiersz(op);
  const d = draft as unknown as Record<string, Pola>;
  const k = (d[kont] ??= {});
  // Pola czytane po nazwach (nie po kolejności kluczy): wartość z tabeli, klucz rekordu z `gapId`.
  const r = op as unknown as Record<string, unknown>;
  const z = r[nazwa];
  const w = ('gapId' in op ? op.gapId : z) as string & Lista[number];
  if ('id' in op) k[pole] = (k[pole] as Lista).filter((e) => e.id !== op.id);
  else if ('gapId' in op) {
    const rekord = (k[pole] ??= {}) as Pola;
    if (z === null) Reflect.deleteProperty(rekord, w);
    else rekord[w] = z;
  } else if (typeof w === 'object' && w !== null && 'id' in w) {
    ustawPoId((k[pole] ??= []) as Lista, w);
  } else k[pole] = w;
  const v = k[pole];
  if (v === null || (typeof v === 'object' && Object.keys(v).length === 0)) {
    Reflect.deleteProperty(k, pole);
  }
  if (kont === 'energy' && Object.keys(k).length === 0) delete d.energy;
}

type OperacjaBazyCen = Extract<
  OperacjaPojedyncza,
  {
    type:
      | 'setShop'
      | 'removeShop'
      | 'setPriceQuote'
      | 'removePriceQuote'
      | 'setPurchase'
      | 'mergePriceBook';
  }
>;

const jestBazyCen = (op: OperacjaPojedyncza): op is OperacjaBazyCen =>
  ['setShop', 'removeShop', 'setPriceQuote', 'removePriceQuote', 'setPurchase'].includes(op.type) ||
  op.type === 'mergePriceBook';

/** Odniesienia operacji bazy cen (ADR-047): kosztorys, sklep i notowanie istnieją. */
function sprawdzBazeCen(projekt: Projekt, op: OperacjaBazyCen): BladOperacji | null {
  const k = projekt.costs;
  if (!k) return { kod: 'brak-kosztorysu', komunikaty: ['Najpierw utwórz kosztorys'] };
  const brak = (co: string, id: string): BladOperacji => ({
    kod: 'brak-w-kosztorysie',
    komunikaty: [`Nie ma ${co} „${id}”`],
  });
  const sklepy = (op.type === 'mergePriceBook' ? op.shops : []).concat(k.shops ?? []);
  const jestSklep = (id: string) => sklepy.some((s) => s.id === id);
  switch (op.type) {
    case 'removeShop':
      return jestSklep(op.shopId) ? null : brak('sklepu', op.shopId);
    case 'setPriceQuote':
      return jestSklep(op.quote.shopId) ? null : brak('sklepu', op.quote.shopId);
    case 'removePriceQuote':
      return k.quotes?.some((q) => q.id === op.quoteId) ? null : brak('notowania', op.quoteId);
    case 'setPurchase': {
      const id = op.purchase?.shopId;
      return id !== undefined && !jestSklep(id) ? brak('sklepu', id) : null;
    }
    case 'mergePriceBook': {
      const zly = op.quotes.find((q) => !jestSklep(q.shopId));
      return zly ? brak('sklepu', zly.shopId) : null;
    }
    default:
      return null;
  }
}

/** Zastępuje po `id` albo dopisuje — wiele elementów naraz, w czasie liniowym. */
function scalPoId<T extends { id: string }>(lista: T[], nowe: T[]): void {
  const indeks = new Map(lista.map((e, i) => [e.id, i]));
  for (const x of nowe) {
    const i = indeks.get(x.id);
    if (i === undefined) {
      indeks.set(x.id, lista.length);
      lista.push(x);
    } else lista[i] = x;
  }
}

/** Zmiana bazy cen na szkicu — odniesienia sprawdził już `sprawdzBazeCen`. */
function wykonajBazeCen(draft: Draft<Projekt>, op: OperacjaBazyCen): void {
  const k = draft.costs;
  if (!k) throw new Error('Brak kosztorysu');
  switch (op.type) {
    case 'setShop':
      scalPoId((k.shops ??= []), [op.shop]);
      return;
    case 'setPriceQuote':
      scalPoId((k.quotes ??= []), [op.quote]);
      return;
    case 'mergePriceBook':
      scalPoId((k.shops ??= []), op.shops);
      scalPoId((k.quotes ??= []), op.quotes);
      return;
    case 'removePriceQuote':
      if (k.quotes) k.quotes = k.quotes.filter((q) => q.id !== op.quoteId);
      return;
    case 'removeShop':
      if (k.shops) k.shops = k.shops.filter((s) => s.id !== op.shopId);
      if (k.quotes) k.quotes = k.quotes.filter((q) => q.shopId !== op.shopId);
      for (const z of Object.values(k.purchases ?? {})) {
        if (z.shopId === op.shopId) delete z.shopId;
      }
      return;
    case 'setPurchase':
      if (op.purchase === null) Reflect.deleteProperty(k.purchases ?? {}, op.materialId);
      else (k.purchases ??= {})[op.materialId] = op.purchase;
      return;
  }
}

/** Plan budowy szkicu — według sprawdzBudowe istnieje; inaczej błąd programisty. */
function budowa(draft: Draft<Projekt>): Draft<NonNullable<Projekt['construction']>> {
  if (!draft.construction) throw new Error('Brak planu budowy');
  return draft.construction;
}

/** Zastępuje element o tym samym `id` w miejscu listy albo dopisuje go na końcu. */
function ustawPoId<T extends { id: string }>(lista: T[], x: T): void {
  const i = lista.findIndex((e) => e.id === x.id);
  if (i >= 0) lista[i] = x;
  else lista.push(x);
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

const jestDomem = (o: Obiekt): o is Dom => o.type === 'house';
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

/**
 * Miejsce nowej kondygnacji według rodzaju (ADR-039): piwnica — na samym dole (głębiej niż
 * istniejące), pozostałe — nad ostatnią kondygnacją o randze nie wyższej (piętro pod
 * poddaszem, poddasze na górze).
 */
function miejsceKondygnacji(floors: readonly Kondygnacja[], kind: Kondygnacja['kind']): number {
  if (kind === 'basement') return 0;
  const ranga = RANGA_KONDYGNACJI[kind];
  let i = 0;
  floors.forEach((f, j) => {
    if (RANGA_KONDYGNACJI[f.kind] <= ranga) i = j + 1;
  });
  return i;
}

/** Usuwa wybraną procedurę obiektu; puste `procedures` znika z projektu. */
function usunProcedure(draft: Draft<Projekt>, id: string): void {
  if (!draft.procedures) return;
  const reszta = Object.entries(draft.procedures).filter(([k]) => k !== id);
  if (reszta.length > 0) draft.procedures = Object.fromEntries(reszta);
  else delete draft.procedures;
}

function wykonajNaSzkicu(draft: Draft<Projekt>, op: OperacjaPojedyncza): void {
  if (jestBazyCen(op)) {
    wykonajBazeCen(draft, op);
    return;
  }
  if (jestKosztorysu(op)) {
    wykonajKosztorys(draft, op);
    return;
  }
  if (jestSchematu19(op)) {
    wykonajSchemat19(draft, op);
    return;
  }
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
      sciana?.openings.push(op.opening);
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
    case 'setFloor': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      const i = dom.floors.findIndex((f) => f.id === op.floor.id);
      const stara = dom.floors[i];
      if (stara) {
        dom.floors[i] = {
          ...op.floor,
          rooms: stara.rooms,
          stairs: stara.stairs,
          furniture: stara.furniture,
        };
      } else {
        const index = op.index ?? miejsceKondygnacji(current(dom).floors, op.floor.kind);
        dom.floors.splice(index, 0, { ...op.floor, rooms: [], stairs: [], furniture: [] });
      }
      return;
    }
    case 'removeFloor': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      const byla = dom.floors.findIndex((f) => f.id === op.floorId);
      dom.floors.splice(byla, 1);
      // Schody najwyższej kondygnacji nie mają dokąd prowadzić — znikają razem z tą nad nią.
      const najwyzsza = dom.floors.at(-1);
      if (byla === dom.floors.length && najwyzsza) najwyzsza.stairs = [];
      for (const sciana of dom.walls) {
        sciana.openings = sciana.openings.filter((o) => o.floor !== op.floorId);
      }
      const usuwane = draft.objects
        .filter((o) => o.type === 'partition' && o.floor === op.floorId)
        .map((o) => o.id);
      draft.objects = draft.objects.filter((o) => !usuwane.includes(o.id));
      for (const id of usuwane) usunProcedure(draft, id);
      return;
    }
    case 'setPartitionFloor': {
      const o = znajdzZ(draft, op.id, jestScianaDzialowa);
      if (op.floor === null) delete o.floor;
      else o.floor = op.floor;
      return;
    }
    case 'setStairs':
    case 'removeStairs': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      const id = op.type === 'setStairs' ? op.stairs.id : op.stairsId;
      for (const f of dom.floors) f.stairs = f.stairs.filter((s) => s.id !== id);
      if (op.type === 'setStairs') {
        dom.floors.find((f) => f.id === op.floorId)?.stairs.push(op.stairs);
      }
      return;
    }
    case 'setRoom':
    case 'removeRoom': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      const id = op.type === 'setRoom' ? op.room.id : op.roomId;
      for (const f of dom.floors) f.rooms = f.rooms.filter((r) => r.id !== id);
      if (op.type === 'setRoom') dom.floors.find((f) => f.id === op.floorId)?.rooms.push(op.room);
      return;
    }
    case 'setFurniture': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      const cel = dom.floors.find((f) => f.id === op.floorId);
      const i = cel?.furniture.findIndex((m) => m.id === op.furniture.id) ?? -1;
      // Na tej samej kondygnacji mebel zostaje na swoim miejscu listy (kolejność rysowania).
      if (cel && i >= 0) {
        cel.furniture[i] = op.furniture;
        return;
      }
      for (const f of dom.floors) f.furniture = f.furniture.filter((m) => m.id !== op.furniture.id);
      cel?.furniture.push(op.furniture);
      return;
    }
    case 'removeFurniture': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      for (const f of dom.floors) f.furniture = f.furniture.filter((m) => m.id !== op.furnitureId);
      return;
    }
    case 'setInteriorStyle': {
      const dom = znajdzZ(draft, op.objectId, jestDomem);
      if (op.style === null) delete dom.interiorStyle;
      else dom.interiorStyle = op.style;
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
    case 'setCheckState':
    case 'setCustomCheck':
    case 'removeCustomCheck':
      wykonajListy(draft, op);
      return;
    case 'setChecks':
      delete draft.checks;
      // Jak removeCustomCheck: powiązania z usuwanymi punktami własnymi znikają (spójność).
      for (const lista of [draft.costs?.items, draft.costs?.expenses]) {
        for (const e of lista ?? []) if (e.checkItemId?.startsWith('moj-')) delete e.checkItemId;
      }
      return;
    case 'setProjectInfo': {
      const pola = Object.entries(op.info ?? {}).filter(([, v]) => v !== undefined);
      if (pola.length > 0) draft.info = Object.fromEntries(pola);
      else delete draft.info;
      return;
    }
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
    case 'setConstructionPlan': {
      if (op.plan === null) {
        delete draft.construction;
        return;
      }
      const b = (draft.construction ??= {
        processId: op.plan.processId,
        steps: {},
        contractors: [],
        journal: [],
      });
      b.processId = op.plan.processId;
      if (op.plan.start === undefined) delete b.start;
      else b.start = op.plan.start;
      return;
    }
    case 'setConstructionStep': {
      const b = budowa(draft);
      if (op.step === null) Reflect.deleteProperty(b.steps, op.stepId);
      else b.steps[op.stepId] = op.step;
      return;
    }
    case 'setContractor':
      ustawPoId(budowa(draft).contractors, op.contractor);
      return;
    case 'removeContractor': {
      const b = budowa(draft);
      b.contractors = b.contractors.filter((w) => w.id !== op.contractorId);
      // Kaskada: kroki tracą wskazanie usuniętego wykonawcy (ADR-041).
      for (const k of Object.values(b.steps)) {
        if (k.contractorId === op.contractorId) delete k.contractorId;
      }
      return;
    }
    case 'setJournalEntry':
      ustawPoId(budowa(draft).journal, op.entry);
      return;
    case 'removeJournalEntry': {
      const b = budowa(draft);
      b.journal = b.journal.filter((w) => w.id !== op.entryId);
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
      // W operacji zbiorczej odniesienia sprawdzamy na stanie po poprzednich operacjach —
      // wprost na szkicu (tylko odczyt). `current(draft)` kopiowałby cały projekt przy każdej
      // podoperacji: koszt kwadratowy (batch 900 × setFurniture ~2,7 s).
      const odniesienia =
        op.type === 'batch' ? sprawdzOdniesienia(draft as unknown as Projekt, p) : null;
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
