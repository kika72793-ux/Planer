import type { WlasciwosciGeoportalu } from '@/widok2d/WarstwaGeoportalu';
import type { DaneGeoportalu } from './geoportalPobieranie';

/**
 * Stan geoportalu trzymany w aplikacji (poza projektem, E11-02c): to, co dostaje rzut
 * (`WlasciwosciGeoportalu`), plus dane pobrania i przełączniki panelu. Tylko typy — plik nie
 * pociąga kodu geoportalu do kawałka startowego.
 */
export interface StanGeoportalu extends WlasciwosciGeoportalu {
  /** Działka, dla której pobrano dane (granica + położenie) — po jej zmianie stan znika. */
  readonly klucz: string;
  readonly dane: DaneGeoportalu;
  readonly pokazZdjecie: boolean;
  readonly pokazWarstwice: boolean;
  /** 0–1. */
  readonly przezroczystosc: number;
}
