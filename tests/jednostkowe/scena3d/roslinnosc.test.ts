import { describe, expect, it } from 'vitest';
import { siatkaJednostkowa } from '@/scena3d/instancje';
import {
  AMPLITUDA_WIATRU,
  czyBlisko,
  czyKorona,
  generator,
  HISTEREZA_LOD,
  losoweZId,
  PARAMETRY_KORONY,
  PIETRA_IGLASTE,
  PLATY_KRZEWU,
  PLATY_LISCIASTE,
  RODZAJE_KORON,
  siatkaBogata,
  skrotTekstu,
  SZUM_PLATA,
  type RodzajKorony,
} from '@/scena3d/grafika/roslinnosc';

describe('losowość z id (E9-04)', () => {
  it('skrót tekstu jest deterministyczny i zależy od każdego znaku', () => {
    expect(skrotTekstu('drzewo-1')).toBe(skrotTekstu('drzewo-1'));
    expect(skrotTekstu('drzewo-1')).not.toBe(skrotTekstu('drzewo-2'));
    expect(skrotTekstu('ab')).not.toBe(skrotTekstu('ba'));
    // Wartość stała (FNV-1a 32): zmiana funkcji zmieniłaby wygląd istniejących projektów.
    expect(skrotTekstu('')).toBe(0x811c9dc5);
    expect(skrotTekstu('a')).toBe(0xe40c292c);
  });

  it('generator daje liczby z [0, 1) i ten sam ciąg dla tego samego ziarna', () => {
    const a = generator(42);
    const b = generator(42);
    const ciag = Array.from({ length: 100 }, () => a());
    expect(ciag).toEqual(Array.from({ length: 100 }, () => b()));
    expect(ciag.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(new Set(ciag).size).toBe(100);
  });

  it('losowe z id: stałe dla id, w zakresach, różne dla różnych id', () => {
    const l = losoweZId('drzewo-1');
    expect(losoweZId('drzewo-1')).toEqual(l);
    expect(l.a).toBeGreaterThanOrEqual(0);
    expect(l.a).toBeLessThan(1);
    expect(l.b).toBeLessThan(1);
    expect(l.odcien).toBeLessThan(1);
    expect(l.faza).toBeGreaterThanOrEqual(0);
    expect(l.faza).toBeLessThan(2 * Math.PI);
    const wszystkie = Array.from({ length: 200 }, (_, i) => losoweZId(`drzewo-${i}`));
    for (const klucz of ['a', 'b', 'faza', 'odcien'] as const) {
      expect(new Set(wszystkie.map((x) => x[klucz])).size, klucz).toBe(200);
    }
    // Rozrzut obejmuje cały zakres (nie skupia się w jednym miejscu).
    const a = wszystkie.map((x) => x.a);
    expect(Math.min(...a)).toBeLessThan(0.1);
    expect(Math.max(...a)).toBeGreaterThan(0.9);
  });
});

describe('LOD koron', () => {
  it('pełna bryła, gdy stosunek średnicy do odległości ≥ progu; krzew dalej uproszczony niż drzewo', () => {
    expect(czyBlisko(6, 100, 0.05, false)).toBe(true);
    expect(czyBlisko(6, 130, 0.05, false)).toBe(false);
    // Ta sama odległość: duże drzewo ma pełną bryłę, mały krzew nie.
    expect(czyBlisko(6, 100, 0.05, false)).toBe(true);
    expect(czyBlisko(1, 100, 0.05, false)).toBe(false);
  });

  it('histereza: z pełnej bryły schodzimy dopiero poniżej 0,85 progu', () => {
    const prog = 0.05;
    const odleglosc = 6 / (prog * 0.9);
    expect(czyBlisko(6, odleglosc, prog, false)).toBe(false);
    expect(czyBlisko(6, odleglosc, prog, true)).toBe(true);
    expect(czyBlisko(6, 6 / (prog * HISTEREZA_LOD * 0.99), prog, true)).toBe(false);
  });

  it('próg ≤ 0 (poziom bez bogatych brył) — zawsze uproszczona; odległość 0 nie dzieli przez zero', () => {
    expect(czyBlisko(6, 1, 0, true)).toBe(false);
    expect(czyBlisko(6, 1, -1, false)).toBe(false);
    expect(czyBlisko(6, 0, 0.05, false)).toBe(true);
  });
});

describe('siatka bogata (E9-04)', () => {
  const rodzaje = RODZAJE_KORON;

  it('rodzaje koron to trzy rodzaje z koroną; pień nią nie jest', () => {
    expect([...rodzaje]).toEqual(['korona-lisciasta', 'korona-iglasta', 'krzew']);
    expect(czyKorona('pien')).toBe(false);
    for (const r of rodzaje) expect(czyKorona(r)).toBe(true);
  });

  it('jest w cache, ma spójne długości atrybutów i budżet trójkątów (≤ 600)', () => {
    for (const r of rodzaje) {
      const s = siatkaBogata(r);
      expect(siatkaBogata(r)).toBe(s);
      const wierzcholki = s.pozycje.length / 3;
      expect(wierzcholki % 3).toBe(0);
      expect(s.kolory.length).toBe(s.pozycje.length);
      expect(s.powierzchnie.length).toBe(wierzcholki);
      expect(s.platy.length).toBe(wierzcholki);
      expect(s.srodki.length).toBe(s.pozycje.length);
      expect(wierzcholki / 3, r).toBeLessThanOrEqual(600);
      expect(wierzcholki / 3, r).toBeGreaterThan(siatkaJednostkowa(r).pozycje.length / 9);
    }
  });

  it('rdzeń to siatka bazowa 1:1 i leży na końcu (płaty rysowane najpierw), płaty mają numery 1…N', () => {
    for (const r of rodzaje) {
      const s = siatkaBogata(r);
      const baza = siatkaJednostkowa(r);
      const odRdzenia = s.pozycje.length - baza.pozycje.length;
      expect(Array.from(s.pozycje.slice(odRdzenia))).toEqual(Array.from(baza.pozycje));
      expect(Array.from(s.kolory.slice(odRdzenia))).toEqual(Array.from(baza.kolory));
      expect(s.trojkatyRdzenia).toBe(baza.pozycje.length / 9);
      const wierzcholkiRdzenia = baza.pozycje.length / 3;
      const platy = Array.from(s.platy);
      expect(platy.slice(platy.length - wierzcholkiRdzenia).every((n) => n === 0)).toBe(true);
      const numery = new Set(platy.slice(0, platy.length - wierzcholkiRdzenia));
      expect([...numery].sort((a, b) => a - b)).toEqual(
        Array.from({ length: s.liczbaPlatow }, (_, k) => k + 1),
      );
      // Środek rdzenia to zera; środki płatów są różne.
      expect(
        Array.from(s.srodki.slice(s.srodki.length - wierzcholkiRdzenia * 3)).every((v) => v === 0),
      ).toBe(true);
    }
    expect(siatkaBogata('korona-lisciasta').liczbaPlatow).toBe(PLATY_LISCIASTE.length);
    expect(siatkaBogata('krzew').liczbaPlatow).toBe(PLATY_KRZEWU.length);
    expect(siatkaBogata('korona-iglasta').liczbaPlatow).toBe(PIETRA_IGLASTE.length);
  });

  it('powierzchnia liści = trawa (jak bryła bazowa), kolory dodatnie i skończone', () => {
    for (const r of rodzaje) {
      const s = siatkaBogata(r);
      expect(new Set(s.powierzchnie).size).toBe(1);
      expect(s.kolory.every((k) => Number.isFinite(k) && k > 0 && k < 1.2)).toBe(true);
      expect(s.pozycje.every(Number.isFinite)).toBe(true);
    }
  });

  /** Przekształcenie płata z shadera dla skrajnych wartości ziarna (rogi zakresu parametrów). */
  function rogi(r: RodzajKorony): [number, number][] {
    const p = PARAMETRY_KORONY[r];
    return [
      [p.sk[0], p.pm[0]],
      [p.sk[0], p.pm[1]],
      [p.sk[1], p.pm[0]],
      [p.sk[1], p.pm[1]],
    ];
  }

  it('płaty po indywidualizacji zawsze mieszczą się w obwiedni siatki bazowej (koło w rzucie i wysokość)', () => {
    for (const r of rodzaje) {
      const s = siatkaBogata(r);
      const baza = siatkaJednostkowa(r);
      let yMin = Infinity;
      let yMax = -Infinity;
      let rMax = 0;
      for (let i = 0; i < baza.pozycje.length; i += 3) {
        yMin = Math.min(yMin, baza.pozycje[i + 1] as number);
        yMax = Math.max(yMax, baza.pozycje[i + 1] as number);
        rMax = Math.max(rMax, Math.hypot(baza.pozycje[i] as number, baza.pozycje[i + 2] as number));
      }
      const odRdzenia = s.pozycje.length - baza.pozycje.length;
      for (const [sk, pm] of rogi(r)) {
        for (let i = 0; i < odRdzenia; i += 3) {
          const w = [s.pozycje[i], s.pozycje[i + 1], s.pozycje[i + 2]] as number[];
          const c = [s.srodki[i], s.srodki[i + 1], s.srodki[i + 2]] as number[];
          const u = w.map((x, k) => (c[k] as number) * pm + (x - (c[k] as number)) * sk);
          expect(Math.hypot(u[0] as number, u[2] as number), `${r} rzut`).toBeLessThanOrEqual(
            rMax + 1e-9,
          );
          expect(u[1] as number, `${r} dół`).toBeGreaterThanOrEqual(yMin - 1e-9);
          expect(u[1] as number, `${r} góra`).toBeLessThanOrEqual(yMax + 1e-9);
        }
      }
    }
  });

  it('rdzeń zmniejszony w trybie „blisko” też mieści się w obwiedni', () => {
    for (const r of rodzaje) {
      const p = PARAMETRY_KORONY[r];
      expect(p.rdzenXz).toBeLessThanOrEqual(1);
      expect(p.rdzenY).toBeLessThanOrEqual(1);
      expect(p.rdzenXz).toBeGreaterThan(0);
    }
  });

  it('kule płatów są wypukłe na zewnątrz: normalna trójkąta wskazuje od środka płata', () => {
    for (const r of ['korona-lisciasta', 'krzew'] as const) {
      const s = siatkaBogata(r);
      const odRdzenia = s.pozycje.length - siatkaJednostkowa(r).pozycje.length;
      for (let t = 0; t < odRdzenia / 9; t++) {
        const i = t * 9;
        const p = (k: number) => [0, 1, 2].map((a) => s.pozycje[i + k * 3 + a] as number);
        const [a, b, c] = [p(0), p(1), p(2)] as [number[], number[], number[]];
        const u = [0, 1, 2].map((k) => (b[k] as number) - (a[k] as number));
        const w = [0, 1, 2].map((k) => (c[k] as number) - (a[k] as number));
        const n = [
          (u[1] as number) * (w[2] as number) - (u[2] as number) * (w[1] as number),
          (u[2] as number) * (w[0] as number) - (u[0] as number) * (w[2] as number),
          (u[0] as number) * (w[1] as number) - (u[1] as number) * (w[0] as number),
        ];
        const sr = [0, 1, 2].map(
          (k) =>
            ((a[k] as number) + (b[k] as number) + (c[k] as number)) / 3 -
            (s.srodki[i + k] as number),
        );
        const iloczyn =
          (n[0] as number) * (sr[0] as number) +
          (n[1] as number) * (sr[1] as number) +
          (n[2] as number) * (sr[2] as number);
        expect(iloczyn, `${r} trójkąt ${t}`).toBeGreaterThan(0);
      }
    }
  });

  it('szum wierzchołków kul jest w SZUM_PLATA, a amplituda wiatru jest małym ułamkiem półwysokości', () => {
    expect(SZUM_PLATA[0]).toBeLessThan(1);
    expect(SZUM_PLATA[1]).toBeGreaterThan(1);
    expect(AMPLITUDA_WIATRU).toBeGreaterThan(0);
    expect(AMPLITUDA_WIATRU).toBeLessThan(0.1);
  });

  it('korony iglaste: piętra schodzą się ku górze, wierzchołek ostatniego piętra = wierzchołek bryły', () => {
    for (let k = 1; k < PIETRA_IGLASTE.length; k++) {
      const [y0, y1, r] = PIETRA_IGLASTE[k] as [number, number, number];
      const [py0, py1, pr] = PIETRA_IGLASTE[k - 1] as [number, number, number];
      expect(y0).toBeGreaterThan(py0);
      expect(y1).toBeGreaterThan(py1);
      expect(r).toBeLessThan(pr);
      expect(y0).toBeLessThan(py1); // piętra nachodzą na siebie — bez szczelin
    }
    expect(PIETRA_IGLASTE.at(-1)?.[1]).toBe(1);
  });
});
