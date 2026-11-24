import { describe, expect, it } from 'vitest';
import { indeksPrzeszkod } from '@/geometria/kolizje';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Projekt } from '@/projekt/schemat';
import {
  akumulujCzas,
  BEZ_WEJSCIA,
  BLAD_BRAK_MIEJSCA,
  czyJestWejscie,
  indeksSpaceru,
  kameraPieszego,
  KROK_SYMULACJI,
  krokPieszego,
  KODY_KLAWISZY_SPACERU,
  SterowanieSpaceru,
  wejscieZKlawiszy,
  MAKS_POCHYLENIE,
  obrocWidok,
  PREDKOSC_BIEGU,
  PREDKOSC_CHODU,
  startPieszego,
  wyprowadzZPrzeszkody,
  type StanPieszego,
} from '@/scena3d/spacer';
import { PROMIEN_PIESZEGO } from '@/scena3d/przeszkody';
import { domZ, obiekt, projektZ } from './pomocnicze-spacer';

const stan = (x: number, y: number, odchylenie = 0, pochylenie = 0): StanPieszego => ({
  pozycja: [x, y],
  odchylenie,
  pochylenie,
});
const pusty = indeksPrzeszkod([]);
const start = (p: Projekt) => startPieszego(p, indeksSpaceru(p));

describe('krokPieszego', () => {
  it('chód i bieg: 1400 i 3000 mm/s', () => {
    const chod = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 1 }, pusty, 1);
    expect(chod.pozycja[0]).toBeCloseTo(PREDKOSC_CHODU);
    const bieg = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 1, bieg: true }, pusty, 1);
    expect(bieg.pozycja[0]).toBeCloseTo(PREDKOSC_BIEGU);
  });

  it('domyślny dt to 1/60 s', () => {
    const s = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 1 }, pusty);
    expect(s.pozycja[0]).toBeCloseTo(PREDKOSC_CHODU * KROK_SYMULACJI);
  });

  it('ruch ukośny jest normalizowany, osie obcinane do −1…1', () => {
    const s = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 1, wbok: 1 }, pusty, 1);
    expect(Math.hypot(...s.pozycja)).toBeCloseTo(PREDKOSC_CHODU);
    const mocny = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 5 }, pusty, 1);
    expect(mocny.pozycja[0]).toBeCloseTo(PREDKOSC_CHODU);
    const slaby = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: 0.5 }, pusty, 1);
    expect(slaby.pozycja[0]).toBeCloseTo(PREDKOSC_CHODU / 2);
  });

  it('kierunki: wbok > 0 w prawo, wstecz do tyłu', () => {
    const prawo = krokPieszego(stan(0, 0, Math.PI / 2), { ...BEZ_WEJSCIA, wbok: 1 }, pusty, 1);
    expect(prawo.pozycja[0]).toBeCloseTo(PREDKOSC_CHODU);
    expect(prawo.pozycja[1]).toBeCloseTo(0);
    const tyl = krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, naprzod: -1 }, pusty, 1);
    expect(tyl.pozycja[0]).toBeCloseTo(-PREDKOSC_CHODU);
  });

  it('obrót strzałkami 90°/s, w lewo rośnie odchylenie; bez ruchu pozycja stoi', () => {
    const s = krokPieszego(stan(5, 6), { ...BEZ_WEJSCIA, obrot: 1 }, pusty, 1);
    expect(s.odchylenie).toBeCloseTo(Math.PI / 2);
    expect(s.pozycja).toEqual([5, 6]);
    expect(
      krokPieszego(stan(0, 0), { ...BEZ_WEJSCIA, obrot: -3 }, pusty, 1).odchylenie,
    ).toBeCloseTo(-Math.PI / 2);
  });

  it('czyJestWejscie', () => {
    expect(czyJestWejscie(BEZ_WEJSCIA)).toBe(false);
    expect(czyJestWejscie({ ...BEZ_WEJSCIA, bieg: true })).toBe(false);
    for (const k of ['naprzod', 'wbok', 'obrot'] as const) {
      expect(czyJestWejscie({ ...BEZ_WEJSCIA, [k]: -1 })).toBe(true);
    }
  });
});

