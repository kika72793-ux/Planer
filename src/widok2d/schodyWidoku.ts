import { ukladDomu } from '@/projekt/sciany';
import type { Projekt } from '@/projekt/schemat';
import { geometriaSchodow } from '@/wnetrza/schody';
import { kondygnacjaDomu } from './kondygnacje2d';
import type { SchodyWidoku } from './schody2d';

/**
 * Schody każdego domu: z pokazywanej kondygnacji (pełne) i z kondygnacji niżej (sam otwór
 * w stropie, który jest widoczny na pokazywanej). Osobny plik, bo geometria ciągnie Clippera —
 * Rzut doczytuje go dynamicznie, gdy `maSchody(projekt)`.
 */
export function schodyWidoku(projekt: Projekt, kondygnacja: string | null): SchodyWidoku[] {
  const wynik: SchodyWidoku[] = [];
  for (const dom of projekt.objects) {
    if (dom.type !== 'house') continue;
    const floorId = kondygnacjaDomu(dom, kondygnacja ?? '');
    if (floorId === null) continue;
    const i = dom.floors.findIndex((f) => f.id === floorId);
    const { naDzialke } = ukladDomu(dom);
    for (const [j, aktywne] of [
      [i, true],
      [i - 1, false],
    ] as const) {
      const f = dom.floors[j];
      if (!f) continue;
      for (const s of f.stairs) {
        const g = geometriaSchodow(s, f.height + f.slab);
        wynik.push({
          klucz: { domId: dom.id, floorId: f.id, id: s.id },
          aktywne,
          stopnie: aktywne
            ? g.stopnie.map((x) => ({ nr: x.nr, wielokat: x.wielokat.map(naDzialke) }))
            : [],
          linia: aktywne ? g.linia.map(naDzialke) : [],
          obrys: g.otwor.map(naDzialke),
        });
      }
    }
  }
  return wynik;
}
