import { describe, expect, it } from 'vitest';
import { cienieWKlatce, opisCieni, stanCieni } from '@/scena3d/cienie';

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

describe('kaskady cieni (E9-03c): okna bliskie w stanie i opisie', () => {
  const okno = (autoUpdate: boolean, needsUpdate: boolean) => ({
    shadow: { autoUpdate, needsUpdate },
  });
  const zWezlem = (
    glowny: { autoUpdate: boolean; needsUpdate: boolean },
    wezel: { lights: ReturnType<typeof okno>[]; aktywne: boolean[]; kaskady?: number },
  ) => ({ isLight: true, castShadow: true, shadow: { ...glowny, shadowNode: wezel } });

  it('przebieg działającego okna bliskiego liczy się jako cienie w klatce', () => {
    const s = scena(
      zWezlem(
        { autoUpdate: false, needsUpdate: false },
        { lights: [okno(false, false), okno(false, true)], aktywne: [true, true], kaskady: 3 },
      ),
    );
    expect(stanCieni({ enabled: true }, s).needsUpdate).toBe(true);
    expect(cienieWKlatce(stanCieni({ enabled: true }, s), s)).toBe(true);
  });
  it('okno wyłączone (poza zasięgiem) nie liczy się, nawet z zalegającym needsUpdate', () => {
    const s = scena(
      zWezlem(
        { autoUpdate: false, needsUpdate: false },
        { lights: [okno(false, true), okno(false, false)], aktywne: [false, true] },
      ),
    );
    expect(stanCieni({ enabled: true }, s)).toEqual({
      enabled: true,
      autoUpdate: false,
      needsUpdate: false,
    });
  });
  it('mapa daleka nadal liczy się sama (zmiana projektu / słońca)', () => {
    const s = scena(
      zWezlem(
        { autoUpdate: false, needsUpdate: true },
        { lights: [okno(false, false), okno(false, false)], aktywne: [true, true] },
      ),
    );
    expect(stanCieni({ enabled: true }, s).needsUpdate).toBe(true);
  });
  it('opisCieni: brak światła rzucającego cień → brak', () => {
    expect(opisCieni(scena(siatka))).toEqual({ tryb: 'brak', kaskady: 0, aktywne: 0 });
    expect(opisCieni(scena({ isLight: true, castShadow: false }))).toEqual({
      tryb: 'brak',
      kaskady: 0,
      aktywne: 0,
    });
  });
  it('opisCieni: zwykłe światło z cieniem → pojedyncza', () => {
    expect(
      opisCieni(scena({ isLight: true, castShadow: true, shadow: { autoUpdate: false } })),
    ).toEqual({ tryb: 'pojedyncza', kaskady: 1, aktywne: 0 });
  });
  it('opisCieni: węzeł kaskad → kaskadowe z liczbą kaskad i działających okien', () => {
    const wezel = {
      lights: [okno(false, false), okno(false, false)],
      aktywne: [false, true],
      kaskady: 2,
    };
    expect(opisCieni(scena(zWezlem({ autoUpdate: false, needsUpdate: false }, wezel)))).toEqual({
      tryb: 'kaskadowe',
      kaskady: 2,
      aktywne: 1,
    });
    expect(
      opisCieni(
        scena(
          zWezlem(
            { autoUpdate: false, needsUpdate: false },
            { ...wezel, aktywne: [true, true], kaskady: 3 },
          ),
        ),
      ),
    ).toEqual({ tryb: 'kaskadowe', kaskady: 3, aktywne: 2 });
  });
});
