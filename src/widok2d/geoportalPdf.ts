import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Warstwica } from '@/gis/warstwice';
import type { ZrodlaGis } from '@/gis/uslugi';
import zrodlaDane from '@dane/gis/zrodla.json';
import { wczytajZrodla } from '@/gis/uslugi';
import type { GeoportalPdf } from './eksportPdf';
import { tekstyAtrybucji } from './WarstwaGeoportalu';

/**
 * Dane geoportalu do PDF (E11-06a, ADR-045): zdjęcie (JPEG mozaiki), warstwice, atrybucja
 * z datą pobrania i zastrzeżenia z `dane/gis/zrodla.json`. Moduł leniwy — wołany z eksportu PDF.
 * Opcja „Dołącz ortofotomapę i warstwice” jest domyślnie wyłączona: wtedy nie wołać (bez
 * `geoportal` PDF jest taki jak dotąd).
 */
export interface WejscieGeoportaluPdf {
  mozaika?: { plan: PlanMozaiki; jpeg: Uint8Array } | null;
  warstwice?: readonly Warstwica[] | null;
  /** Data pobrania, RRRR-MM-DD. */
  dataPobrania: string;
  /** Teksty źródeł (domyślnie `dane/gis/zrodla.json`); do testów. */
  zrodla?: ZrodlaGis;
}

function domyslneZrodla(): ZrodlaGis {
  const w = wczytajZrodla(zrodlaDane);
  if (!w.ok) throw new Error(`dane/gis/zrodla.json: ${w.blad.join('; ')}`);
  return w.wartosc;
}

/** Null, gdy nie ma ani zdjęcia, ani warstwic. */
export function przygotujGeoportalPdf(w: WejscieGeoportaluPdf): GeoportalPdf | null {
  const jestWarstwice = !!w.warstwice && w.warstwice.length > 0;
  if (!w.mozaika && !jestWarstwice) return null;
  const zrodla = w.zrodla ?? domyslneZrodla();
  return {
    mozaika: w.mozaika ?? null,
    warstwice: jestWarstwice ? (w.warstwice ?? null) : null,
    atrybucje: tekstyAtrybucji(
      zrodla,
      { zdjecie: !!w.mozaika, teren: jestWarstwice },
      w.dataPobrania,
    ),
    zastrzezenia: zrodla.zastrzezeniaPdf,
  };
}
