import type { Projekt } from '@/projekt/schemat';
import type { Punkt } from '@/geometria/odcinki';
import { slonce, type Slonce } from './oswietlenie';
import { modelTerenu, type ModelTerenu } from './teren';
import { obwiedniaSceny, srodekSceny, type ObwiedniaM } from './uklad';

export interface ModelSceny {
  /** Środek sceny w mm (początek układu sceny w układzie działki). */
  srodek: Punkt;
  obwiednia: ObwiedniaM;
  teren: ModelTerenu;
  slonce: Slonce;
}

/**
 * Dane sceny jako czysta pochodna działki (mm → m). Zależy tylko od `site` — zmiana obiektu nie
 * zmienia referencji `site` (Immer), więc wynik można pamiętać po tej referencji (ADR-025).
 */
export function modelSceny(site: Projekt['site']): ModelSceny {
  const srodek = srodekSceny(site.boundary);
  const obwiednia = obwiedniaSceny(site.boundary, srodek);
  return {
    srodek,
    obwiednia,
    teren: modelTerenu(site, srodek),
    slonce: slonce(site.north, obwiednia),
  };
}
