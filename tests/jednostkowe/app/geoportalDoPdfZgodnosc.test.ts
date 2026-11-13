import { describe, expect, it } from 'vitest';
import { ZRODLA_GEOPORTALU, geoportalDlaPdf, type DanePdfGeoportalu } from '@/app/geoportalDoPdf';
import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Warstwica } from '@/gis/warstwice';
import { przygotujGeoportalPdf } from '@/widok2d/geoportalPdf';

/**
 * `geoportalDlaPdf` (src/app) jest kopią `przygotujGeoportalPdf` (src/widok2d) — kopia istnieje dla budżetu
 * JS startowego (wspólny kawałek zwiększałby listę kawałków w `index`). Ten test pilnuje, żeby się nie rozjechały.
 */
const PLAN = {
  poziom: 3,
  szerokoscPx: 256,
  wysokoscPx: 256,
  kafle: [],
  liczbaLuk: 0,
} as unknown as PlanMozaiki;
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const LINIE: Warstwica[] = [
  {
    poziomMm: 150_000,
    pogrubiona: true,
    zamknieta: false,
    punkty: [
      [0, 0],
      [1000, 1000],
    ],
  },
];
const DATA = '2026-11-13';

const kombinacje: [string, DanePdfGeoportalu][] = [
  ['zdjęcie', { plan: PLAN, jpeg: JPEG, linie: null, dataPobrania: DATA }],
  ['warstwice', { plan: null, jpeg: null, linie: LINIE, dataPobrania: DATA }],
  ['zdjęcie i warstwice', { plan: PLAN, jpeg: JPEG, linie: LINIE, dataPobrania: DATA }],
  ['nic', { plan: null, jpeg: null, linie: null, dataPobrania: DATA }],
  ['pusta lista warstwic', { plan: null, jpeg: null, linie: [], dataPobrania: DATA }],
  ['plan bez obrazu', { plan: PLAN, jpeg: null, linie: LINIE, dataPobrania: DATA }],
];

describe('geoportalDlaPdf = przygotujGeoportalPdf', () => {
  it.each(kombinacje)('%s', (_nazwa, d) => {
    const wzorzec = przygotujGeoportalPdf({
      mozaika: d.plan && d.jpeg ? { plan: d.plan, jpeg: d.jpeg } : null,
      warstwice: d.linie,
      dataPobrania: d.dataPobrania,
    });
    expect(geoportalDlaPdf(d)).toEqual(wzorzec);
  });
});

describe('dane/gis/zrodla.json w aplikacji', () => {
  it('wczytuje się, ma zastrzeżenia PDF i atrybucję zdjęcia (bez zapasowych literałów w kodzie)', () => {
    expect(ZRODLA_GEOPORTALU.ok).toBe(true);
    if (!ZRODLA_GEOPORTALU.ok) return;
    expect(ZRODLA_GEOPORTALU.wartosc.zastrzezeniaPdf.terenOrientacyjny).toMatch(/orientacyjne/);
    expect(ZRODLA_GEOPORTALU.wartosc.zrodla.some((z) => z.id === 'orto')).toBe(true);
  });
});
