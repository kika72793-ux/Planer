import { describe, expect, it } from 'vitest';
import { WARUNKI, type Warunek } from '@/asystent/scenariusz';
import { spelniony } from '@/asystent/warunki';
import { projektDemo } from '@/projekt/demo';
import { PROJEKTY, projekt, wzorzec } from './wspolne';

describe('predykaty warunków na 8 projektach = wzorzec ze skryptu Python', () => {
  it('8 projektów, 10 warunków', () => {
    expect(Object.keys(PROJEKTY)).toHaveLength(8);
    expect(WARUNKI).toHaveLength(10);
  });
  it.each(Object.keys(PROJEKTY))('%s', (nazwa) => {
    const p = projekt(nazwa);
    const oczekiwane = wzorzec.warunki[nazwa];
    if (oczekiwane === undefined) throw new Error('brak wzorca');
    for (const [kontekst, ostrzezenia] of [
      ['ostrzezenia-0', 0],
      ['ostrzezenia-3', 3],
    ] as const) {
      for (const w of WARUNKI) {
        expect(spelniony(w, p, { ostrzezeniaRegul: ostrzezenia }), `${w} / ${kontekst}`).toBe(
          oczekiwane[kontekst]?.[w],
        );
      }
    }
  });
  it('domyślny kontekst: brak ostrzeżeń', () => {
    expect(spelniony('ma-ostrzezenia-regul', projekt('demo'))).toBe(false);
  });
  it('przykład: tylko demo z obiektami demo; własna droga i dom w przykładzie to fałsz', () => {
    expect(spelniony('jest-przykladem', projekt('demo'))).toBe(true);
    expect(spelniony('jest-przykladem', projekt('constructor'))).toBe(false);
    expect(spelniony('jest-przykladem', projekt('pusty'))).toBe(false);
    expect(spelniony('ma-dom', projekt('demo'))).toBe(false);
    expect(spelniony('ma-droge', projekt('demo'))).toBe(false);
  });
  it('id obiektu „constructor” nie udaje przykładu ani nie powoduje wyjątku', () => {
    const p = projekt('constructor');
    expect(spelniony('ma-dom', p)).toBe(true);
  });
  it('nieznany warunek → false, nie wyjątek', () => {
    for (const w of ['constructor', '__proto__', 'toString', 'nie-ma']) {
      expect(spelniony(w as Warunek, projekt('demo'))).toBe(false);
    }
  });
});

describe('ma-wlasna-granice — działka przykładu z innym obrysem (wznowienie asystenta)', () => {
  it('przykład z obrysem z wymiarów to już własna granica', () => {
    const demo = projektDemo();
    expect(spelniony('ma-wlasna-granice', demo, { ostrzezeniaRegul: 0 })).toBe(false);
    const zWymiarow = {
      ...demo,
      site: {
        ...demo.site,
        boundary: [
          [0, 0],
          [20000, 0],
          [20000, 30000],
          [0, 30000],
        ] as typeof demo.site.boundary,
      },
    };
    expect(spelniony('ma-wlasna-granice', zWymiarow, { ostrzezeniaRegul: 0 })).toBe(true);
  });
});
