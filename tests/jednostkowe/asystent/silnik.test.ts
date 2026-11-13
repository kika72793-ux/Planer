import { describe, expect, it } from 'vitest';
import {
  krokStartowy,
  nastepnyKrok,
  numerPytania,
  pominiety,
  zostaloNajwyzej,
  domyslnyNastepny,
} from '@/asystent/silnik';
import type { Scenariusz } from '@/asystent/scenariusz';
import { OPC, PROJEKTY, projekt, scenariusz, wzorzec } from './wspolne';

const SCENARIUSZE = [
  'poprawny',
  'pomijanie',
  'lancuch-10',
  'kreator-4-plus-6',
  'kreator-5-plus-6',
  'lancuch-11-za-dlugi',
];

function przejdz(s: Scenariusz, nazwaProjektu: string, odp: 'pierwsza' | 'ostatnia') {
  const p = projekt(nazwaProjektu);
  const sciezka: string[] = [];
  let id = krokStartowy(s, p);
  while (id !== null) {
    sciezka.push(id);
    const k = s.kroki.find((x) => x.id === id);
    if (k === undefined || k.rodzaj === 'koniec') break;
    const o = k.opcje === undefined ? undefined : odp === 'pierwsza' ? k.opcje[0] : k.opcje.at(-1);
    id = nastepnyKrok(s, id, o?.id, p);
  }
  return sciezka;
}

describe('przejścia i pominięcia = wzorzec ze skryptu Python', () => {
  for (const sn of SCENARIUSZE) {
    it.each(Object.keys(PROJEKTY))(`${sn} / %s`, (pn) => {
      const s = scenariusz(sn);
      for (const odp of ['pierwsza', 'ostatnia'] as const) {
        const w = wzorzec.przejscia[`${sn}|${pn}|${odp}`];
        if (w === undefined) throw new Error('brak wzorca');
        const sciezka = przejdz(s, pn, odp);
        expect(sciezka, odp).toEqual(w.sciezka);
        const numery = sciezka.map((_, i) => numerPytania(s, sciezka.slice(0, i + 1), OPC));
        expect(numery, `numery ${odp}`).toEqual(w.numery);
        expect(
          sciezka.map((id) => zostaloNajwyzej(s, id, OPC)),
          `zostało ${odp}`,
        ).toEqual(w.zostalo);
      }
    });
  }
});

describe('silnik — przypadki szczególne', () => {
  const s = scenariusz('pomijanie');
  const demo = projekt('demo');
  it('pominiety: koniec nigdy, brak pomin nigdy, wszystkie warunki muszą być spełnione', () => {
    const k = (nad: object) => ({ id: 'a', rodzaj: 'droga' as const, tresc: 'x', ...nad });
    const ctx = { ostrzezeniaRegul: 0 };
    const p = projekt('kosztorys-dom');
    expect(pominiety(k({}), p, ctx)).toBe(false);
    expect(pominiety(k({ pomin: [] }), p, ctx)).toBe(false);
    expect(pominiety(k({ pomin: ['ma-dom'] }), p, ctx)).toBe(true);
    expect(pominiety(k({ pomin: ['ma-dom', 'ma-ostrzezenia-regul'] }), p, ctx)).toBe(false);
    expect(pominiety(k({ rodzaj: 'koniec', pomin: ['ma-dom'] }), p, ctx)).toBe(false);
  });
  it('wznowienie z projektu: krok startowy zależy od tego, co projekt już ma', () => {
    expect(krokStartowy(s, demo)).toBe('dzialka');
    expect(krokStartowy(s, projekt('geoportal-dzialka'))).toBe('plan');
    expect(krokStartowy(s, projekt('kosztorys-dom'))).toBe('plan');
  });
  it('nastepnyKrok: nieznany krok, opcja, koniec → null; wybór wymaga opcji', () => {
    const p = projekt('pusty');
    expect(nastepnyKrok(s, 'nie-ma', undefined, p)).toBeNull();
    expect(nastepnyKrok(s, 'constructor', undefined, p)).toBeNull();
    expect(nastepnyKrok(s, 'koniec', undefined, p)).toBeNull();
    expect(nastepnyKrok(s, 'plan', 'nie-ma-takiej', p)).toBeNull();
    expect(nastepnyKrok(s, 'plan', undefined, p)).toBeNull();
    expect(nastepnyKrok(s, 'dzialka', undefined, demo)).toBe('droga');
    expect(nastepnyKrok(s, 'plan', 'mpzp', p)).toBe('dom');
  });
  it('pętla lub urwany krok w danych → null, nie zawieszenie', () => {
    const petla: Scenariusz = {
      ...s,
      kroki: [
        { id: 'a', rodzaj: 'droga', tresc: 'x', nastepny: 'b', pomin: ['ma-dom'] },
        { id: 'b', rodzaj: 'droga', tresc: 'x', nastepny: 'a', pomin: ['ma-dom'] },
      ],
      start: 'a',
    };
    const p = projekt('kosztorys-dom');
    expect(krokStartowy(petla, p)).toBeNull();
    expect(nastepnyKrok(petla, 'a', undefined, p)).toBeNull();
    expect(krokStartowy({ ...petla, start: 'x' }, p)).toBeNull();
    const urwany: Scenariusz = {
      ...petla,
      kroki: [{ id: 'a', rodzaj: 'droga', tresc: 'x', pomin: ['ma-dom'] }],
    };
    expect(krokStartowy(urwany, p)).toBeNull();
  });
  it('domyslnyNastepny: nastepny kroku, potem pierwsza opcja', () => {
    const plan = s.kroki.find((k) => k.id === 'plan');
    const dzialka = s.kroki.find((k) => k.id === 'dzialka');
    if (plan === undefined || dzialka === undefined) throw new Error('brak');
    expect(domyslnyNastepny(plan)).toBe('dom');
    expect(domyslnyNastepny(dzialka)).toBe('droga');
    expect(domyslnyNastepny({ ...dzialka, nastepny: undefined })).toBeUndefined();
  });
  it('numerPytania / zostaloNajwyzej: koniec i nieznane → null lub 0', () => {
    expect(numerPytania(s, ['dzialka', 'nie-ma'], OPC)).toBeNull();
    expect(numerPytania(s, ['nie-ma', 'droga'], OPC)).toBeNull();
    expect(numerPytania(s, [], OPC)).toBeNull();
    expect(numerPytania(s, ['dzialka', 'koniec'], OPC)).toBeNull();
    expect(zostaloNajwyzej(s, 'nie-ma', OPC)).toBeNull();
    expect(zostaloNajwyzej(s, 'koniec', OPC)).toBe(0);
    expect(
      zostaloNajwyzej(
        { ...s, kroki: [{ id: 'a', rodzaj: 'droga', tresc: 'x', nastepny: 'a' }] },
        'a',
        OPC,
      ),
    ).toBeNull();
  });
});
