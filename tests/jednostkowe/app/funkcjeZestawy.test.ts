import { describe, expect, it } from 'vitest';
import { FUNKCJE, preferencjaZestawu, przelaczFunkcje, ZESTAWY } from '@/app/funkcjeZestawy';

/** E21-01b (ADR-049 p. 5–6): tabela zestawów i zależność ceny → kosztorys. */
describe('zestawy funkcji', () => {
  it('„Prosty” chowa ceny, „Pełny” nic, „Ekspert” asystenta i podpowiedzi + zdjęcie przed zakryciem', () => {
    expect(preferencjaZestawu('prosty')).toEqual({
      z: 'prosty',
      wyl: ['ceny'],
      p: 'prosty',
      zz: false,
    });
    expect(preferencjaZestawu('pelny')).toEqual({ z: 'pelny', wyl: [], p: 'pelny', zz: false });
    expect(preferencjaZestawu('ekspert')).toEqual({
      z: 'ekspert',
      wyl: ['asystent', 'podpowiedzi'],
      p: 'ekspert',
      zz: true,
    });
  });

  it('zestawy wyłączają tylko znane funkcje', () => {
    const znane = new Set(FUNKCJE.map((f) => f.id));
    for (const z of ZESTAWY) for (const id of z.wyl) expect(znane.has(id)).toBe(true);
  });

  it('wyłączenie kosztorysu wyłącza ceny; włączenie kosztorysu ich nie włącza', () => {
    expect(przelaczFunkcje([], 'kosztorys', false)).toEqual(['kosztorys', 'ceny']);
    expect(przelaczFunkcje(['kosztorys', 'ceny'], 'kosztorys', true)).toEqual(['ceny']);
    expect(przelaczFunkcje(['meble'], 'meble', true)).toEqual([]);
  });
});
