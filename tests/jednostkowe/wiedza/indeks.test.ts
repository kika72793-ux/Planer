import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import indeksSurowy from '@dane/poradniki/indeks.json';
import proces from '@dane/budowa/proces.json';
import { schematIndeksuPoradnikow, STATUSY_WPISU, WZORZEC_FIRM } from '@/wiedza/poradnik';

const indeks = schematIndeksuPoradnikow.parse(indeksSurowy);

interface SurowyEtap {
  id: string;
  poradnik?: string;
  kroki: { poradnik?: string }[];
}
const etapy = proces.etapy as SurowyEtap[];
const slugiProcesu = new Set<string>();
for (const e of etapy) {
  if (e.poradnik) slugiProcesu.add(e.poradnik);
  for (const k of e.kroki) if (k.poradnik) slugiProcesu.add(k.poradnik);
}

const ZASTRZEZENIE_ADR044 =
  'Poradnik ma charakter informacyjny. Nie zastępuje projektanta, kierownika budowy, inspektora nadzoru ani porady prawnej. Przepisy, terminy i wymagania sprawdź w aktualnym tekście aktu prawnego i w urzędzie — w aplikacji pokazujemy je tylko z podaną podstawą prawną.';

describe('indeks poradników (E16-01e)', () => {
  it('zastrzeżenie = tekst startowy z ADR-044', () => {
    expect(indeks.zastrzezenie).toBe(ZASTRZEZENIE_ADR044);
  });

  it('każdy slug procesu ma wpis w indeksie', () => {
    const wIndeksie = new Set(indeks.poradniki.map((p) => p.slug));
    expect([...slugiProcesu].filter((s) => !wIndeksie.has(s))).toEqual([]);
  });

  it('brak wpisów nadmiarowych', () => {
    expect(indeks.poradniki.filter((p) => !slugiProcesu.has(p.slug))).toEqual([]);
  });

  it('slugi są unikalne, a status należy do dozwolonych', () => {
    const slugi = indeks.poradniki.map((p) => p.slug);
    expect(new Set(slugi).size).toBe(slugi.length);
    expect(indeks.poradniki.every((p) => STATUSY_WPISU.includes(p.status))).toBe(true);
    // planowany ⇔ brak pliku treści
    for (const p of indeks.poradniki)
      expect(existsSync(`dane/poradniki/${p.slug}.json`), p.slug).toBe(p.status !== 'planowany');
  });

  it('etap wpisu istnieje w procesie i zawiera ten slug', () => {
    for (const p of indeks.poradniki) {
      const e = etapy.find((x) => x.id === p.etap);
      expect(e, p.slug).toBeDefined();
      const ma = e?.poradnik === p.slug || e?.kroki.some((k) => k.poradnik === p.slug);
      expect(ma, p.slug).toBe(true);
    }
  });

  it('slugi w formacie a-z0-9 z łącznikami, tytuły bez nazw firm i sklepów', () => {
    for (const p of indeks.poradniki) {
      expect(p.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(p.tytul, p.slug).not.toMatch(WZORZEC_FIRM);
    }
  });
});
