/**
 * Wspólny kontrakt propozycji operacji (dziś scenariusz, w E12-02 także model): wejście nieufne,
 * parsowanie schematem operacji, limit podoperacji, kilka → jeden `batch`, próba `zastosuj` na kopii
 * (projekt wejściowy nietknięty) i opis „co się zmieni”. Nigdy wyjątek (wejście to JSON, nie obiekty z akcesorami).
 */
import { zastosuj } from '@/projekt/operacje';
import { OperacjaSchemat, opiszBledy, type Operacja, type Projekt } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

export const DOMYSLNY_LIMIT_PODOPERACJI = 200;

export interface ObiektZmiany {
  readonly id: string;
  readonly typ: string;
}
export interface OpisZmian {
  readonly dodane: ObiektZmiany[];
  readonly usuniete: ObiektZmiany[];
  readonly zmienione: ObiektZmiany[];
  /** Granica, numer, punkt zerowy, północ albo źródło działki. */
  readonly dzialka: boolean;
  readonly droga: boolean;
  readonly plan: boolean;
  /** Cokolwiek innego poza obiektami, działką, drogą, planem i historią (np. wymiary, kosztorys). */
  readonly inne: boolean;
}
export interface Propozycja {
  readonly operacja: Operacja;
  readonly zmiany: OpisZmian;
}

function rownowazne(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  const ra = a as Record<string, unknown>;
  const rb = b as Record<string, unknown>;
  return ka.every((k) => Object.hasOwn(rb, k) && rownowazne(ra[k], rb[k]));
}

/** Opis różnicy między projektem przed i po (do pokazania „Co się zmieni”). */
export function opiszZmiany(przed: Projekt, po: Projekt): OpisZmian {
  const stare = new Map(przed.objects.map((o) => [o.id, o] as const));
  const nowe = new Map(po.objects.map((o) => [o.id, o] as const));
  const dodane: ObiektZmiany[] = [];
  const zmienione: ObiektZmiany[] = [];
  for (const o of po.objects) {
    const s = stare.get(o.id);
    if (s === undefined) dodane.push({ id: o.id, typ: o.type });
    else if (!rownowazne(s, o)) zmienione.push({ id: o.id, typ: o.type });
  }
  const usuniete = przed.objects
    .filter((o) => !nowe.has(o.id))
    .map((o) => ({ id: o.id, typ: o.type }));
  const a = przed.site;
  const b = po.site;
  const dzialka = !rownowazne(
    [a.source, a.parcelId, a.origin2180, a.boundary, a.north],
    [b.source, b.parcelId, b.origin2180, b.boundary, b.north],
  );
  const reszta = (p: Projekt) => ({
    ...p,
    history: [],
    objects: [],
    site: { rules: { preset: p.site.rules.preset, overrides: p.site.rules.overrides } },
  });
  return {
    dodane,
    usuniete,
    zmienione,
    dzialka,
    droga: !rownowazne(a.road, b.road),
    plan: !rownowazne(a.rules.local, b.rules.local),
    inne: !rownowazne(reszta(przed), reszta(po)),
  };
}

/** Lista operacji z wejścia: tablica albo pojedyncza; `batch` jest rozwijany (bez zagnieżdżania). */
function wLiscie(wejscie: unknown): unknown[] {
  const lista = Array.isArray(wejscie) ? (wejscie as unknown[]) : [wejscie];
  return lista.flatMap((e) => {
    if (
      typeof e === 'object' &&
      e !== null &&
      wartoscRekordu(e as Record<string, unknown>, 'type') === 'batch'
    ) {
      const ops = wartoscRekordu(e as Record<string, unknown>, 'ops');
      return Array.isArray(ops) ? (ops as unknown[]) : [e];
    }
    return [e];
  });
}

export function przygotujPropozycje(
  projekt: Projekt,
  wejscie: unknown,
  { maks = DOMYSLNY_LIMIT_PODOPERACJI }: { maks?: number } = {},
): Wynik<Propozycja> {
  const lista = wLiscie(wejscie);
  if (lista.length === 0) return porazka('Propozycja nie zawiera żadnej operacji');
  if (lista.length > maks) {
    return porazka(
      `Za dużo operacji w jednej propozycji: ${String(lista.length)} (najwyżej ${String(maks)})`,
    );
  }
  const kandydat: unknown = lista.length === 1 ? lista[0] : { type: 'batch', ops: lista };
  const p = OperacjaSchemat.safeParse(kandydat);
  if (!p.success) return porazka(`Niepoprawna operacja: ${opiszBledy(p.error).join('; ')}`);
  const z = zastosuj(projekt, p.data);
  if (!z.ok) return porazka(`Operacji nie da się zastosować: ${z.blad.komunikaty.join('; ')}`);
  return sukces({ operacja: p.data, zmiany: opiszZmiany(projekt, z.wartosc.projekt) });
}
