/**
 * Akcje z danych scenariusza → operacje projektu. Dane wybierają akcję z zamkniętej listy;
 * operację buduje ten moduł (ADR-046). Zakresy wymiarów to kontrola danych wejściowych, nie próg prawny.
 */
import type { Operacja, Projekt } from '@/projekt/schemat';
import { OperacjaSchemat } from '@/projekt/schemat';
import { wartoscRekordu } from '@/wspolne/rekord';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Akcja } from './scenariusz';
import { spelniony } from './warunki';

/** Dopuszczalny zakres boku działki wpisanej z wymiarów, w mm (kontrola danych, nie przepis). */
export const MIN_WYMIAR_DZIALKI_MM = 1000;
export const MAKS_WYMIAR_DZIALKI_MM = 500_000;

export interface ParametryAkcji {
  /** `dzialka-z-wymiarow`: szerokość i głębokość w mm. */
  readonly szerokosc?: unknown;
  readonly glebokosc?: unknown;
  /** `dzialka-z-ewidencji`: wynik wyszukiwania (granica, numer, punkt zerowy, północ). */
  readonly dzialka?: unknown;
  /** `droga`: numer boku granicy. */
  readonly bok?: unknown;
}

function wymiar(nazwa: string, w: unknown): Wynik<number> {
  if (typeof w !== 'number' || !Number.isInteger(w)) {
    return porazka(`${nazwa}: podaj liczbę całkowitą w milimetrach`);
  }
  if (w < MIN_WYMIAR_DZIALKI_MM || w > MAKS_WYMIAR_DZIALKI_MM) {
    return porazka(
      `${nazwa}: poza dopuszczalnym zakresem (${String(MIN_WYMIAR_DZIALKI_MM)}–${String(MAKS_WYMIAR_DZIALKI_MM)} mm)`,
    );
  }
  return sukces(w);
}

/** Przykład: działkę zastępujemy razem z jego obiektami (i planem) — jedna operacja `batch`. */
function zUsunieciemPrzykladu(projekt: Projekt, ustawienie: Operacja): Operacja {
  if (!spelniony('jest-przykladem', projekt)) return ustawienie;
  const ops: Operacja[] = projekt.objects.map((o) => ({ type: 'removeObject', id: o.id }));
  if (projekt.site.rules.local !== undefined) ops.push({ type: 'setLocalPlan', plan: null });
  ops.push(ustawienie);
  const pojedyncze = ops.flatMap((o) => (o.type === 'batch' ? o.ops : [o]));
  return { type: 'batch', ops: pojedyncze };
}

const pole = (d: object, k: string): unknown => wartoscRekordu(d as Record<string, unknown>, k);

export function operacjaAkcji(
  akcja: Akcja,
  projekt: Projekt,
  parametry: ParametryAkcji = {},
): Wynik<Operacja | null> {
  switch (akcja) {
    case 'bez-zmian':
      return sukces(null);
    case 'dzialka-z-wymiarow': {
      const sz = wymiar('Szerokość', parametry.szerokosc);
      if (!sz.ok) return sz;
      const gl = wymiar('Głębokość', parametry.glebokosc);
      if (!gl.ok) return gl;
      return sukces(
        zUsunieciemPrzykladu(projekt, {
          type: 'setBoundary',
          boundary: [
            [0, 0],
            [sz.wartosc, 0],
            [sz.wartosc, gl.wartosc],
            [0, gl.wartosc],
          ],
        }),
      );
    }
    case 'dzialka-z-ewidencji': {
      const d = parametry.dzialka;
      if (typeof d !== 'object' || d === null || Array.isArray(d)) {
        return porazka('Brak danych działki z ewidencji');
      }
      const op = OperacjaSchemat.safeParse({
        type: 'setParcel',
        boundary: pole(d, 'boundary'),
        parcelId: pole(d, 'parcelId'),
        origin2180: pole(d, 'origin2180'),
        north: pole(d, 'north'),
      });
      if (!op.success) return porazka('Dane działki z ewidencji są niepoprawne');
      return sukces(zUsunieciemPrzykladu(projekt, op.data));
    }
    case 'droga': {
      const b = parametry.bok;
      if (typeof b !== 'number' || !Number.isInteger(b) || b < 0) {
        return porazka('Wskaż bok działki przy drodze');
      }
      if (b >= projekt.site.boundary.length) {
        return porazka(`Działka ma ${String(projekt.site.boundary.length)} boków`);
      }
      return sukces({ type: 'setRoad', edge: b });
    }
    case 'plan-mpzp':
    case 'plan-wz':
      if (projekt.site.rules.local !== undefined) return sukces(null);
      return sukces({
        type: 'setLocalPlan',
        plan: { kind: akcja === 'plan-mpzp' ? 'MPZP' : 'WZ', reference: '', buildingLines: [] },
      });
  }
}
