import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { kameraPoczatkowa } from '@/scena3d/kamera';
import { efektyPoziomu } from '@/scena3d/jakosc';
import {
  azymutKamery,
  dostepnoscRozdzielczosci,
  efektyZdjecia,
  GLEBIA_NAJNIZSZY_POZIOM,
  glebiaDostepna,
  kadrZdjecia,
  LICZBA_UJEC,
  LIMIT_TEKSTURY_DOMYSLNY,
  limitTekstury,
  nazwaPlikuZdjecia,
  NACHYLENIE_PRZELOTU,
  OKRES_PRZELOTU_S,
  parametryGlebi,
  poziomZdjecia,
  pozaPrzelotu,
  przelotZakonczony,
  punktOrbity,
  ROZDZIELCZOSCI,
  rozmiarZdjecia,
  torPrzelotu,
  ujeciaNarozniki,
  WEJSCIE_PRZELOTU_S,
  type RozdzielczoscZdjecia,
} from '@/scena3d/prezentacja';

const [EKRAN, FULL_HD, CZTERY_K] = ROZDZIELCZOSCI as [
  RozdzielczoscZdjecia,
  RozdzielczoscZdjecia,
  RozdzielczoscZdjecia,
];
const OBWIEDNIA = { min: [-10, -24] as [number, number], max: [10, 24] as [number, number] };
const odleglosc3 = (a: readonly number[], b: readonly number[]) =>
  Math.hypot((a[0] ?? 0) - (b[0] ?? 0), (a[1] ?? 0) - (b[1] ?? 0), (a[2] ?? 0) - (b[2] ?? 0));

describe('rozdzielczości zdjęcia (E9-05)', () => {
  it('menu: Ekran, Full HD i 4K z poprawnymi rozmiarami', () => {
    expect(ROZDZIELCZOSCI.map((r) => r.nazwa)).toEqual([
      'Ekran',
      'Full HD (1920×1080)',
      '4K (3840×2160)',
    ]);
    expect(rozmiarZdjecia(FULL_HD, { szerokosc: 10, wysokosc: 10 })).toEqual({
      szerokosc: 1920,
      wysokosc: 1080,
    });
    expect(rozmiarZdjecia(CZTERY_K, { szerokosc: 10, wysokosc: 10 })).toEqual({
      szerokosc: 3840,
      wysokosc: 2160,
    });
  });

  it('„Ekran” bierze rozmiar płótna (zaokrąglony, co najmniej 1 × 1)', () => {
    expect(rozmiarZdjecia(EKRAN, { szerokosc: 832, wysokosc: 640 })).toEqual({
      szerokosc: 832,
      wysokosc: 640,
    });
    expect(rozmiarZdjecia(EKRAN, { szerokosc: 0, wysokosc: 0.2 })).toEqual({
      szerokosc: 1,
      wysokosc: 1,
    });
  });

  it('4K nie na telefonie ani tablecie („za mało pamięci”), Full HD i Ekran tak', () => {
    const ekran = { szerokosc: 800, wysokosc: 600 };
    const telefon = { dotyk: true, maksTekstury: 16384, ekran };
    expect(dostepnoscRozdzielczosci(CZTERY_K, telefon)).toEqual({
      dostepna: false,
      powod: expect.stringContaining('za mało pamięci') as string,
    });
    expect(dostepnoscRozdzielczosci(FULL_HD, telefon)).toEqual({ dostepna: true });
    expect(dostepnoscRozdzielczosci(EKRAN, telefon)).toEqual({ dostepna: true });
    expect(dostepnoscRozdzielczosci(CZTERY_K, { ...telefon, dotyk: false })).toEqual({
      dostepna: true,
    });
  });

  it('żadna rozdzielczość nie przekracza limitu tekstury karty graficznej', () => {
    const ekran = { szerokosc: 800, wysokosc: 600 };
    const wynik = dostepnoscRozdzielczosci(CZTERY_K, { dotyk: false, maksTekstury: 2048, ekran });
    expect(wynik).toEqual({
      dostepna: false,
      powod: expect.stringContaining('2048') as string,
    });
    // „Ekran” większy od limitu też odpada; Full HD mieści się w 2048.
    expect(
      dostepnoscRozdzielczosci(EKRAN, {
        dotyk: false,
        maksTekstury: 2048,
        ekran: { szerokosc: 3000, wysokosc: 100 },
      }).dostepna,
    ).toBe(false);
    expect(
      dostepnoscRozdzielczosci(FULL_HD, { dotyk: false, maksTekstury: 2048, ekran }).dostepna,
    ).toBe(true);
  });
});

