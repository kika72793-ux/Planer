import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ocenUstawienie } from '@/gotowce/dopasowanie';
import { obiektyUkladu, rzutUkladu, wczytajUklad, type ZrodlaUkladow } from '@/gotowce/katalog';
import { rzutObiektu } from '@/projekt/obiekty';
import {
  BEZ_PRZEKSZTALCENIA,
  operacjaWstawUklad,
  przeksztalcGrupe,
} from '@/projekt/przeksztalcenia';
import type { Projekt } from '@/projekt/schemat';
import { formatujM } from '@/wspolne/jednostki';
import { wczytajTekst } from '@/zapis/plik';
import { swiatNaEkran, type Kamera, type Rozmiar } from '@/widok2d/kamera';
import {
  KROK_KATA_PODGLADU,
  MIN_CEL_DOTYKU_PX,
  STAN_PODGLADU_POCZATKOWY,
  etykietaOceny,
  geometriaDucha,
  obrocOCwierc,
  obrotZUchwytu,
  odbijPodglad,
  odleglosciDoBokow,
  polozenieUchwytu,
  przesunieciePodgladu,
  przeksztalcenieStanu,
  przyciagnijKatPodgladu,
  rzutWszystkichDomow,
  trafionoUchwyt,
} from '@/widok2d/podgladGotowca';

// E14-02c: podgląd ustawienia gotowego układu — logika czysta (render i R: podgladGotowca.render.test.tsx).

const KATALOG = new URL('../../../dane/gotowce/uklady/', import.meta.url);
const zrodla = (id: string): ZrodlaUkladow => ({
  [`/dane/gotowce/uklady/${id}.planer.json`]: async () =>
    readFileSync(new URL(`${id}.planer.json`, KATALOG), 'utf8'),
});
async function uklad(id: string): Promise<Projekt> {
  const w = await wczytajUklad(id, zrodla(id));
  if (!w.ok) throw new Error(w.blad);
  return w.wartosc;
}
const dzialka = (): Projekt => {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/demo-20x48.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
};

const PARTEROWY = 'parterowy-3-sypialnie-dwuspadowy';
const PARA = 'blizniak-para-parterowy-po-2-sypialnie';
const PIETROWY = 'pietrowy-3-sypialnie-garaz-dwuspadowy';

