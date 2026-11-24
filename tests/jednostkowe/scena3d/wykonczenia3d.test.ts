import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { zastosuj } from '@/projekt/operacje';
import type { ObiektTypu } from '@/projekt/obiekty';
import type { Projekt } from '@/projekt/schemat';
import { POZIOMY_JAKOSCI, ARCHITEKTURA_BRAK } from '@/scena3d/jakosc';
import { kolorLiniowy } from '@/scena3d/materialy';
import { indeksRodzaju } from '@/scena3d/grafika/powierzchnie';
import { siatkaObiektu } from '@/scena3d/modele';
import { obwiedniaSiatki, type SiatkaObiektu } from '@/scena3d/siatka';
import {
  opisWykonczen,
  wykonczeniaDomu,
  OBNIZENIE_SUFITU,
  PODNIESIENIE_POSADZKI,
} from '@/scena3d/wykonczenia3d';
import { wczytajTekst } from '@/zapis/plik';
import { poleTrojkatow, trojkaty } from './pomocnicze-modele';

/*
 * E13-04c: wykończenia pokojów w 3D (wzorzec `wykonczenia-3d` z ręcznym `.oczekiwane.json`).
 * Posadzki, sufity i okładziny ścian są PŁASKIMI, jednostronnymi okładzinami — nie bryłami, więc
 * kryterium zamkniętości siatki (każda krawędź w dwóch trójkątach) ich nie dotyczy; siatka domu bez
 * wykończeń (domyślna) jest taka jak przed zadaniem i nadal przechodzi testy zamkniętości.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
interface OczekiwanyPokoj {
  kondygnacja: string;
  posadzkaMm2: number;
  sufitMm2: number;
  podloga: { kolor?: string; material: string | null };
  ostrzezenia: number;
}
const OCZEKIWANE = (
  JSON.parse(readFileSync(`${KATALOG}wykonczenia-3d.oczekiwane.json`, 'utf8')) as {
    wykonczenia: { pokoje: Record<string, OczekiwanyPokoj> };
  }
).wykonczenia.pokoje;

const SRODEK: Punkt = [0, 0];
const dom = (p: Projekt) => p.objects.find((o) => o.type === 'house') as ObiektTypu<'house'>;
const siatka = (p: Projekt, doKondygnacji: string | null = null, wykonczenia = true) => {
  const d = dom(p);
  return siatkaObiektu(d, SRODEK, ARCHITEKTURA_BRAK, {
    stropy: true,
    doKondygnacji,
    wykonczenia: wykonczenia ? wykonczeniaDomu(d, p.objects) : null,
  });
};
const czesc = (s: SiatkaObiektu, nazwa: Parameters<typeof trojkaty>[1]) => trojkaty(s, nazwa);
/** Składowa y (pionowa w scenie) normalnej trójkąta. */
const normalnaY = ([a, b, c]: [number[], number[], number[]]) =>
  ((b[2] as number) - (a[2] as number)) * ((c[0] as number) - (a[0] as number)) -
  ((b[0] as number) - (a[0] as number)) * ((c[2] as number) - (a[2] as number));

