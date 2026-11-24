// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleKata } from '@/ui/PoleKata';

afterEach(cleanup);

/** Wpisuje tekst w pole i zatwierdza Enterem (jak użytkownik). */
function wpisz(pole: HTMLElement, tekst: string) {
  fireEvent.focus(pole);
  fireEvent.change(pole, { target: { value: tekst } });
  fireEvent.keyDown(pole, { key: 'Enter' });
}

describe('pola z wyrażeniami (E23-09b)', () => {
  it('„22+3” w polu długości daje 25 000 mm jedną zmianą', async () => {
    const zatwierdz = vi.fn(() => null);
    render(<PoleDlugosci etykieta="Szerokość" wartosc={4000} naZatwierdz={zatwierdz} />);
    const pole = screen.getByLabelText('Szerokość');
    wpisz(pole, '22+3');
    // Enter, a zaraz po nim wyjście z pola — liczenie trwa, nie zatwierdza dwa razy.
    fireEvent.blur(pole);
    await waitFor(() => expect(zatwierdz).toHaveBeenCalledWith(25_000));
    await act(async () => {});
    expect(zatwierdz).toHaveBeenCalledTimes(1);
  });

  it('zwykła liczba działa od razu (bez doczytywania)', () => {
    const zatwierdz = vi.fn(() => null);
    render(<PoleDlugosci etykieta="Szerokość" wartosc={4000} naZatwierdz={zatwierdz} />);
    wpisz(screen.getByLabelText('Szerokość'), '5,5');
    expect(zatwierdz).toHaveBeenCalledWith(5_500);
  });

  it('błędne wyrażenie: komunikat jak przy złej liczbie, nic nie zapisane', async () => {
    const zatwierdz = vi.fn(() => null);
    render(<PoleDlugosci etykieta="Szerokość" wartosc={4000} naZatwierdz={zatwierdz} />);
    const pole = screen.getByLabelText('Szerokość');
    wpisz(pole, '1/0');
    expect((await screen.findByRole('alert')).textContent).toMatch(/Dzielenie przez zero/);
    expect(pole.getAttribute('aria-invalid')).toBe('true');
    wpisz(pole, '2+');
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/wyrażeniem/));
    expect(zatwierdz).not.toHaveBeenCalled();
  });

  it('wynik odrzucony przez naZatwierdz zostaje komunikatem w polu', async () => {
    render(<PoleDlugosci etykieta="Szerokość" wartosc={4000} naZatwierdz={() => 'Za mało'} />);
    wpisz(screen.getByLabelText('Szerokość'), '1+1');
    expect((await screen.findByRole('alert')).textContent).toBe('Za mało');
  });

  it('pole kąta liczy wyrażenia w setnych stopnia', async () => {
    const zatwierdz = vi.fn(() => null);
    render(<PoleKata etykieta="Obrót" wartosc={0} naZatwierdz={zatwierdz} />);
    wpisz(screen.getByLabelText('Obrót'), '45+45');
    await waitFor(() => expect(zatwierdz).toHaveBeenCalledWith(9_000));
  });

  it('pole kąta: zwykły kąt od razu', () => {
    const zatwierdz = vi.fn(() => null);
    render(<PoleKata etykieta="Obrót" wartosc={0} naZatwierdz={zatwierdz} />);
    wpisz(screen.getByLabelText('Obrót'), '12,5');
    expect(zatwierdz).toHaveBeenCalledWith(1_250);
  });
});