describe('limitTekstury', () => {
  it('WebGPU: maxTextureDimension2D urządzenia (ma pierwszeństwo)', () => {
    const gl = { MAX_TEXTURE_SIZE: 1, getParameter: () => 4096 };
    expect(
      limitTekstury({ backend: { device: { limits: { maxTextureDimension2D: 16384 } }, gl } }),
    ).toBe(16384);
  });

  it('WebGL2: MAX_TEXTURE_SIZE kontekstu', () => {
    const gl = { MAX_TEXTURE_SIZE: 3379, getParameter: (n: number) => (n === 3379 ? 8192 : 0) };
    expect(limitTekstury({ backend: { gl } })).toBe(8192);
  });

  it('brak informacji, zła wartość albo wyjątek → limit zachowawczy (mieści 4K)', () => {
    expect(LIMIT_TEKSTURY_DOMYSLNY).toBeGreaterThanOrEqual(3840);
    expect(limitTekstury({})).toBe(LIMIT_TEKSTURY_DOMYSLNY);
    expect(limitTekstury(null)).toBe(LIMIT_TEKSTURY_DOMYSLNY);
    expect(limitTekstury({ backend: { device: { limits: { maxTextureDimension2D: 0 } } } })).toBe(
      LIMIT_TEKSTURY_DOMYSLNY,
    );
    const zero = { MAX_TEXTURE_SIZE: 1, getParameter: () => 'nie liczba' };
    expect(limitTekstury({ backend: { gl: zero } })).toBe(LIMIT_TEKSTURY_DOMYSLNY);
    const rzuca = {
      MAX_TEXTURE_SIZE: 1,
      getParameter: () => {
        throw new Error('kontekst utracony');
      },
    };
    expect(limitTekstury({ backend: { gl: rzuca } })).toBe(LIMIT_TEKSTURY_DOMYSLNY);
  });
});

describe('kadr dopasowany do proporcji zdjęcia', () => {
  it('zdjęcie szersze od ekranu: pole pionowe bez zmian (widok dokłada się po bokach)', () => {
    expect(kadrZdjecia(45, 0.9, 16 / 9)).toBeCloseTo(45, 9);
    expect(kadrZdjecia(45, 16 / 9, 16 / 9)).toBeCloseTo(45, 9);
  });

  it('zdjęcie węższe od ekranu: pole pionowe rośnie, żeby zmieścić szerokość ekranu', () => {
    const nowe = kadrZdjecia(45, 2, 1);
    expect(nowe).toBeGreaterThan(45);
    // Szerokość widoku zostaje: tg(v/2) · proporcja = const.
    const tg = (x: number) => Math.tan((x * Math.PI) / 360);
    expect(tg(nowe) * 1).toBeCloseTo(tg(45) * 2, 9);
  });

  it('własność: kadr z ekranu zawsze mieści się w zdjęciu, a pole nie maleje', () => {
    const tg = (x: number) => Math.tan((x * Math.PI) / 360);
    fc.assert(
      fc.property(
        fc.double({ min: 10, max: 120, noNaN: true }),
        fc.double({ min: 0.2, max: 5, noNaN: true }),
        fc.double({ min: 0.2, max: 5, noNaN: true }),
        (fov, ekran, cel) => {
          const nowe = kadrZdjecia(fov, ekran, cel);
          expect(nowe).toBeGreaterThanOrEqual(fov - 1e-9);
          expect(tg(nowe) * cel).toBeGreaterThanOrEqual(tg(fov) * ekran * (1 - 1e-9));
        },
      ),
    );
  });

  it('nieprawidłowe dane (zero, NaN, nieskończoność) → bez zmiany', () => {
    expect(kadrZdjecia(45, 0, 1.5)).toBe(45);
    expect(kadrZdjecia(45, 1.5, Number.NaN)).toBe(45);
    expect(kadrZdjecia(45, Infinity, 1.5)).toBe(45);
    expect(kadrZdjecia(0, 1.5, 1.5)).toBe(0);
  });
});

