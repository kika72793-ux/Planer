import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import indeksSurowy from '@dane/poradniki/indeks.json';
import tabela from '../../wzorcowe/proces.poradniki.json';
import { schematProcesu, wszystkieKroki } from '@/budowa/proces';
import { schematIndeksuPoradnikow, type Poradnik } from '@/wiedza/poradnik';
import {
  opisOdwolania,
  ostrzezeniaPowiazan,
  poradnikEtapu,
  poradnikiWariantu,
  poradnikKroku,
  type ZestawyKluczy,
} from '@/wiedza/powiazania';

function el<T>(t: readonly T[], i: number): T {
  const w = t[i];
  if (w === undefined) throw new Error('brak elementu');
  return w;
}
const proces = schematProcesu.parse(surowyProces);
const indeks = schematIndeksuPoradnikow.parse(indeksSurowy);
const oracle: Record<string, string> = tabela;
const poradnik = (): Poradnik =>
  structuredClone(
    JSON.parse(readFileSync('tests/wzorcowe/poradniki-fikcyjne/poprawny.json', 'utf8')) as Poradnik,
  );
const widocznyIndeks = (status: 'planowany' | 'do-recenzji' | 'gotowy') => ({
  ...indeks,
  poradniki: indeks.poradniki.map((p) => ({ ...p, status })),
});

describe('poradnikKroku — tabela dla wszystkich kroków', () => {
  it('90 kroków = ręczna tabela (skrypt poradniki-licz.py)', () => {
    const kroki = wszystkieKroki(proces);
    expect(kroki).toHaveLength(90);
    expect(Object.keys(oracle)).toHaveLength(90);
    for (const status of ['do-recenzji', 'gotowy'] as const)
      for (const k of kroki)
        expect(poradnikKroku(proces, widocznyIndeks(status), k.id), k.id).toBe(oracle[k.id]);
  });
  it('planowany → brak odnośnika', () => {
    for (const k of wszystkieKroki(proces))
      expect(poradnikKroku(proces, widocznyIndeks('planowany'), k.id)).toBeNull();
  });
  it('klucze z prototypu i nieznane → null', () => {
    const i = widocznyIndeks('gotowy');
    for (const k of ['constructor', '__proto__', 'toString', 'nie-ma'])
      expect(poradnikKroku(proces, i, k)).toBeNull();
  });
  it('krok bez poradnika w indeksie → null', () => {
    expect(poradnikKroku(proces, { ...indeks, poradniki: [] }, 'zgloszenie-budowy')).toBeNull();
  });
});

describe('poradnikEtapu', () => {
  it('etap z poradnikiem, bez poradnika, nieznany, prototyp', () => {
    const i = widocznyIndeks('do-recenzji');
    const zPoradnikiem = proces.etapy.find((e) => e.poradnik !== undefined);
    if (zPoradnikiem !== undefined)
      expect(poradnikEtapu(proces, i, zPoradnikiem.id)).toBe(zPoradnikiem.poradnik);
    const bez = proces.etapy.find((e) => e.poradnik === undefined);
    if (bez !== undefined) expect(poradnikEtapu(proces, i, bez.id)).toBeNull();
    expect(poradnikEtapu(proces, i, 'constructor')).toBeNull();
    expect(poradnikEtapu(proces, widocznyIndeks('planowany'), el(proces.etapy, 0).id)).toBeNull();
  });
});

describe('poradnikiWariantu', () => {
  it('tylko widoczne wpisy ze wskazaną grupą', () => {
    const i = {
      ...indeks,
      poradniki: [
        { slug: 'a', tytul: 'A', etap: 'e', status: 'do-recenzji' as const, warianty: ['sciany'] },
        { slug: 'b', tytul: 'B', etap: 'e', status: 'planowany' as const, warianty: ['sciany'] },
        { slug: 'c', tytul: 'C', etap: 'e', status: 'gotowy' as const },
      ],
    };
    expect(poradnikiWariantu(i, 'sciany').map((p) => p.slug)).toEqual(['a']);
    expect(poradnikiWariantu(i, 'constructor')).toEqual([]);
  });
});

