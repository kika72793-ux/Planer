import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { obwiednia } from '@/geometria/wielokat';
import { poziomKondygnacji, poziomyKondygnacji } from '@/projekt/kondygnacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Projekt } from '@/projekt/schemat';
import { ARCHITEKTURA_BRAK, ARCHITEKTURA_PELNA, POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import {
  dodajStropy,
  indeksPrzyciecia,
  opcjePrzelacznika,
  stropyDomu,
  widokiObiektow,
  wybranaKondygnacja,
} from '@/scena3d/kondygnacje3d';
import { siatkaObiektu } from '@/scena3d/modele';
import { zbudujSceneEksportu } from '@/scena3d/grafika/eksportGltf';
import {
  indeksSpaceru,
  kameraPieszego,
  krokPieszego,
  startPieszego,
  wyprowadzZPrzeszkody,
  type StanPieszego,
} from '@/scena3d/spacer';
import { przeszkodySpaceru } from '@/scena3d/przeszkody';
import { BudowniczySiatki, obwiedniaSiatki } from '@/scena3d/siatka';
import { wczytajTekst } from '@/zapis/plik';
import { krawedzieOtwarte, obiekt, promienOdleglosc, trojkaty } from './pomocnicze-modele';

/*
 * E13-01e (ADR-039): kondygnacje w 3D na wzorcu dom-3-kondygnacje (piwnica −2650, parter 0, piętro 3000,
 * wysokość ścian 5880, ściana 400 mm, ściana działowa na piętrze) — stropy, otwory i ściany działowe na
 * poziomie, „Pokaż do kondygnacji”, spacer na piętrze, eksport.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};

const projekt = wczytaj('dom-3-kondygnacje');
const dom = projekt.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
const dzialowa = projekt.objects.find((o) => o.type === 'partition') as ObiektTypu<'partition'>;
const SRODEK: Punkt = [0, 0];
const PIWNICA = 'dom-1-piwnica';
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';
const TOL_MM = 1;

type V = [number, number, number];
const wMm = (v: V): [number, number, number] => [v[0] * 1000, -v[2] * 1000, v[1] * 1000];

/** Obwiednia trójkątów w mm w układzie działki (środek sceny = początek). */
function obwiedniaMm(tr: readonly [V, V, V][]) {
  const punkty = tr.flat().map(wMm);
  const os = (i: 0 | 1 | 2) => punkty.map((p) => p[i]);
  return {
    min: ([0, 1, 2] as const).map((i) => Math.min(...os(i))),
    max: ([0, 1, 2] as const).map((i) => Math.max(...os(i))),
  };
}

describe('stropy domu (wzorzec dom-3-kondygnacje)', () => {
  const s = siatkaObiektu(dom, SRODEK);

  it('poziomy z kondygnacje.ts: strop nad parterem 2700…3000, nad piętrem 5600…5880', () => {
    expect(poziomyKondygnacji(dom.floors)).toEqual([-2650, 0, 3000]);
    expect(stropyDomu(dom)).toEqual([
      { kondygnacja: PARTER, od: 2700, do: 3000 },
      { kondygnacja: PIETRO, od: 5600, do: 5880 },
    ]);
    // Strop piwnicy (−250…0) leży pod terenem — nie jest rysowany.
    expect(stropyDomu(dom).some((x) => x.kondygnacja === PIWNICA)).toBe(false);
  });

  it('obwiednia stropów ±1 mm: rzut = obrys wewnętrzny, pion = poziomy z kondygnacje.ts', () => {
    const o = obwiedniaMm(trojkaty(s, 'stropy'));
    const poziomPietra = poziomKondygnacji(dom, PIETRO) ?? NaN;
    const piętro = dom.floors.find((f) => f.id === PIETRO);
    // Pion: od spodu stropu nad parterem (poziom piętra − slab parteru) do wierzchu stropu nad piętrem.
    const dolOczekiwany = poziomPietra - (dom.floors.find((f) => f.id === PARTER)?.slab ?? 0);
    const goraOczekiwana = poziomPietra + (piętro?.height ?? 0) + (piętro?.slab ?? 0);
    expect(Math.abs((o.min[2] as number) - dolOczekiwany)).toBeLessThan(TOL_MM);
    expect(Math.abs((o.max[2] as number) - goraOczekiwana)).toBeLessThan(TOL_MM);
    // Rzut: dom 10 × 10 m w (5000, 10000), ściana 400 mm do wnętrza.
    for (const [i, e] of [
      [0, 5400],
      [1, 10400],
    ] as const)
      expect(Math.abs((o.min[i] as number) - e)).toBeLessThan(TOL_MM);
    for (const [i, e] of [
      [0, 14600],
      [1, 19600],
    ] as const)
      expect(Math.abs((o.max[i] as number) - e)).toBeLessThan(TOL_MM);
  });

  it('każdy strop osobno: wierzch i spód na poziomach z kondygnacje.ts (±1 mm)', () => {
    const poziomy = new Set(
      trojkaty(s, 'stropy')
        .flat()
        .map((v) => Math.round(v[1] * 1000)),
    );
    expect([...poziomy].sort((a, b) => a - b)).toEqual([2700, 3000, 5600, 5880]);
  });

  it('strop leży w obrysie wewnętrznym: bryła zamknięta, bez NaN', () => {
    expect(krawedzieOtwarte(trojkaty(s, 'stropy'))).toEqual([]);
    expect(s.pozycje.every(Number.isFinite)).toBe(true);
    const bld = new BudowniczySiatki(([x, y, h]) => [x / 1000, h / 1000, -y / 1000]);
    dodajStropy(bld, dom);
    // Układ lokalny domu: ściana 400 mm od obrysu 10 000 mm.
    expect(obwiedniaSiatki(bld.zbuduj(), 'stropy').max[0]).toBeCloseTo(9.6, 6);
  });

  it('dom parterowy (strop 0) nie ma stropów — zrzuty wzorca parterowego bez zmian', () => {
    const parterowy = obiekt({
      ...dom,
      id: 'dom-p',
      floors: [{ ...dom.floors[1], slab: 0, stairs: [], rooms: [] }],
      walls: [],
      height: 2700,
    });
    expect(siatkaObiektu(parterowy, SRODEK).czesci.some((c) => c.nazwa === 'stropy')).toBe(false);
  });

  it('wyłącznik: opcje.stropy = false (pole `kondygnacje` w jakosc.ts) pomija stropy', () => {
    expect(POZIOMY_JAKOSCI.every((p) => typeof p.kondygnacje === 'boolean')).toBe(true);
    const bez = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_BRAK, { stropy: false });
    expect(bez.czesci.some((c) => c.nazwa === 'stropy')).toBe(false);
  });
});

