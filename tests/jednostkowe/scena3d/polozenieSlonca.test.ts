import { describe, expect, it } from 'vitest';
import {
  polozenieSlonca,
  polozenieSloncaWarszawa,
  przesuniecieWarszawaMin,
  rozbierzDate,
} from '@/scena3d/grafika/polozenieSlonca';

const WARSZAWA: { szerokosc: number; dlugosc: number } = { szerokosc: 52.23, dlugosc: 21.01 };
const polozenie = (
  data: string,
  minuty: number,
  fi = WARSZAWA.szerokosc,
  la = WARSZAWA.dlugosc,
) => {
  const p = polozenieSloncaWarszawa(data, minuty, fi, la);
  if (!p) throw new Error(`zła data ${data}`);
  return p;
};

/** Minuta o największej wysokości słońca (południe słoneczne) i minuty wschodu/zachodu (−0,833°). */
function przebieg(data: string, fi: number = WARSZAWA.szerokosc, la: number = WARSZAWA.dlugosc) {
  let maks = -Infinity;
  let minutaMaks = 0;
  let wschod = -1;
  let zachod = -1;
  let poprzednia = polozenie(data, 0, fi, la).wysokosc;
  for (let m = 1; m < 1440; m++) {
    const w = polozenie(data, m, fi, la).wysokosc;
    if (w > maks) {
      maks = w;
      minutaMaks = m;
    }
    if (poprzednia < -0.833 && w >= -0.833) wschod = m;
    if (poprzednia >= -0.833 && w < -0.833) zachod = m;
    poprzednia = w;
  }
  return { maks, minutaMaks, wschod, zachod };
}
const godz = (h: number, m: number) => h * 60 + m;

describe('czas lokalny Europe/Warsaw', () => {
  it('UTC+1 zimą, UTC+2 latem; przejścia w ostatnie niedziele marca i października', () => {
    expect(przesuniecieWarszawaMin('2024-01-15', 720)).toBe(60);
    expect(przesuniecieWarszawaMin('2024-07-15', 720)).toBe(120);
    // 2024: zmiana 31 marca (02:00 → 03:00) i 27 października (03:00 → 02:00).
    expect(przesuniecieWarszawaMin('2024-03-30', 1380)).toBe(60);
    expect(przesuniecieWarszawaMin('2024-03-31', godz(1, 59))).toBe(60);
    expect(przesuniecieWarszawaMin('2024-03-31', godz(3, 0))).toBe(120);
    expect(przesuniecieWarszawaMin('2024-10-27', godz(2, 30))).toBe(120);
    expect(przesuniecieWarszawaMin('2024-10-27', godz(3, 0))).toBe(60);
    expect(przesuniecieWarszawaMin('2026-06-21', 720)).toBe(120);
  });
  it('rozbiera tylko prawidłowe daty ISO', () => {
    expect(rozbierzDate('2026-06-21')).toEqual({ rok: 2026, miesiac: 6, dzien: 21 });
    expect(rozbierzDate('2026-02-30')).toBeNull();
    expect(rozbierzDate('21.06.2026')).toBeNull();
    // Przesunięcie dla nieprawidłowej daty to czas zimowy (nic nie liczymy z błędnej daty).
    expect(przesuniecieWarszawaMin('21.06.2026', 720)).toBe(60);
    expect(polozenieSloncaWarszawa('zła', 0, 52, 19)).toBeNull();
  });
});

