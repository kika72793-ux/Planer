// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useKameraZywa } from '@/widok2d/kameraZywa';

const K = { srodek: [0, 0] as [number, number], skala: 1 };
const ROZMIAR = { szerokosc: 400, wysokosc: 300 };

describe('useKameraZywa', () => {
  it('ustawKamere w trakcie gestu czyści transformację CSS', () => {
    const { result } = renderHook(() => useKameraZywa(ROZMIAR));
    act(() => result.current.ustawKamere(K));
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    (result.current.svgRzutu as { current: SVGSVGElement | null }).current = svg;
    act(() => result.current.ruchKamery((k) => ({ ...k, skala: 2 })));
    expect(svg.style.transform).toContain('matrix');
    act(() => result.current.ustawKamere(result.current.kamera));
    expect(svg.style.transform).toBe('');
  });
});
