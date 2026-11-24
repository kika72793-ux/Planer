import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { czyOdcinkiSiePrzecinaja, type Punkt } from '@/geometria/odcinki';
import { czyProsty, obwiednia, polozeniePunktu, type Wielokat } from '@/geometria/wielokat';
import { dopasuj, ekranNaSwiat, swiatNaEkran, type Kamera } from '@/widok2d/kamera';
import {
  katyNaroznikow,
  nakladkiRzutu,
  ODSUNIECIE_WYMIARU,
  odcinekPrzecinaProstokat,
  opisyRzutu,
  prostokatyNachodza,
  wymiaryBokow,
} from '@/widok2d/wymiary';

const R = { szerokosc: 800, wysokosc: 600 };
const DEMO: Wielokat = [
  [0, 0],
  [20_800, 0],
  [20_800, 48_100],
  [0, 48_100],
];
const L: Wielokat = [
  [0, 0],
  [20_000, 0],
  [20_000, 10_000],
  [10_000, 10_000],
  [10_000, 30_000],
  [0, 30_000],
];
const KAMERA = dopasuj({ min: [0, 0], max: [20_800, 48_100] }, R);

describe('wymiaryBokow', () => {
  it('działka demo: etykiety z dokładnością 0,01 m', () => {
    expect(wymiaryBokow(DEMO, KAMERA, R).map((w) => w.etykieta)).toEqual([
      '20,80 m',
      '48,10 m',
      '20,80 m',
      '48,10 m',
    ]);
  });

  it('bok ukośny: długość z Pitagorasa, zaokrąglona do 1 cm', () => {
    const trojkat: Wielokat = [
      [0, 0],
      [3001, 0],
      [0, 4002],
    ];
    const [, przeciwprostokatna] = wymiaryBokow(trojkat, KAMERA, R);
    expect(przeciwprostokatna?.dlugosc).toBeCloseTo(Math.hypot(3001, 4002), 9);
    expect(przeciwprostokatna?.etykieta).toBe('5,00 m');
  });

  it.each([
    ['przeciwnie do zegara', DEMO],
    ['zgodnie z zegarem', [...DEMO].reverse()],
  ])('linie wymiarowe leżą na zewnątrz działki (%s)', (_, w) => {
    for (const wymiar of wymiaryBokow(w, KAMERA, R)) {
      const swiat = ekranNaSwiat(KAMERA, R, wymiar.srodek);
      expect(polozeniePunktu(swiat, w)).toBe('na-zewnatrz');
    }
  });

  it('linia wymiarowa jest równoległa do boku, w stałej odległości na ekranie', () => {
    const [dol] = wymiaryBokow(DEMO, KAMERA, R);
    const [, yBoku] = swiatNaEkran(KAMERA, R, [0, 0]);
    expect(dol?.od[1]).toBeCloseTo(yBoku + ODSUNIECIE_WYMIARU, 9);
    expect(dol?.do[1]).toBeCloseTo(yBoku + ODSUNIECIE_WYMIARU, 9);
  });

  it('tekst nigdy do góry nogami: obrót w (−90°, 90°]', () => {
    const osmiokat: Punkt[] = Array.from({ length: 8 }, (_, i) => [
      Math.round(10_000 * Math.cos((i * Math.PI) / 4)),
      Math.round(10_000 * Math.sin((i * Math.PI) / 4)),
    ]);
    for (const w of [osmiokat, [...osmiokat].reverse()]) {
      for (const { obrot } of wymiaryBokow(w, KAMERA, R)) {
        expect(obrot).toBeGreaterThan(-90);
        expect(obrot).toBeLessThanOrEqual(90);
      }
    }
  });

  it('etykieta ukryta, gdy bok na ekranie jest krótszy niż tekst', () => {
    const daleko = { ...KAMERA, skala: KAMERA.skala / 20 };
    expect(wymiaryBokow(DEMO, KAMERA, R).every((w) => w.widoczna)).toBe(true);
    expect(wymiaryBokow(DEMO, daleko, R).some((w) => w.widoczna)).toBe(false);
  });
});

