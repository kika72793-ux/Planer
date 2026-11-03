import { describe, expect, it } from 'vitest';
import {
  dostepnoscFotorealizmu,
  FOTOREALIZM_WLACZONA,
  kafelki,
  kolejnaLiczbaKafelkow,
  MAKS_PIKSELI,
  materialFoto,
  MIN_SZORSTKOSC,
  natezenieNieba,
  ograniczRozmiar,
  opisPostepu,
  parametryTestowe,
  polacz,
  PRZEZROCZYSTOSC_SZKLA,
  rozmiarFoto,
  trojkatyWgRodzaju,
  ulamekPostepu,
  zbierzTrojkaty,
} from '@/scena3d/fotorealizm';
import { indeksRodzaju, LICZBA_RODZAJOW, RODZAJE } from '@/scena3d/grafika/powierzchnie';

describe('fotorealizm (E9-07) — dostępność i rozmiary', () => {
  it('wyłącznik modułu jest włączony', () => {
    expect(FOTOREALIZM_WLACZONA).toBe(true);
  });

  it('telefon i tablet dostają powód zamiast opcji', () => {
    expect(dostepnoscFotorealizmu({ dotyk: true, maksTekstury: 16384 })).toEqual({
      dostepna: false,
      powod: 'tylko na komputerze',
    });
  });

  it('komputer z małymi teksturami dostaje powód, z dużymi jest dostępny', () => {
    const maly = dostepnoscFotorealizmu({ dotyk: false, maksTekstury: 1024 });
    expect(maly.dostepna).toBe(false);
    expect(dostepnoscFotorealizmu({ dotyk: false, maksTekstury: 4096 })).toEqual({
      dostepna: true,
    });
  });

  it('rozmiar do Full HD zachowuje proporcje, mniejsze zostają', () => {
    expect(ograniczRozmiar({ szerokosc: 1280, wysokosc: 720 })).toEqual({
      szerokosc: 1280,
      wysokosc: 720,
    });
    const duzy = ograniczRozmiar({ szerokosc: 3840, wysokosc: 2160 });
    expect(duzy.szerokosc * duzy.wysokosc).toBeLessThanOrEqual(MAKS_PIKSELI);
    expect(Math.abs(duzy.szerokosc / duzy.wysokosc - 16 / 9)).toBeLessThan(0.01);
    expect(ograniczRozmiar({ szerokosc: 0.2, wysokosc: 0 })).toEqual({
      szerokosc: 1,
      wysokosc: 1,
    });
  });

  it('rozmiarFoto: ekran, Full HD i parametr testowy', () => {
    const ekran = { szerokosc: 2560, wysokosc: 1440 };
    const e = rozmiarFoto('ekran', ekran);
    expect(e.szerokosc * e.wysokosc).toBeLessThanOrEqual(MAKS_PIKSELI);
    expect(rozmiarFoto('fullhd', ekran)).toEqual({ szerokosc: 1920, wysokosc: 1080 });
    expect(rozmiarFoto('fullhd', ekran, { szerokosc: 320, wysokosc: 180, probki: 4 })).toEqual({
      szerokosc: 320,
      wysokosc: 180,
    });
  });

  it('parametr adresu ?fotorealizm=SZERxWYSxPROBKI', () => {
    expect(parametryTestowe('?fotorealizm=320x180x4')).toEqual({
      szerokosc: 320,
      wysokosc: 180,
      probki: 4,
    });
    expect(parametryTestowe('')).toBeNull();
    expect(parametryTestowe('?fotorealizm=320x180')).toBeNull();
    expect(parametryTestowe('?fotorealizm=abc')).toBeNull();
    expect(parametryTestowe('?fotorealizm=8x180x4')).toBeNull();
    expect(parametryTestowe('?fotorealizm=4000x180x4')).toBeNull();
    expect(parametryTestowe('?fotorealizm=320x180x0')).toBeNull();
    expect(parametryTestowe('?fotorealizm=320x180x5000')).toBeNull();
  });
});