describe('akumulujCzas', () => {
  it('kroki stałe 1/60 s z resztą w akumulatorze', () => {
    const a = akumulujCzas(0, 0.04);
    expect(a.kroki).toBe(2);
    expect(a.akumulator).toBeCloseTo(0.04 - 2 / 60);
    expect(akumulujCzas(a.akumulator, 0.01).kroki).toBe(1);
  });
  it('czas klatki ≤ 0,1 s i najwyżej 6 kroków', () => {
    const a = akumulujCzas(0, 5);
    expect(a.kroki).toBe(6);
    expect(a.akumulator).toBeLessThan(KROK_SYMULACJI);
    expect(akumulujCzas(0, -1)).toEqual({ kroki: 0, akumulator: 0 });
    expect(akumulujCzas(0.001, 0).kroki).toBe(0);
  });
});

describe('obrocWidok i kameraPieszego', () => {
  it('mysz w prawo obraca w prawo, w dół patrzy w dół, pochylenie ± 80°', () => {
    const s = obrocWidok(stan(1, 2), 100, 40, 0.0025);
    expect(s.odchylenie).toBeCloseTo(-0.25);
    expect(s.pochylenie).toBeCloseTo(-0.1);
    expect(s.pozycja).toEqual([1, 2]);
    expect(obrocWidok(stan(0, 0), 0, -1e6, 1).pochylenie).toBe(MAKS_POCHYLENIE);
    expect(obrocWidok(stan(0, 0), 0, 1e6, 1).pochylenie).toBe(-MAKS_POCHYLENIE);
  });

  it('oczy 1,65 m, cel 1 m przed oczami (metry przez układ sceny)', () => {
    const k = kameraPieszego(stan(10000, 4000, 0, 0), [10000, 24000]);
    expect(k.pozycja).toEqual([0, 1.65, 20]);
    expect(k.cel[0]).toBeCloseTo(1);
    expect(k.cel[1]).toBeCloseTo(1.65);
    expect(k.cel[2]).toBeCloseTo(20);
    // Północ lokalna (+y działki) to −z sceny; patrzenie w górę podnosi cel.
    const polnoc = kameraPieszego(stan(0, 0, Math.PI / 2, Math.PI / 6), [0, 0]);
    expect(polnoc.cel[2]).toBeCloseTo(-Math.cos(Math.PI / 6));
    expect(polnoc.cel[1]).toBeCloseTo(1.65 + 0.5);
  });
});

