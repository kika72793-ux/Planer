// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JoystickWirtualny } from '@/ui/JoystickWirtualny';

afterEach(cleanup);

function przygotuj() {
  const naZmiane = vi.fn();
  render(<JoystickWirtualny naZmiane={naZmiane} />);
  const el = screen.getByTestId('joystick');
  el.getBoundingClientRect = () => new DOMRect(0, 0, 120, 120);
  return { el, naZmiane };
}
const ruch = (pointerId: number, clientX: number, clientY: number) => ({
  pointerId,
  clientX,
  clientY,
});

describe('JoystickWirtualny', () => {
  it('ma touch-action: none i jest ukryty dla czytników', () => {
    const { el } = przygotuj();
    expect(el.style.touchAction).toBe('none');
    expect(el.getAttribute('aria-hidden')).toBe('true');
  });
  it('śledzi jeden palec: obcy pointerId jest ignorowany, zwolnienie zeruje', () => {
    const { el, naZmiane } = przygotuj();
    fireEvent.pointerDown(el, ruch(1, 60, 0));
    expect(naZmiane).toHaveBeenLastCalledWith(0, 1);
    fireEvent.pointerDown(el, ruch(2, 0, 60));
    fireEvent.pointerMove(el, ruch(2, 0, 60));
    expect(naZmiane).toHaveBeenCalledTimes(1);
    fireEvent.pointerMove(el, ruch(1, 120, 60));
    expect(naZmiane).toHaveBeenLastCalledWith(1, 0);
    fireEvent.pointerUp(el, ruch(2, 0, 0));
    expect(naZmiane).toHaveBeenCalledTimes(2);
    fireEvent.pointerUp(el, ruch(1, 120, 60));
    expect(naZmiane).toHaveBeenLastCalledWith(0, 0);
    fireEvent.pointerMove(el, ruch(1, 120, 60));
    expect(naZmiane).toHaveBeenCalledTimes(3);
  });
  it('pointercancel też zeruje wychylenie', () => {
    const { el, naZmiane } = przygotuj();
    fireEvent.pointerDown(el, ruch(3, 60, 0));
    fireEvent.pointerCancel(el, ruch(3, 60, 0));
    expect(naZmiane).toHaveBeenLastCalledWith(0, 0);
  });
});