describe('geometria ducha = przeksztalcGrupe (±0 mm)', () => {
  it.each([
    ['bez zmian', { odbicie: false, obrot: 0, przesuniecie: [0, 0] as [number, number] }],
    [
      'obrót 15° i przesunięcie',
      { odbicie: false, obrot: 1500, przesuniecie: [3050, -1200] as [number, number] },
    ],
    [
      'odbicie, obrót 90°',
      { odbicie: true, obrot: 9000, przesuniecie: [10000, 5000] as [number, number] },
    ],
    [
      'odbicie, obrót 195°',
      { odbicie: true, obrot: 19500, przesuniecie: [7000, 7000] as [number, number] },
    ],
  ])('%s', async (_n, p) => {
    for (const id of [PARTEROWY, PARA]) {
      const u = await uklad(id);
      const g = geometriaDucha(u, p);
      const oczekiwane = przeksztalcGrupe(obiektyUkladu(u), p);
      expect(g.obiekty).toEqual(oczekiwane);
      const budynki = oczekiwane.filter((o) => o.type === 'house').map((o) => rzutObiektu(o));
      expect(g.budynki).toEqual(budynki);
      const sciany = oczekiwane.flatMap((o) => (o.type === 'partition' ? [o.points] : []));
      expect(g.sciany).toEqual(sciany);
    }
  });

  it('nie zmienia układu (widok tylko czyta)', async () => {
    const u = await uklad(PARTEROWY);
    const kopia = structuredClone(u);
    geometriaDucha(u, { odbicie: true, obrot: 4500, przesuniecie: [100, 100] });
    expect(u).toEqual(kopia);
  });

  it('bez przekształcenia zgadza się z rzutUkladu (po przesunięciu do (0, 0))', async () => {
    const u = await uklad(PARTEROWY);
    const g = geometriaDucha(u, BEZ_PRZEKSZTALCENIA, 'dom-1-parter');
    const r = rzutUkladu(u, 'dom-1-parter');
    const minX = Math.min(...g.budynki.flat().map((p) => p[0]));
    const minY = Math.min(...g.budynki.flat().map((p) => p[1]));
    const wroc = (w: readonly (readonly [number, number])[]) =>
      w.map(([x, y]) => [x - minX, y - minY]);
    expect(g.budynki.map(wroc)).toEqual(r.budynki);
    expect(g.sciany.map(wroc)).toEqual(r.sciany);
    expect(g.pokoje.map((p) => p.nazwa)).toEqual(r.pokoje.map((p) => p.nazwa));
    expect(g.pokoje.map((p) => wroc(p.wielokat))).toEqual(r.pokoje.map((p) => p.wielokat));
    expect(r.pokoje.length).toBeGreaterThan(3);
  });

  it('para bliźniaków: oba domy w duchu i w miniaturze (rzutUkladu daje tylko jeden)', async () => {
    const u = await uklad(PARA);
    expect(geometriaDucha(u, BEZ_PRZEKSZTALCENIA).budynki).toHaveLength(2);
    expect(rzutUkladu(u, 'dom-1-parter').budynki).toHaveLength(2); // budynki: wszystkie
    const pelny = rzutWszystkichDomow(u);
    const jeden = rzutUkladu(u, 'dom-1-parter');
    expect(pelny.budynki).toEqual(jeden.budynki);
    expect(pelny.szerokoscMm).toBe(jeden.szerokoscMm);
    // pokoje obu domów (rzutUkladu — tylko domu z podaną kondygnacją)
    expect(pelny.pokoje.length).toBeGreaterThan(jeden.pokoje.length);
    expect(Math.min(...pelny.budynki.flat().map((p) => p[0]))).toBe(0);
  });

  it('kondygnacja: piętro pokazuje inne pokoje niż parter, nieznana — parter', async () => {
    const u = await uklad(PIETROWY);
    const parter = geometriaDucha(u, BEZ_PRZEKSZTALCENIA, 'dom-1-parter');
    const pietro = geometriaDucha(u, BEZ_PRZEKSZTALCENIA, 'dom-1-pietro');
    expect(pietro.pokoje.map((p) => p.nazwa)).not.toEqual(parter.pokoje.map((p) => p.nazwa));
    expect(geometriaDucha(u, BEZ_PRZEKSZTALCENIA, 'nie-ma').pokoje).toEqual(parter.pokoje);
    expect(geometriaDucha(u, BEZ_PRZEKSZTALCENIA, null).pokoje).toEqual(parter.pokoje);
  });
});

