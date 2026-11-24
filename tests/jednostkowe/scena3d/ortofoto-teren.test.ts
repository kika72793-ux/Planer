import { describe, expect, it } from 'vitest';
import { planMozaiki, pikselMozaiki, lokalneZPiksela, type PlanMozaiki } from '@/gis/ortofoto';
import { naLokalny } from '@/gis/uklad';
import { obiektDomyslny } from '@/projekt/domyslne';
import type { Projekt } from '@/projekt/schemat';
import {
  copyrightEksportu,
  opcjeParseEksportu,
  zbudujSceneEksportu,
} from '@/scena3d/grafika/eksportGltf';
import {
  LIMIT_PAMIECI_ORTO_B,
  pamiecTeksturyB,
  przejscieUv,
  rozmiarTekstury,
  uvMozaiki,
  uvZPozycjiKsztaltu,
  uvZPozycjiSceny,
  wagaOrto,
  type OrtofotoSceny,
} from '@/scena3d/grafika/ortofoto';
import { atrybucjaNmt } from '@/scena3d/grafika/atrybucje';
import { stanTeksturyOrto, utworzTeksturaOrto } from '@/scena3d/grafika/teksturaOrto';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { siatkaTerenu, siatkaZBloku, zbudujTeren } from '@/scena3d/terenNmt';
import { srodekSceny } from '@/scena3d/uklad';
import { macierzZDanych } from '../gis/pomocnicze-gis';

const ORIGIN: [number, number] = [637928125, 487123456];
const GRANICA: [number, number][] = [
  [0, 0],
  [30_000, 0],
  [30_000, 20_000],
  [0, 20_000],
];
const SITE = { boundary: GRANICA, origin2180: ORIGIN };
const SRODEK = srodekSceny(GRANICA);

function plan(): PlanMozaiki {
  const w = planMozaiki(SITE, 'roboczy', macierzZDanych());
  if (!w.ok) throw new Error(String(w.blad));
  return w.wartosc;
}

describe('UV mozaiki', () => {
  it('narożniki: północno-zachodni (0, 1), południowo-wschodni (1, 0) ±1e-6', () => {
    const p = plan();
    const r = p.prostokat;
    const nw = uvMozaiki(p, [r.xMm, r.yMm]);
    const se = uvMozaiki(p, [r.xMm + r.szerokoscMm, r.yMm - r.wysokoscMm]);
    expect(nw[0]).toBeCloseTo(0, 6);
    expect(nw[1]).toBeCloseTo(1, 6);
    expect(se[0]).toBeCloseTo(1, 6);
    expect(se[1]).toBeCloseTo(0, 6);
  });

  it('znacznik w punkcie 2180 (naLokalny) trafia w ten sam piksel co pikselMozaiki, ±1 px', () => {
    const p = plan();
    for (const d of [
      [3_000, 4_000],
      [29_000, 19_000],
      [-8_000, 25_000],
    ] as const) {
      const lokalny = naLokalny([ORIGIN[0] + d[0], ORIGIN[1] + d[1]], SITE);
      if (!lokalny.ok) throw new Error('naLokalny');
      const [u, v] = uvMozaiki(p, lokalny.wartosc);
      const px = [u * p.szerokoscPx, (1 - v) * p.wysokoscPx];
      const wz = pikselMozaiki(p, lokalny.wartosc);
      expect(Math.abs((px[0] ?? 0) - wz[0])).toBeLessThanOrEqual(1);
      expect(Math.abs((px[1] ?? 0) - wz[1])).toBeLessThanOrEqual(1);
      const wstecz = lokalneZPiksela(p, px as [number, number]);
      expect(Math.abs(wstecz[0] - lokalny.wartosc[0])).toBeLessThan(p.mmNaPx + 1);
    }
  });

  it('UV wierzchołków siatki terenu = UV punktu lokalnego; kształt płaski tak samo', () => {
    const p = plan();
    const poz = Float32Array.of(2.5, 1.2, -3.5, -10, 0, 7);
    const uv = uvZPozycjiSceny(poz, SRODEK, p);
    const oczek = uvMozaiki(p, [SRODEK[0] + 2500, SRODEK[1] + 3500]);
    expect(uv[0]).toBeCloseTo(oczek[0], 5);
    expect(uv[1]).toBeCloseTo(oczek[1], 5);
    const ksztalt = uvZPozycjiKsztaltu(Float32Array.of(2.5, 3.5, 0), SRODEK, p);
    expect(ksztalt[0]).toBeCloseTo(oczek[0], 5);
    expect(ksztalt[1]).toBeCloseTo(oczek[1], 5);
    // wierzchołki prawdziwej siatki terenu: wszystkie UV skończone
    const blok = {
      e0Mm: ORIGIN[0] - 20_000,
      n0Mm: ORIGIN[1] - 20_000,
      krokMm: 1000 as const,
      kolumny: 71,
      wiersze: 61,
      h: Array.from({ length: 71 * 61 }, () => 100_000),
    };
    const siatka = siatkaZBloku(blok);
    const t = siatka && zbudujTeren({ siatka, site: SITE, obiekty: [] });
    const s = t && siatkaTerenu(t, SRODEK, GRANICA, 8000);
    if (!s) throw new Error('brak siatki terenu');
    const wszystkie = uvZPozycjiSceny(s.pozycje, SRODEK, p);
    expect(wszystkie.length).toBe((s.pozycje.length / 3) * 2);
    expect(wszystkie.every(Number.isFinite)).toBe(true);
  });
});