describe('ostrzezeniaPowiazan', () => {
  const zestawy: ZestawyKluczy = {
    'ZE-1': {
      reguly: [{ klucz: 'regula-a', progi: [{ nazwa: 'prog-a' }] }],
      doUzupelnienia: [{ klucz: 'planowana' }],
    },
  };
  const etap = el(proces.etapy, 1);
  const baza = () => {
    const p = poradnik();
    p.etap = etap.id;
    p.kroki = [el(etap.kroki, 0).id];
    return p;
  };
  it('poprawne powiązania bez ostrzeżeń', () => {
    const p = baza();
    p.odwolania = [
      { zestaw: 'ZE-1', klucz: 'regula-a', prog: 'prog-a' },
      { zestaw: 'ZE-1', klucz: 'planowana' },
    ];
    p.sekcje.plusyMinusy.warianty = ['g1'];
    expect(ostrzezeniaPowiazan(p, proces, zestawy, ['g1'])).toEqual([]);
    expect(ostrzezeniaPowiazan(p, proces, zestawy)).toEqual([]);
  });
  it('nieznany etap i krok → ostrzeżenia, nie wyjątek', () => {
    const p = baza();
    p.etap = 'nie-ma-etapu';
    p.kroki = ['nie-ma-kroku', el(etap.kroki, 0).id];
    const o = ostrzezeniaPowiazan(p, proces, zestawy);
    expect(o).toEqual(['Nieznany etap „nie-ma-etapu”.', 'Nieznany krok „nie-ma-kroku”.']);
  });
  it('krok z innego etapu', () => {
    const p = baza();
    p.kroki = [el(el(proces.etapy, 0).kroki, 0).id];
    expect(ostrzezeniaPowiazan(p, proces, zestawy).join()).toMatch(/nie należy do etapu/);
  });
  it('odwołania i warianty', () => {
    const p = baza();
    p.odwolania = [
      { zestaw: 'constructor', klucz: 'x' },
      { zestaw: 'ZE-1', klucz: 'nie-ma' },
      { zestaw: 'ZE-1', klucz: 'regula-a', prog: 'zly' },
    ];
    p.sekcje.plusyMinusy.warianty = ['nie-ma-grupy'];
    const o = ostrzezeniaPowiazan(p, proces, zestawy, ['g1']);
    expect(o).toHaveLength(4);
    expect(o.join()).toMatch(/Nieznany zestaw/);
    expect(o.join()).toMatch(/nie istnieje/);
    expect(o.join()).toMatch(/nie ma progu/);
    expect(o.join()).toMatch(/Nieznana grupa/);
  });
});

describe('opisOdwolania', () => {
  const zestawy: ZestawyKluczy = {
    'ZE-1': {
      reguly: [
        { klucz: 'regula-a', nazwa: 'Nazwa reguły A', progi: [] },
        { klucz: 'bez-nazwy', progi: [] },
      ],
      doUzupelnienia: [
        { klucz: 'planowana', opis: 'Opis planowanej reguły' },
        { klucz: 'regula-a', opis: 'Opis ważniejszy' },
        { klucz: 'pusta' },
      ],
    },
  };
  it('opis doUzupelnienia, potem nazwa reguły, inaczej null', () => {
    expect(opisOdwolania(zestawy, { zestaw: 'ZE-1', klucz: 'planowana' })).toBe(
      'Opis planowanej reguły',
    );
    expect(opisOdwolania(zestawy, { zestaw: 'ZE-1', klucz: 'regula-a' })).toBe('Opis ważniejszy');
    expect(opisOdwolania(zestawy, { zestaw: 'ZE-1', klucz: 'bez-nazwy' })).toBeNull();
    expect(opisOdwolania(zestawy, { zestaw: 'ZE-1', klucz: 'pusta' })).toBeNull();
    expect(opisOdwolania(zestawy, { zestaw: 'ZE-1', klucz: 'nie-ma' })).toBeNull();
    expect(opisOdwolania(zestawy, { zestaw: 'constructor', klucz: 'x' })).toBeNull();
  });
  it('nazwa reguły, gdy brak wpisu doUzupelnienia', () => {
    const z: ZestawyKluczy = {
      Z: { reguly: [{ klucz: 'r', nazwa: 'Nazwa', progi: [] }], doUzupelnienia: [] },
    };
    expect(opisOdwolania(z, { zestaw: 'Z', klucz: 'r' })).toBe('Nazwa');
  });
});
