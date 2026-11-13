import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Punkt } from '@/geometria/odcinki';

/**
 * Ortofotomapa jako tekstura terenu 3D (E11-03c, ADR-045) — część czysta (bez Reacta i Three.js):
 * UV z mm lokalnych według planu mozaiki, rozmiar tekstury i jej pamięć, szerokość przejścia na krawędzi.
 * Kontrakt UV: u = 0 na zachodniej, u = 1 na wschodniej krawędzi mozaiki; v = 1 na północnej, v = 0 na
 * południowej (tekstura z płótna ma `flipY`, więc górny rząd obrazu = v = 1). Zgodne z `pikselMozaiki`.
 */

/** Fragment planu mozaiki potrzebny scenie. */
export type UkladMozaiki = Pick<PlanMozaiki, 'prostokat' | 'szerokoscPx' | 'wysokoscPx'>;

/** Zdjęcie dla sceny: układ mozaiki, adres obrazu (blob/data URL) i tekst atrybucji z danych. */
export interface OrtofotoSceny {
  readonly plan: UkladMozaiki;
  readonly adres: string;
  /** Pełny tekst źródła z datą (`dane/gis/zrodla.json`) — w nakładce sceny i w `asset.copyright` glTF. */
  readonly atrybucja: string;
}

/** Szerokość przejścia zdjęcie → trawa na krawędzi mozaiki (mm, do wewnątrz). */
export const PRZEJSCIE_ORTO_MM = 5000;
/** Limit pamięci tekstury zdjęcia na telefonie (bajty, z mipmapami): 2048 × 2048 mieści się, 4096 nie. */
export const LIMIT_PAMIECI_ORTO_B = 24 * 1024 * 1024;

/** UV punktu w mm lokalnych działki. */
export function uvMozaiki(plan: UkladMozaiki, lokalneMm: Punkt): [number, number] {
  const r = plan.prostokat;
  return [(lokalneMm[0] - r.xMm) / r.szerokoscMm, 1 - (r.yMm - lokalneMm[1]) / r.wysokoscMm];
}

/** UV wierzchołków w układzie sceny (x, h, z) w metrach względem środka; (x, z) → mm lokalne: x·1000, −z·1000. */
export function uvZPozycjiSceny(
  pozycje: ArrayLike<number>,
  srodek: Punkt,
  plan: UkladMozaiki,
): Float32Array {
  const n = Math.floor(pozycje.length / 3);
  const uv = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    const [u, v] = uvMozaiki(plan, [
      srodek[0] + (pozycje[3 * i] as number) * 1000,
      srodek[1] - (pozycje[3 * i + 2] as number) * 1000,
    ]);
    uv[2 * i] = u;
    uv[2 * i + 1] = v;
  }
  return uv;
}

/** UV wierzchołków płaskiego kształtu (x, y w metrach względem środka, jak `Shape` płaskiego terenu). */
export function uvZPozycjiKsztaltu(
  pozycje: ArrayLike<number>,
  srodek: Punkt,
  plan: UkladMozaiki,
): Float32Array {
  const n = Math.floor(pozycje.length / 3);
  const uv = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    const [u, v] = uvMozaiki(plan, [
      srodek[0] + (pozycje[3 * i] as number) * 1000,
      srodek[1] + (pozycje[3 * i + 1] as number) * 1000,
    ]);
    uv[2 * i] = u;
    uv[2 * i + 1] = v;
  }
  return uv;
}

/** Rozmiar tekstury: dłuższy bok ≤ `maksBok`, bez powiększania; `null` — zdjęcie wyłączone (`maksBok` ≤ 0). */
export function rozmiarTekstury(
  plan: Pick<UkladMozaiki, 'szerokoscPx' | 'wysokoscPx'>,
  maksBok: number,
): { szerokoscPx: number; wysokoscPx: number } | null {
  if (!(maksBok > 0)) return null;
  const skala = Math.min(1, maksBok / Math.max(plan.szerokoscPx, plan.wysokoscPx));
  return {
    szerokoscPx: Math.max(1, Math.round(plan.szerokoscPx * skala)),
    wysokoscPx: Math.max(1, Math.round(plan.wysokoscPx * skala)),
  };
}

/** Pamięć tekstury RGBA8 z mipmapami (bajty). */
export function pamiecTeksturyB(szerokoscPx: number, wysokoscPx: number): number {
  return Math.ceil((szerokoscPx * wysokoscPx * 4 * 4) / 3);
}

/** Szerokość przejścia na krawędzi w jednostkach UV (u, v). */
export function przejscieUv(plan: UkladMozaiki): [number, number] {
  return [
    PRZEJSCIE_ORTO_MM / plan.prostokat.szerokoscMm,
    PRZEJSCIE_ORTO_MM / plan.prostokat.wysokoscMm,
  ];
}

/** Waga zdjęcia (0–1) w punkcie UV: 1 w głębi mozaiki, gładko do 0 na krawędzi i poza nią (odbicie shadera). */
export function wagaOrto(u: number, v: number, przejscie: readonly [number, number]): number {
  const d = Math.min(Math.min(u, 1 - u) / przejscie[0], Math.min(v, 1 - v) / przejscie[1]);
  const t = Math.min(1, Math.max(0, d));
  return t * t * (3 - 2 * t);
}
