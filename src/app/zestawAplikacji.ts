import listaDane from '@reguly-dane/lista-kontrolna.json';
import pbProcedury from '@reguly-dane/PB-procedury.json';
import wt2024 from '@reguly-dane/WT-2024.json';
import { wczytajListe, type ListaKontrolna } from '@/reguly/listaKontrolna';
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

/**
 * Zestaw procedur (PB-procedury, E4-09). W trybie e2e test może go podmienić przez
 * `window.__PLANER_ZESTAW_PROCEDUR__`.
 */
export function zestawProcedur(): Zestaw {
  if (import.meta.env.MODE === 'e2e') {
    const podmiana = (window as unknown as { __PLANER_ZESTAW_PROCEDUR__?: unknown })
      .__PLANER_ZESTAW_PROCEDUR__;
    const z = podmiana === undefined ? null : wczytaj(podmiana);
    if (z) return z;
  }
  const z = wczytaj(pbProcedury);
  if (!z) throw new Error('Zestaw PB-procedury nie przechodzi walidacji.');
  return z;
}

/** Lista kontrolna „od działki do odbioru” z `reguly/`. */
export function listaKontrolna(): ListaKontrolna {
  const w = wczytajListe(listaDane);
  if (!w.ok) throw new Error('Lista kontrolna nie przechodzi walidacji.');
  return w.wartosc;
}