describe('otwory i ściany na poziomie kondygnacji', () => {
  const s = siatkaObiektu(dom, SRODEK);
  const sciany = trojkaty(s, 'sciany');
  /** Odległość (m) od punktu (x, y, h w mm) w kierunku +y działki do pierwszej ściany. */
  const odleglosc = (x: number, h: number) =>
    promienOdleglosc(sciany, [x / 1000, h / 1000, -9], [0, 0, -1]);

  it('okno piętra (sill liczony od posadzki 3000): otwór na 3900…5400, a nad parterem pełna ściana', () => {
    // Ściana 0 leży na y = 10000 (1 m od punktu startu y = 9000); okno-1: x od 9000 do 10200.
    expect(odleglosc(9600, 4650)).toBeGreaterThan(5); // otwór — promień leci do ściany tylnej
    expect(odleglosc(9600, 3500)).toBeCloseTo(1, 3); // poniżej parapetu 3900 — ściana
    expect(odleglosc(9600, 5600)).toBeCloseTo(1, 3); // nad nadprożem 5400 — ściana
  });

  it('drzwi parteru (sill 0 od terenu) i okno piętra na tym samym odcinku ściany: oba otwarte', () => {
    expect(odleglosc(9600, 1000)).toBeGreaterThan(5);
    expect(odleglosc(9600, 2400)).toBeCloseTo(1, 3); // pas ściany między drzwiami a oknem
  });

  it('okno piwnicy (−700…−300 po sill 1950 od −2650) leży pod terenem i nie dziurawi ściany', () => {
    const bezOkna = obiekt({
      ...dom,
      walls: dom.walls.map((w) => ({
        ...w,
        openings: w.openings.filter((o) => o.id !== 'okno-2'),
      })),
    });
    expect(trojkaty(siatkaObiektu(bezOkna, SRODEK), 'sciany')).toHaveLength(sciany.length);
    expect(obwiedniaSiatki(s, 'sciany').min[1]).toBeCloseTo(0, 9);
  });

  it('ściana działowa piętra stoi na posadzce 3000 i ma 2600 mm wysokości', () => {
    const w = widokiObiektow(projekt.objects, null).get(dzialowa.id);
    expect(w).toEqual({ ukryty: false, poziom: 3000, doKondygnacji: null });
    const sd = siatkaObiektu(dzialowa, SRODEK, ARCHITEKTURA_BRAK, { poziom: w?.poziom ?? 0 });
    const o = obwiedniaMm(trojkaty(sd));
    expect(Math.abs((o.min[2] as number) - 3000)).toBeLessThan(TOL_MM);
    expect(Math.abs((o.max[2] as number) - 5600)).toBeLessThan(TOL_MM);
    expect(Math.abs((o.max[1] as number) - 19600)).toBeLessThan(TOL_MM);
  });
});