describe('nazwa pliku zdjęcia', () => {
  it('planer-dzialka-RRRR-MM-DD-GGMM.png z czasu lokalnego, z zerami', () => {
    expect(nazwaPlikuZdjecia(new Date(2026, 10, 2, 9, 5))).toBe(
      'planer-dzialka-2026-11-02-0905.png',
    );
    expect(nazwaPlikuZdjecia(new Date(2027, 0, 31, 23, 59))).toBe(
      'planer-dzialka-2027-01-31-2359.png',
    );
  });

  it('rok krótszy niż cztery cyfry dostaje zera', () => {
    const d = new Date(2026, 0, 1, 0, 0);
    d.setFullYear(95);
    expect(nazwaPlikuZdjecia(d)).toMatch(/^planer-dzialka-0095-01-01-0000\.png$/);
  });

  it('zawsze pasuje do wzorca', () => {
    fc.assert(
      fc.property(fc.date({ min: new Date(1971, 0, 1), max: new Date(2200, 0, 1) }), (d) => {
        if (Number.isNaN(d.getTime())) return;
        expect(nazwaPlikuZdjecia(d)).toMatch(/^planer-dzialka-\d{4}-\d{2}-\d{2}-\d{4}\.png$/);
      }),
    );
  });
});

describe('efekty zdjęcia (Ultra, jeśli dostępny)', () => {
  it('urządzenie nieograniczone: zawsze łańcuch Ultra, także z niskiego poziomu bieżącego', () => {
    for (const poziom of [0, 1, 2, 3, 4]) {
      expect(poziomZdjecia(poziom, false)).toBe(0);
      expect(efektyZdjecia(poziom, false, false)).toEqual(efektyPoziomu(0, false));
    }
    expect(efektyZdjecia(2, false, false)).toMatchObject({ ssr: true, ssgi: true, aa: 'smaa' });
    // Z głębią ostrości łańcuch Ultra zostaje (głębia jest dodatkiem w `lancuch.ts`).
    expect(efektyZdjecia(2, false, true)).toEqual(efektyPoziomu(0, false));
  });

  it('urządzenie ograniczone: poziom bieżący, czyli rysowanie wprost', () => {
    for (const poziom of [0, 1, 2, 3, 4]) {
      expect(poziomZdjecia(poziom, true)).toBe(poziom);
      expect(efektyZdjecia(poziom, true, false)).toBeNull();
    }
  });

  it('rozmycie tła na urządzeniu ograniczonym: łańcuch tylko z głębią i SMAA — na Ultra i Wysokiej', () => {
    for (const poziom of [0, GLEBIA_NAJNIZSZY_POZIOM]) {
      expect(efektyZdjecia(poziom, true, true)).toEqual({
        ao: 'brak',
        bloom: false,
        aa: 'smaa',
        ssr: false,
        ssgi: false,
        lancuch: true,
      });
    }
    // Poniżej Wysokiej głębia ostrości nie istnieje.
    for (const poziom of [2, 3, 4]) expect(efektyZdjecia(poziom, true, true)).toBeNull();
  });

  it('głębia ostrości: dostępna na Ultra i Wysokiej (poziom zdjęcia), poniżej nie', () => {
    expect(glebiaDostepna(0, true)).toBe(true);
    expect(glebiaDostepna(1, true)).toBe(true);
    expect(glebiaDostepna(2, true)).toBe(false);
    expect(glebiaDostepna(4, true)).toBe(false);
    // Nieograniczone urządzenie robi zdjęcie na Ultra, więc zawsze.
    expect(glebiaDostepna(4, false)).toBe(true);
  });
});

