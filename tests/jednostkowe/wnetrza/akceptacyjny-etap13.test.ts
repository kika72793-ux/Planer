import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { polozeniePunktu } from '@/geometria/wielokat';
import { poziomKondygnacji, poziomyKondygnacji, zgodnoscWysokosci } from '@/projekt/kondygnacje';
import type { Dom, Projekt } from '@/projekt/schemat';
import { stopnieSchodow, stropyDomu } from '@/scena3d/kondygnacje3d';
import { pomieszczeniaKondygnacji, sumaPolMm2 } from '@/wnetrza/pomieszczenia';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import { geometriaSchodow, ostrzezeniaSchodow } from '@/wnetrza/schody';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E13-05 — test akceptacyjny etapu 13 (wzorzec `dom-pietrowy-pokoje-schody`). Oczekiwania policzone
 * RĘCZNIE (rachunek w polu `opis` pliku .oczekiwane.json) i porównane z funkcjami kodu: poziomy
 * kondygnacji, metraże, stopnie i otwór schodów L, przedmiar. Nie dopasowujemy ich do kodu.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const NAZWA = 'dom-pietrowy-pokoje-schody';

interface Pokoj {
  punkt: [number, number];
  nazwa: string;
  poleMm2: number;
  posadzkaMm2: number;
  sufitMm2: number;
  scianyMm2: number;
  scianyBruttoMm2: number;
  otworyMm2: number;
  obwodMm: number;
}
interface Oczekiwane {
  poziomyKondygnacjiMm: Record<string, number>;
  sumaKondygnacjiNadziemnychMm: number;
  kondygnacje: Record<
    string,
    { pomieszczenia: Pokoj[]; posadzkaMm2: number; sufitMm2: number; scianyMm2: number }
  >;
  schody: {
    floorId: string;
    schodyId: string;
    liczbaStopni: number;
    podniesien: number;
    hMm: number;
    sMm: number;
    podniesieniaMm: number[];
    dwaHPlusSMm: number;
    stopnie: { nr: number; rodzaj: string; wierzcholki: [number, number][] }[];
    linia: [number, number][];
    otwor: { poleMm2: number; obwiednia: [[number, number], [number, number]] };
  };
}

const wczytane = wczytajTekst(readFileSync(`${KATALOG}${NAZWA}.planer.json`, 'utf8'));
if (!wczytane.ok) throw new Error(wczytane.blad.komunikat);
const projekt: Projekt = wczytane.wartosc.projekt;
const o = JSON.parse(readFileSync(`${KATALOG}${NAZWA}.oczekiwane.json`, 'utf8')) as Oczekiwane;
const dom = projekt.objects.find((x): x is Dom => x.id === 'dom-1' && x.type === 'house') as Dom;
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';

describe('wzorzec dom-pietrowy-pokoje-schody — kondygnacje', () => {
  it('poziomy co do mm: parter 0, piętro 2900', () => {
    const poziomy = poziomyKondygnacji(dom.floors);
    dom.floors.forEach((f, i) => {
      expect(poziomy[i], f.id).toBe(o.poziomyKondygnacjiMm[f.id]);
      expect(poziomKondygnacji(dom, f.id), f.id).toBe(o.poziomyKondygnacjiMm[f.id]);
    });
    expect(dom.floors.map((f) => f.id)).toEqual([PARTER, PIETRO]);
  });

  it('suma kondygnacji nadziemnych = wysokość ścian (zgodna)', () => {
    expect(zgodnoscWysokosci(dom)).toEqual({
      zgodna: true,
      sumaKondygnacji: o.sumaKondygnacjiNadziemnychMm,
      wysokoscScian: 5650,
    });
  });

  it('drzwi działowe mają kierunek otwierania (hinge i swing razem)', () => {
    const drzwi = projekt.objects.flatMap((x) => (x.type === 'partition' ? x.doors : []));
    expect(drzwi).toHaveLength(7);
    for (const d of drzwi) {
      expect(['start', 'end']).toContain(d.hinge);
      expect(['left', 'right']).toContain(d.swing);
    }
    const wejscie = dom.walls.flatMap((s) => s.openings).find((x) => x.id === 'drzwi-wejsciowe');
    expect([wejscie?.hinge, wejscie?.swing]).toEqual(['start', 'in']);
  });
});

