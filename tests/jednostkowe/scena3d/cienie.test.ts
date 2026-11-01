import { describe, expect, it } from 'vitest';
import { cienieWKlatce, stanCieni } from '@/scena3d/cienie';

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

describe('stanCieni (WebGPURenderer: odświeżanie przez light.shadow)', () => {
  const swiatloZCieniem = (autoUpdate: boolean, needsUpdate: boolean) => ({
    isLight: true,
    castShadow: true,
    shadow: { autoUpdate, needsUpdate },
  });
  it('czyta flagi z pierwszego światła rzucającego cień', () => {
    const s = scena({ isLight: true, castShadow: false }, swiatloZCieniem(false, true));
    expect(stanCieni({ enabled: true }, s)).toEqual({
      enabled: true,
      autoUpdate: false,
      needsUpdate: true,
    });
    expect(cienieWKlatce(stanCieni({ enabled: true }, s), s)).toBe(true);
  });
  it('bez światła rzucającego cień: brak odświeżenia', () => {
    const s = scena(siatka);
    expect(cienieWKlatce(stanCieni({ enabled: true }, s), s)).toBe(false);
  });
});
