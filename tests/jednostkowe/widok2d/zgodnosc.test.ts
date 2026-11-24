import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prostokat } from '@/geometria/wielokat';
import { projektDemo } from '@/projekt/demo';
import { zastosuj } from '@/projekt/operacje';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { ocenProjekt, type WynikOceny } from '@/reguly/ocena';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { komunikatWyniku, pasyStref, rysunkiWynikow, szerokosciStref } from '@/widok2d/zgodnosc';
import wt2024 from '@reguly-dane/WT-2024.json';

// Zestaw FIKCYJNY (tests/fikstury/reguly/README.md) — progi zmyślone, nie prawo.
function wczytaj(surowe: unknown): Zestaw {
  const w = wczytajZestaw(surowe);
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}
const FIKCYJNY = wczytaj(
  JSON.parse(
    readFileSync(new URL('../../fikstury/reguly/zestaw-fikcyjny.json', import.meta.url), 'utf8'),
  ),
);
const DZIEN = '2026-10-30';

function domPrzyGranicy(): Projekt {
  const w = zastosuj(projektDemo(), { type: 'move', id: 'dom-1', to: [3500, 12000] });
  if (!w.ok) throw new Error('move');
  const o = zastosuj(w.wartosc.projekt, {
    type: 'setOpening',
    objectId: 'dom-1',
    side: 3,
    opening: {
      id: 'okno-1',
      kind: 'window',
      floor: 'dom-1-parter',
      at: 3000,
      width: 1200,
      height: 1200,
      sill: 900,
    },
  });
  if (!o.ok) throw new Error('okno');
  return o.wartosc.projekt;
}

describe('pasy stref', () => {
  it('szerokości z progów reguł ściany (malejąco); pusty zestaw — brak pasów', () => {
    expect(szerokosciStref(FIKCYJNY, DZIEN)).toEqual([4100, 3100]);
    expect(szerokosciStref(FIKCYJNY, '2005-06-01')).toEqual([9100]);
    expect(szerokosciStref(wczytaj(wt2024), DZIEN)).toEqual([]);
  });

  it('pas wzdłuż każdego boku leży wewnątrz działki, o zadanej szerokości', () => {
    const g = prostokat([0, 0], [10000, 6000], 0);
    const pasy = pasyStref(g, 1000);
    expect(pasy).toHaveLength(4);
    for (const p of pasy) {
      for (const [x, y] of p) {
        expect(x).toBeGreaterThanOrEqual(-1e-9);
        expect(x).toBeLessThanOrEqual(10000 + 1e-9);
        expect(y).toBeGreaterThanOrEqual(-1e-9);
        expect(y).toBeLessThanOrEqual(6000 + 1e-9);
      }
    }
    const [p0, p1, p2, p3] = pasy[0] ?? [];
    // Prostokąt: długość boku × szerokość.
    expect(p0 && p1 && p2 && p3).toBeTruthy();
    expect(
      Math.hypot((p1?.[0] ?? 0) - (p0?.[0] ?? 0), (p1?.[1] ?? 0) - (p0?.[1] ?? 0)),
    ).toBeCloseTo(10000);
    expect(
      Math.hypot((p2?.[0] ?? 0) - (p1?.[0] ?? 0), (p2?.[1] ?? 0) - (p1?.[1] ?? 0)),
    ).toBeCloseTo(1000);
  });
});

describe('pasy przy wierzchołku wklęsłym', () => {
  it('działka L: dodatkowy wielokąt koła o promieniu strefy przy wklęsłym narożniku', () => {
    const L: [number, number][] = [
      [0, 0],
      [10000, 0],
      [10000, 4000],
      [4000, 4000],
      [4000, 10000],
      [0, 10000],
    ];
    const pasy = pasyStref(L, 1000);
    expect(pasy).toHaveLength(6 + 1);
    const kolo = pasy[6] ?? [];
    for (const [x, y] of kolo) {
      expect(Math.hypot(x - 4000, y - 4000)).toBeGreaterThanOrEqual(1000 - 1e-6);
    }
    // Prostokąt: brak wierzchołków wklęsłych.
    expect(pasyStref(prostokat([0, 0], [10000, 6000], 0), 1000)).toHaveLength(4);
  });
});

