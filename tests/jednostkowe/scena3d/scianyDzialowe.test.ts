import { describe, expect, it } from 'vitest';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { ObiektTypu } from '@/projekt/obiekty';
import { siatkaObiektu } from '@/scena3d/modele';
import { przeszkodySpaceru } from '@/scena3d/przeszkody';
import { liczbaTrojkatow, obwiedniaSiatki } from '@/scena3d/siatka';
import { krawedzieOtwarte, obiekt, trojkaty } from './pomocnicze-modele';
import { idz, POLNOC, projektZ } from './pomocnicze-spacer';

// E8-01: ściana działowa w 3D i w spacerze.

const sciana = (nad: Partial<ObiektTypu<'partition'>> = {}) =>
  obiekt({ ...obiektDomyslny('partition', 'sciana-1', [2000, 20_000]), ...nad });

describe('model 3D ściany działowej', () => {
  it('obwiednia: długość 4 m, grubość 0,12 m, wysokość 2,7 m (metry, układ sceny)', () => {
    const s = siatkaObiektu(sciana(), [0, 0]);
    const { min, max } = obwiedniaSiatki(s, 'sciany');
    expect(min[0]).toBeCloseTo(2, 6);
    expect(max[0]).toBeCloseTo(6, 6);
    expect(min[1]).toBeCloseTo(0, 6);
    expect(max[1]).toBeCloseTo(2.7, 6);
    // Oś y działki → −z sceny; grubość 120 mm wokół osi y = 20 m.
    expect(min[2]).toBeCloseTo(-20.06, 4);
    expect(max[2]).toBeCloseTo(-19.94, 4);
    expect(liczbaTrojkatow(s)).toBeGreaterThan(0);
  });

  it('drzwi: przerwa do 2,1 m, nadproże nad nią (dolna ściana nadproża na 2,1 m)', () => {
    const s = siatkaObiektu(sciana({ doors: [{ id: 'd', at: 1000, width: 900 }] }), [0, 0]);
    const wPrzerwie = trojkaty(s).filter((t) =>
      t.every((v) => v[0] > 3.0 + 1e-6 && v[0] < 3.9 - 1e-6),
    );
    // W samej przerwie nie ma ścian bocznych; trójkąty z wierzchołkami tylko wewnątrz — brak.
    expect(wPrzerwie).toEqual([]);
    // Nadproże: trójkąty w zakresie drzwi, które nie są pionowymi czołami sąsiednich kawałków.
    const nadDrzwiami = trojkaty(s).filter(
      (t) =>
        t.every((v) => v[0] >= 3.0 - 1e-4 && v[0] <= 3.9 + 1e-4) &&
        Math.max(...t.map((v) => v[0])) - Math.min(...t.map((v) => v[0])) > 0.5,
    );
    expect(nadDrzwiami.length).toBeGreaterThan(0);
    expect(Math.min(...nadDrzwiami.flatMap((t) => t.map((v) => v[1])))).toBeCloseTo(2.1, 4);
    expect(Math.max(...nadDrzwiami.flatMap((t) => t.map((v) => v[1])))).toBeCloseTo(2.7, 4);
  });

  it('prosta ściana bez drzwi jest zamknięta od góry i z boków (otwarte tylko krawędzie dołu)', () => {
    const tr = trojkaty(siatkaObiektu(sciana(), [0, 0]));
    // Dołu nie rysujemy (leży na terenie) — krawędzie na wysokości 0 pomija krawedzieOtwarte.
    expect(krawedzieOtwarte(tr)).toEqual([]);
  });
});

describe('ściana działowa w spacerze', () => {
  const start: [number, number] = [3450, 18_500];

  it('ściana bez drzwi zatrzymuje pieszego', () => {
    const { pozycja } = idz(projektZ([sciana()]), start, POLNOC, 3);
    expect(pozycja[1]).toBeLessThan(20_000);
  });

  it('drzwi 900 mm są przechodnie, drzwi 400 mm (≤ 2 r) — nie', () => {
    const szerokie = sciana({ doors: [{ id: 'd', at: 1000, width: 900 }] });
    expect(idz(projektZ([szerokie]), start, POLNOC, 3).pozycja[1]).toBeGreaterThan(20_500);
    const waskie = sciana({ doors: [{ id: 'd', at: 1250, width: 400 }] });
    expect(idz(projektZ([waskie]), start, POLNOC, 3).pozycja[1]).toBeLessThan(20_000);
  });

  it('przeszkody: kawałki od terenu, nadproże ponad oczami nie blokuje', () => {
    const p = projektZ([sciana({ doors: [{ id: 'd', at: 1000, width: 900 }] })]);
    const zeSciany = przeszkodySpaceru(p).filter((x) => x.rodzaj === 'wielokat');
    expect(zeSciany).toHaveLength(2);
  });
});