describe('wzorzec wykonczenia-3d — pokoje i wykończenia', () => {
  const projekt = wczytaj('wykonczenia-3d');
  const w = wykonczeniaDomu(dom(projekt), projekt.objects);

  it('pola posadzek i sufitów pokojów zgodne z ręcznym rachunkiem (±1 mm²)', () => {
    expect(w.pokoje.map((p) => p.klucz).sort()).toEqual(Object.keys(OCZEKIWANE).sort());
    for (const p of w.pokoje) {
      const o = OCZEKIWANE[p.klucz] as OczekiwanyPokoj;
      const mm2 = (obszar: typeof p.posadzka) =>
        obszar.reduce((s, [kontur, ...dziury]) => {
          const pole = (x: readonly Punkt[]) =>
            Math.abs(
              x.reduce(
                (a, q, i) =>
                  a +
                  q[0] * (x[(i + 1) % x.length] as Punkt)[1] -
                  q[1] * (x[(i + 1) % x.length] as Punkt)[0],
                0,
              ),
            ) / 2;
          return s + pole(kontur as Punkt[]) - dziury.reduce((a, d) => a + pole(d), 0);
        }, 0);
      expect(p.kondygnacja, p.klucz).toBe(o.kondygnacja);
      expect(Math.abs(mm2(p.posadzka) - o.posadzkaMm2), `posadzka ${p.klucz}`).toBeLessThanOrEqual(
        1,
      );
      expect(Math.abs(mm2(p.sufit) - o.sufitMm2), `sufit ${p.klucz}`).toBeLessThanOrEqual(1);
    }
  });

  it('materiał i kolor podłogi: nadpisanie z kolorem, domyślny, nieznany materiał z ostrzeżeniem', () => {
    for (const p of w.pokoje) {
      const o = OCZEKIWANE[p.klucz] as OczekiwanyPokoj;
      expect(p.wykonczenia.floor.pozycja?.id ?? null, p.klucz).toBe(o.podloga.material);
      if (o.podloga.kolor) expect(p.wykonczenia.floor.kolor).toBe(o.podloga.kolor);
      expect(p.ostrzezenia, p.klucz).toHaveLength(o.ostrzezenia);
    }
    const nieznany = w.pokoje.find((p) => p.klucz === 'pokoj-pietro');
    // Wygląd domyślny funkcji „office” (nie kolor nieznanego materiału) + ostrzeżenie z nazwą materiału.
    expect(nieznany?.wykonczenia.floor.kolor).toMatch(/^#[0-9a-f]{6}$/);
    expect(nieznany?.ostrzezenia[0]).toContain('parkiet-nieistniejacy');
  });

  it('opis do haka: kolor podłogi, materiał, ostrzeżenia per pokój', () => {
    const opis = opisWykonczen([w]);
    const lewy = opis.find((o) => o.klucz === 'pokoj-lewy');
    expect(lewy).toMatchObject({
      kolorPodlogi: '#d02020',
      podloga: { material: 'deska-dab', rodzaj: 'drewno' },
      sciana: { material: 'farba-ciepla-beige' },
      ostrzezenia: [],
    });
    expect(opis.find((o) => o.klucz === 'pokoj-pietro')?.podloga.material).toBeNull();
    expect(opis.find((o) => o.klucz === 'pokoj-pietro')?.ostrzezenia).toHaveLength(1);
  });
});

describe('wzorzec wykonczenia-3d — geometria siatki', () => {
  const projekt = wczytaj('wykonczenia-3d');
  const s = siatka(projekt);

  it('posadzki: rzut i poziomy pokojów (±1 mm), pole = suma pól pokojów', () => {
    const ob = obwiedniaSiatki(s, 'posadzki');
    // Dom w (5000, 10000), wnętrze x 400…9600, y 400…7600; parter 0, piętro 2800; posadzka +10 mm.
    expect(ob.min[0] * 1000).toBeCloseTo(5400, 0);
    expect(ob.max[0] * 1000).toBeCloseTo(14600, 0);
    expect(-ob.max[2] * 1000).toBeCloseTo(10400, 0);
    expect(-ob.min[2] * 1000).toBeCloseTo(17600, 0);
    expect(ob.min[1] * 1000).toBeCloseTo(PODNIESIENIE_POSADZKI, 3);
    expect(ob.max[1] * 1000).toBeCloseTo(2800 + PODNIESIENIE_POSADZKI, 3);
    const tr = czesc(s, 'posadzki');
    const oczekiwane = Object.values(OCZEKIWANE).reduce((a, p) => a + p.posadzkaMm2, 0) / 1e6;
    expect(poleTrojkatow(tr)).toBeCloseTo(oczekiwane, 2);
    // Wszystkie trójkąty poziome, przodem do góry.
    for (const t of tr) expect(normalnaY(t)).toBeGreaterThan(0);
  });

  it('sufity: pod spodem stropu, przodem w dół, z otworem po schodach', () => {
    const tr = czesc(s, 'sufity');
    const oczekiwane = Object.values(OCZEKIWANE).reduce((a, p) => a + p.sufitMm2, 0) / 1e6;
    expect(poleTrojkatow(tr)).toBeCloseTo(oczekiwane, 2);
    const wysokosci = new Set(tr.flatMap((t) => t.map((v) => Math.round(v[1] * 1000))));
    expect([...wysokosci].sort((a, b) => a - b)).toEqual([
      2500 - OBNIZENIE_SUFITU,
      5300 - OBNIZENIE_SUFITU,
    ]);
    for (const t of tr) expect(normalnaY(t)).toBeLessThan(0);
  });

  it('okładzina ścian: pole netto = obwód × wysokość − otwory (okna i drzwi wycięte)', () => {
    const tr = czesc(s, 'okladziny');
    // Parter: obwody 21 500 + 25 500; piętro 32 800; wysokość 2500 − 10 mm (od posadzki okładziny).
    // Otwory: okna 1,5 + 1,8 + 1,8 + 1,8 (piętro) mln mm², drzwi zewn. 1000 × 2090, drzwi działowe
    // 900 × 2090 z obu stron.
    const oczekiwane =
      ((21500 + 25500 + 32800) * 2490 -
        (1_500_000 + 1_800_000 + 1_800_000 + 1_800_000) -
        1000 * 2090 -
        2 * 900 * 2090) /
      1e6;
    expect(poleTrojkatow(tr)).toBeCloseTo(oczekiwane, 2);
  });

  it('kolor wierzchołków i rodzaj powierzchni z wykończenia pokoju', () => {
    const c = s.czesci.find((x) => x.nazwa === 'posadzki');
    expect(c).toBeDefined();
    const czerwony = kolorLiniowy('#d02020');
    let trafione = 0;
    for (let i = (c?.od ?? 0) * 3; i < ((c?.od ?? 0) + (c?.liczba ?? 0)) * 3; i++) {
      const kolor = [s.kolory[i * 3], s.kolory[i * 3 + 1], s.kolory[i * 3 + 2]] as number[];
      if (kolor.every((v, k) => Math.abs(v - (czerwony[k] as number)) < 1e-6)) {
        trafione++;
        expect(s.powierzchnie[i]).toBe(indeksRodzaju('drewno'));
      }
    }
    // Lewy pokój: prostokąt = 2 trójkąty = 6 wierzchołków.
    expect(trafione).toBe(6);
  });

  it('„Pokaż do: Parter”: tylko parter, bez sufitu wybranej kondygnacji', () => {
    const p = siatka(projekt, 'dom-1-parter');
    const posadzki = czesc(p, 'posadzki');
    expect(poleTrojkatow(posadzki)).toBeCloseTo((25_560_000 + 39_960_000) / 1e6, 2);
    expect(czesc(p, 'sufity')).toHaveLength(0);
    const ob = obwiedniaSiatki(p, 'okladziny');
    expect(ob.max[1] * 1000).toBeCloseTo(2500, 3);
  });

  it('wyłącznik: bez opcji `wykonczenia` siatka jest bez posadzek, sufitów i okładzin', () => {
    const bez = siatka(projekt, null, false);
    expect(bez.czesci.map((c) => c.nazwa)).not.toContain('posadzki');
    expect(bez.czesci.map((c) => c.nazwa)).not.toContain('sufity');
    expect(bez.czesci.map((c) => c.nazwa)).not.toContain('okladziny');
    // Reszta siatki (ściany, stropy, schody) jest identyczna.
    for (const nazwa of ['sciany', 'stropy', 'schody'] as const) {
      expect(czesc(s, nazwa)).toEqual(czesc(bez, nazwa));
    }
  });
});

describe('wykończenia — pamięć podręczna i zmiana jedną operacją', () => {
  const projekt = wczytaj('wykonczenia-3d');

  it('ta sama referencja, gdy zmienia się obiekt niezwiązany z domem; nowa po zmianie ściany', () => {
    const d = dom(projekt);
    const a = wykonczeniaDomu(d, projekt.objects);
    const z = [
      ...projekt.objects,
      {
        id: 'drzewo-1',
        type: 'tree',
        pos: [1000, 1000],
        rot: 0,
        size: [1000, 1000],
        kind: 'deciduous',
        height: 3000,
      },
    ] as Projekt['objects'];
    expect(wykonczeniaDomu(d, z)).toBe(a);
    const zmieniona = projekt.objects.map((o) =>
      o.type === 'partition' ? { ...o, thickness: o.thickness + 10 } : o,
    ) as Projekt['objects'];
    expect(wykonczeniaDomu(d, zmieniona)).not.toBe(a);
  });

  it('operacja setRoom zmienia kolor podłogi jednym krokiem', () => {
    const d = dom(projekt);
    const przed = wykonczeniaDomu(d, projekt.objects).pokoje.find((p) => p.klucz === 'auto-1');
    expect(przed?.wykonczenia.floor.pozycja?.id).toBe('panele-laminowane');
    const wynik = zastosuj(projekt, {
      type: 'setRoom',
      objectId: d.id,
      floorId: 'dom-1-parter',
      room: {
        id: 'pokoj-prawy',
        at: [7000, 5000],
        floorFinish: { material: 'plytki-gres-grafit', color: '#2244cc' },
      },
    });
    expect(wynik.ok).toBe(true);
    if (!wynik.ok) return;
    const po = wynik.wartosc.projekt;
    const prawy = wykonczeniaDomu(dom(po), po.objects).pokoje.find(
      (p) => p.klucz === 'pokoj-prawy',
    );
    expect(prawy?.wykonczenia.floor).toMatchObject({ kolor: '#2244cc', rodzaj: 'kostka' });
    expect(prawy?.ostrzezenia).toEqual([]);
  });
});

describe('poziomy jakości — pole `wykonczenia`', () => {
  it('poziomy 0–3 włączone, poziom 4 („jak dziś”) wyłączony', () => {
    expect(POZIOMY_JAKOSCI.map((p) => p.wykonczenia)).toEqual([true, true, true, true, false]);
  });
});

describe('dom z piwnicą (dom-3-kondygnacje)', () => {
  const projekt = wczytaj('dom-3-kondygnacje');
  const s = siatka(projekt);

  it('piwnica pod terenem nie ma posadzki ani okładzin pod h = 0', () => {
    for (const nazwa of ['posadzki', 'sufity', 'okladziny'] as const) {
      for (const t of czesc(s, nazwa)) for (const v of t) expect(v[1]).toBeGreaterThanOrEqual(0);
    }
    expect(czesc(s, 'posadzki').length).toBeGreaterThan(0);
  });
});