describe('wzorzec dom-pietrowy-pokoje-schody — pomieszczenia (metraż co do mm²)', () => {
  for (const [floorId, oczek] of Object.entries(o.kondygnacje)) {
    it(`${floorId}: 4 pokoje, pola, nazwy i punkty zgodne z ręcznym rachunkiem`, () => {
      const w = pomieszczeniaKondygnacji(projekt, 'dom-1', floorId);
      expect(w.osierocone).toEqual([]);
      expect(w.pomieszczenia).toHaveLength(4);
      oczek.pomieszczenia.forEach((p, i) => {
        const r = w.pomieszczenia[i];
        expect(r?.poleMm2, `pole pokoju ${i} (${p.nazwa})`).toBe(p.poleMm2);
        expect(r?.nazwa, `nazwa pokoju ${i}`).toBe(p.nazwa);
        expect(polozeniePunktu(p.punkt, r?.wielokat ?? []), `punkt pokoju ${i}`).toBe('wewnatrz');
      });
      // Metraż (suma pól pokoi) ≠ posadzka piętra od E14-00b (posadzka pomniejszona o otwór schodów).
      expect(sumaPolMm2(w)).toBe(oczek.pomieszczenia.reduce((s, p) => s + p.poleMm2, 0));
    });
  }
});

describe('wzorzec dom-pietrowy-pokoje-schody — schody L', () => {
  const kond = dom.floors.find((f) => f.id === PARTER);
  const s = kond?.stairs[0];
  if (!kond || !s) throw new Error('brak schodów');
  const g = geometriaSchodow(s, kond.height + kond.slab);

  it('15 stopni w rzucie, wymiary ±1 mm zgodne z ręcznym rysunkiem', () => {
    expect(g.stopnie).toHaveLength(o.schody.liczbaStopni);
    expect(s.risers).toBe(o.schody.podniesien);
    expect(g.hMm).toBe(o.schody.hMm);
    expect(g.sMm).toBe(o.schody.sMm);
    expect(g.podniesieniaMm).toEqual(o.schody.podniesieniaMm);
    expect(g.podniesieniaMm.reduce((a, b) => a + b, 0)).toBe(2900);
    o.schody.stopnie.forEach((oczek, i) => {
      const st = g.stopnie[i];
      expect(st?.nr).toBe(oczek.nr);
      expect(st?.rodzaj, `stopień ${oczek.nr}`).toBe(oczek.rodzaj);
      const xs = st?.wielokat.map((p) => p[0]) ?? [];
      const ys = st?.wielokat.map((p) => p[1]) ?? [];
      const wx = oczek.wierzcholki.map((p) => p[0]);
      const wy = oczek.wierzcholki.map((p) => p[1]);
      expect(Math.abs(Math.min(...xs) - Math.min(...wx)), `x min ${oczek.nr}`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(Math.max(...xs) - Math.max(...wx)), `x max ${oczek.nr}`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(Math.min(...ys) - Math.min(...wy)), `y min ${oczek.nr}`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(Math.max(...ys) - Math.max(...wy)), `y max ${oczek.nr}`).toBeLessThanOrEqual(
        1,
      );
    });
  });

  it('linia ruchu i otwór w stropie (3 960 000 mm², obwiednia 600…3250 × 4000…6650)', () => {
    expect(g.linia).toEqual(o.schody.linia);
    const xs = g.otwor.map((p) => p[0]);
    const ys = g.otwor.map((p) => p[1]);
    expect([Math.min(...xs), Math.min(...ys)]).toEqual(o.schody.otwor.obwiednia[0]);
    expect([Math.max(...xs), Math.max(...ys)]).toEqual(o.schody.otwor.obwiednia[1]);
    // pole wielokąta (wzór Gaussa)
    const pole =
      Math.abs(
        g.otwor.reduce((suma, p, i) => {
          const q = g.otwor[(i + 1) % g.otwor.length] ?? p;
          return suma + p[0] * q[1] - q[0] * p[1];
        }, 0),
      ) / 2;
    expect(pole).toBe(o.schody.otwor.poleMm2);
  });

  it('bez ostrzeżeń (2h + s = 612,5 mm, schody we wnętrzu, otwór nie koliduje ze ścianą piętra)', () => {
    expect(ostrzezeniaSchodow(projekt, 'dom-1', PARTER, 'schody-1')).toEqual([]);
  });
});