describe('katyNaroznikow', () => {
  it('prostokąt: 90° w każdym narożniku, opis wewnątrz działki', () => {
    const katy = katyNaroznikow(DEMO, KAMERA, R);
    expect(katy.map((k) => k.etykieta)).toEqual(['90°', '90°', '90°', '90°']);
    for (const k of katy) {
      expect(polozeniePunktu(ekranNaSwiat(KAMERA, R, k.pozycja), DEMO)).toBe('wewnatrz');
    }
  });

  it('opis kąta ukryty, gdy sąsiedni bok na ekranie jest za krótki', () => {
    const daleko = { ...KAMERA, skala: KAMERA.skala / 20 };
    expect(katyNaroznikow(DEMO, KAMERA, R).every((k) => k.widoczna)).toBe(true);
    expect(katyNaroznikow(DEMO, daleko, R).some((k) => k.widoczna)).toBe(false);
  });

  it('L i odwrócone L: kąt wklęsły 270°, wszystkie opisy wewnątrz', () => {
    const k = dopasuj({ min: [0, 0], max: [20_000, 30_000] }, R);
    for (const w of [L, [...L].reverse()]) {
      const katy = katyNaroznikow(w, k, R);
      expect(katy.map((x) => x.etykieta).sort()).toEqual([
        '270°',
        '90°',
        '90°',
        '90°',
        '90°',
        '90°',
      ]);
      for (const x of katy) {
        expect(polozeniePunktu(ekranNaSwiat(k, R, x.pozycja), w)).toBe('wewnatrz');
      }
    }
  });

  it('wierzchołek współliniowy: 180°, opis wewnątrz', () => {
    const w: Wielokat = [[0, 0], [10_400, 0], ...DEMO.slice(1)];
    const katy = katyNaroznikow(w, KAMERA, R);
    expect(katy[1]?.etykieta).toBe('180°');
    expect(polozeniePunktu(ekranNaSwiat(KAMERA, R, katy[1]?.pozycja ?? [0, 0]), w)).toBe(
      'wewnatrz',
    );
  });
});

