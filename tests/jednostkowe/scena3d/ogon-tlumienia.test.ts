import { describe, expect, it } from 'vitest';
import {
  czyOgonTlumienia,
  PROG_OGONA_TLUMIENIA,
  TLUMIENIE_BAZOWE,
  wspolczynnikTlumienia,
} from '@/scena3d/kamera';

/*
 * E23-04c — ogon tłumienia orbity. Przy wolnym rysowaniu (3–4 kl./s) tłumienie w stałym ułamku klatki
 * trwało dziesiątki sekund i blokowało stuknięcie po obrocie (tablet, e2e `mobilne-gesty-3d`).
 */
describe('czyOgonTlumienia', () => {
  it('ruch z e2e (≈ 5 mm w klatce przy odległości ≈ 62 m) to już ogon', () => {
    expect(czyOgonTlumienia(0.0054, 62)).toBe(true);
  });

  it('żywy ruch (obrót palcem) nie jest ogonem', () => {
    expect(czyOgonTlumienia(0.5, 62)).toBe(false);
    expect(czyOgonTlumienia(PROG_OGONA_TLUMIENIA * 62, 62)).toBe(false);
  });

  it('brak ruchu, odległość zerowa i wartości nieskończone nie uruchamiają domknięcia', () => {
    expect(czyOgonTlumienia(0, 62)).toBe(false);
    expect(czyOgonTlumienia(0.001, 0)).toBe(false);
    expect(czyOgonTlumienia(Number.NaN, 62)).toBe(false);
    expect(czyOgonTlumienia(0.001, Number.POSITIVE_INFINITY)).toBe(false);
  });

  it('próg rośnie z odległością od celu', () => {
    expect(czyOgonTlumienia(0.005, 100)).toBe(true);
    expect(czyOgonTlumienia(0.005, 10)).toBe(false);
  });
});

describe('wspolczynnikTlumienia', () => {
  it('przy 60 kl./s daje współczynnik bazowy', () => {
    expect(wspolczynnikTlumienia(1 / 60)).toBeCloseTo(TLUMIENIE_BAZOWE, 10);
  });

  it('ten sam przebieg w czasie: 5 kl./s po 12 klatek bazowych', () => {
    const n = 12;
    const wolno = Math.pow(1 - wspolczynnikTlumienia(n / 60), 1);
    expect(wolno).toBeCloseTo(Math.pow(1 - TLUMIENIE_BAZOWE, n), 10);
  });

  it('rośnie z czasem klatki, ale ma górną granicę 0,25 s i nie przekracza 1', () => {
    expect(wspolczynnikTlumienia(0.1)).toBeGreaterThan(wspolczynnikTlumienia(0.02));
    expect(wspolczynnikTlumienia(10)).toBe(wspolczynnikTlumienia(0.25));
    expect(wspolczynnikTlumienia(10)).toBeLessThan(1);
  });

  it('zły czas klatki (0, ujemny, NaN) daje wartość bazową', () => {
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(wspolczynnikTlumienia(dt)).toBe(TLUMIENIE_BAZOWE);
  });
});