describe('startPieszego', () => {
  it('bok drogi, odsunięcie 1500 mm do wnętrza, patrzy do wnętrza', () => {
    const w = start(projektZ([]));
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    expect(w.wartosc.pozycja[0]).toBeCloseTo(10400);
    expect(w.wartosc.pozycja[1]).toBeCloseTo(1500);
    expect(w.wartosc.odchylenie).toBeCloseTo(Math.PI / 2);
    expect(w.wartosc.pochylenie).toBe(0);
  });

  it('bez drogi: bok o normalnej najbliższej lokalnemu −y (także obieg zgodny z zegarem)', () => {
    const ccw = projektZ([], { road: undefined });
    const cw = projektZ([], {
      road: undefined,
      boundary: [...(ccw.site.boundary as [number, number][])].reverse(),
    });
    for (const p of [ccw, cw]) {
      const w = start(p);
      if (!w.ok) throw new Error('start');
      expect(w.wartosc.pozycja[0]).toBeCloseTo(10400);
      expect(w.wartosc.pozycja[1]).toBeCloseTo(1500);
    }
  });

  it('droga na innym boku: start od tego boku', () => {
    const w = start(projektZ([], { road: { edge: 1 } }));
    if (!w.ok) throw new Error('start');
    expect(w.wartosc.pozycja[0]).toBeCloseTo(20800 - 1500);
    expect(w.wartosc.odchylenie).toBeCloseTo(Math.PI);
  });

  it('garaż 1 m od boku drogi: start poza budynkiem', () => {
    const garaz = obiekt({
      ...obiektDomyslny('garage', 'g1', [7400, 1000]),
      size: [6000, 6000],
      rot: 0,
    });
    const p = projektZ([garaz]);
    const w = start(p);
    if (!w.ok) throw new Error('start');
    const [x, y] = w.wartosc.pozycja;
    const wBudynku = x > 7400 && x < 13400 && y > 1000 && y < 7000;
    expect(wBudynku).toBe(false);
    expect(y).toBeGreaterThan(0);
    // Po zmianie projektu pieszy z wnętrza zajętej przeszkody ląduje poza budynkiem.
    const wyprowadzony = wyprowadzZPrzeszkody(
      stan(0, 0),
      projektZ([garaz, { ...garaz, id: 'g2' }]),
      indeksSpaceru(p),
    );
    expect(wyprowadzony.ok).toBe(true);
  });

  it('zajęty środek → następny kandydat na tym samym odsunięciu', () => {
    const drzewo = obiekt({ ...obiektDomyslny('tree', 't', [8900, 0]), size: [3000, 3000] });
    const w = start(projektZ([drzewo]));
    if (!w.ok) throw new Error('start');
    expect(w.wartosc.pozycja[1]).toBeCloseTo(1500);
    expect(w.wartosc.pozycja[0]).toBeCloseTo(20800 * 0.4);
  });

  it('wszystko zajęte → dalsze odsunięcia, a na końcu siatka', () => {
    // Pas ogrodzeń/domów tuż przy drodze: dom 20 m szeroki na wysokości 1–5 m.
    const dom = domZ([], { pos: [0, 900], size: [20800, 4000] });
    const w = start(projektZ([dom]));
    if (!w.ok) throw new Error('start');
    // 1500 i 3000 leżą we wnętrzu domu (y 900–4900) — wnętrze budynku odpada (ADR-024, poprawka E3-04).
    expect(w.wartosc.pozycja[1]).toBe(6000);
    // Siatka: pojedynczy wolny punkt w kominie bez wolnych kandydatów z listy.
    const male = projektZ([], {
      boundary: [
        [0, 0],
        [1200, 0],
        [1200, 1200],
        [0, 1200],
      ],
    });
    const m = start(male);
    expect(m).toEqual({
      ok: true,
      wartosc: { pozycja: [500, 500], odchylenie: Math.PI / 2, pochylenie: 0 },
    });
  });

  it('brak miejsca → błąd z komunikatem', () => {
    const ciasna = projektZ([], {
      boundary: [
        [0, 0],
        [700, 0],
        [700, 700],
        [0, 700],
      ],
    });
    const w = start(ciasna);
    expect(w).toEqual({ ok: false, blad: BLAD_BRAK_MIEJSCA });
  });
});

describe('wyprowadzZPrzeszkody', () => {
  it('wolna pozycja zostaje', () => {
    const p = projektZ([]);
    const s = stan(5000, 5000, 1, 0.2);
    expect(wyprowadzZPrzeszkody(s, p, indeksSpaceru(p))).toEqual({ ok: true, wartosc: s });
  });

  it('pozycja w nowej przeszkodzie → najbliższy wolny punkt, kierunek zostaje', () => {
    const p = projektZ([obiektDomyslny('well', 's', [4000, 4000])]);
    const w = wyprowadzZPrzeszkody(stan(4400, 4400, 1, 0.3), p, indeksSpaceru(p));
    if (!w.ok) throw new Error('wyprowadzenie');
    expect(w.wartosc.odchylenie).toBe(1);
    expect(w.wartosc.pochylenie).toBe(0.3);
    const d = Math.hypot(w.wartosc.pozycja[0] - 4400, w.wartosc.pozycja[1] - 4400);
    expect(d).toBeLessThanOrEqual(5000);
    expect(d).toBeGreaterThan(0);
  });

  it('poza granicą, daleko od wolnego miejsca → start', () => {
    const p = projektZ([]);
    const w = wyprowadzZPrzeszkody(stan(-100000, -100000, 2, 0.4), p, indeksSpaceru(p));
    if (!w.ok) throw new Error('start');
    expect(w.wartosc.pozycja[1]).toBeCloseTo(1500);
    expect(w.wartosc.pochylenie).toBe(0.4);
  });

  it('brak miejsca na działce → błąd', () => {
    const ciasna = projektZ([], {
      boundary: [
        [0, 0],
        [400, 0],
        [400, 400],
        [0, 400],
      ],
    });
    const w = wyprowadzZPrzeszkody(stan(200, 200), ciasna, indeksSpaceru(ciasna));
    expect(w.ok).toBe(false);
  });

  it('promień pieszego jest większy niż near kamery', () => {
    expect(PROMIEN_PIESZEGO / 1000).toBeGreaterThan(0.1);
  });
});

