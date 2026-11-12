// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Podpowiedz } from '@/ui/Podpowiedz';

afterEach(cleanup);

function przygotuj(naZmiane?: (o: boolean) => void) {
  render(
    <Podpowiedz etykieta="SSO" nazwa="Co to znaczy: SSO" naZmiane={naZmiane}>
      Treść podpowiedzi
    </Podpowiedz>,
  );
  return screen.getByRole('button', { name: 'SSO' });
}

describe('Podpowiedz (E19-02c)', () => {
  it('jest zamknięta: aria-expanded=false, bez aria-controls i bez regionu', () => {
    const b = przygotuj();
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(b.hasAttribute('aria-controls')).toBe(false);
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('klik otwiera region wskazany przez aria-controls, drugi klik zamyka; fokus zostaje na przycisku', () => {
    const naZmiane = vi.fn();
    const b = przygotuj(naZmiane);
    b.focus();
    fireEvent.click(b);
    const region = screen.getByRole('region', { name: 'Co to znaczy: SSO' });
    expect(b.getAttribute('aria-expanded')).toBe('true');
    expect(b.getAttribute('aria-controls')).toBe(region.id);
    expect(region.textContent).toBe('Treść podpowiedzi');
    expect(document.activeElement).toBe(b);
    fireEvent.click(b);
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(b);
    expect(naZmiane.mock.calls).toEqual([[true], [false]]);
  });

  it('Esc zamyka otwartą podpowiedź i nie propaguje zdarzenia; zamknięta go nie zatrzymuje', () => {
    const wyzej = vi.fn();
    render(
      <div onKeyDown={wyzej}>
        <Podpowiedz etykieta="SSZ" nazwa="Co to znaczy: SSZ">
          x
        </Podpowiedz>
      </div>,
    );
    const b = screen.getByRole('button', { name: 'SSZ' });
    fireEvent.keyDown(b, { key: 'Escape' });
    expect(wyzej).toHaveBeenCalledTimes(1);
    fireEvent.click(b);
    fireEvent.keyDown(b, { key: 'Escape' });
    expect(screen.queryByRole('region')).toBeNull();
    expect(wyzej).toHaveBeenCalledTimes(1);
  });

  it('Esc przy fokusie na odnośniku w regionie zwraca fokus na przycisk', () => {
    render(
      <Podpowiedz etykieta="SSO" nazwa="Co to znaczy: SSO">
        <a href="https://example.com">źródło</a>
      </Podpowiedz>,
    );
    const b = screen.getByRole('button', { name: 'SSO' });
    fireEvent.click(b);
    const link = screen.getByRole('link', { name: 'źródło' });
    link.focus();
    expect(document.activeElement).toBe(link);
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(b);
  });

  it('cel dotyku na telefonie: klasy min-h-11 i min-w-11', () => {
    const b = przygotuj();
    expect(b.className).toContain('max-sm:min-h-11');
    expect(b.className).toContain('max-sm:min-w-11');
  });
});
