import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import {
  MARGINES_KADRU,
  ustawKadrOdDrogi,
  WYSOKOSC_OCZU_KADRU,
  ZAPAS_ZA_GRANICA_M,
} from '@/scena3d/kamera';
import { konturSvg } from '@/scena3d/PodgladLadowania';
import {
  akcjaZKlawisza,
  KROK_OBROTU_STOPNIE,
  MAKS_KAT_STOPNIE,
  MIN_KAT_STOPNIE,
  MNOZNIK_PRZYBLIZENIA,
  opisAkcji,
  pozaZeSfery,
  wspolrzedneSferyczne,
  zastosujAkcje,
  type AkcjaOrbity,
  type PozaKamery,
} from '@/scena3d/sterowanieOrbity';

const GRANICE = { min: 5, max: 400 };
const rad = (st: number) => (st * Math.PI) / 180;
const poza: PozaKamery = pozaZeSfery([0, 0, 0], 40, rad(40), 0);

describe('akcjaZKlawisza', () => {
  it.each([
    ['ArrowLeft', { typ: 'obrot', azymut: -1, nachylenie: 0 }],
    ['ArrowRight', { typ: 'obrot', azymut: 1, nachylenie: 0 }],
    ['ArrowUp', { typ: 'obrot', azymut: 0, nachylenie: -1 }],
    ['ArrowDown', { typ: 'obrot', azymut: 0, nachylenie: 1 }],
    ['+', { typ: 'zoom', kierunek: 1 }],
    ['=', { typ: 'zoom', kierunek: 1 }],
    ['-', { typ: 'zoom', kierunek: -1 }],
    ['−', { typ: 'zoom', kierunek: -1 }],
    ['_', { typ: 'zoom', kierunek: -1 }],
    ['Home', { typ: 'dopasuj' }],
  ])('klawisz %s', (key, oczekiwana) => {
    expect(akcjaZKlawisza({ key })).toEqual(oczekiwana);
  });

  it.each([
    ['ArrowLeft', { typ: 'przesuw', prawo: -1, przod: 0 }],
    ['ArrowRight', { typ: 'przesuw', prawo: 1, przod: 0 }],
    ['ArrowUp', { typ: 'przesuw', prawo: 0, przod: 1 }],
    ['ArrowDown', { typ: 'przesuw', prawo: 0, przod: -1 }],
  ])('Shift + %s przesuwa', (key, oczekiwana) => {
    expect(akcjaZKlawisza({ key, shiftKey: true })).toEqual(oczekiwana);
  });

  it('klawisze obce i z Ctrl/Alt/Meta nie sterują kamerą', () => {
    expect(akcjaZKlawisza({ key: 'a' })).toBeNull();
    expect(akcjaZKlawisza({ key: 'Tab' })).toBeNull();
    expect(akcjaZKlawisza({ key: '+', ctrlKey: true })).toBeNull();
    expect(akcjaZKlawisza({ key: 'ArrowLeft', altKey: true })).toBeNull();
    expect(akcjaZKlawisza({ key: 'Home', metaKey: true })).toBeNull();
  });
});