describe('„Pokaż do kondygnacji”', () => {
  it('przełącznik: parter i piętro (bez piwnicy), a dom parterowy go nie ma', () => {
    expect(opcjePrzelacznika(projekt.objects)).toEqual({
      domId: 'dom-1',
      kondygnacje: [
        { id: PARTER, nazwa: 'Parter' },
        { id: PIETRO, nazwa: 'Piętro' },
      ],
    });
    expect(opcjePrzelacznika([])).toBeNull();
    expect(wybranaKondygnacja(projekt.objects, PIETRO)).toBe(PIETRO);
    expect(wybranaKondygnacja(projekt.objects, 'nie-ma')).toBeNull();
    expect(wybranaKondygnacja(projekt.objects, PIWNICA)).toBeNull();
    expect(indeksPrzyciecia(dom, PIWNICA)).toBeNull();
    expect(indeksPrzyciecia(dom, PARTER)).toBe(1);
  });

  it('do parteru: wierzch ścian 2700, bez dachu i stropu nad parterem, ściana działowa piętra ukryta', () => {
    const s = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_PELNA, { doKondygnacji: PARTER });
    const { max } = obwiedniaSiatki(s);
    expect(max[1] * 1000).toBeCloseTo(2700, 3);
    expect(s.czesci.some((c) => c.nazwa === 'dach')).toBe(false);
    expect(s.czesci.some((c) => c.nazwa === 'stropy')).toBe(false);
    expect(krawedzieOtwarte(trojkaty(s, 'sciany'))).toEqual([]);
    const widoki = widokiObiektow(projekt.objects, PARTER);
    expect(widoki.get(dzialowa.id)?.ukryty).toBe(true);
    expect(widoki.get(dom.id)?.doKondygnacji).toBe(PARTER);
  });

  it('do piętra: wierzch ścian 5600, tylko strop nad parterem, ściana działowa widoczna', () => {
    const s = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_BRAK, { doKondygnacji: PIETRO });
    expect(obwiedniaSiatki(s).max[1] * 1000).toBeCloseTo(5600, 3);
    expect(Math.abs((obwiedniaMm(trojkaty(s, 'stropy')).max[2] as number) - 3000)).toBeLessThan(
      TOL_MM,
    );
    expect(widokiObiektow(projekt.objects, PIETRO).get(dzialowa.id)?.ukryty).toBe(false);
  });

  it('wszystkie (null): pełny dom z dachem, wierzch ≥ 5880 + pokrycie', () => {
    const s = siatkaObiektu(dom, SRODEK);
    expect(s.czesci.some((c) => c.nazwa === 'dach')).toBe(true);
    expect(obwiedniaSiatki(s).max[1] * 1000).toBeGreaterThan(5880);
  });

  it('okno piętra znika po przycięciu do parteru (otwór ponad wierzchem nie powstaje)', () => {
    const s = siatkaObiektu(dom, SRODEK, ARCHITEKTURA_BRAK, { doKondygnacji: PARTER });
    const trafienie = promienOdleglosc(trojkaty(s, 'sciany'), [9.6, 2.4, -9], [0, 0, -1]);
    expect(trafienie).toBeCloseTo(1, 3);
  });
});