describe('parametry głębi ostrości', () => {
  it('ostrość na odległości celu; plamka rośnie z wysokością obrazu (4K = Full HD)', () => {
    const hd = parametryGlebi(60, 1080);
    expect(hd.ostrosc).toBe(60);
    expect(hd.zakres).toBe(30);
    expect(hd.rozmycie).toBe(10);
    expect(parametryGlebi(60, 2160).rozmycie).toBe(2 * hd.rozmycie);
  });

  it('bliskie cele mają co najmniej 2 m zakresu; zła odległość lub wysokość → wartości domyślne', () => {
    expect(parametryGlebi(1, 1080).zakres).toBe(2);
    expect(parametryGlebi(0, 1080).ostrosc).toBe(1);
    expect(parametryGlebi(Number.NaN, 0)).toEqual({ ostrosc: 1, zakres: 2, rozmycie: 10 });
  });
});

describe('przelot kamery', () => {
  const tor = torPrzelotu(OBWIEDNIA, 45, 1.3);

  it('tor z obwiedni działki: cel = środek, odległość jak w kamerze początkowej, nachylenie 30°', () => {
    const u = kameraPoczatkowa(OBWIEDNIA, 45, 1.3);
    expect(tor.cel).toEqual(u.cel);
    expect(Math.hypot(tor.promien, tor.wysokosc)).toBeCloseTo(odleglosc3(u.pozycja, u.cel), 9);
    expect(Math.atan2(tor.wysokosc, tor.promien)).toBeCloseTo(
      (NACHYLENIE_PRZELOTU * Math.PI) / 180,
      9,
    );
    expect(tor.okresS).toBe(OKRES_PRZELOTU_S);
    expect(OKRES_PRZELOTU_S).toBe(20);
  });

  it('środek obwiedni poza początkiem układu przesuwa cel', () => {
    const t = torPrzelotu({ min: [0, 0], max: [20, 40] }, 45, 1.3);
    expect(t.cel[0]).toBeCloseTo(10, 9);
    expect(t.cel[2]).toBeCloseTo(-20, 9);
  });

  it('azymut: 0 od strony +z, dodatni ku +x', () => {
    expect(azymutKamery([0, 0, 0], [0, 5, 10])).toBe(0);
    expect(azymutKamery([0, 0, 0], [10, 5, 0])).toBeCloseTo(Math.PI / 2, 9);
    expect(azymutKamery([1, 0, 1], [1, 9, 1])).toBe(0);
  });

  it('start bez skoku: w chwili 0 poza równa się pozie bieżącej kamery', () => {
    const start = {
      pozycja: [3, 20, 40] as [number, number, number],
      cel: [1, 0, 2] as [number, number, number],
    };
    const p = pozaPrzelotu(tor, start, 0);
    expect(p.pozycja).toEqual(start.pozycja);
    expect(p.cel).toEqual(start.cel);
  });

  it('po wejściu kamera krąży po orbicie: stała odległość i wysokość, cel = środek', () => {
    const start = {
      pozycja: [3, 20, 40] as [number, number, number],
      cel: [1, 0, 2] as [number, number, number],
    };
    for (const t of [WEJSCIE_PRZELOTU_S, 5, 9.3, 14, OKRES_PRZELOTU_S]) {
      const p = pozaPrzelotu(tor, start, t);
      expect(p.cel).toEqual(tor.cel);
      expect(p.pozycja[1]).toBeCloseTo(tor.wysokosc, 9);
      expect(Math.hypot(p.pozycja[0] - tor.cel[0], p.pozycja[2] - tor.cel[2])).toBeCloseTo(
        tor.promien,
        9,
      );
    }
  });

  it('jedno okrążenie: po okresie kamera wraca na azymut startowy, w połowie jest naprzeciw', () => {
    const start = { pozycja: [30, 20, 10] as [number, number, number], cel: tor.cel };
    const kat0 = azymutKamery(tor.cel, start.pozycja);
    const koniec = pozaPrzelotu(tor, start, OKRES_PRZELOTU_S);
    expect(azymutKamery(tor.cel, koniec.pozycja)).toBeCloseTo(kat0, 9);
    const polowa = pozaPrzelotu(tor, start, OKRES_PRZELOTU_S / 2);
    const kat = azymutKamery(tor.cel, polowa.pozycja);
    expect(Math.abs(Math.abs(kat - kat0) - Math.PI) % (2 * Math.PI)).toBeCloseTo(0, 9);
    expect(przelotZakonczony(tor, OKRES_PRZELOTU_S - 0.01)).toBe(false);
    expect(przelotZakonczony(tor, OKRES_PRZELOTU_S)).toBe(true);
  });

  it('własność: ruch ciągły — krok 1/30 s przesuwa kamerę o niewiele, także podczas wejścia', () => {
    fc.assert(
      fc.property(
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: 2, max: 120, noNaN: true }),
        fc.double({ min: -80, max: 80, noNaN: true }),
        fc.double({ min: 0, max: OKRES_PRZELOTU_S, noNaN: true }),
        (x, y, z, t) => {
          const start = { pozycja: [x, y, z] as [number, number, number], cel: tor.cel };
          const a = pozaPrzelotu(tor, start, t);
          const b = pozaPrzelotu(tor, start, t + 1 / 30);
          // Prędkość = w · prędkość orbity + w' · (orbita − start). Smoothstep 3x² − 2x³ ma największe
          // nachylenie 1,5 (dla x = ½), więc w' ≤ 1,5 / WEJSCIE_PRZELOTU_S.
          const doStartu = Math.hypot(x - tor.cel[0], y - tor.cel[1], z - tor.cel[2]);
          const predkosc =
            (2 * Math.PI * tor.promien) / OKRES_PRZELOTU_S +
            (1.5 * (doStartu + Math.hypot(tor.promien, tor.wysokosc))) / WEJSCIE_PRZELOTU_S;
          expect(odleglosc3(a.pozycja, b.pozycja)).toBeLessThanOrEqual(
            (predkosc / 30) * 1.01 + 1e-9,
          );
        },
      ),
    );
  });

  it('punkt orbity leży na okręgu o promieniu toru i wysokości toru', () => {
    for (const kat of [0, 1, 2.5, -3]) {
      const p = punktOrbity(tor, kat);
      expect(p[1]).toBe(tor.wysokosc);
      expect(Math.hypot(p[0] - tor.cel[0], p[2] - tor.cel[2])).toBeCloseTo(tor.promien, 9);
    }
  });

  it('cztery ujęcia statyczne z narożników: różne, na orbicie, patrzą na środek', () => {
    const ujecia = ujeciaNarozniki(tor);
    expect(ujecia).toHaveLength(LICZBA_UJEC);
    expect(LICZBA_UJEC).toBe(4);
    ujecia.forEach((u, k) => {
      expect(u.cel).toEqual(tor.cel);
      expect(u.pozycja[1]).toBe(tor.wysokosc);
      expect(azymutKamery(tor.cel, u.pozycja)).toBeCloseTo(
        Math.atan2(
          Math.sin(Math.PI / 4 + (k * Math.PI) / 2),
          Math.cos(Math.PI / 4 + (k * Math.PI) / 2),
        ),
        9,
      );
      for (let j = k + 1; j < ujecia.length; j++) {
        expect(odleglosc3(u.pozycja, (ujecia[j] as { pozycja: number[] }).pozycja)).toBeGreaterThan(
          1,
        );
      }
    });
  });
});
