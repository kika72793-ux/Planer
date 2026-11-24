// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PrzyciskPomocy } from '@/app/PrzyciskPomocy';

vi.mock('@/app/PomocPanelu', () => ({
  default: ({ panel }: { panel: string }) => <p data-testid="tresc">Treść: {panel}</p>,
}));

afterEach(cleanup);
const przycisk = () => screen.getByRole('button', { name: 'Pomoc: Wymiary' });

describe('PrzyciskPomocy (E12-03c)', () => {
  it('przycisk z nazwą „Pomoc: <tytuł>”, zamknięty: aria-expanded=false, bez aria-controls i regionu', () => {
    render(<PrzyciskPomocy panel="wymiary" tytul="Wymiary" />);
    expect(przycisk().getAttribute('aria-expanded')).toBe('false');
    expect(przycisk().hasAttribute('aria-controls')).toBe(false);
    expect(przycisk().getAttribute('data-pomoc')).toBe('wymiary');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('kliknięcie otwiera region wskazany przez aria-controls; drugie kliknięcie zamyka', async () => {
    render(<PrzyciskPomocy panel="wymiary" tytul="Wymiary" />);
    fireEvent.click(przycisk());
    expect(przycisk().getAttribute('aria-expanded')).toBe('true');
    const region = screen.getByRole('region', { name: 'Pomoc: Wymiary' });
    expect(przycisk().getAttribute('aria-controls')).toBe(region.id);
    expect((await screen.findByTestId('tresc')).textContent).toBe('Treść: wymiary');
    fireEvent.click(przycisk());
    expect(przycisk().getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('region')).toBeNull();
  });

  it('klawiatura: Enter otwiera, Esc zamyka i zostawia fokus na przycisku (nie dochodzi wyżej)', async () => {
    const naKlawiszRodzica = vi.fn();
    render(
      <div onKeyDown={naKlawiszRodzica}>
        <PrzyciskPomocy panel="wymiary" tytul="Wymiary" />
      </div>,
    );
    przycisk().focus();
    fireEvent.click(przycisk()); // Enter na przycisku wywołuje click
    await screen.findByTestId('tresc');
    (screen.getByTestId('tresc') as HTMLElement).tabIndex = -1;
    (screen.getByTestId('tresc') as HTMLElement).focus();
    fireEvent.keyDown(screen.getByTestId('tresc'), { key: 'Escape' });
    expect(screen.queryByRole('region')).toBeNull();
    expect(document.activeElement).toBe(przycisk());
    expect(naKlawiszRodzica).not.toHaveBeenCalled();
    // Esc przy zamkniętej pomocy nie jest połykany
    fireEvent.keyDown(przycisk(), { key: 'Escape' });
    expect(naKlawiszRodzica).toHaveBeenCalledTimes(1);
  });
});