describe('etykiety nie nachodzą na linie ani na siebie (recenzja 4)', () => {
  /** Nakładki rzutu przy podziałce 120 px (strzałka północy, podziałka, przyciski). */
  const NAKLADKI_R = nakladkiRzutu(R, 120);

  /** Lista naruszeń zasady dla danej działki i kamery. */
  function naruszenia(w: Wielokat, k: Kamera): string[] {
    const { wymiary, katy } = opisyRzutu(w, k, R, NAKLADKI_R);
    const ekran = w.map((p) => swiatNaEkran(k, R, p));
    const bokiEkranu = ekran.map((p, i) => [p, ekran[(i + 1) % ekran.length] as Punkt] as const);
    const etykiety = [
      ...wymiary
        .filter((x) => x.widoczna)
        .map((x) => ({ opis: `wymiar ${x.indeks}`, p: x.prostokat })),
      ...katy.filter((x) => x.widoczna).map((x) => ({ opis: `kąt ${x.indeks}`, p: x.prostokat })),
    ];
    const linie = wymiary.filter((x) => x.liniaWidoczna);
    const bledy: string[] = [];
    for (const e of etykiety) {
      // 5. recenzja (D2, W6): cała etykieta w widoku i poza nakładkami.
      if (!e.p.every(([x, y]) => x >= 0 && y >= 0 && x <= R.szerokosc && y <= R.wysokosc)) {
        bledy.push(`${e.opis} poza widokiem`);
      }
      NAKLADKI_R.forEach((n, i) => {
        if (prostokatyNachodza(e.p, n)) bledy.push(`${e.opis} × nakładka ${i}`);
      });
      bokiEkranu.forEach(([a, b], i) => {
        if (odcinekPrzecinaProstokat(a, b, e.p)) bledy.push(`${e.opis} × bok ${i}`);
      });
      linie.forEach((l) => {
        if (e.opis !== `wymiar ${l.indeks}` && odcinekPrzecinaProstokat(l.od, l.do, e.p)) {
          bledy.push(`${e.opis} × linia wymiarowa ${l.indeks}`);
        }
      });
    }
    etykiety.forEach((e, i) =>
      etykiety.slice(i + 1).forEach((f) => {
        if (prostokatyNachodza(e.p, f.p)) bledy.push(`${e.opis} × ${f.opis}`);
      }),
    );
    for (const l of linie) {
      bokiEkranu.forEach(([a, b], i) => {
        if (i !== l.indeks && czyOdcinkiSiePrzecinaja(l.od, l.do, a, b)) {
          bledy.push(`linia wymiarowa ${l.indeks} × bok ${i}`);
        }
      });
    }
    return bledy;
  }

  const dopasowana = (w: Wielokat) => dopasuj(obwiednia(w), R);

  it.each([10, 15, 20, 30])('trójkąt z kątem %i°: opis kąta nie nachodzi na ramiona', (stopnie) => {
    const w: Wielokat = [
      [0, 0],
      [30_000, 0],
      [0, Math.round(30_000 * Math.tan((stopnie * Math.PI) / 180))],
    ];
    expect(naruszenia(w, dopasowana(w))).toEqual([]);
  });

  it('działka „U” z wąskim wcięciem (2 m): bez nachodzenia; etykiety ścian wcięcia ukryte', () => {
    const u: Wielokat = [
      [0, 0],
      [30_000, 0],
      [30_000, 30_000],
      [16_000, 30_000],
      [16_000, 10_000],
      [14_000, 10_000],
      [14_000, 30_000],
      [0, 30_000],
    ];
    const k = dopasowana(u);
    expect(naruszenia(u, k)).toEqual([]);
    const { wymiary } = opisyRzutu(u, k, R);
    expect(wymiary[3]?.widoczna).toBe(false);
    expect(wymiary[5]?.widoczna).toBe(false);
    expect(wymiary[0]?.widoczna).toBe(true);
  });

  // Wielokąt gwiaździsty (zawsze prosty, często wklęsły i z ostrymi kątami), w obu obiegach.
  const gwiazda = (promienie: number[], zgodnie: boolean): Wielokat => {
    const w: Punkt[] = promienie.map((r, i) => {
      const kat = (2 * Math.PI * i) / promienie.length;
      return [Math.round(r * Math.cos(kat)), Math.round(r * Math.sin(kat))];
    });
    return zgodnie ? w.reverse() : w;
  };
  const promienie = fc.array(fc.integer({ min: 3000, max: 30_000 }), {
    minLength: 3,
    maxLength: 9,
  });

  it('własność: losowe działki (oba obiegi) i przybliżenia — żadnych kolizji', () => {
    fc.assert(
      fc.property(
        promienie,
        fc.boolean(),
        fc.double({ min: 0.5, max: 8, noNaN: true }),
        (r, zgodnie, przyblizenie) => {
          const w = gwiazda(r, zgodnie);
          if (!czyProsty(w)) return;
          const k0 = dopasowana(w);
          const k = { ...k0, skala: k0.skala * przyblizenie };
          expect(naruszenia(w, k)).toEqual([]);
        },
      ),
      { numRuns: 300 },
    );
  });

  it('własność: w dopasowanym widoku widać co najmniej jeden wymiar', () => {
    fc.assert(
      fc.property(promienie, fc.boolean(), (r, zgodnie) => {
        const w = gwiazda(r, zgodnie);
        if (!czyProsty(w)) return;
        const { wymiary } = opisyRzutu(w, dopasowana(w), R, NAKLADKI_R);
        expect(wymiary.some((x) => x.widoczna)).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('etykieta nachodząca na przeszkodę (nakładkę) jest ukrywana', () => {
    // Przeszkoda dokładnie w miejscu etykiety prawego boku.
    const k = dopasuj(obwiednia(DEMO), R);
    const bez = opisyRzutu(DEMO, k, R);
    const przeszkoda: Punkt[][] = [bez.wymiary[1]?.prostokat ?? []];
    const z = opisyRzutu(DEMO, k, R, przeszkoda);
    expect(bez.wymiary[1]?.widoczna).toBe(true);
    expect(z.wymiary[1]?.widoczna).toBe(false);
  });

  it('etykieta częściowo poza widokiem jest ukrywana', () => {
    // Prawy bok demo przy krawędzi ekranu: etykieta wystaje poza prawą krawędź.
    const k0 = dopasuj(obwiednia(DEMO), R);
    const prawy = swiatNaEkran(k0, R, [20_800, 0])[0];
    const k = {
      ...k0,
      srodek: [k0.srodek[0] + (prawy - R.szerokosc + 20) / k0.skala, k0.srodek[1]] as Punkt,
    };
    const w = opisyRzutu(DEMO, k, R).wymiary[1];
    expect(w?.prostokat.some(([x]) => x > R.szerokosc)).toBe(true);
    expect(w?.widoczna).toBe(false);
  });

  it('jedno zaokrąglenie: bok 12 004,509 mm to „12,00 m”', () => {
    const w: Wielokat = [
      [0, 0],
      [12_000, 329],
      [0, 10_000],
    ];
    expect(opisyRzutu(w, dopasowana(w), R).wymiary[0]?.etykieta).toBe('12,00 m');
  });

  it('etykieta na środku widocznej części linii wymiarowej', () => {
    const k = { srodek: [2000, 0] as Punkt, skala: 1 };
    const [dol] = opisyRzutu(DEMO, k, R).wymiary;
    // Widać x od 1600 do 2400 mm; dolny bok (0…20 800) przechodzi przez cały widok, więc
    // etykieta stoi na środku ekranu, a nie na środku boku (10 400 mm, daleko poza widokiem).
    expect(dol?.srodek[0]).toBeCloseTo(R.szerokosc / 2, 6);
    expect(swiatNaEkran(k, R, [10_400, 0])[0]).toBeGreaterThan(R.szerokosc);
  });
});

// E2-07: etykiety granicy omijają linie obiektów (otwarta sprawa z E2-04).
describe('etykiety granicy a linie obiektów', () => {
  it('podjazd wychodzący do drogi pod etykietą dolnego boku — etykieta ukryta', () => {
    const k = dopasuj(obwiednia(DEMO), R);
    const bez = opisyRzutu(DEMO, k, R).wymiary[0];
    expect(bez?.widoczna).toBe(true);
    // Podjazd x 9–12 m, y od −4 m do 2 m: jego boki przechodzą przez etykietę „20,80 m”.
    const naEkran = (p: Punkt) => swiatNaEkran(k, R, p);
    const podjazd: Punkt[] = [
      [9000, -4000],
      [12_000, -4000],
      [12_000, 2000],
      [9000, 2000],
    ];
    const odcinki = podjazd.map((p, i): [Punkt, Punkt] => [
      naEkran(p),
      naEkran(podjazd[(i + 1) % 4] as Punkt),
    ]);
    expect(odcinki.some(([a, b]) => odcinekPrzecinaProstokat(a, b, bez?.prostokat ?? []))).toBe(
      true,
    );
    const z = opisyRzutu(DEMO, k, R, [], odcinki).wymiary[0];
    expect(z?.widoczna).toBe(false);
    // Inne etykiety bez zmian (prawy bok nie styka się z podjazdem).
    expect(z && opisyRzutu(DEMO, k, R, [], odcinki).wymiary[1]?.widoczna).toBe(
      opisyRzutu(DEMO, k, R).wymiary[1]?.widoczna,
    );
  });
});
