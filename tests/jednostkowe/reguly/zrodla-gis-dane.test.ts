import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

type Zrodlo = {
  id: string;
  atrybucja: string;
  urlWarunkow: string[];
  dostep: string;
  zweryfikowane: boolean;
  cytaty?: string[];
};

const dane = JSON.parse(
  readFileSync(new URL('../../../dane/gis/zrodla.json', import.meta.url), 'utf8'),
) as { zrodla: Zrodlo[] };

describe('dane/gis/zrodla.json (E11-07)', () => {
  it('ma unikalne id i atrybucję dla każdej usługi', () => {
    const ids = dane.zrodla.map((z) => z.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(['orto', 'nmt', 'kimpzp', 'uldk']));
    for (const z of dane.zrodla) expect(z.atrybucja.length).toBeGreaterThan(10);
  });

  it('zweryfikowane tylko z cytatem ≤ 200 znaków, adresem https i datą dostępu', () => {
    for (const z of dane.zrodla) {
      expect(z.dostep).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      for (const u of z.urlWarunkow) expect(u).toMatch(/^https:\/\//);
      if (z.zweryfikowane) {
        expect(z.cytaty?.length ?? 0).toBeGreaterThan(0);
        for (const c of z.cytaty ?? []) expect(c.length).toBeLessThanOrEqual(200);
      }
    }
  });
});
