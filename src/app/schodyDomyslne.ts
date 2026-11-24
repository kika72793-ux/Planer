import type { Magazyn } from '@/projekt/magazyn';
import type { Dom, Operacja, Schody } from '@/projekt/schemat';
import { ERGONOMIA_SCHODOW } from '@/wnetrza/ergonomiaSchodow';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/** Wartość z zakresu. */
const w = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Pierwszy wolny identyfikator „schody-N” (wspólna przestrzeń nazw w obrębie domu, ADR-039). */
export function noweIdSchodow(dom: Dom): string {
  const zajete = new Set([
    ...dom.floors.flatMap((f) => [...f.stairs.map((s) => s.id), ...f.rooms.map((r) => r.id)]),
    ...dom.walls.flatMap((s) => s.openings.map((o) => o.id)),
    ...dom.roof.windows.map((o) => o.id),
  ]);
  let n = 1;
  while (zajete.has(`schody-${n}`)) n++;
  return `schody-${n}`;
}

/**
 * Operacja dodania prostych schodów na kondygnacji `floorId` (prowadzą na następną): liczba
 * podniesień z wysokości (≈ 175 mm), stopień dobrany do 2h + s ≈ 630 mm, start przy narożniku
 * wnętrza. Najwyższa kondygnacja nie ma dokąd prowadzić.
 */
export function operacjaDodajSchody(
  dom: Dom,
  floorId: string,
): Wynik<{ op: Operacja; id: string }> {
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const f = dom.floors[i];
  if (!f) return porazka(`Dom nie ma kondygnacji „${floorId}”`);
  if (i === dom.floors.length - 1) {
    return porazka('Schody prowadzą na wyższą kondygnację — ta jest najwyższa');
  }
  const H = f.height + f.slab;
  // Cel 2h+s z danych ergonomii (reguła Blondela, nie przepis); podniesienie startowe ~175 mm to tylko
  // punkt wyjścia do podziału wysokości — wynik i tak ocenia `ocenaErgonomii`.
  const cel = ERGONOMIA_SCHODOW.cel;
  const risers = w(Math.round(H / 175), 2, 30);
  const going = w(Math.round((cel - (2 * H) / risers) / 10) * 10, 150, 400);
  const id = noweIdSchodow(dom);
  const odstep = dom.wallThickness + 200;
  const stairs: Schody = {
    id,
    pos: [odstep, odstep],
    rot: 0,
    kind: 'straight',
    width: 1000,
    risers,
    going,
  };
  return sukces({ op: { type: 'setStairs', objectId: dom.id, floorId, stairs }, id });
}

/** Dodaje schody do domu przez magazyn; zwraca id schodów albo powód odrzucenia (komunikat). */
export function dodajSchodyDoDomu(magazyn: Magazyn, dom: Dom, floorId: string): Wynik<string> {
  const w = operacjaDodajSchody(dom, floorId);
  if (!w.ok) return w;
  return magazyn.getState().wykonaj(w.wartosc.op) ? sukces(w.wartosc.id) : porazka('');
}

/**
 * Schody z palety (E20-00a: poza JS startowym): dodaje je do domu i zgłasza zaznaczenie albo
 * powód odrzucenia.
 */
export function dodajSchodyZPalety(
  magazyn: Magazyn,
  dom: Dom,
  floorId: string,
  naSukces: (id: string) => void,
  naBlad: (tresc: string) => void,
): void {
  const w = dodajSchodyDoDomu(magazyn, dom, floorId);
  if (w.ok) naSukces(w.wartosc);
  else if (w.blad) naBlad(w.blad);
}