describe('rozmiar i pamięć tekstury, poziomy jakości', () => {
  it('0 wyłącza; nie powiększa; zachowuje proporcje', () => {
    const p = { szerokoscPx: 4096, wysokoscPx: 3072 };
    expect(rozmiarTekstury(p, 0)).toBeNull();
    expect(rozmiarTekstury(p, 2048)).toEqual({ szerokoscPx: 2048, wysokoscPx: 1536 });
    expect(rozmiarTekstury({ szerokoscPx: 800, wysokoscPx: 600 }, 2048)).toEqual({
      szerokoscPx: 800,
      wysokoscPx: 600,
    });
  });

  it('pole teksturaOrto: nierosnące z jakością, najniższy poziom wyłącza, telefon (1–3) mieści się w limicie', () => {
    const b = POZIOMY_JAKOSCI.map((q) => q.teksturaOrto);
    expect([...b].sort((x, y) => y - x)).toEqual(b);
    expect(b[b.length - 1]).toBe(0);
    for (const bok of b.slice(1)) {
      expect(pamiecTeksturyB(bok, bok)).toBeLessThanOrEqual(LIMIT_PAMIECI_ORTO_B);
    }
  });

  it('waga zdjęcia: 1 w głębi, 0 na krawędzi i poza, monotoniczna', () => {
    const k = przejscieUv(plan());
    expect(wagaOrto(0.5, 0.5, k)).toBe(1);
    expect(wagaOrto(0, 0.5, k)).toBe(0);
    expect(wagaOrto(-0.3, 0.5, k)).toBe(0);
    expect(wagaOrto(1.2, 0.5, k)).toBe(0);
    expect(wagaOrto(k[0] / 2, 0.5, k)).toBeGreaterThan(0);
    expect(wagaOrto(k[0] / 2, 0.5, k)).toBeLessThan(1);
  });
});

describe('tekstura zdjęcia: licznik', () => {
  it('zwolnienie zmniejsza licznik, powtórne zwolnienie nie szkodzi', () => {
    const przed = stanTeksturyOrto().zywych;
    const a = utworzTeksturaOrto({ width: 64, height: 32 });
    const b = utworzTeksturaOrto({ width: 16, height: 16 });
    expect(stanTeksturyOrto().zywych).toBe(przed + 2);
    expect(stanTeksturyOrto().szerokoscPx).toBe(16);
    expect(a.tekstura.colorSpace).toBe('srgb');
    expect(a.tekstura.generateMipmaps).toBe(true);
    a.zwolnij();
    a.zwolnij();
    expect(stanTeksturyOrto().zywych).toBe(przed + 1);
    b.zwolnij();
    expect(stanTeksturyOrto().zywych).toBe(przed);
  });
});

