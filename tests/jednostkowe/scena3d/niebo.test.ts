import { describe, expect, it } from 'vitest';
import {
  kolorTla,
  mieszajKolory,
  MIN_WYSOKOSC_SWIATLA,
  parametrySwiatla,
  PROG_CIENIA,
  WYSOKOSC_KSIEZYCA,
  wysokoscSwiatla,
} from '@/scena3d/grafika/niebo';
import { polozenieDzialki, SRODEK_POLSKI } from '@/scena3d/grafika/polozenieSlonca';
import { slonce } from '@/scena3d/oswietlenie';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { czasPoczatkowy, dzisiajIso, formatGodziny, KROK_GODZINY_MIN } from '@/scena3d/PanelSlonca';

const obw: { min: [number, number]; max: [number, number] } = { min: [-10, -20], max: [10, 20] };

describe('parametrySwiatla', () => {
  it('dzień: pełne natężenie, cień; noc: słabe niebieskie światło, bez cienia', () => {
    const dzien = parametrySwiatla(60);
    const noc = parametrySwiatla(-30);
    expect(dzien.noc).toBe(false);
    expect(dzien.cien).toBe(true);
    expect(noc.noc).toBe(true);
    expect(noc.cien).toBe(false);
    expect(dzien.slonce.natezenie).toBeCloseTo(2.2, 6);
    expect(noc.slonce.natezenie).toBeLessThan(0.6);
    expect(noc.slonce.natezenie).toBeLessThan(dzien.slonce.natezenie / 3);
    expect(noc.srodowisko).toBeLessThanOrEqual(dzien.srodowisko);
    // Księżyc jest bardziej niebieski niż czerwony.
    const [r, , b] = [1, 3, 5].map((i) => parseInt(noc.slonce.kolor.slice(i, i + 2), 16));
    expect(b).toBeGreaterThan(r as number);
  });
  it('zmierzch jest ciągły i monotoniczny (natężenie rośnie z wysokością)', () => {
    let poprzednie = -Infinity;
    for (let w = -20; w <= 60; w += 0.5) {
      const n = parametrySwiatla(w).slonce.natezenie;
      expect(n).toBeGreaterThanOrEqual(poprzednie - 1e-9);
      poprzednie = n;
    }
  });
  it('niskie słońce jest cieplejsze (więcej czerwieni niż błękitu) niż wysokie', () => {
    const niskie = parametrySwiatla(8).slonce.kolor;
    const wysokie = parametrySwiatla(60).slonce.kolor;
    const bMinusR = (h: string) => parseInt(h.slice(5, 7), 16) - parseInt(h.slice(1, 3), 16);
    expect(bMinusR(niskie)).toBeLessThan(bMinusR(wysokie));
  });
  it('wysokość światła: księżyc pod horyzontem, minimum nad nim, reszta bez zmian', () => {
    expect(wysokoscSwiatla(-10)).toBe(WYSOKOSC_KSIEZYCA);
    expect(wysokoscSwiatla(0)).toBe(WYSOKOSC_KSIEZYCA);
    expect(wysokoscSwiatla(1)).toBe(MIN_WYSOKOSC_SWIATLA);
    expect(wysokoscSwiatla(40)).toBe(40);
    expect(PROG_CIENIA).toBeLessThanOrEqual(MIN_WYSOKOSC_SWIATLA);
  });
  it('kolory: mieszanie i tło', () => {
    expect(mieszajKolory('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mieszajKolory('#102030', '#ffffff', 0)).toBe('#102030');
    expect(kolorTla(60)).toBe('#dbeafe');
    expect(kolorTla(-30)).toBe('#0a1226');
  });
});

describe('slonce(north, obwiednia, azymut, wysokość)', () => {
  it('domyślnie jak w E3-01 (południe, 40°)', () => {
    const s = slonce(0, obw);
    expect(s.pozycja[2]).toBeGreaterThan(0);
    expect(Math.abs(s.pozycja[0])).toBeLessThan(1e-9);
  });
  it('rano (azymut 90°) światło ze wschodu, po południu (270°) z zachodu', () => {
    expect(slonce(0, obw, 90, 30).pozycja[0]).toBeGreaterThan(0);
    expect(slonce(0, obw, 270, 30).pozycja[0]).toBeLessThan(0);
  });
  it('wysokość światła w scenie = podana (nad minimum), a noc → księżyc', () => {
    const a = slonce(0, obw, 180, 60);
    const wys =
      Math.asin(
        (a.pozycja[1] - a.cel[1]) /
          Math.hypot(...a.pozycja.map((p, i) => p - (a.cel[i] as number))),
      ) *
      (180 / Math.PI);
    expect(wys).toBeCloseTo(60, 6);
    const noc = slonce(0, obw, 180, -20);
    expect(noc.pozycja[1]).toBeGreaterThan(0);
  });
  it('obszar cieni nie zależy od położenia słońca', () => {
    expect(slonce(0, obw, 100, 10).obszarCieni.prawo).toBe(
      slonce(0, obw, 250, 70).obszarCieni.prawo,
    );
  });
});

describe('polozenieDzialki', () => {
  it('bez origin2180 — środek Polski', () => {
    expect(polozenieDzialki({})).toEqual(SRODEK_POLSKI);
  });
  it('origin2180 (mm) → WGS84: punkt na południku 19° leży na 19°E', () => {
    const p = polozenieDzialki({ origin2180: [500_000_000, 500_000_000] });
    expect(p.dlugosc).toBeCloseTo(19, 4);
    expect(p.szerokosc).toBeGreaterThan(52.2);
    expect(p.szerokosc).toBeLessThan(52.5);
  });
});

describe('PanelSlonca — czas', () => {
  it('format godziny i krok suwaka', () => {
    expect(formatGodziny(0)).toBe('00:00');
    expect(formatGodziny(9 * 60 + 15)).toBe('09:15');
    expect(formatGodziny(23 * 60 + 45)).toBe('23:45');
    expect(KROK_GODZINY_MIN).toBe(15);
  });
  it('czas początkowy: dziś 12:00; w buildzie e2e stała data', () => {
    const teraz = new Date(2027, 0, 5, 18, 30);
    expect(dzisiajIso(teraz)).toBe('2027-01-05');
    expect(czasPoczatkowy('production', teraz)).toEqual({ data: '2027-01-05', minuty: 720 });
    expect(czasPoczatkowy('e2e', teraz)).toEqual({ data: '2026-06-21', minuty: 720 });
  });
});

describe('poziomy jakości — niebo', () => {
  it('niebo wyłączone tylko na najniższym poziomie (wygląd sprzed E9-02)', () => {
    expect(POZIOMY_JAKOSCI.map((p) => p.niebo)).toEqual([true, true, true, true, false]);
  });
});