describe('wejscieZKlawiszy', () => {
  it('mapuje kody klawiszy na osie, Shift na bieg', () => {
    const w = (...k: string[]) => wejscieZKlawiszy(new Set(k));
    expect(w()).toEqual(BEZ_WEJSCIA);
    expect(w('KeyW')).toMatchObject({ naprzod: 1 });
    expect(w('ArrowDown')).toMatchObject({ naprzod: -1 });
    expect(w('KeyD', 'KeyW')).toMatchObject({ wbok: 1, naprzod: 1 });
    expect(w('KeyA')).toMatchObject({ wbok: -1 });
    expect(w('ArrowLeft')).toMatchObject({ obrot: 1 });
    expect(w('ArrowRight')).toMatchObject({ obrot: -1 });
    expect(w('KeyW', 'KeyS')).toMatchObject({ naprzod: 0 });
    expect(w('ShiftLeft').bieg).toBe(true);
    expect(w('ShiftRight').bieg).toBe(true);
  });
  it('dodaje joystick', () => {
    expect(wejscieZKlawiszy(new Set(['KeyW']), [0.5, 0.25])).toMatchObject({
      wbok: 0.5,
      naprzod: 1.25,
    });
    expect(wejscieZKlawiszy(new Set())).toEqual(BEZ_WEJSCIA);
    expect(KODY_KLAWISZY_SPACERU.has('KeyW')).toBe(true);
  });
});

describe('SterowanieSpaceru', () => {
  it('zbiera klawisze, joystick i rozglądanie oraz budzi rysowanie', () => {
    const s = new SterowanieSpaceru();
    let pobudzen = 0;
    s.ustawObudzenie(() => pobudzen++);
    s.nacisnij('KeyW');
    s.ustawJoystick(0.5, 0.25);
    expect(s.wejscie()).toMatchObject({ naprzod: 1.25, wbok: 0.5 });
    s.obroc(0.1, -0.2);
    s.obroc(0.1, 0);
    expect(s.pobierzObrot()).toEqual([0.2, -0.2]);
    expect(s.pobierzObrot()).toEqual([0, 0]);
    s.pusc('KeyW');
    expect(s.wejscie().naprzod).toBe(0.25);
    s.nacisnij('KeyD');
    s.zwolnijKlawisze();
    expect(s.wejscie().wbok).toBe(0.5);
    expect(pobudzen).toBe(7);
  });
  it('zeruje wejście i trzyma pieszego; bez funkcji budzącej nic się nie dzieje', () => {
    const s = new SterowanieSpaceru();
    s.nacisnij('KeyA');
    s.ustawJoystick(1, 1);
    s.obroc(1, 1);
    s.zeruj();
    expect(s.wejscie()).toEqual(BEZ_WEJSCIA);
    expect(s.pobierzObrot()).toEqual([0, 0]);
    expect(s.stan).toBeNull();
    const st = stan(1, 2);
    s.ustawStan(st);
    expect(s.stan).toBe(st);
    s.ustawStan(null);
    expect(s.stan).toBeNull();
    s.ustawObudzenie(null);
    s.nacisnij('KeyW');
  });
});