describe('stan podglądu: kąt, obrót, przesunięcie', () => {
  it('przyciąganie kąta: 15°, z Shiftem 1°', () => {
    expect(KROK_KATA_PODGLADU).toBe(1500);
    expect(przyciagnijKatPodgladu(1400)).toBe(1500);
    expect(przyciagnijKatPodgladu(700)).toBe(0);
    expect(przyciagnijKatPodgladu(35900)).toBe(0);
    expect(przyciagnijKatPodgladu(-1600)).toBe(34500);
    expect(przyciagnijKatPodgladu(1449, true)).toBe(1400);
    expect(przyciagnijKatPodgladu(1451, true)).toBe(1500);
    expect(przyciagnijKatPodgladu(-20, true)).toBe(0);
  });

  it('uchwyt: wskaźnik nad środkiem = brak obrotu; po lewej = 90°; przyciąganie', () => {
    const s = STAN_PODGLADU_POCZATKOWY;
    expect(obrotZUchwytu(s, [0, 0], [0, 5000]).obrot).toBe(0);
    expect(obrotZUchwytu(s, [0, 0], [-5000, 0]).obrot).toBe(9000);
    expect(obrotZUchwytu(s, [0, 0], [5000, 0]).obrot).toBe(27000);
    // 37,3° względem pionu → 30° (15°) albo 37° (Shift)
    const w: [number, number] = [
      -Math.sin((37.3 * Math.PI) / 180) * 4000,
      Math.cos((37.3 * Math.PI) / 180) * 4000,
    ];
    expect(obrotZUchwytu(s, [0, 0], w).obrot).toBe(3000);
    expect(obrotZUchwytu(s, [0, 0], w, true).obrot).toBe(3700);
    expect(obrotZUchwytu(s, [0, 0], [0, 0])).toBe(s);
  });

  it('R × 4 wraca do stanu początkowego, odbicie × 2 też', () => {
    let s = {
      ...STAN_PODGLADU_POCZATKOWY,
      obrot: 1500,
      przesuniecie: [500, 50] as [number, number],
    };
    const start = s;
    for (let i = 0; i < 4; i++) s = obrocOCwierc(s);
    expect(s).toEqual(start);
    expect(obrocOCwierc(start).obrot).toBe(10500);
    expect(odbijPodglad(odbijPodglad(start))).toEqual(start);
    expect(przeksztalcenieStanu(s)).toEqual({
      odbicie: false,
      obrot: 1500,
      przesuniecie: [500, 50],
    });
  });

  it('R × 4 daje geometrię początkową ducha', async () => {
    const u = await uklad(PARTEROWY);
    let s = STAN_PODGLADU_POCZATKOWY;
    for (let i = 0; i < 4; i++) s = obrocOCwierc(s);
    expect(geometriaDucha(u, przeksztalcenieStanu(s)).obiekty).toEqual(u.objects);
  });

  it('przesuwanie przyciąga do 5 cm (Shift 1 cm)', () => {
    const s = przesunieciePodgladu(STAN_PODGLADU_POCZATKOWY, [123, -27]);
    expect(s.przesuniecie).toEqual([100, -50]);
    expect(Object.is(s.przesuniecie[1], -0)).toBe(false);
    expect(przesunieciePodgladu(STAN_PODGLADU_POCZATKOWY, [123, -27], true).przesuniecie).toEqual([
      120, -30,
    ]);
    expect(przesunieciePodgladu(STAN_PODGLADU_POCZATKOWY, [2, 2]).przesuniecie).toEqual([0, 0]);
  });
});

describe('uchwyt obrotu — cel dotyku ≥ 44 px', () => {
  const rozmiar: Rozmiar = { szerokosc: 390, wysokosc: 700 };
  it.each([0.001, 0.02, 0.2, 1, 10])('skala %s px/mm', (skala) => {
    const kamera: Kamera = { srodek: [0, 0], skala };
    const uchwyt: [number, number] = [1000 / skala, 800 / skala];
    const [x, y] = swiatNaEkran(kamera, rozmiar, uchwyt);
    expect(MIN_CEL_DOTYKU_PX).toBeGreaterThanOrEqual(44);
    for (const [dx, dy] of [
      [21, 0],
      [0, -21],
      [15, 15],
      [-21, 0],
    ]) {
      expect(trafionoUchwyt(kamera, rozmiar, uchwyt, [x + (dx ?? 0), y + (dy ?? 0)])).toBe(true);
    }
    expect(trafionoUchwyt(kamera, rozmiar, uchwyt, [x + 23, y])).toBe(false);
  });

  it('uchwyt leży poza obrysem ducha w kierunku 90° + obrót, odsunięty o stałą liczbę px', async () => {
    const u = await uklad(PARTEROWY);
    for (const skala of [0.01, 0.1]) {
      const kamera: Kamera = { srodek: [0, 0], skala };
      for (const obrot of [0, 9000, 4500]) {
        const stan = { ...STAN_PODGLADU_POCZATKOWY, obrot };
        const g = geometriaDucha(u, przeksztalcenieStanu(stan));
        const h = polozenieUchwytu(g, stan, kamera);
        const d = Math.hypot(h[0] - g.srodek[0], h[1] - g.srodek[1]);
        expect(d * skala - g.promien * skala).toBeCloseTo(32, 6);
      }
    }
  });
});

