// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { createElement, lazy } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Leniwie } from '@/app/Leniwe';

const nigdyNieGotowy = lazy(() => new Promise<{ default: () => null }>(() => {}));
const zepsuty = lazy(() => Promise.reject(new Error('brak sieci')));
const gotowy = lazy(() => Promise.resolve({ default: () => <p>Treść panelu</p> }));

beforeEach(() => {
  // React zgłasza przechwycony błąd renderu w konsoli — w tych testach jest oczekiwany.
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Leniwie', () => {
  it('w trakcie wczytywania pokazuje napis z aria-live (nie role=status)', () => {
    render(<Leniwie opis="panel obiektu">{() => createElement(nigdyNieGotowy)}</Leniwie>);
    const napis = screen.getByText('Ładowanie: panel obiektu…');
    expect(napis.getAttribute('aria-live')).toBe('polite');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('po wczytaniu pokazuje treść zamiast napisu', async () => {
    render(<Leniwie opis="panel">{() => createElement(gotowy)}</Leniwie>);
    await waitFor(() => expect(screen.getByText('Treść panelu')).toBeTruthy());
    expect(screen.queryByText(/Ładowanie/)).toBeNull();
  });

  it('„zastepczy” zastępuje napis (układ bez skoku)', () => {
    render(
      <Leniwie opis="rozdzielacz" zastepczy={<div data-testid="miejsce" />}>
        {() => createElement(nigdyNieGotowy)}
      </Leniwie>,
    );
    expect(screen.getByTestId('miejsce')).toBeTruthy();
    expect(screen.queryByText(/Ładowanie/)).toBeNull();
  });

  it('błąd wczytania: komunikat z przyciskiem ponowienia', async () => {
    render(<Leniwie opis="historia wersji">{() => createElement(zepsuty)}</Leniwie>);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Nie udało się wczytać: historia wersji');
    expect(screen.getByRole('button', { name: 'Spróbuj ponownie' })).toBeTruthy();
  });

  it('„cicho”: błąd wczytania nie pokazuje komunikatu (element opcjonalny)', async () => {
    const { container } = render(
      <Leniwie opis="rozdzielacz" cicho zastepczy={<i data-testid="miejsce" />}>
        {() => createElement(zepsuty)}
      </Leniwie>,
    );
    await waitFor(() => expect(screen.queryByTestId('miejsce')).toBeNull());
    expect(screen.queryByRole('alert')).toBeNull();
    expect(container.textContent).toBe('');
  });
});
