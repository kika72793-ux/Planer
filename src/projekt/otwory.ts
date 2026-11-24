import { opisyBokow } from '@/geometria/kierunki';
import { formatujM, TOLERANCJA_OBLICZEN, type Mm, type SetneStopnia } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { parterKondygnacji, poziomKondygnacji } from './kondygnacje';
import type { Budynek } from './obiekty';
import type { Operacja, Otwor } from './schemat';
import { dlugoscSciany, scianyDomu } from './sciany';

/**
 * Edycja otworów w ścianach budynku (E2-08, ADR-018): wartości domyślne, wolne miejsce na
 * ścianie, operacje dodania, zmiany i usunięcia. Poprawność (w obrębie ściany, bez nachodzenia,
 * nie wyżej niż ściana) sprawdza schemat po operacji — tu dajemy czytelne powody wcześniej.
 */

export type RodzajOtworu = Otwor['kind'];

/** Wartości domyślne: okno 1,20 × 1,50 m z parapetem 0,90 m; drzwi 0,90 × 2,10 m od posadzki. */
export const DOMYSLNY_OTWOR: Readonly<Record<RodzajOtworu, Omit<Otwor, 'id' | 'kind' | 'at'>>> = {
  window: { width: 1200, height: 1500, sill: 900 },
  door: { width: 900, height: 2100, sill: 0 },
};

const PREFIKS: Readonly<Record<RodzajOtworu, string>> = { window: 'okno', door: 'drzwi' };

/** Pierwszy wolny identyfikator „okno-N” / „drzwi-N” w budynku (z oknami dachowymi). */
export function noweIdOtworu(b: Budynek, rodzaj: RodzajOtworu): string {
  const zajete = new Set([
    ...b.walls.flatMap((s) => s.openings.map((o) => o.id)),
    ...b.roof.windows.map((o) => o.id),
  ]);
  let n = 1;
  while (zajete.has(`${PREFIKS[rodzaj]}-${n}`)) n++;
  return `${PREFIKS[rodzaj]}-${n}`;
}

/**
 * Kondygnacja, na której liczymy otwory (ADR-039): w domu — podana albo parter; garaż
 * i budynek gospodarczy — bez kondygnacji (undefined).
 */
function kondygnacjaOtworow(b: Budynek, kondygnacja?: string): string | undefined {
  if (b.type !== 'house') return undefined;
  return kondygnacja ?? parterKondygnacji(b)?.id;
}

/** Otwory na ścianie i kondygnacji (bez pominiętego id), posortowane od narożnika. */
function otworyNaScianie(b: Budynek, bok: number, pomin?: string, kondygnacja?: string): Otwor[] {
  const floor = kondygnacjaOtworow(b, kondygnacja);
  return [...(b.walls.find((s) => s.side === bok)?.openings ?? [])]
    .filter((o) => o.id !== pomin && o.floor === floor)
    .sort((x, y) => x.at - y.at);
}

/**
 * Położenie otworu o szerokości `szer` na ścianie `bok`: przy `srodek` — wyśrodkowany na nim
 * (zaokrąglony do 1 cm i dosunięty do ściany), inaczej pierwsze wolne miejsce od początku
 * ściany. Długość ściany ukośnej jest rzeczywista — `at` zostaje całkowite (ADR-020).
 * W domu liczą się tylko otwory kondygnacji `kondygnacja` (brak — parter, ADR-039).
 * null — brak miejsca.
 */
