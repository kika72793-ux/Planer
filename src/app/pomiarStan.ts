import type { RodzajPomiaru, StanPomiaru } from '@/widok2d/pomiar';

/**
 * Przejścia stanu pomiaru dla panelu (E11-05b): to samo, co `pustyPomiar` i `cofnijPunkt` z
 * `widok2d/pomiar.ts`, zapisane tu, żeby panel nie tworzył wspólnego kawałka z warstwą pomiaru
 * (budżet JS startowego — lista kawałków w `index`). Zgodność pilnuje test `pomiarStan.test.ts`.
 */
export const pusty = (rodzaj: RodzajPomiaru): StanPomiaru => ({
  rodzaj,
  punkty: [],
  zakonczony: false,
});

export const bezOstatniego = (s: StanPomiaru): StanPomiaru =>
  s.punkty.length === 0 ? s : { ...s, punkty: s.punkty.slice(0, -1), zakonczony: false };
