import type { WlasciwosciGeoportalu } from '@/widok2d/WarstwaGeoportalu';
import type { PlanMozaiki } from '@/gis/ortofoto';
import type { SiatkaWysokosci } from '@/gis/nmt';
import type { DaneGeoportalu } from './geoportalPobieranie';

/**
 * Stan geoportalu trzymany w aplikacji (poza projektem, E11-02c): to, co dostaje rzut
 * (`WlasciwosciGeoportalu`), plus dane pobrania i przełączniki panelu. Tylko typy — plik nie
 * pociąga kodu geoportalu do kawałka startowego.
 */
/** Zdjęcie dla sceny 3D (kształt jak `OrtofotoSceny` — scena3d nie jest importowana poza Widok3D). */
export interface OrtofotoDlaSceny {
  readonly plan: PlanMozaiki;
  readonly adres: string;
  /** Pełny tekst źródła z datą (`dane/gis/zrodla.json`). */
  readonly atrybucja: string;
}

export interface StanGeoportalu extends WlasciwosciGeoportalu {
  /** Działka, dla której pobrano dane (granica + położenie) — po jej zmianie stan znika. */
  readonly klucz: string;
  readonly dane: DaneGeoportalu;
  /** Siatka terenu dla sceny 3D (to samo co `dane.siatka`). */
  readonly nmt: SiatkaWysokosci | null;
  /** Zdjęcie dla sceny 3D (tekstura terenu i glTF); `null`, gdy zdjęcie wyłączone albo go nie ma. */
  readonly ortofoto: OrtofotoDlaSceny | null;
  /** Tekst atrybucji NMT z datą pobrania (nakładka sceny, glTF); `null` bez terenu. */
  readonly atrybucjaNmt: string | null;
  readonly pokazZdjecie: boolean;
  readonly pokazWarstwice: boolean;
  /** 0–1. */
  readonly przezroczystosc: number;
}
