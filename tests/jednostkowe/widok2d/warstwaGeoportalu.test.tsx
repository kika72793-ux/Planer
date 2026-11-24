// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Warstwica } from '@/gis/warstwice';
import WarstwaGeoportalu, {
  ROZMIAR_ATRYBUCJI_PX,
  zawin,
  type WlasciwosciWarstwyGeoportalu,
} from '@/widok2d/WarstwaGeoportalu';

afterEach(cleanup);

function ma<T>(x: T | null | undefined): T {
  if (x === null || x === undefined) throw new Error('brak elementu');
  return x;
}

const kamera = { srodek: [10000, 5000] as [number, number], skala: 0.02 };
const rozmiar = { szerokosc: 390, wysokosc: 800 };
const kafel = (wiersz: number, kolumna: number) => ({ poziom: 3, wiersz, kolumna });

// mozaika 2 × 1 kafli po 256 px, 1 px = 100 mm: 51,2 m × 25,6 m, lewy górny róg (-5000, 20000)
const plan = {
  cel: 'roboczy',
  poziom: 3,
  mmNaPx: 100,
  kafelPx: [256, 256],
  szerokoscPx: 512,
  wysokoscPx: 256,
  prostokat: { xMm: -5000, yMm: 20000, szerokoscMm: 51200, wysokoscMm: 25600 },
  kafle: [
    { kafel: kafel(0, 0), xPx: 0, yPx: 0, luka: false },
    { kafel: kafel(0, 1), xPx: 256, yPx: 0, luka: true },
  ],
  liczbaLuk: 1,
  ostrzezenia: [],
} as unknown as PlanMozaiki;

const linie: Warstwica[] = [
  {
    poziomMm: 100000,
    pogrubiona: true,
    zamknieta: false,
    punkty: [
      [0, 0],
      [5000, 1000],
      [10000, 0],
    ],
  },
  {
    poziomMm: 100250,
    pogrubiona: false,
    zamknieta: true,
    punkty: [
      [0, 2000],
      [3000, 2000],
      [3000, 4000],
    ],
  },
];

function pokaz(
  czesc: WlasciwosciWarstwyGeoportalu['czesc'],
  w: Partial<WlasciwosciWarstwyGeoportalu> = {},
) {
  return render(
    <svg>
      <WarstwaGeoportalu
        czesc={czesc}
        dataPobrania="2026-11-12"
        kamera={kamera}
        rozmiar={rozmiar}
        {...w}
      />
    </svg>,
  );
}
const mozaika = { plan, obraz: 'data:image/png;base64,AAAA', przezroczystosc: 0.6 };

describe('warstwa geoportalu — zdjęcie', () => {
  it('obraz leży w prostokącie mozaiki w układzie rzutu (macierz jak macierzObrazu)', () => {
    const { getByTestId } = pokaz('zdjecie', { mozaika });
    const g = getByTestId('geoportal-zdjecie');
    const [a, b, c, d, e, f] = ma(/matrix\(([^)]+)\)/.exec(g.getAttribute('transform') ?? ''))[1]
      ?.split(' ')
      .map(Number) as [number, number, number, number, number, number];
    // 1 px = 100 mm = 2 px ekranu; oś Y mm w górę, w pikselach w dół
    expect(a).toBeCloseTo(2, 4);
    expect(b).toBeCloseTo(0, 4);
    expect(c).toBeCloseTo(0, 4);
    expect(d).toBeCloseTo(2, 4);
    // lewy górny róg (-5000, 20000) → ekran: 195 + (-15000·0,02) = -105; 400 - 15000·0,02 = 100
    expect(e).toBeCloseTo(-105, 3);
    expect(f).toBeCloseTo(100, 3);
    const img = getByTestId('geoportal-mozaika');
    expect(img.getAttribute('href')).toBe(mozaika.obraz);
    expect(img.getAttribute('width')).toBe('512');
    expect(img.getAttribute('height')).toBe('256');
    expect(img.getAttribute('opacity')).toBe('0.6');
    expect(img.getAttribute('data-szerokosc-mm')).toBe('51200');
    expect(g.getAttribute('pointer-events')).toBe('none');
  });

  it('luka: szare pole z napisem; kafel z obrazem bez luki', () => {
    const { getAllByTestId } = pokaz('zdjecie', { mozaika });
    expect(getAllByTestId('geoportal-luka')).toHaveLength(1);
    expect(getAllByTestId('geoportal-luka-napis')[0]?.textContent).toBe('Brak zdjęcia');
  });

  it('bez obrazu wszystkie kafle są lukami', () => {
    const { getAllByTestId, queryByTestId } = pokaz('zdjecie', {
      mozaika: { ...mozaika, obraz: null },
    });
    expect(queryByTestId('geoportal-mozaika')).toBeNull();
    expect(getAllByTestId('geoportal-luka')).toHaveLength(2);
  });

  it('bez mozaiki nic nie rysuje', () => {
    const { queryByTestId } = pokaz('zdjecie', { warstwice: { linie } });
    expect(queryByTestId('geoportal-zdjecie')).toBeNull();
  });
});