describe('mapowanie wyniku na rysunek i komunikat', () => {
  const projekt = domPrzyGranicy();
  const wyniki = ocenProjekt(projekt, FIKCYJNY, DZIEN).wyniki;
  const naruszenie = wyniki.find((w) => w.element === 'dom-1/3') as WynikOceny;

  it('komunikat: wartość i wymaganie w m z 2 miejscami oraz podstawa', () => {
    expect(komunikatWyniku(naruszenie)).toBe(
      'Ściana dom-1/3 — 3,50 m od granicy — wymagane 4,10 m (§ 1 ust. 1 (Dz.U. 2000 poz. 9999))',
    );
  });

  it('komunikat z obiektami: nazwy dla ludzi zamiast identyfikatorów (E23-26)', () => {
    const k = komunikatWyniku(naruszenie, projekt.objects);
    expect(k).toBe(
      'Ściana 4 (dom) — 3,50 m od granicy — wymagane 4,10 m (§ 1 ust. 1 (Dz.U. 2000 poz. 9999))',
    );
    expect(k).not.toContain('dom-1');
    const r = rysunkiWynikow(wyniki, projekt.objects).find((x) => x.styl === 'naruszenie');
    expect(r?.komunikat).not.toContain('dom-1');
  });

  it('naruszenie ma krawędź ściany, linię wymiaru z punktów i etykietę', () => {
    const r = rysunkiWynikow(wyniki, projekt.objects).find((x) =>
      x.komunikat.includes('Ściana 4 (dom)'),
    );
    expect(r?.styl).toBe('naruszenie');
    expect(r?.etykieta).toBe('3,50 m');
    expect(r?.element).not.toBeNull();
    expect(r?.wymiar).toEqual([naruszenie.punkty?.od, naruszenie.punkty?.do]);
  });

  it('„wymaga sprawdzenia” ma osobny styl; spełnione nie są rysowane', () => {
    const udawany: WynikOceny = { ...naruszenie, status: 'wymaga-sprawdzenia' };
    const spelnia: WynikOceny = { ...naruszenie, status: 'spelnia' };
    const r = rysunkiWynikow([udawany, spelnia], projekt.objects);
    expect(r).toHaveLength(1);
    expect(r[0]?.styl).toBe('sprawdzenie');
    expect(r[0]?.komunikat).toContain('[wymaga sprawdzenia]');
  });

  it('pusty zestaw: brak wyników i rysunków', () => {
    const o = ocenProjekt(projekt, wczytaj(wt2024), DZIEN);
    expect(o.liczbaRegul).toBe(0);
    expect(rysunkiWynikow(o.wyniki, projekt.objects)).toEqual([]);
  });
});

describe('wydajność oceny na klatkę (luźny próg)', () => {
  it('ocena projektu demo z 30 obiektami: najlepsza seria < 30 ms', () => {
    const p = projektDemo();
    const dom = p.objects[0] as Obiekt;
    const objects = Array.from({ length: 30 }, (_, i) => ({ ...dom, id: `d-${i}` }) as Obiekt);
    const duzy = { ...p, objects };
    ocenProjekt(duzy, FIKCYJNY, DZIEN);
    // 5 serii po 10 ocen; liczy się najlepsza (odporność na szum CI).
    let najlepsza = Infinity;
    for (let seria = 0; seria < 5; seria++) {
      const t0 = performance.now();
      for (let i = 0; i < 10; i++) ocenProjekt(duzy, FIKCYJNY, DZIEN);
      najlepsza = Math.min(najlepsza, (performance.now() - t0) / 10);
    }
    expect(najlepsza).toBeLessThan(30);
  });
});
