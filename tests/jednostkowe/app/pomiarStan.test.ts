import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bezOstatniego, pusty } from '@/app/pomiarStan';
import { cofnijPunkt, pustyPomiar, type StanPomiaru } from '@/widok2d/pomiar';

/** Przejścia stanu w panelu to kopie funkcji z widoku 2D (budżet startu) — muszą dawać to samo. */
const rodzaj = fc.constantFrom('dlugosc', 'pole') as fc.Arbitrary<'dlugosc' | 'pole'>;
const stan: fc.Arbitrary<StanPomiaru> = fc.record({
  rodzaj,
  punkty: fc.array(fc.tuple(fc.integer(), fc.integer()), { maxLength: 8 }),
  zakonczony: fc.boolean(),
});

describe('pomiarStan = widok2d/pomiar', () => {
  it('pusty = pustyPomiar', () => {
    fc.assert(
      fc.property(rodzaj, (r) => {
        expect(pusty(r)).toEqual(pustyPomiar(r));
      }),
    );
  });

  it('bezOstatniego = cofnijPunkt', () => {
    fc.assert(
      fc.property(stan, (s) => {
        expect(bezOstatniego(s)).toEqual(cofnijPunkt(s));
      }),
    );
  });
});