describe('warstwa geoportalu — warstwice', () => {
  it('rysuje wszystkie linie, etykiety (m, 2 miejsca) tylko przy pogrubionych', () => {
    const { getAllByTestId } = pokaz('warstwice', { warstwice: { linie } });
    const w = getAllByTestId('warstwica');
    expect(w).toHaveLength(2);
    expect(w[0]?.getAttribute('data-pogrubiona')).toBe('true');
    expect(w[1]?.getAttribute('data-pogrubiona')).toBeNull();
    const et = getAllByTestId('warstwica-etykieta');
    expect(et).toHaveLength(1);
    expect(et[0]?.textContent).toBe('100,00 m');
    expect(ma(w[1]?.querySelector('path')?.getAttribute('d')).endsWith('Z')).toBe(true);
    expect(ma(w[0]?.querySelector('path')?.getAttribute('d')).endsWith('Z')).toBe(false);
  });

  it('pusta lista — nic nie rysuje', () => {
    const { queryByTestId } = pokaz('warstwice', { warstwice: { linie: [] } });
    expect(queryByTestId('geoportal-warstwice')).toBeNull();
  });
});

describe('warstwa geoportalu — atrybucja', () => {
  const tekst = (c: ReturnType<typeof pokaz>) =>
    c
      .queryAllByTestId('geoportal-atrybucja-wiersz')
      .map((n) => n.textContent)
      .join(' ');

  it('nieobecna bez żadnej warstwy', () => {
    expect(pokaz('atrybucja').queryByTestId('geoportal-atrybucja')).toBeNull();
    cleanup();
    expect(
      pokaz('atrybucja', { warstwice: { linie: [] } }).queryByTestId('geoportal-atrybucja'),
    ).toBeNull();
  });

  it('zdjęcie → atrybucja ortofotomapy z datą', () => {
    const c = pokaz('atrybucja', { mozaika });
    expect(tekst(c)).toContain('Ortofotomapa: Główny Urząd Geodezji i Kartografii');
    expect(tekst(c)).toContain('2026-11-12');
    expect(tekst(c)).not.toContain('NMT:');
  });

  it('warstwice → atrybucja NMT; obie warstwy → obie', () => {
    expect(tekst(pokaz('atrybucja', { warstwice: { linie } }))).toContain('NMT:');
    cleanup();
    const c = pokaz('atrybucja', { mozaika, warstwice: { linie } });
    expect(tekst(c)).toContain('Ortofotomapa:');
    expect(tekst(c)).toContain('NMT:');
  });

  it('pismo ≥ 12 px, w rogu rzutu i w jego granicach', () => {
    const c = pokaz('atrybucja', { mozaika, warstwice: { linie } });
    for (const t of c.getAllByTestId('geoportal-atrybucja-wiersz')) {
      expect(
        Number(t.getAttribute('fontSize') ?? t.getAttribute('font-size')),
      ).toBeGreaterThanOrEqual(12);
    }
    expect(ROZMIAR_ATRYBUCJI_PX).toBeGreaterThanOrEqual(12);
    const r = ma(c.getByTestId('geoportal-atrybucja').querySelector('rect'));
    const [x, y, w, h] = ['x', 'y', 'width', 'height'].map((a) => Number(r.getAttribute(a))) as [
      number,
      number,
      number,
      number,
    ];
    expect(x + w).toBeLessThanOrEqual(rozmiar.szerokosc);
    expect(y + h).toBeLessThanOrEqual(rozmiar.wysokosc);
    expect(y + h).toBeGreaterThan(rozmiar.wysokosc - 20);
  });

  it('zawijanie nie dzieli słów i mieści się w limicie', () => {
    const w = zawin('aa bb cc dd ee', 5);
    expect(w).toEqual(['aa bb', 'cc dd', 'ee']);
    expect(zawin('', 5)).toEqual([]);
  });
});