describe('zastosujAkcje', () => {
  it('strzałka w prawo zmienia azymut o stały krok, odległość i nachylenie bez zmian', () => {
    const przed = wspolrzedneSferyczne(poza);
    const po = wspolrzedneSferyczne(
      zastosujAkcje(poza, { typ: 'obrot', azymut: 1, nachylenie: 0 }, GRANICE),
    );
    expect(po.azymut - przed.azymut).toBeCloseTo(rad(KROK_OBROTU_STOPNIE), 10);
    expect(po.odleglosc).toBeCloseTo(przed.odleglosc, 10);
    expect(po.nachylenie).toBeCloseTo(przed.nachylenie, 10);
  });

  it('strzałka w lewo cofa obrót w prawo', () => {
    const w = zastosujAkcje(poza, { typ: 'obrot', azymut: 1, nachylenie: 0 }, GRANICE);
    const z = zastosujAkcje(w, { typ: 'obrot', azymut: -1, nachylenie: 0 }, GRANICE);
    expect(z.pozycja[0]).toBeCloseTo(poza.pozycja[0], 9);
    expect(z.pozycja[2]).toBeCloseTo(poza.pozycja[2], 9);
  });

  it('nachylenie jest przycięte do [1°, 85°]', () => {
    let p = poza;
    for (let i = 0; i < 10; i++)
      p = zastosujAkcje(p, { typ: 'obrot', azymut: 0, nachylenie: -1 }, GRANICE);
    expect(wspolrzedneSferyczne(p).nachylenie).toBeCloseTo(rad(MIN_KAT_STOPNIE), 10);
    for (let i = 0; i < 10; i++)
      p = zastosujAkcje(p, { typ: 'obrot', azymut: 0, nachylenie: 1 }, GRANICE);
    expect(wspolrzedneSferyczne(p).nachylenie).toBeCloseTo(rad(MAKS_KAT_STOPNIE), 10);
  });

  it('przybliżenie mnoży odległość przez 0,8, oddalenie dzieli; granice są przycięte', () => {
    const bliziej = zastosujAkcje(poza, { typ: 'zoom', kierunek: 1 }, GRANICE);
    expect(wspolrzedneSferyczne(bliziej).odleglosc).toBeCloseTo(40 * MNOZNIK_PRZYBLIZENIA, 9);
    const dalej = zastosujAkcje(poza, { typ: 'zoom', kierunek: -1 }, GRANICE);
    expect(wspolrzedneSferyczne(dalej).odleglosc).toBeCloseTo(40 / MNOZNIK_PRZYBLIZENIA, 9);
    let p = poza;
    for (let i = 0; i < 40; i++) p = zastosujAkcje(p, { typ: 'zoom', kierunek: 1 }, GRANICE);
    expect(wspolrzedneSferyczne(p).odleglosc).toBeCloseTo(GRANICE.min, 9);
    for (let i = 0; i < 60; i++) p = zastosujAkcje(p, { typ: 'zoom', kierunek: -1 }, GRANICE);
    expect(wspolrzedneSferyczne(p).odleglosc).toBeCloseTo(GRANICE.max, 9);
  });

  it('przesuw przenosi kamerę i cel razem, o 10 % odległości, po terenie', () => {
    // Kamera na +z patrzy w −z: „prawo” to +x, „przód” to −z.
    const prawo = zastosujAkcje(poza, { typ: 'przesuw', prawo: 1, przod: 0 }, GRANICE);
    expect(prawo.cel[0]).toBeCloseTo(4, 9);
    expect(prawo.cel[2]).toBeCloseTo(0, 9);
    expect(prawo.pozycja[0] - poza.pozycja[0]).toBeCloseTo(4, 9);
    expect(prawo.pozycja[1]).toBe(poza.pozycja[1]);
    const przod = zastosujAkcje(poza, { typ: 'przesuw', prawo: 0, przod: 1 }, GRANICE);
    expect(przod.cel[2]).toBeCloseTo(-4, 9);
    expect(przod.cel[1]).toBe(0);
  });

  it('przesuw uwzględnia azymut (kamera na +x: przód to −x)', () => {
    const z = pozaZeSfery([0, 0, 0], 40, rad(40), rad(90));
    const przod = zastosujAkcje(z, { typ: 'przesuw', prawo: 0, przod: 1 }, GRANICE);
    expect(przod.cel[0]).toBeCloseTo(-4, 9);
    expect(przod.cel[2]).toBeCloseTo(0, 9);
  });

  it('„Z góry” i „Z boku” ustawiają nachylenie i zachowują azymut oraz odległość', () => {
    const z = pozaZeSfery([1, 0, 2], 30, rad(50), rad(70));
    const gora = wspolrzedneSferyczne(zastosujAkcje(z, { typ: 'widok', widok: 'gora' }, GRANICE));
    const bok = wspolrzedneSferyczne(zastosujAkcje(z, { typ: 'widok', widok: 'bok' }, GRANICE));
    expect(gora.nachylenie).toBeCloseTo(rad(2), 10);
    expect(bok.nachylenie).toBeCloseTo(rad(80), 10);
    expect(bok.azymut).toBeCloseTo(rad(70), 10);
    expect(bok.odleglosc).toBeCloseTo(30, 9);
  });

  it('„dopasuj” zwraca pozę bez zmian; kamera w celu nie daje NaN', () => {
    expect(zastosujAkcje(poza, { typ: 'dopasuj' }, GRANICE)).toBe(poza);
    const w = zastosujAkcje(
      { pozycja: [1, 1, 1], cel: [1, 1, 1] },
      { typ: 'obrot', azymut: 1, nachylenie: 0 },
      GRANICE,
    );
    expect(w.pozycja.every(Number.isFinite)).toBe(true);
  });
});

