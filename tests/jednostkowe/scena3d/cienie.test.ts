import { describe, expect, it } from 'vitest';
import { cienieWKlatce } from '@/scena3d/cienie';

const swiatlo = (castShadow: boolean) => ({ isLight: true, castShadow });
const siatka = { isMesh: true, castShadow: true };
const scena = (...dzieci: object[]) => ({ children: dzieci as never[] });

describe('cienieWKlatce', () => {
  const mapa = (enabled: boolean, autoUpdate: boolean, needsUpdate: boolean) => ({
    enabled,
    autoUpdate,
    needsUpdate,
  });
  it('tak: mapa włączona, odświeżenie zamówione i światło rzuca cień', () => {
    expect(cienieWKlatce(mapa(true, false, true), scena(swiatlo(true)))).toBe(true);
    expect(cienieWKlatce(mapa(true, true, false), scena(siatka, swiatlo(true)))).toBe(true);
  });
  it('nie: poziom bez cieni (światło bez castShadow) mimo needsUpdate', () => {
    expect(cienieWKlatce(mapa(true, false, true), scena(swiatlo(false)))).toBe(false);
  });
  it('nie: brak odświeżenia, wyłączona mapa albo samo siatki z castShadow', () => {
    expect(cienieWKlatce(mapa(true, false, false), scena(swiatlo(true)))).toBe(false);
    expect(cienieWKlatce(mapa(false, true, true), scena(swiatlo(true)))).toBe(false);
    expect(cienieWKlatce(mapa(true, true, true), scena(siatka))).toBe(false);
    expect(cienieWKlatce(mapa(true, true, true), scena())).toBe(false);
  });
});