export function wolneMiejsce(
  b: Budynek,
  bok: number,
  szer: Mm,
  srodek?: number,
  pomin?: string,
  kondygnacja?: string,
): Mm | null {
  // Ostatnie całkowite `at`, przy którym otwór mieści się na ścianie.
  const dl = Math.floor(dlugoscSciany(b, bok) + TOLERANCJA_OBLICZEN);
  if (szer > dl) return null;
  const otwory = otworyNaScianie(b, bok, pomin, kondygnacja);
  const wolne = (at: Mm) => otwory.every((o) => at + szer <= o.at || at >= o.at + o.width);
  if (srodek !== undefined) {
    const at = Math.min(Math.max(Math.round((srodek - szer / 2) / 10) * 10, 0), dl - szer) + 0;
    return wolne(at) ? at : null;
  }
  for (const at of [0, ...otwory.map((o) => o.at + o.width)]) {
    if (at + szer <= dl && wolne(at)) return at;
  }
  return null;
}

/**
 * Dodanie okna lub drzwi z wartościami domyślnymi (`srodek` — kliknięte miejsce na ścianie).
 * W domu otwór trafia na kondygnację `kondygnacja` (brak — parter, ADR-039), a wysokość
 * liczymy od jej posadzki.
 */
export function operacjaDodajOtwor(
  b: Budynek,
  bok: number,
  rodzaj: RodzajOtworu,
  srodek?: number,
  kondygnacja?: string,
): Wynik<Operacja> {
  const d = DOMYSLNY_OTWOR[rodzaj];
  const floor = kondygnacjaOtworow(b, kondygnacja);
  const poziom = b.type === 'house' && floor !== undefined ? poziomKondygnacji(b, floor) : 0;
  if (poziom === null) return porazka(`Dom nie ma kondygnacji „${floor ?? ''}”`);
  if (poziom + (d.sill ?? 0) + (d.height ?? 0) > b.height) {
    return porazka(
      `Ściana ma ${formatujM(b.height)} — za niska na ${rodzaj === 'door' ? 'drzwi' : 'okno'} domyślne`,
    );
  }
  const at = wolneMiejsce(b, bok, d.width, srodek, undefined, floor);
  if (at === null) {
    return porazka(
      srodek === undefined
        ? 'Na tej ścianie nie ma miejsca na nowy otwór'
        : 'W tym miejscu jest już otwór',
    );
  }
  return sukces({
    type: 'setOpening',
    objectId: b.id,
    side: bok,
    opening: {
      id: noweIdOtworu(b, rodzaj),
      kind: rodzaj,
      at,
      ...d,
      ...(floor !== undefined && { floor }),
    },
  });
}

/** Zmiana otworu (rodzaj, położenie, wymiary, parapet) — na tej samej ścianie. */
export function operacjaZmienOtwor(
  b: Budynek,
  idOtworu: string,
  zmiany: Partial<Omit<Otwor, 'id'>>,
): Wynik<Operacja> {
  const sciana = b.walls.find((s) => s.openings.some((o) => o.id === idOtworu));
  const otwor = sciana?.openings.find((o) => o.id === idOtworu);
  if (!sciana || !otwor) return porazka(`Nie ma otworu „${idOtworu}”`);
  return sukces({
    type: 'setOpening',
    objectId: b.id,
    side: sciana.side,
    opening: { ...otwor, ...zmiany },
  });
}

export const operacjaUsunOtwor = (b: Budynek, idOtworu: string): Operacja => ({
  type: 'removeOpening',
  objectId: b.id,
  openingId: idOtworu,
});

/**
 * Nazwa ściany dla użytkownika z kierunku geograficznego normalnej zewnętrznej (ADR-020, jak
 * boki granicy): „ściana południowa”, przy kilku w tym samym kierunku „ściana południowa (2)”.
 */
export function nazwaSciany(b: Budynek, bok: number, north: SetneStopnia): string {
  return nazwyScian(b, north)[bok] ?? `ściana ${bok}`;
}

/** Nazwy wszystkich ścian budynku w kolejności boków (jak `nazwaSciany`). */
export function nazwyScian(b: Budynek, north: SetneStopnia): string[] {
  const obrys = scianyDomu(b).map((s) => s.od);
  return opisyBokow(obrys, north, undefined, 'ściana').map((o) => o.nazwa);
}
