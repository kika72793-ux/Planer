// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KLUCZ_MOTYWU } from '@/app/motyw';
import { PrzelacznikMotywu } from '@/app/PrzelacznikMotywu';

beforeEach(() => {
  localStorage.clear();
  delete document.documentElement.dataset['motyw'];
});
afterEach(cleanup);

const przycisk = (nazwa: string) => screen.getByRole('button', { name: nazwa });

describe('PrzelacznikMotywu', () => {
  it('grupa „Motyw” z trzema przyciskami; bez zapisu wciśnięty jest „Systemowy”', () => {
    render(<PrzelacznikMotywu />);
    expect(screen.getByRole('group', { name: 'Motyw' })).toBeTruthy();
    expect(przycisk('Jasny').getAttribute('aria-pressed')).toBe('false');
    expect(przycisk('Ciemny').getAttribute('aria-pressed')).toBe('false');
    expect(przycisk('Systemowy').getAttribute('aria-pressed')).toBe('true');
  });

  it('kliknięcie ustawia data-motyw, zapisuje wybór i przesuwa stan wciśnięcia', () => {
    render(<PrzelacznikMotywu />);
    fireEvent.click(przycisk('Ciemny'));
    expect(document.documentElement.dataset['motyw']).toBe('ciemny');
    expect(localStorage.getItem(KLUCZ_MOTYWU)).toBe('ciemny');
    expect(przycisk('Ciemny').getAttribute('aria-pressed')).toBe('true');
    expect(przycisk('Systemowy').getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(przycisk('Jasny'));
    expect(document.documentElement.dataset['motyw']).toBe('jasny');
    expect(localStorage.getItem(KLUCZ_MOTYWU)).toBe('jasny');
  });

  it('zapamiętany wybór jest zaznaczony po ponownym zamontowaniu (jak po przeładowaniu)', () => {
    localStorage.setItem(KLUCZ_MOTYWU, 'ciemny');
    render(<PrzelacznikMotywu />);
    expect(przycisk('Ciemny').getAttribute('aria-pressed')).toBe('true');
  });

  it('ikony są ozdobą (aria-hidden), nazwa przycisku to sam tekst', () => {
    render(<PrzelacznikMotywu />);
    for (const nazwa of ['Jasny', 'Ciemny', 'Systemowy']) {
      expect(przycisk(nazwa).querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    }
  });
});
