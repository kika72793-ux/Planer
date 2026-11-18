// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rozdzielacz } from '@/ui/Rozdzielacz';

let klatki: FrameRequestCallback[] = [];
beforeEach(() => {
  klatki = [];
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => klatki.push(cb));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => void (klatki[id - 1] = () => {}));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const klatka = () => act(() => klatki.splice(0).forEach((cb) => cb(0)));

function przygotuj(wartosc = 50) {
  const naZmiane = vi.fn();
  const naZapis = vi.fn();
  render(
    <Rozdzielacz
      wartosc={wartosc}
      naZmiane={naZmiane}
      naZapis={naZapis}
      zakres={() => ({ lewa: 0, prawa: 1000 })}
    />,
  );
  return { el: screen.getByRole('separator'), naZmiane, naZapis };
}

describe('Rozdzielacz', () => {
  it('ma atrybuty ARIA, fokus i pole chwytu ≥ 12 px', () => {
    const { el } = przygotuj(60);
    expect(el.getAttribute('aria-orientation')).toBe('vertical');
    expect(el.getAttribute('aria-valuenow')).toBe('60');
    expect(el.getAttribute('aria-valuemin')).toBe('20');
    expect(el.getAttribute('aria-valuemax')).toBe('80');
    expect(el.getAttribute('aria-valuetext')).toBe('Rzut 2D: 60 %');
    expect(el.getAttribute('aria-label')).toBe('Proporcje widoków 2D i 3D');
    expect(el.tabIndex).toBe(0);
    expect(parseInt(el.style.width)).toBeGreaterThanOrEqual(12);
    expect(el.style.touchAction).toBe('none');
  });
  it('klawiatura zmienia i zapisuje; obcy klawisz nie jest przechwytywany', () => {
    const { el, naZmiane, naZapis } = przygotuj(50);
    expect(fireEvent.keyDown(el, { key: 'ArrowRight' })).toBe(false);
    expect(naZmiane).toHaveBeenLastCalledWith(55);
    expect(naZapis).toHaveBeenLastCalledWith(55);
    fireEvent.keyDown(el, { key: 'Home' });
    expect(naZapis).toHaveBeenLastCalledWith(20);
    naZmiane.mockClear();
    naZapis.mockClear();
    expect(fireEvent.keyDown(el, { key: 'Tab' })).toBe(true);
    expect(naZmiane).not.toHaveBeenCalled();
    expect(naZapis).not.toHaveBeenCalled();
  });
  it('przeciąganie: raz na klatkę, zapis raz po puszczeniu', () => {
    const { el, naZmiane, naZapis } = przygotuj(50);
    fireEvent.pointerDown(el, { pointerId: 1, clientX: 500 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 600 });
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 700 });
    expect(naZmiane).not.toHaveBeenCalled();
    klatka();
    expect(naZmiane).toHaveBeenCalledTimes(1);
    expect(naZmiane).toHaveBeenLastCalledWith(70);
    expect(naZapis).not.toHaveBeenCalled();
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 5000 });
    fireEvent.pointerUp(el, { pointerId: 1 });
    expect(naZmiane).toHaveBeenLastCalledWith(80);
    expect(naZapis).toHaveBeenCalledTimes(1);
    expect(naZapis).toHaveBeenCalledWith(80);
    fireEvent.lostPointerCapture(el, { pointerId: 1 });
    expect(naZapis).toHaveBeenCalledTimes(1);
  });
  it('ignoruje obcy wskaźnik i ruch bez wciśnięcia', () => {
    const { el, naZmiane } = przygotuj(50);
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 600 });
    fireEvent.pointerDown(el, { pointerId: 1, clientX: 500 });
    fireEvent.pointerMove(el, { pointerId: 2, clientX: 700 });
    klatka();
    expect(naZmiane).not.toHaveBeenCalled();
  });
  it('dwuklik ustawia 50 i zapisuje', () => {
    const { el, naZmiane, naZapis } = przygotuj(30);
    fireEvent.doubleClick(el);
    expect(naZmiane).toHaveBeenCalledWith(50);
    expect(naZapis).toHaveBeenCalledWith(50);
  });

  it('przyciski „Węższy/Szerszy” zmieniają podział o krok i zapisują (WCAG 2.5.7)', () => {
    const { naZmiane, naZapis } = przygotuj(50);
    fireEvent.click(screen.getByRole('button', { name: 'Szerszy widok po lewej' }));
    expect(naZmiane).toHaveBeenLastCalledWith(55);
    expect(naZapis).toHaveBeenLastCalledWith(55);
    fireEvent.click(screen.getByRole('button', { name: 'Węższy widok po lewej' }));
    expect(naZapis).toHaveBeenLastCalledWith(45);
  });

  it('przyciski są wyłączone na krańcach, a separator ich nie zawiera', () => {
    przygotuj(80);
    expect(screen.getByRole('button', { name: 'Szerszy widok po lewej' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByRole('separator').querySelector('button')).toBeNull();
  });
});