describe('opisAkcji', () => {
  it.each<[AkcjaOrbity, string]>([
    [{ typ: 'obrot', azymut: 1, nachylenie: 0 }, 'Obrócono w prawo'],
    [{ typ: 'obrot', azymut: -1, nachylenie: 0 }, 'Obrócono w lewo'],
    [{ typ: 'obrot', azymut: 0, nachylenie: -1 }, 'Podniesiono kamerę'],
    [{ typ: 'obrot', azymut: 0, nachylenie: 1 }, 'Obniżono kamerę'],
    [{ typ: 'zoom', kierunek: 1 }, 'Przybliżono'],
    [{ typ: 'zoom', kierunek: -1 }, 'Oddalono'],
    [{ typ: 'przesuw', prawo: 1, przod: 0 }, 'Przesunięto w prawo'],
    [{ typ: 'przesuw', prawo: -1, przod: 0 }, 'Przesunięto w lewo'],
    [{ typ: 'przesuw', prawo: 0, przod: 1 }, 'Przesunięto do przodu'],
    [{ typ: 'przesuw', prawo: 0, przod: -1 }, 'Przesunięto do tyłu'],
    [{ typ: 'dopasuj' }, 'Dopasowano widok do działki'],
    [{ typ: 'widok', widok: 'gora' }, 'Widok z góry'],
    [{ typ: 'widok', widok: 'bok' }, 'Widok z boku'],
  ])('%j → %s', (akcja, opis) => {
    expect(opisAkcji(akcja)).toBe(opis);
  });
});

describe('ustawKadrOdDrogi', () => {
  // Działka 20 × 30 m (mm), bok 0 (od [0,0] do [20000,0]) to południe (y mniejsze) przy drodze.
  const site = (
    edge?: number,
    boundary = [
      [0, 0],
      [20000, 0],
      [20000, 30000],
      [0, 30000],
    ],
    objects: unknown[] = [],
  ) =>
    ({
      site: { boundary, ...(edge === undefined ? {} : { road: { edge } }) },
      objects,
    }) as never;

  it('brak drogi → null', () => {
    expect(ustawKadrOdDrogi(site())).toBeNull();
  });

  it('bok spoza listy albo zdegenerowany → null', () => {
    expect(ustawKadrOdDrogi(site(9))).toBeNull();
    expect(
      ustawKadrOdDrogi(
        site(0, [
          [0, 0],
          [0, 0],
          [0, 30000],
          [10, 30000],
        ]),
      ),
    ).toBeNull();
  });

  it('kamera na 1,6 m za bokiem drogi, patrzy na środek działki', () => {
    const k = ustawKadrOdDrogi(site(0));
    expect(k).not.toBeNull();
    if (!k) return;
    expect(k.pozycja[1]).toBe(WYSOKOSC_OCZU_KADRU);
    // Środek sceny = środek działki (10, 15) m; bok drogi y = 0 → z = +15 w scenie; kamera 2 m dalej.
    expect(k.pozycja[0]).toBeCloseTo(0, 9);
    expect(k.pozycja[2]).toBeCloseTo(17, 9);
    // Cel na ziemi, w stronę środka (−z), nie dalej niż 1,6·tan(84°).
    expect(k.cel[1]).toBe(0);
    expect(k.cel[0]).toBeCloseTo(0, 9);
    expect(k.cel[2]).toBeLessThan(k.pozycja[2]);
    const poziomo = Math.hypot(k.cel[0] - k.pozycja[0], k.cel[2] - k.pozycja[2]);
    expect(poziomo).toBeLessThanOrEqual(1.6 * Math.tan(rad(84)) + 1e-9);
    // Nachylenie względem celu w granicach orbity (85°).
    const s = wspolrzedneSferyczne(k);
    expect(s.nachylenie).toBeLessThanOrEqual(rad(MAKS_KAT_STOPNIE));
    expect(s.odleglosc).toBeGreaterThanOrEqual(k.minOdleglosc);
    expect(k.maxOdleglosc).toBeGreaterThan(s.odleglosc);
  });

  it('niezależnie od kolejności wierzchołków kamera stoi na zewnątrz działki', () => {
    // Obieg odwrócony: bok 0 biegnie z [0,0] do [0,30000] (zachodni).
    const k = ustawKadrOdDrogi(
      site(0, [
        [0, 0],
        [0, 30000],
        [20000, 30000],
        [20000, 0],
      ]),
    );
    expect(k).not.toBeNull();
    if (!k) return;
    expect(k.pozycja[0]).toBeCloseTo(-12, 9);
    expect(k.cel[0]).toBeGreaterThan(k.pozycja[0]);
  });

  it('płytka działka: cel nie bliżej niż minimalna odległość', () => {
    const k = ustawKadrOdDrogi(
      site(0, [
        [0, 0],
        [2000, 0],
        [2000, 1000],
        [0, 1000],
      ]),
    );
    expect(k).not.toBeNull();
    if (!k) return;
    expect(wspolrzedneSferyczne(k).odleglosc).toBeGreaterThanOrEqual(k.minOdleglosc);
  });
});

