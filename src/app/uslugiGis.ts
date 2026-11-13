import { utworzKlienta, type KlientGis } from '@/gis/klient';
import { utworzPamiec, type PamiecGis } from '@/gis/pamiec';
import { dostosujLimit, utworzMagazynIndexedDb } from './magazynGis';

/** Klient `/api/gis`, pamięć i magazyn IndexedDB — jedna para na kartę przeglądarki (E11-02c, E11-04b). */
export interface UslugiGis {
  readonly klient: KlientGis;
  readonly pamiec: PamiecGis;
  readonly magazyn: ReturnType<typeof utworzMagazynIndexedDb>;
}

let wspolne: UslugiGis | undefined;
/** Klient i pamięć tworzone przy pierwszym użyciu panelu (jedna para na kartę przeglądarki). */
export function uslugiGis(): UslugiGis {
  if (!wspolne) {
    const magazyn = utworzMagazynIndexedDb();
    const pamiec = utworzPamiec(magazyn);
    void dostosujLimit(pamiec);
    const klient = utworzKlienta({
      pobierz: (url, init) => fetch(url, init),
      pamiec,
      czyOnline: () => navigator.onLine,
    });
    wspolne = { klient, pamiec, magazyn };
  }
  return wspolne;
}
