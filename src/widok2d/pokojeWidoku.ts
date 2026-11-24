import { ukladDomu } from '@/projekt/sciany';
import type { Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { miejsceEtykietyPozaPrzeszkodami } from './etykieta';
import { kondygnacjaDomu } from './kondygnacje2d';
import { WYPELNIENIA_POKOI, type PokojWidoku } from './pomieszczenia2d';
import { schodyWidoku } from './schodyWidoku';

/**
 * Osobny plik, bo `wnetrza/pomieszczenia` ciągnie Clippera: Rzut doczytuje go dynamicznie
 * (budżet JS startowego), a typy i wybór pokoju zostają w `pomieszczenia2d.ts`.
 */

/**
 * Pomieszczenia każdego domu na jego pokazywanej kondygnacji (`kondygnacja` — aktywna; null
 * lub nieznana dla domu — parter).
 */
export function pokojeWidoku(projekt: Projekt, kondygnacja: string | null): PokojWidoku[] {
  const wynik: PokojWidoku[] = [];
  // Obrysy schodów (pokazywanej kondygnacji i otwór z niższej) — etykiety ich nie zakrywają.
  const schody = schodyWidoku(projekt, kondygnacja);
  for (const dom of projekt.objects) {
    if (dom.type !== 'house') continue;
    const floorId = kondygnacjaDomu(dom, kondygnacja ?? '');
    if (floorId === null) continue;
    const { naDzialke } = ukladDomu(dom);
    for (const p of pomieszczeniaKondygnacji(projekt, dom.id, floorId).pomieszczenia) {
      const wielokat = p.wielokat.map(naDzialke);
      const przeszkody = schody
        .filter((x) => x.klucz.domId === dom.id)
        .flatMap((x) => [x.obrys, ...x.stopnie.map((st) => st.wielokat)]);
      const miejsce = miejsceEtykietyPozaPrzeszkodami(wielokat, przeszkody);
      wynik.push({
        domId: dom.id,
        floorId,
        klucz: p.klucz,
        nazwa: p.nazwa,
        poleMm2: p.poleMm2,
        wypelnienie: WYPELNIENIA_POKOI[p.nadpisanie?.use ?? 'brak'],
        wielokat,
        otwory: p.otwory.map((o) => o.map(naDzialke)),
        srodek: miejsce.punkt,
        srednica: 2 * miejsce.promien,
      });
    }
  }
  return wynik;
}
