import { describe, expect, it } from 'vitest';
import { nazwaZOpisu } from '@/app/PoradnikiPrzepisy';

describe('nazwaZOpisu — czytelna nazwa przepisu do uzupełnienia', () => {
  it('bierze początek opisu do dwukropka lub myślnika', () => {
    expect(nazwaZOpisu('Budynek mieszkalny jednorodzinny: procedura według przepisów')).toBe(
      'Budynek mieszkalny jednorodzinny',
    );
    expect(nazwaZOpisu('Wiata — progi do potwierdzenia')).toBe('Wiata');
  });

  it('bez opisu lub przy zbyt długim początku — brak nazwy (tekst ogólny w UI)', () => {
    expect(nazwaZOpisu(null)).toBeNull();
    expect(nazwaZOpisu('')).toBeNull();
    expect(nazwaZOpisu('x'.repeat(81))).toBeNull();
  });
});