describe('spacer na kondygnacji', () => {
  it('start na piętrze: w obrysie wewnętrznym domu, poziom 3000, oczy 1650 nad posadzką', () => {
    const indeks = indeksSpaceru(projekt, PIETRO);
    const w = startPieszego(projekt, indeks, PIETRO);
    if (!w.ok) throw new Error(w.blad);
    const stan = w.wartosc;
    expect(stan.poziom).toBe(3000);
    expect(stan.kondygnacja).toBe(PIETRO);
    const [x, y] = stan.pozycja;
    expect(x).toBeGreaterThan(5400);
    expect(x).toBeLessThan(14600);
    expect(y).toBeGreaterThan(10400);
    expect(y).toBeLessThan(19600);
    expect(kameraPieszego(stan, SRODEK).pozycja[1]).toBeCloseTo(3 + 1.65, 9);
    // Krok zachowuje poziom i kondygnację.
    const dalej = krokPieszego(stan, { naprzod: 1, wbok: 0, obrot: 0, bieg: false }, indeks);
    expect(dalej.poziom).toBe(3000);
    expect(dalej.kondygnacja).toBe(PIETRO);
  });

  it('spacer na parterze i bez wyboru: start na terenie, oczy 1650', () => {
    const w = startPieszego(projekt, indeksSpaceru(projekt), null);
    if (!w.ok) throw new Error(w.blad);
    expect(w.wartosc.poziom).toBeUndefined();
    expect(kameraPieszego(w.wartosc, SRODEK).pozycja[1]).toBeCloseTo(1.65, 9);
  });

  it('ściana działowa blokuje tylko na swojej kondygnacji; ściany zewnętrzne piętra są pełne', () => {
    const naParterze = przeszkodySpaceru(projekt, null);
    const naPietrze = przeszkodySpaceru(projekt, PIETRO);
    // Na piętrze: ściana działowa (kawałki) jest przeszkodą, na parterze — nie.
    const wielokaty = (p: typeof naParterze) =>
      p.filter((x) => x.rodzaj === 'wielokat' && x.punkty.every((q) => q[0] > 9939 && q[0] < 10061))
        .length;
    expect(wielokaty(naPietrze)).toBeGreaterThan(wielokaty(naParterze));
    // Drzwi parteru przepuszczają pieszego na parterze, na piętrze ściana 0 jest ciągła.
    const sciana0 = (p: typeof naParterze) =>
      p.filter(
        (x) => x.rodzaj === 'wielokat' && x.punkty.every((q) => q[1] >= 9999 && q[1] <= 10401),
      ).length;
    expect(sciana0(naParterze)).toBeGreaterThan(sciana0(naPietrze) - 1);
    expect(sciana0(naPietrze)).toBe(1);
    expect(sciana0(naParterze)).toBe(2);
  });
});

