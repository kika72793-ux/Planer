import type { PlanMiejscowy as PlanZMapy } from '@/gis/klient';
import { wPoligonie } from '@/gis/spadki';
import type { PlanMiejscowy } from '@/projekt/schemat';

/**
 * Plan miejscowy z mapy (E11-04b, ADR-045): punkt odczytu i przejście z odpowiedzi KIMPZP do
 * formularza planu. Do projektu trafia tylko rodzaj, numer uchwały z symbolem terenu i data —
 * wskaźników mapa nie podaje, więc istniejące zostają bez zmian.
 */

export const KOMUNIKAT_BRAK_PLANU =
  'W tym miejscu nie ma planu miejscowego w krajowej integracji — zapytaj w gminie o WZ';
export const UWAGA_KILKA_PLANOW = 'W tym miejscu jest kilka planów — sprawdź w gminie.';

type P = readonly (readonly [number, number])[];

/**
 * Punkt wewnątrz granicy (mm lokalne): środek ciężkości, a gdy leży poza działką (kształt wklęsły) —
 * środek najdłuższego odcinka poziomej prostej przez ten środek ciężkości.
 */
export function punktOdczytu(granica: P): readonly [number, number] | null {
  const n = granica.length;
  if (n < 3) return null;
  let a2 = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = granica[i] as readonly [number, number];
    const [x1, y1] = granica[(i + 1) % n] as readonly [number, number];
    const k = x0 * y1 - x1 * y0;
    a2 += k;
    cx += (x0 + x1) * k;
    cy += (y0 + y1) * k;
  }
  if (a2 === 0) return null;
  const c = [Math.round(cx / (3 * a2)), Math.round(cy / (3 * a2))] as const;
  if (wPoligonie(c[0], c[1], granica)) return c;
  const xs: number[] = [];
  for (let i = 0; i < n; i++) {
    const [x0, y0] = granica[i] as readonly [number, number];
    const [x1, y1] = granica[(i + 1) % n] as readonly [number, number];
    if (y0 > c[1] !== y1 > c[1]) xs.push(x0 + ((c[1] - y0) * (x1 - x0)) / (y1 - y0));
  }
  xs.sort((p, q) => p - q);
  let najdluzszy: readonly [number, number] | null = null;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    const [l, r] = [xs[i] as number, xs[i + 1] as number];
    if (najdluzszy === null || r - l > najdluzszy[1] - najdluzszy[0]) najdluzszy = [l, r];
  }
  if (najdluzszy === null) return null;
  const p = [Math.round((najdluzszy[0] + najdluzszy[1]) / 2), c[1]] as const;
  return wPoligonie(p[0], p[1], granica) ? p : null;
}

/** „Uchwała … — teren …” (≤ 200 znaków, bez znaków sterujących). */
export function opisPlanu(p: PlanZMapy): string {
  const czysty = (t: string | undefined): string =>
    [...(t ?? '')]
      .map((z) => (z.charCodeAt(0) < 32 || z.charCodeAt(0) === 127 ? ' ' : z))
      .join('')
      .replace(/ +/g, ' ')
      .trim();
  const numer = czysty(p.uchwala?.numer);
  const symbol = czysty(p.symbol);
  const uchwala =
    numer === '' ? 'Plan miejscowy' : /^uchwa/i.test(numer) ? numer : `Uchwała ${numer}`;
  const tekst = symbol === '' ? uchwala : `${uchwala} — teren ${symbol}`;
  return tekst.slice(0, 200).trim();
}

/** Plan do `setLocalPlan`: rodzaj MPZP, numer ze znacznikiem terenu i data; reszta jak była. */
export function planDoFormularza(
  p: PlanZMapy,
  istniejacy: PlanMiejscowy | undefined,
): PlanMiejscowy {
  const { date: _stara, ...reszta } = istniejacy ?? {
    kind: 'MPZP' as const,
    reference: '',
    buildingLines: [],
  };
  const data = p.uchwala?.data;
  return {
    ...reszta,
    kind: 'MPZP',
    reference: opisPlanu(p),
    ...(data !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(data) ? { date: data } : {}),
  };
}