describe('ocena na rysunku (odległości i etykieta kolizji)', () => {
  const DZIEN = '2026-11-11';

  async function ocena(przesuniecie: [number, number], p: Projekt = dzialka()) {
    const u = await uklad(PARTEROWY);
    const przekszt = { odbicie: false, obrot: 0, przesuniecie };
    const w = operacjaWstawUklad(obiektyUkladu(u), p.objects, przekszt);
    if (!w) throw new Error('wstawienie');
    const o = ocenUstawienie(p, w.op, null, DZIEN);
    if (!o.ok) throw new Error(o.blad);
    return { u, o: o.wartosc, g: geometriaDucha(u, przekszt), p };
  }

  it('poprawne ustawienie: brak etykiety; odległości z oceny, napis formatujM', async () => {
    const { o, g, p } = await ocena([0, 20000]);
    expect(o.kolizje).toEqual([]);
    expect(o.miesciSie).toBe(true);
    expect(etykietaOceny(o)).toEqual({ blad: false, teksty: [] });
    const lista = odleglosciDoBokow(o, g.budynki, p.site.boundary);
    expect(lista.length).toBeGreaterThan(0);
    for (const x of lista) {
      expect(x.tekst).toBe(formatujM(x.odlegloscMm));
      const min = Math.min(
        ...o.odleglosci.filter((d) => d.bok === x.bok).map((d) => d.odlegloscMm),
      );
      expect(x.odlegloscMm).toBe(min);
      // odcinek wymiaru ma długość odległości z oceny (prostokąt równoległy do osi: ±1 mm)
      expect(Math.hypot(x.od[0] - x.do[0], x.od[1] - x.do[1])).toBeGreaterThan(0);
    }
    expect(new Set(lista.map((x) => x.bok)).size).toBe(lista.length);
  });

  it('kolizja z istniejącym domem: etykieta tekstowa obok koloru', async () => {
    const { o } = await ocena([5000, 11000]);
    expect(o.kolizje.length).toBeGreaterThan(0);
    const e = etykietaOceny(o);
    expect(e.blad).toBe(true);
    expect(e.teksty.join(' ')).toMatch(/Kolizja/);
  });

  it('wyjście poza działkę: etykieta „Poza granicą działki”', async () => {
    const { o } = await ocena([30000, 0]);
    expect(o.miesciSie).toBe(false);
    const e = etykietaOceny(o);
    expect(e.blad).toBe(true);
    expect(e.teksty).toContain('Poza granicą działki');
  });

  it('brak oceny — brak etykiet', () => {
    expect(etykietaOceny(null)).toEqual({ blad: false, teksty: [] });
  });
});

describe('moduł leniwy, bez wpływu na kawałek startowy', () => {
  it('Rzut.tsx ładuje warstwę gotowca tylko dynamicznie (poza importami typów)', () => {
    const rzut = readFileSync(new URL('../../../src/widok2d/Rzut.tsx', import.meta.url), 'utf8');
    expect(rzut).toMatch(/lazy\(\(\) => import\('\.\/WarstwaGotowca'\)\)/);
    const statyczne = [...rzut.matchAll(/^import\s+(type\s+)?[^;]*?from\s*'([^']+)'/gms)]
      .filter((m) => !m[1])
      .map((m) => m[2]);
    expect(statyczne.filter((z) => /WarstwaGotowca|podgladGotowca|gotowce/.test(z ?? ''))).toEqual(
      [],
    );
  });
});
