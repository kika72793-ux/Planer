import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { najdluzszaSciezka, sprawdzScenariusz } from '@/asystent/graf';
import { krokStartowy, nastepnyKrok, numerPytania, zostaloNajwyzej } from '@/asystent/silnik';
import { mapaKrokow, odczytajScenariusz } from '@/asystent/scenariusz';
import { PROJEKTY, prawdziwyScenariusz, projekt, wzorzec } from './wspolne';

const { s, opcje } = prawdziwyScenariusz();
const w = wzorzec as unknown as {
  prawdziwy: {
    pytaniaKreatora: number;
    dlugosc: number;
    przejscia: Record<string, { sciezka: string[]; numery: (number | null)[]; zostalo: number[] }>;
  };
};

describe('prawdziwy scenariusz asystenta', () => {
  it('przechodzi schemat i sprawdzenie grafu z prawdziwym kreatorem', () => {
    expect(sprawdzScenariusz(s, opcje)).toEqual([]);
    expect(odczytajScenariusz(JSON.parse(JSON.stringify(s)), opcje).ok).toBe(true);
    expect(opcje.pytaniaKreatora).toBe(w.prawdziwy.pytaniaKreatora);
  });
  it('najdłuższa ścieżka = 10 = wzorzec ze skryptu Python, a mniej pytań kreatora jej nie wydłuża', () => {
    expect(najdluzszaSciezka(s, opcje)).toBe(10);
    expect(w.prawdziwy.dlugosc).toBe(10);
    expect(sprawdzScenariusz(s, { pytaniaKreatora: 6 }).join()).toContain('11 pytań');
  });
  it('plik ≤ 16 kB', () => {
    expect(statSync('dane/scenariusze/asystent.json').size).toBeLessThanOrEqual(16 * 1024);
  });
  it('kroki potrzebne interfejsowi', () => {
    expect(s.kroki.map((k) => [k.id, k.rodzaj])).toEqual([
      ['dzialka', 'dzialka'],
      ['droga', 'droga'],
      ['plan', 'wybor'],
      ['dom', 'kreator-domu'],
      ['uklad', 'uklad'],
      ['ustawienie', 'ustawienie'],
      ['koniec', 'koniec'],
    ]);
    expect(s.kroki.find((k) => k.id === 'plan')?.opcje?.map((o) => o.akcja)).toEqual([
      'plan-mpzp',
      'plan-wz',
      'bez-zmian',
    ]);
  });
});

describe('przejścia prawdziwego scenariusza na 8 projektach = wzorzec Python', () => {
  it.each(Object.keys(PROJEKTY))('%s', (nazwa) => {
    const p = projekt(nazwa);
    for (const odp of ['pierwsza', 'ostatnia'] as const) {
      const wz = w.prawdziwy.przejscia[`asystent|${nazwa}|${odp}`];
      if (wz === undefined) throw new Error('brak wzorca');
      const sciezka: string[] = [];
      let id = krokStartowy(s, p);
      while (id !== null) {
        sciezka.push(id);
        const k = mapaKrokow(s).get(id);
        if (k === undefined || k.rodzaj === 'koniec') break;
        const o =
          k.opcje === undefined ? undefined : odp === 'pierwsza' ? k.opcje[0] : k.opcje.at(-1);
        id = nastepnyKrok(s, id, o?.id, p);
      }
      expect(sciezka).toEqual(wz.sciezka);
      expect(sciezka.map((_, i) => numerPytania(s, sciezka.slice(0, i + 1), opcje))).toEqual(
        wz.numery,
      );
      expect(sciezka.map((x) => zostaloNajwyzej(s, x, opcje))).toEqual(wz.zostalo);
    }
  });
  it('ścieżka „od zera” (przykład) ma 10 ekranów z pytaniem, ostatni to „Pytanie 10”', () => {
    const wz = w.prawdziwy.przejscia['asystent|demo|pierwsza'];
    expect(wz?.numery.filter((n) => n !== null).at(-1)).toBe(10);
    expect(wz?.zostalo[0]).toBe(9);
  });
});
