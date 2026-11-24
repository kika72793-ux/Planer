import { describe, expect, it } from 'vitest';
import { fragmentNazwyPliku } from '@/widok2d/nazwaPlikuPdf';

describe('fragmentNazwyPliku', () => {
  it('transliteruje polskie litery zamiast zamieniać je na _', () => {
    expect(fragmentNazwyPliku('Żółć gęślą jaźń')).toBe('Zolc_gesla_jazn');
    expect(fragmentNazwyPliku('ŁÓDŹ')).toBe('LODZ');
  });
  it('zlewa inne znaki, obcina brzegi, a pusty wynik daje zapas', () => {
    expect(fragmentNazwyPliku('12/3 AB')).toBe('12_3_AB');
    expect(fragmentNazwyPliku('  ///  ')).toBe('projekt');
    expect(fragmentNazwyPliku(null)).toBe('projekt');
    expect(fragmentNazwyPliku(undefined, 'x')).toBe('x');
  });
});