describe('położenie słońca (NOAA)', () => {
  // Wysokość w południe słoneczne = 90° − φ + δ (niezależny wzór geometryczny), δ = ±23,44° / 0°.
  it.each([
    ['2024-06-21', 23.44],
    ['2024-12-21', -23.44],
    ['2024-03-20', 0],
    ['2024-09-22', 0],
  ])('%s: wysokość w południe słoneczne = 90° − φ + δ (±1°), azymut 180° (±1°)', (data, delta) => {
    const { maks, minutaMaks } = przebieg(data);
    expect(Math.abs(maks - (90 - WARSZAWA.szerokosc + delta))).toBeLessThan(1);
    expect(Math.abs(polozenie(data, minutaMaks).azymut - 180)).toBeLessThan(1);
  });

  // Wschód i zachód (wysokość −0,833°) wg tablic dla Warszawy (52,23°N 21,01°E; timeanddate.com,
  // IMGW) — wartości zaokrąglone do minuty, tolerancja ±6 min (tablice liczą inną refrakcję).
  it.each([
    ['2024-06-21', godz(4, 14), godz(21, 1)],
    ['2024-12-21', godz(7, 41), godz(15, 25)],
    ['2024-03-20', godz(5, 39), godz(17, 50)],
  ])('%s: wschód i zachód zgodne z tablicą (±6 min)', (data, wschodTablica, zachodTablica) => {
    const { wschod, zachod } = przebieg(data);
    expect(Math.abs(wschod - wschodTablica)).toBeLessThanOrEqual(6);
    expect(Math.abs(zachod - zachodTablica)).toBeLessThanOrEqual(6);
  });

  it('rano słońce na wschodzie (azymut < 180°), po południu na zachodzie (> 180°)', () => {
    const rano = polozenie('2026-06-21', godz(9, 0));
    const popoludniu = polozenie('2026-06-21', godz(17, 0));
    expect(rano.azymut).toBeGreaterThan(90);
    expect(rano.azymut).toBeLessThan(180);
    expect(popoludniu.azymut).toBeGreaterThan(180);
    expect(popoludniu.azymut).toBeLessThan(270);
    expect(rano.wysokosc).toBeGreaterThan(30);
  });

  it('północ: słońce pod horyzontem; w lipcu godzina letnia przesuwa południe słoneczne', () => {
    expect(polozenie('2026-06-21', 0).wysokosc).toBeLessThan(0);
    expect(polozenie('2026-12-21', godz(22, 0)).wysokosc).toBeLessThan(-20);
    // Południe słoneczne w Warszawie latem ≈ 12:38 CEST, zimą ≈ 11:34 CET.
    expect(przebieg('2024-06-21').minutaMaks).toBeGreaterThan(godz(12, 30));
    expect(przebieg('2024-06-21').minutaMaks).toBeLessThan(godz(12, 45));
    expect(przebieg('2024-12-21').minutaMaks).toBeGreaterThan(godz(11, 25));
    expect(przebieg('2024-12-21').minutaMaks).toBeLessThan(godz(11, 45));
  });

  it('dalej na północ słońce jest niżej (szerokość 54° vs 50° w południe)', () => {
    const a = przebieg('2024-03-20', 50, 19).maks;
    const b = przebieg('2024-03-20', 54, 19).maks;
    expect(a - b).toBeGreaterThan(3.5);
    expect(a - b).toBeLessThan(4.5);
  });
});

describe('słońce w zenicie', () => {
  it('azymut 180° (umownie południe), gdy słońce jest dokładnie nad głową', () => {
    // Szerokość = deklinacja słońca, długość dobrana tak, by kąt godzinny wyniósł zero: wtedy zenit
    // jest równy zeru z dokładnością rzędu 1e-9 rad i azymut nie jest określony. Długość szukamy
    // (przeszukanie trójpodziałowe po wysokości, potem drobny skok), bo zależy od równania czasu.
    const utc = Date.UTC(2026, 5, 21, 10, 0);
    const szerokosc = polozenieSlonca(utc, 0, 0).deklinacja;
    let lo = -20;
    let hi = 60;
    for (let i = 0; i < 200; i++) {
      const a = lo + (hi - lo) / 3;
      const b = hi - (hi - lo) / 3;
      if (polozenieSlonca(utc, szerokosc, a).wysokosc < polozenieSlonca(utc, szerokosc, b).wysokosc)
        lo = a;
      else hi = b;
    }
    const srodek = (lo + hi) / 2;
    let zenit: ReturnType<typeof polozenieSlonca> | null = null;
    for (let k = -2000; k <= 2000 && zenit === null; k++) {
      const p = polozenieSlonca(utc, szerokosc, srodek + k * 1e-9);
      if (p.wysokosc === 90) zenit = p;
    }
    expect(zenit).not.toBeNull();
    expect(zenit?.azymut).toBe(180);
    expect(zenit?.wysokosc).toBe(90);
  });
});
