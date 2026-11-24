import { wczytajModel3d, type Model3d } from '@/budowa/model3d';
import { wczytajProces, type Proces } from '@/budowa/proces';
import type { Wynik } from '@/wspolne/wynik';

/**
 * Dane budowy (E16-05): proces i model 3D z `dane/budowa` — wspólne dla panelu planu, notatnika
 * i suwaka „na dzień”. Leniwy `import()` JSON-ów (poza JS startowym). Udane wczytanie jest
 * pamiętane; nieudane (brak sieci, błąd danych) — nie: następna próba ładuje od nowa.
 */

let proces: Promise<Wynik<Proces, string[]>> | null = null;
let model: Promise<Wynik<Model3d, string[]>> | null = null;

/** Proces budowy (`dane/budowa/proces.json`). */
export function wczytajProcesBudowy(): Promise<Wynik<Proces, string[]>> {
  const p = (proces ??= wczytajProces(() => import('@dane/budowa/proces.json')));
  void p.then((w) => {
    if (!w.ok && proces === p) proces = null;
  });
  return p;
}

/** Model 3D budowy (`dane/budowa/model-3d.json`) sprawdzony względem procesu (`bledyModelu`). */
export function wczytajModelBudowy(p: Proces): Promise<Wynik<Model3d, string[]>> {
  const m = (model ??= wczytajModel3d(() => import('@dane/budowa/model-3d.json'), p));
  void m.then((w) => {
    if (!w.ok && model === m) model = null;
  });
  return m;
}