describe('eksport glTF: teren i zdjęcie', () => {
  const PROJEKT = ((): Projekt => {
    const p = {
      site: { boundary: GRANICA, origin2180: ORIGIN },
      objects: [obiektDomyslny('house', 'dom-1', [1000, 5000])],
    };
    return p as unknown as Projekt;
  })();
  const baza = (): Projekt => PROJEKT;
  const blok = (f: (x: number, y: number) => number) => ({
    e0Mm: ORIGIN[0] - 20_000,
    n0Mm: ORIGIN[1] - 20_000,
    krokMm: 1000 as const,
    kolumny: 71,
    wiersze: 61,
    h: Array.from({ length: 71 * 61 }, (_, i) =>
      Math.round(f(-20_000 + (i % 71) * 1000, -20_000 + Math.floor(i / 71) * 1000)),
    ),
  });
  const orto = (): OrtofotoSceny => ({
    plan: plan(),
    adres: 'blob:x',
    atrybucja: 'GUGiK 2026-11-12',
  });

  it('bez danych: płaska działka jak dotąd', () => {
    const { korzen, zwolnij } = zbudujSceneEksportu(baza());
    const m = korzen.getObjectByName('teren/dzialka') as unknown as {
      geometry: { getAttribute(n: string): { array: ArrayLike<number> } | undefined };
    };
    expect(m).toBeDefined();
    expect(korzen.getObjectByName('teren/otoczenie')).toBeUndefined();
    expect(m.geometry.getAttribute('uv')).toBeUndefined();
    zwolnij();
  });

  it('z NMT: siatka terenu na wysokościach, dom podniesiony; z obrazem: materiał „ortofoto” i UV', () => {
    const nmt = siatkaZBloku(blok((x) => 100_000 + 0.1 * x));
    const bez = zbudujSceneEksportu(baza(), null, { nmt });
    const mBez = bez.korzen.getObjectByName('teren/dzialka') as unknown as {
      material: { name: string };
      geometry: {
        getAttribute(n: string): { array: ArrayLike<number> } | undefined;
        getIndex(): unknown;
      };
    };
    expect(mBez.material.name).toBe('trawa');
    expect(mBez.geometry.getIndex()).not.toBeNull();
    const ys = Array.from(mBez.geometry.getAttribute('position')?.array ?? []).filter(
      (_, i) => i % 3 === 1,
    );
    expect(Math.max(...ys) - Math.min(...ys)).toBeGreaterThan(1); // zbocze 10 % na 30 m
    expect(bez.korzen.getObjectByName('teren/otoczenie')).toBeDefined();
    const domId = baza().objects[0]?.id ?? '';
    // dom na zachód od środka stoku (10 %): posadowienie niższe niż środek sceny
    expect(bez.korzen.getObjectByName(domId)?.position.y ?? 0).toBeLessThan(-0.1);
    bez.zwolnij();

    const z = zbudujSceneEksportu(baza(), null, {
      nmt,
      ortofoto: orto(),
      obrazOrtofoto: { width: 32, height: 32 },
    });
    const m = z.korzen.getObjectByName('teren/dzialka') as unknown as {
      material: { name: string };
      geometry: { getAttribute(n: string): { array: ArrayLike<number> } | undefined };
    };
    expect(m.material.name).toBe('ortofoto');
    expect(m.geometry.getAttribute('uv')).toBeDefined();
    expect(m.geometry.getAttribute('color')).toBeUndefined();
    z.zwolnij();
  });

  it('asset.copyright: teren bez zdjęcia, zdjęcie bez terenu, oba, nic (E11-09)', () => {
    const nmt = atrybucjaNmt('2026-11-12');
    expect(nmt).toBe(
      'NMT: Główny Urząd Geodezji i Kartografii (geoportal.gov.pl), pobrano 2026-11-12',
    );
    expect(copyrightEksportu(null, nmt)).toBe(nmt);
    expect(copyrightEksportu(orto(), null)).toBe('GUGiK 2026-11-12');
    expect(copyrightEksportu(orto(), nmt)).toBe(`GUGiK 2026-11-12 · ${nmt}`);
    expect(copyrightEksportu(null, null)).toBeNull();
    expect(copyrightEksportu({ ...orto(), atrybucja: '  ' })).toBeNull();
    expect(atrybucjaNmt()).toBe('NMT: Główny Urząd Geodezji i Kartografii (geoportal.gov.pl)');
  });

  it('opcje parsowania: copyright przy terenie z NMT także bez zdjęcia; bez obu — brak pola', () => {
    expect(opcjeParseEksportu(true, orto())).toEqual({
      binary: true,
      copyright: 'GUGiK 2026-11-12',
    });
    expect(opcjeParseEksportu(false, orto())).toEqual({ binary: true });
    expect(opcjeParseEksportu(false, null, true, 'NMT-tekst')).toEqual({
      binary: true,
      copyright: 'NMT-tekst',
    });
    expect(opcjeParseEksportu(true, orto(), true, 'NMT-tekst')).toEqual({
      binary: true,
      copyright: 'GUGiK 2026-11-12 · NMT-tekst',
    });
    expect(opcjeParseEksportu(false, null, false, 'NMT-tekst')).toEqual({ binary: true });
  });

  it('scena eksportu: terenZNmt tylko z siatką NMT', () => {
    const a = zbudujSceneEksportu(baza());
    expect(a.terenZNmt).toBe(false);
    a.zwolnij();
    const b = zbudujSceneEksportu(baza(), null, { nmt: siatkaZBloku(blok((x) => 100_000 + x)) });
    expect(b.terenZNmt).toBe(true);
    b.zwolnij();
  });
});