describe('spacer na kondygnacji: brzegi i zmiany projektu', () => {
  const naPoziomie = (id: string | null, p: Projekt = projekt) => {
    const w = startPieszego(p, indeksSpaceru(p, id), id);
    if (!w.ok) throw new Error(w.blad);
    return w.wartosc;
  };

  it('parter, piwnica i nieznana kondygnacja: start na terenie, bez poziomu', () => {
    for (const id of [PARTER, PIWNICA, 'nie-ma']) {
      const stan = naPoziomie(id);
      expect(stan.poziom, String(id)).toBeUndefined();
      expect(stan.kondygnacja).toBeUndefined();
    }
  });

  it('wąskie skrzydło (bez linii wewnętrznej): start na terenie', () => {
    const waski = obiekt({
      ...dom,
      size: [6000, 700],
      walls: [],
      floors: dom.floors.map((f) => ({ ...f, stairs: [], rooms: [] })),
    });
    const p = { ...projekt, objects: [waski] };
    expect(naPoziomie(PIETRO, p).poziom).toBeUndefined();
  });

  it('zmiana wysokości parteru przesuwa poziom pieszego; zmiana pozycji w ścianie — start na piętrze', () => {
    const stan = naPoziomie(PIETRO);
    const wyzszy = obiekt({
      ...dom,
      floors: dom.floors.map((f) => (f.id === PARTER ? { ...f, height: 2800, stairs: [] } : f)),
      height: 5980,
    });
    const p = { ...projekt, objects: [wyzszy, dzialowa] };
    const w = wyprowadzZPrzeszkody(stan, p, indeksSpaceru(p, PIETRO));
    expect(w.ok && w.wartosc.poziom).toBe(3100);
    const wScianie: StanPieszego = { ...stan, pozycja: [5100, 15000] };
    const poPrzesunieciu = wyprowadzZPrzeszkody(wScianie, projekt, indeksSpaceru(projekt, PIETRO));
    expect(poPrzesunieciu.ok && poPrzesunieciu.wartosc.pozycja).toEqual(stan.pozycja);
    expect(poPrzesunieciu.ok && poPrzesunieciu.wartosc.poziom).toBe(3000);
  });

  it('kondygnacja usunięta: pieszy wraca na teren (bez poziomu)', () => {
    const stan = naPoziomie(PIETRO);
    const w = wyprowadzZPrzeszkody(
      { ...stan, kondygnacja: 'nie-ma' },
      projekt,
      indeksSpaceru(projekt),
    );
    expect(w.ok && w.wartosc.poziom).toBeUndefined();
  });
});

describe('obrys wewnętrzny i grubość ścian', () => {
  it('strop ma obwiednię obrysu wewnętrznego o wallThickness', () => {
    const cienki = obiekt({ ...dom, wallThickness: 250 }) as ObiektTypu<'house'>;
    const o = obwiedniaMm(trojkaty(siatkaObiektu(cienki, SRODEK), 'stropy'));
    const rzut = obwiednia(obrysLokalny(cienki).map(([x, y]) => [x + 5000, y + 10000] as Punkt));
    expect(Math.abs((o.min[0] as number) - (rzut.min[0] + 250))).toBeLessThan(TOL_MM);
    expect(Math.abs((o.max[1] as number) - (rzut.max[1] - 250))).toBeLessThan(TOL_MM);
  });
});

describe('eksport glTF', () => {
  it('dom ma węzeł części stropów, a ściana działowa piętra — poziom posadzki', () => {
    const { korzen, zwolnij } = zbudujSceneEksportu(projekt);
    try {
      const nazwy: string[] = [];
      korzen.traverse((o) => nazwy.push(o.name));
      expect(nazwy).toContain('dom-1/stropy');
      const sciana = korzen.getObjectByName('sciana-1/sciany');
      expect(sciana).toBeDefined();
      const geo = (
        sciana as unknown as { geometry: { boundingBox: unknown; computeBoundingBox(): void } }
      ).geometry;
      geo.computeBoundingBox();
      const b = geo.boundingBox as { min: { y: number }; max: { y: number } };
      expect(b.min.y).toBeCloseTo(3, 4);
      expect(b.max.y).toBeCloseTo(5.6, 4);
    } finally {
      zwolnij();
    }
  });
});
