import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { zastosuj } from '@/projekt/operacje';
import type { Dom, Mebel, Projekt } from '@/projekt/schemat';
import { przyciagnijMebel } from '@/wnetrza/przyciaganieMebli';
import { maMeble, TOLERANCJA_PRZYCIAGANIA_MEBLA_MM } from '@/widok2d/meble2d';
import {
  mebleWidoku,
  operacjaGestu,
  operacjaObrotu90,
  podgladGestu,
  polozenieUchwytu,
  poczatekGestu,
  trafienie,
  wczytajDaneMebli,
  type DaneMebli,
} from '@/widok2d/mebleWidoku';
import { wczytajTekst } from '@/zapis/plik';

// E15-02c: meble w rzucie 2D — wzorzec meble-kolizje (parter: 16 mebli, piętro: 2).

const projekt: Projekt = (() => {
  const w = wczytajTekst(
    readFileSync(new URL('../../wzorcowe/meble-kolizje.planer.json', import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error('wzorzec');
  return w.wartosc.projekt;
})();
const dom = projekt.objects.find((o) => o.id === 'dom-1') as Dom;
const PARTER = 'dom-1-parter';
const oczekiwane = JSON.parse(
  readFileSync(new URL('../../wzorcowe/meble-kolizje.oczekiwane.json', import.meta.url), 'utf8'),
) as { meble: { ostrzezenia: Record<string, { mebelId: string; rodzaj: string }[]> } };

let dane: DaneMebli;
const wczytane = wczytajDaneMebli().then((d) => (dane = d));

describe('maMeble', () => {
  it('wzorzec z meblami tak, dom bez mebli nie', () => {
    expect(maMeble(projekt)).toBe(true);
    const pusty = {
      ...projekt,
      objects: projekt.objects.map((o) =>
        o.type === 'house' ? { ...o, floors: o.floors.map((f) => ({ ...f, furniture: [] })) } : o,
      ),
    } as Projekt;
    expect(maMeble(pusty)).toBe(false);
  });
});

describe('mebleWidoku', () => {
  it('przed wczytaniem katalogu: same prostokąty, bez symbolu, stref i ostrzeżeń', () => {
    const l = mebleWidoku(projekt, PARTER, null);
    expect(l).toHaveLength(16);
    expect(l.every((w) => w.elementy.length === 0 && w.strefy.length === 0)).toBe(true);
    expect(l.every((w) => w.ostrzezenia.length === 0)).toBe(true);
    // Szafka m-kol-1 (pos 400,300, 600×630) w układzie działki: dom w (5000, 10000).
    const w = l.find((x) => x.klucz.id === 'm-kol-1');
    expect(w?.obrys).toEqual([
      [5400, 10_300],
      [6000, 10_300],
      [6000, 10_930],
      [5400, 10_930],
    ]);
    expect(w?.front).toEqual([
      [5400, 10_930],
      [6000, 10_930],
    ]);
  });
  it('tylko meble aktywnej kondygnacji: piętro ma 2, parter nie widzi mebla z piętra', async () => {
    await wczytane;
    expect(mebleWidoku(projekt, 'dom-1-pietro', dane).map((w) => w.klucz.id)).toEqual([
      'm-pietro',
      'm-pomieszczenie',
    ]);
    expect(mebleWidoku(projekt, PARTER, dane).some((w) => w.klucz.id === 'm-pietro')).toBe(false);
  });
  it('z katalogiem: symbol, elementy górne przerywane, strefy i ostrzeżenia = ostrzezeniaMebli', async () => {
    await wczytane;
    const l = mebleWidoku(projekt, PARTER, dane);
    const wis = l.find((x) => x.klucz.id === 'm-wis-80');
    expect(wis?.elementy.length).toBeGreaterThan(0);
    expect(wis?.elementy.every((e) => e.gorny)).toBe(true);
    const dol = l.find((x) => x.klucz.id === 'm-dol-80');
    expect(dol?.elementy.some((e) => !e.gorny)).toBe(true);
    expect(dol?.strefy.length).toBe(1); // przód szafki kuchennej
    // Ostrzeżenia (bez wskazówek „pomieszczenie”) jak w wzorcu oczekiwanym.
    const oczek = oczekiwane.meble.ostrzezenia[PARTER]?.filter((o) => o.rodzaj !== 'pomieszczenie');
    const mamy = l.flatMap((w) => w.ostrzezenia.map((o) => `${o.mebelId}:${o.rodzaj}`)).sort();
    expect(mamy).toEqual((oczek ?? []).map((o) => `${o.mebelId}:${o.rodzaj}`).sort());
  });
});

describe('trafianie i uchwyt', () => {
  it('mebel pod punktem; przy kilku — najmniejszy (dywan pod stołem nie zasłania)', async () => {
    await wczytane;
    const l = mebleWidoku(projekt, PARTER, dane);
    // Stół (3000…4600 × 2500…3400) leży na dywanie (2800…4800 × 2200…3600); środek stołu → stół.
    const t = trafienie(l, null, [5000 + 3800, 10_000 + 2950], 0.05);
    expect(t).toEqual({
      rodzaj: 'mebel',
      klucz: { domId: 'dom-1', floorId: PARTER, id: 'm-stol' },
    });
    expect(trafienie(l, null, [5000 + 1850, 10_000 + 2450], 0.05)?.klucz.id).toBe('m-nieznany');
    expect(trafienie(l, null, [100, 100], 0.05)).toBeNull();
  });
  it('uchwyt obrotu leży za tyłem zaznaczonego mebla i ma pierwszeństwo', async () => {
    await wczytane;
    const l = mebleWidoku(projekt, PARTER, dane);
    const w = l.find((x) => x.klucz.id === 'm-styk-1');
    if (!w) throw new Error('brak');
    // Tył szafki przy ścianie północnej (y mniejsze), uchwyt 560 mm dalej (28 px przy 0,05 px/mm).
    const u = polozenieUchwytu(w, 560);
    expect(u[1]).toBeLessThan(10_300);
    expect(trafienie(l, w.klucz, u, 0.05)?.rodzaj).toBe('uchwyt');
    expect(trafienie(l, null, u, 0.05)).toBeNull();
  });
});

describe('gesty', () => {
  const swiat = (m: Mebel, dx: number, dy: number): [number, number] => [
    5000 + m.pos[0] + m.size[0] / 2 + dx,
    10_000 + m.pos[1] + m.size[1] / 2 + dy,
  ];
  const szafka: Mebel = {
    id: 'mebel-t',
    catalogId: 'szafka-dolna-60',
    pos: [5600, 1500],
    rot: 0,
    size: [600, 630, 850],
  };
  const z = zastosuj(projekt, {
    type: 'setFurniture',
    objectId: 'dom-1',
    floorId: PARTER,
    furniture: szafka,
  });
  if (!z.ok) throw new Error('setFurniture');
  const p2: Projekt = z.wartosc.projekt;

  it('przesunięcie pod ścianę = wynik przyciagnijMebel na kandydacie z siatki; jedna operacja', async () => {
    await wczytane;
    const l = mebleWidoku(p2, PARTER, dane);
    const t = trafienie(l, null, swiat(szafka, 0, 0), 0.05);
    if (!t) throw new Error('brak trafienia');
    const g = poczatekGestu(p2, l, t, swiat(szafka, 0, 0));
    if (!g) throw new Error('brak gestu');
    // Kandydat: tył 60 mm od lica ściany północnej (y = 300) → pos.y = 360 → siatka 5 cm: 350.
    const wynik = podgladGestu(p2, g, swiat(szafka, 0, -1140), false, false);
    const oczek = przyciagnijMebel(
      { projekt: p2, domId: 'dom-1', floorId: PARTER },
      { ...szafka, pos: [5600, 350] },
      TOLERANCJA_PRZYCIAGANIA_MEBLA_MM,
    );
    expect(wynik.pos).toEqual(oczek.pos);
    expect(wynik.pos[1]).toBe(300);
    expect(wynik.rot).toBe(oczek.rot);
    const op = operacjaGestu(p2, g, wynik);
    expect(op).toMatchObject({ type: 'setFurniture', floorId: PARTER });
    // Bez zmiany pozycji — brak operacji.
    expect(operacjaGestu(p2, g, podgladGestu(p2, g, swiat(szafka, 0, 0), false, false))).toBeNull();
  });
  it('Alt wyłącza przyciąganie, Shift daje siatkę 1 cm', async () => {
    await wczytane;
    const l = mebleWidoku(p2, PARTER, dane);
    const t = trafienie(l, null, swiat(szafka, 0, 0), 0.05);
    const g = t && poczatekGestu(p2, l, t, swiat(szafka, 0, 0));
    if (!g) throw new Error('brak gestu');
    expect(podgladGestu(p2, g, swiat(szafka, 0, -1140), false, true).pos).toEqual([5600, 350]);
    expect(podgladGestu(p2, g, swiat(szafka, 13, -1137), true, true).pos).toEqual([5610, 360]);
  });
  it('obrót uchwytem co 15° (Shift 1°) wokół środka', async () => {
    await wczytane;
    const l = mebleWidoku(p2, PARTER, dane);
    const w = l.find((x) => x.klucz.id === 'mebel-t');
    if (!w) throw new Error('brak');
    const u = polozenieUchwytu(w, 560);
    const g = poczatekGestu(p2, l, { rodzaj: 'uchwyt', klucz: w.klucz }, u);
    if (g?.rodzaj !== 'obrot') throw new Error('brak gestu');
    // Uchwyt za tyłem (−y): wskaźnik przesunięty o ok. 20° wokół środka → 15°.
    const r = Math.hypot(u[0] - w.srodek[0], u[1] - w.srodek[1]);
    const a0 = Math.atan2(u[1] - w.srodek[1], u[0] - w.srodek[0]);
    const na = (deg: number): [number, number] => [
      w.srodek[0] + r * Math.cos(a0 + (deg * Math.PI) / 180),
      w.srodek[1] + r * Math.sin(a0 + (deg * Math.PI) / 180),
    ];
    expect(podgladGestu(p2, g, na(20), false, false).rot).toBe(1500);
    expect(podgladGestu(p2, g, na(20.4), true, false).rot).toBe(2000);
  });
});

describe('R = obrót o 90°', () => {
  it('4 × R wraca do stanu początkowego (także dla nieparzystych wymiarów)', () => {
    let p = projekt;
    const klucz = { domId: 'dom-1', floorId: PARTER, id: 'm-sciana' };
    const przed = dom.floors[0]?.furniture.find((m) => m.id === 'm-sciana');
    for (let i = 0; i < 4; i++) {
      const op = operacjaObrotu90(p, klucz);
      if (!op) throw new Error('brak operacji');
      const w = zastosuj(p, op);
      if (!w.ok) throw new Error('zastosuj');
      p = w.wartosc.projekt;
    }
    const po = (p.objects.find((o) => o.id === 'dom-1') as Dom).floors[0]?.furniture.find(
      (m) => m.id === 'm-sciana',
    );
    expect(po).toEqual(przed);
    expect(operacjaObrotu90(p, { ...klucz, id: 'nie-ma' })).toBeNull();
  });
});
