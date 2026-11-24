import { describe, expect, it } from 'vitest';
import {
  noweIdPrzegrody,
  parsujGrubosc,
  parsujLambde,
  parsujRs,
  parsujUKarty,
  sprawdzZrodlo,
  zapiszLambde,
  zapiszRs,
  zapiszU,
} from '@/app/energiaUi';

const wartosc = (w: { ok: boolean; wartosc?: number; blad?: string }) =>
  w.ok ? w.wartosc : w.blad;

describe('energiaUi — jednostki całkowite (E22-06c)', () => {
  it('λ: W/(m·K) z przecinkiem lub kropką → mW/(m·K), najwyżej trzy miejsca', () => {
    expect(wartosc(parsujLambde('0,04'))).toBe(40);
    expect(wartosc(parsujLambde('0.031'))).toBe(31);
    expect(wartosc(parsujLambde('0,0310'))).toBe(31);
    expect(wartosc(parsujLambde('5'))).toBe(5000);
    expect(wartosc(parsujLambde('0,0315'))).toContain('najwyżej trzy miejsca po przecinku');
    expect(parsujLambde('0').ok).toBe(false);
    expect(parsujLambde('5,001').ok).toBe(false);
    expect(parsujLambde('').ok).toBe(false);
    expect(parsujLambde('-1').ok).toBe(false);
    expect(parsujLambde('abc').ok).toBe(false);
  });

  it('rs i U karty: granice schematu', () => {
    expect(wartosc(parsujRs('0,13'))).toBe(1300);
    expect(wartosc(parsujRs('0,0001'))).toBe(1);
    expect(wartosc(parsujRs('10'))).toBe(100_000);
    expect(parsujRs('10,0001').ok).toBe(false);
    expect(parsujRs('0,00001').ok).toBe(false);
    expect(wartosc(parsujUKarty('1,1'))).toBe(1100);
    expect(wartosc(parsujUKarty('10'))).toBe(10_000);
    expect(parsujUKarty('10,001').ok).toBe(false);
    expect(parsujUKarty('99999999999999999999').ok).toBe(false);
  });

  it('grubość: milimetry domyślnie, jednostki i wyrażenia, zakres 1…2000', async () => {
    expect(wartosc(await parsujGrubosc('150'))).toBe(150);
    expect(wartosc(await parsujGrubosc('15 cm'))).toBe(150);
    expect(wartosc(await parsujGrubosc('0,15 m'))).toBe(150);
    expect(wartosc(await parsujGrubosc('10+5'))).toBe(15);
    expect((await parsujGrubosc('0')).ok).toBe(false);
    expect((await parsujGrubosc('2001')).ok).toBe(false);
    expect((await parsujGrubosc('1,5')).ok).toBe(false);
  });

  it('zapis z przecinkiem bez utraty dokładności', () => {
    expect(zapiszLambde(40)).toBe('0,040');
    expect(zapiszU(246)).toBe('0,246');
    expect(zapiszU(10_000)).toBe('10,000');
    expect(zapiszRs(1300)).toBe('0,13');
    expect(zapiszRs(1234)).toBe('0,1234');
    expect(zapiszRs(100_000)).toBe('10,00');
  });

  it('id i źródło', () => {
    expect(noweIdPrzegrody([])).toBe('przegroda-1');
    expect(noweIdPrzegrody(['przegroda-1', 'przegroda-3'])).toBe('przegroda-2');
    expect(sprawdzZrodlo('  ')).toEqual({ ok: true, wartosc: undefined });
    expect(sprawdzZrodlo('https://example.org/karta')).toEqual({
      ok: true,
      wartosc: 'https://example.org/karta',
    });
    expect(sprawdzZrodlo('http://example.org').ok).toBe(false);
    expect(sprawdzZrodlo('https://a b').ok).toBe(false);
  });
});