describe('ustawKadrOdDrogi z domem (E23-21)', () => {
  const BOUNDARY = [
    [0, 0],
    [20000, 0],
    [20000, 30000],
    [0, 30000],
  ];
  // Dom 10 × 8 m, dach dwuspadowy 30°, ściany 2,6 m, 6 m od drogi (y = 0, południe).
  const dom = (pos = [5000, 6000]) => ({
    id: 'dom',
    type: 'house',
    pos,
    rot: 0,
    size: [10000, 8000],
    height: 2600,
    roof: { type: 'gable', ridge: 'x', pitch: 3000, overhang: 500 },
    walls: [],
    wallThickness: 300,
    floors: [],
  });
  const projekt = (objects: unknown[]) =>
    ({ site: { boundary: BOUNDARY, road: { edge: 0 } }, objects }) as never;

  /** Niezależny rachunek: rzut narożników bryły przez prawdziwą kamerę Three.js. */
  function wspolrzedneEkranu(
    k: { pozycja: number[]; cel: number[] },
    proporcja: number,
  ): { x: number; y: number }[] {
    const kam = new PerspectiveCamera(45, proporcja, 0.1, 2000);
    kam.position.set(k.pozycja[0] as number, k.pozycja[1] as number, k.pozycja[2] as number);
    kam.lookAt(k.cel[0] as number, k.cel[1] as number, k.cel[2] as number);
    kam.updateMatrixWorld();
    // Środek sceny = środek działki (10, 15) m; narożniki domu (5…15, 6…14) m, wysokość do kalenicy + dach.
    // Ściany (0 … 2,6 m), okap z nawisem 0,5 m (2,6 − 0,5·tan30° + 0,2 m pokrycia) i kalenica nad środkiem.
    const kalenica = 2.6 + Math.tan(rad(30)) * 4 + 0.2;
    const okap = 2.6 - Math.tan(rad(30)) * 0.5 + 0.2;
    const pts: Vector3[] = [];
    for (const x of [-5, 5])
      for (const y of [-9, -1]) for (const h of [0, 2.6]) pts.push(new Vector3(x, h, -y));
    for (const x of [-5.5, 5.5]) for (const y of [-9.5, -0.5]) pts.push(new Vector3(x, okap, -y));
    for (const x of [-5.5, 5.5]) pts.push(new Vector3(x, kalenica, 5));
    return pts.map((p) => {
      const q = p.project(kam);
      return { x: q.x, y: q.y };
    });
  }

  it.each([
    ['16:9', 16 / 9],
    ['9:19,5 (telefon pionowo)', 9 / 19.5],
    ['kwadrat', 1],
  ])('cała bryła domu mieści się w kadrze (%s)', (_nazwa, proporcja) => {
    const k = ustawKadrOdDrogi(projekt([dom()]), 45, proporcja);
    expect(k).not.toBeNull();
    if (!k) return;
    for (const p of wspolrzedneEkranu(k, proporcja)) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.y)).toBeLessThanOrEqual(1);
    }
  });

  it('wąski ekran odsuwa kamerę dalej niż szeroki', () => {
    const szeroki = ustawKadrOdDrogi(projekt([dom()]), 45, 16 / 9);
    const waski = ustawKadrOdDrogi(projekt([dom()]), 45, 9 / 19.5);
    expect(waski?.pozycja[2]).toBeGreaterThan(szeroki?.pozycja[2] as number);
  });

  it('kamera na wysokości oczu, po stronie drogi, na osi domu', () => {
    const k = ustawKadrOdDrogi(projekt([dom()]), 45, 16 / 9);
    if (!k) throw new Error('brak kadru');
    expect(k.pozycja[1]).toBe(WYSOKOSC_OCZU_KADRU);
    // dom wyśrodkowany: x domu = 0 w scenie; droga na południu → z > środek domu (z = 0)
    expect(k.pozycja[0]).toBeCloseTo(0, 9);
    expect(k.pozycja[2]).toBeGreaterThan(4);
    expect(k.cel[2]).toBeLessThan(k.pozycja[2]);
    // kamera dalej niż przód domu, ale w zapasie za granicą działki (z = +15)
    expect(k.pozycja[2]).toBeLessThanOrEqual(15 + ZAPAS_ZA_GRANICA_M + 1e-9);
    expect(wspolrzedneSferyczne(k).nachylenie).toBeLessThanOrEqual(rad(MAKS_KAT_STOPNIE));
  });

  it('dom ma margines: obwiednia zajmuje najwyżej 90 % połowy kadru (+ krok 0,25 m)', () => {
    const k = ustawKadrOdDrogi(projekt([dom()]), 45, 16 / 9);
    if (!k) throw new Error('brak kadru');
    const p = wspolrzedneEkranu(k, 16 / 9);
    const maks = Math.max(...p.map((q) => Math.max(Math.abs(q.x), Math.abs(q.y))));
    expect(maks).toBeLessThanOrEqual(MARGINES_KADRU + 1e-9);
    expect(maks).toBeGreaterThan(0.6);
    // u góry kadru zostaje wolne miejsce na niebo
    expect(Math.max(...p.map((q) => q.y))).toBeLessThan(MARGINES_KADRU + 1e-9);
  });

  it('droga od innej strony: kamera po tej samej stronie co droga', () => {
    // Bok 1 (wschód): kamera na x > środek domu.
    const k = ustawKadrOdDrogi(
      { site: { boundary: BOUNDARY, road: { edge: 1 } }, objects: [dom()] } as never,
      45,
      16 / 9,
    );
    if (!k) throw new Error('brak kadru');
    expect(k.pozycja[0]).toBeGreaterThan(5);
    expect(k.cel[0]).toBeLessThan(k.pozycja[0]);
  });

  it('dom poza osią działki: kamera na osi domu', () => {
    const k = ustawKadrOdDrogi(projekt([dom([1000, 6000])]), 45, 16 / 9);
    if (!k) throw new Error('brak kadru');
    // środek domu x = 6 m → w scenie −4 m
    expect(k.pozycja[0]).toBeCloseTo(-4, 9);
  });
});

describe('konturSvg', () => {
  it('za mało punktów → null', () => {
    expect(
      konturSvg([
        [0, 0],
        [1, 1],
      ]),
    ).toBeNull();
  });

  it('odwraca oś y (północ u góry) i dodaje margines', () => {
    const k = konturSvg([
      [0, 0],
      [10, 0],
      [10, 20],
    ]);
    expect(k?.punkty).toBe('0,0 10,0 10,-20');
    expect(k?.ramka).toBe('-1.6 -21.6 13.2 23.2');
  });
});
