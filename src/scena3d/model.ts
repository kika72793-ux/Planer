import type { Projekt } from '@/projekt/schemat';
import type { Punkt } from '@/geometria/odcinki';
import { brylyZastepcze, type BrylaZastepcza } from './bryly';
import { maModel } from './modele';
import { slonce, type Slonce } from './oswietlenie';
import { modelTerenu, type ModelTerenu } from './teren';
import { obwiedniaSceny, srodekSceny, type ObwiedniaM } from './uklad';

export interface ModelSceny {
  /** Środek sceny w mm (początek układu sceny w układzie działki). */
  srodek: Punkt;
  obwiednia: ObwiedniaM;
  teren: ModelTerenu;
  bryly: BrylaZastepcza[];
  slonce: Slonce;
}

/** Dane sceny jako czysta pochodna projektu (mm → m). Nie zmienia projektu. */
export function modelSceny(projekt: Projekt): ModelSceny {
  const srodek = srodekSceny(projekt.site.boundary);
  const obwiednia = obwiedniaSceny(projekt.site.boundary, srodek);
  return {
    srodek,
    obwiednia,
    teren: modelTerenu(projekt.site, srodek),
    // Bryły zastępcze tylko dla obiektów bez modelu proceduralnego (ADR-022).
    bryly: brylyZastepcze(
      projekt.objects.filter((o) => !maModel(o)),
      srodek,
    ),
    slonce: slonce(projekt.site.north, obwiednia),
  };
}
