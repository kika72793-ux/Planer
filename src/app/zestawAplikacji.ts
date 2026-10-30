import wt2024 from '@reguly-dane/WT-2024.json';
import { wczytajZestaw } from '@/reguly/zestaw';
import type { Zestaw } from '@/reguly/schemat';

/** Dzień oceny (RRRR-MM-DD, czas lokalny). */
export function dzisiaj(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const dz = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${dz}`;
}

function wczytaj(surowe: unknown): Zestaw | null {
  const w = wczytajZestaw(surowe);
  return w.ok ? w.wartosc : null;
}

/**
 * Zestaw przepisów aplikacji: WT-2024 z `reguly/`. Tylko w trybie e2e (`--mode e2e`; w buildzie
 * produkcyjnym gałąź jest usuwana) test może podstawić fikcyjny zestaw przez
 * `window.__PLANER_ZESTAW__` (`page.addInitScript`).
 */
export function zestawAplikacji(): Zestaw {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_ZESTAW__?: unknown }).__PLANER_ZESTAW__;
    const z = podmiana === undefined ? null : wczytaj(podmiana);
    if (z) return z;
  }
  const z = wczytaj(wt2024);
  if (!z) throw new Error('Zestaw WT-2024 nie przechodzi walidacji.');
  return z;
}