describe('fotorealizm (E9-07) — pętla próbek', () => {
  it('kafelki rosną z rozmiarem obrazu i mają granice', () => {
    expect(kafelki({ szerokosc: 320, wysokosc: 180 })).toBe(1);
    expect(kafelki({ szerokosc: 1920, wysokosc: 1080 })).toBe(3);
    expect(kafelki({ szerokosc: 100000, wysokosc: 100000 })).toBe(6);
    expect(kafelki({ szerokosc: 0, wysokosc: 0 })).toBe(1);
  });

  it('liczba kafelków na klatkę dopasowuje się do odstępu klatek', () => {
    expect(kolejnaLiczbaKafelkow(4, 100, 9)).toBe(2);
    expect(kolejnaLiczbaKafelkow(1, 100, 9)).toBe(1);
    expect(kolejnaLiczbaKafelkow(2, 10, 9)).toBe(3);
    expect(kolejnaLiczbaKafelkow(9, 10, 9)).toBe(9);
    expect(kolejnaLiczbaKafelkow(3, 30, 9)).toBe(3);
    expect(kolejnaLiczbaKafelkow(20, 30, 9)).toBe(9);
    expect(kolejnaLiczbaKafelkow(0, 30, 0)).toBe(1);
  });

  it('postęp: ułamek ograniczony do 0…1 i opis', () => {
    expect(ulamekPostepu(64, 256)).toBe(0.25);
    expect(ulamekPostepu(300, 256)).toBe(1);
    expect(ulamekPostepu(-1, 256)).toBe(0);
    expect(ulamekPostepu(5, 0)).toBe(0);
    expect(opisPostepu(12, 256)).toBe('Próbki: 12 z 256');
  });
});

describe('fotorealizm (E9-07) — kopia sceny', () => {
  it('materiał wg rodzaju powierzchni: szorstkość, metaliczność, szyba przezroczysta', () => {
    const blacha = materialFoto(indeksRodzaju('blacha'));
    expect(blacha.metalness).toBe(0.6);
    expect(blacha.przezroczystosc).toBe(1);
    for (const nazwa of ['szklo', 'szklo-swiatlo'] as const) {
      const szklo = materialFoto(indeksRodzaju(nazwa));
      expect(szklo.przezroczystosc).toBe(PRZEZROCZYSTOSC_SZKLA);
      expect(szklo.roughness).toBeGreaterThanOrEqual(MIN_SZORSTKOSC);
    }
    for (let i = 0; i < LICZBA_RODZAJOW; i++) {
      const m = materialFoto(i);
      expect(m.roughness).toBeGreaterThanOrEqual(MIN_SZORSTKOSC);
      expect(m.roughness).toBeLessThanOrEqual(1);
      expect(m.metalness).toBe(RODZAJE[i]?.metalness);
    }
  });

  it('nieznany indeks rodzaju daje materiał neutralny', () => {
    const neutralny = materialFoto(0);
    expect(materialFoto(-1)).toEqual(neutralny);
    expect(materialFoto(999)).toEqual(neutralny);
    expect(materialFoto(1.5)).toEqual(neutralny);
  });

  it('trójkąty dzielone wg atrybutu powierzchnia pierwszego wierzchołka', () => {
    // 3 trójkąty: rodzaje 2, 2, 5 (po 3 wierzchołki).
    const rodzaje = [2, 2, 2, 2, 2, 2, 5, 5, 5];
    const wynik = trojkatyWgRodzaju(rodzaje, 3);
    expect(wynik.get(2)).toEqual([0, 1]);
    expect(wynik.get(5)).toEqual([2]);
    expect([...wynik.keys()].sort()).toEqual([2, 5]);
  });

  it('bez atrybutu albo z błędnym rodzajem trójkąty są neutralne', () => {
    expect(trojkatyWgRodzaju(null, 2).get(0)).toEqual([0, 1]);
    expect(trojkatyWgRodzaju([99, 99, 99, -1, -1, -1], 2).get(0)).toEqual([0, 1]);
    expect(trojkatyWgRodzaju([], 1).get(0)).toEqual([0]);
    expect(trojkatyWgRodzaju(null, 0).size).toBe(0);
  });

  it('zbierzTrojkaty wybiera dane trójkątów w kolejności listy, polacz je skleja', () => {
    // Dwa trójkąty po 3 wierzchołki, 2 liczby na wierzchołek.
    const dane = Float32Array.from({ length: 12 }, (_, i) => i);
    expect([...zbierzTrojkaty(dane, 2, [1])]).toEqual([6, 7, 8, 9, 10, 11]);
    expect([...zbierzTrojkaty(dane, 2, [1, 0])]).toEqual([6, 7, 8, 9, 10, 11, 0, 1, 2, 3, 4, 5]);
    expect(zbierzTrojkaty(dane, 2, []).length).toBe(0);
    // Za mało danych: reszta to zera.
    expect([...zbierzTrojkaty([1, 2], 1, [0])]).toEqual([1, 2, 0]);
    expect([...polacz([Float32Array.of(1, 2), Float32Array.of(3)])]).toEqual([1, 2, 3]);
    expect(polacz([]).length).toBe(0);
  });

  it('natężenie nieba: półkula jako luminancja plus oświetlenie obrazem, nigdy ujemne', () => {
    expect(natezenieNieba(Math.PI, 0.2)).toBeCloseTo(1.2);
    expect(natezenieNieba(-1, -1)).toBe(0);
  });
});