describe('wzorzec dom-pietrowy-pokoje-schody — przedmiar (ręczny, co do mm²)', () => {
  for (const [floorId, oczek] of Object.entries(o.kondygnacje)) {
    it(`${floorId}: posadzka, sufit i ściany netto per pokój oraz sumy`, () => {
      const w = przedmiarKondygnacji(projekt, 'dom-1', floorId);
      expect(w.pomieszczenia).toHaveLength(4);
      oczek.pomieszczenia.forEach((p, i) => {
        expect(w.pomieszczenia[i], `${floorId}: ${p.nazwa}`).toMatchObject({
          nazwa: p.nazwa,
          posadzkaMm2: p.posadzkaMm2,
          sufitMm2: p.sufitMm2,
          scianyMm2: p.scianyMm2,
          scianyBruttoMm2: p.scianyBruttoMm2,
          otworyMm2: p.otworyMm2,
          obwodMm: p.obwodMm,
        });
      });
      expect([w.posadzkaMm2, w.sufitMm2, w.scianyMm2]).toEqual([
        oczek.posadzkaMm2,
        oczek.sufitMm2,
        oczek.scianyMm2,
      ]);
    });
  }

  it('wykończenia: nadpisane z projektu, pozostałe domyślne wg funkcji, bez ostrzeżeń', () => {
    const parter = przedmiarKondygnacji(projekt, 'dom-1', PARTER).pomieszczenia;
    expect(parter[0]?.wykonczenia.floor.pozycja?.id).toBe('deska-ciemna'); // Salon
    expect(parter[0]?.wykonczenia.wall.pozycja?.id).toBe('farba-ciepla-beige');
    expect(parter[1]?.wykonczenia.floor).toMatchObject({ kolor: '#4a4e53' }); // Kuchnia, kolor własny
    expect(parter[2]?.wykonczenia.floor.pozycja?.id).toBe('plytki-gres-jasne'); // przedpokój domyślnie
    const pietro = przedmiarKondygnacji(projekt, 'dom-1', PIETRO).pomieszczenia;
    expect(pietro[1]?.wykonczenia.floor.pozycja?.id).toBe('panele-laminowane');
    expect(pietro[2]?.wykonczenia.wall.pozycja?.id).toBe('plytki-scienne-biale'); // łazienka
    for (const p of [...parter, ...pietro]) expect(p.ostrzezenia).toEqual([]);
  });
});

describe('wzorzec dom-pietrowy-pokoje-schody — bryły 3D (część czysta)', () => {
  it('stropy: nad parterem 2600…2900, nad piętrem 5400…5650 (ręcznie)', () => {
    expect(stropyDomu(dom)).toEqual([
      { kondygnacja: PARTER, od: 2600, do: 2900 },
      { kondygnacja: PIETRO, od: 5400, do: 5650 },
    ]);
  });

  it('stopnie 3D: 15 brył, wierzch stopnia k = poziom + suma podniesień (1: 182, 8: 1452, 15: 2719)', () => {
    const st = stopnieSchodow(dom);
    expect(st).toHaveLength(15);
    const wierzch = (nr: number) => st.find((x) => x.nr === nr)?.do;
    expect([wierzch(1), wierzch(8), wierzch(15)]).toEqual([182, 1452, 2719]);
    expect(st.every((x) => x.od === 0)).toBe(true);
  });
});
