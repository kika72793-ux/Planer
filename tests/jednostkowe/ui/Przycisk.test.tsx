// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { klasyPrzycisku, Przycisk } from '@/ui/Przycisk';

afterEach(cleanup);

describe('Przycisk', () => {
  it('domyślnie type="button" (nie wysyła formularza) i woła onClick', () => {
    const klik = vi.fn();
    render(<Przycisk onClick={klik}>Zapisz</Przycisk>);
    const p = screen.getByRole('button', { name: 'Zapisz' });
    expect(p.getAttribute('type')).toBe('button');
    fireEvent.click(p);
    expect(klik).toHaveBeenCalledTimes(1);
  });

  it('pozwala na type="submit", disabled i aria-pressed', () => {
    render(
      <Przycisk type="submit" disabled aria-pressed={true}>
        Wyślij
      </Przycisk>,
    );
    const p = screen.getByRole('button', { name: 'Wyślij' }) as HTMLButtonElement;
    expect(p.type).toBe('submit');
    expect(p.disabled).toBe(true);
    expect(p.getAttribute('aria-pressed')).toBe('true');
  });

  it('dokleja klasy wołającego na końcu', () => {
    render(<Przycisk className="mt-2">OK</Przycisk>);
    expect(screen.getByRole('button', { name: 'OK' }).className).toMatch(/ mt-2$/);
  });
});

describe('klasyPrzycisku', () => {
  it('składa klasy komponentu: baza, wariant i rozmiar', () => {
    expect(klasyPrzycisku()).toBe('przycisk przycisk-drugorzedny przycisk-m');
    expect(klasyPrzycisku('podstawowy', 's')).toBe('przycisk przycisk-podstawowy przycisk-s');
    expect(klasyPrzycisku('ikonowy', 'pasek', 'mt-2')).toBe(
      'przycisk przycisk-ikonowy przycisk-pasek mt-2',
    );
  });
});

/**
 * Wygląd przycisków żyje w style.css (warstwa components). Test sprawdza, że każda klasa
 * składana przez `klasyPrzycisku` ma tam definicję i że stany są zdefiniowane z tokenów.
 */
describe('klasy przycisku w style.css', () => {
  const css = readFileSync(resolve(process.cwd(), 'src/app/style.css'), 'utf8');
  const regula = (klasa: string) => new RegExp(`\\.${klasa}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '';

  it.each(['drugorzedny', 'podstawowy', 'niebezpieczny', 'ikonowy'] as const)(
    'wariant %s jest zdefiniowany',
    (w) => {
      expect(regula(`przycisk-${w}`)).not.toBe('');
    },
  );
  it.each(['m', 's', 'xs', 'pasek'] as const)('rozmiar %s jest zdefiniowany', (r) => {
    expect(regula(`przycisk-${r}`)).not.toBe('');
  });

  it('baza: pierścień fokusu w kolorze „fokus” i przygaszenie wyłączonego', () => {
    const baza = regula('przycisk');
    expect(baza).toContain('focus-visible:ring-fokus');
    expect(baza).toContain('disabled:opacity-40');
  });

  it('najechanie i wciśnięcie tylko dla aktywnych; włączony przełącznik w kolorze akcentu', () => {
    const w = regula('przycisk-drugorzedny');
    expect(w).toContain('enabled:hover:bg-powierzchnia-2');
    expect(w).toContain('enabled:active:');
    expect(w).toContain('aria-pressed:bg-akcent');
  });

  it('żaden wariant nie używa surowej palety Tailwinda (tylko tokeny)', () => {
    for (const k of ['przycisk', 'przycisk-drugorzedny', 'przycisk-podstawowy', 'segment']) {
      expect(regula(k)).not.toMatch(/-(stone|red|green|sky|white|black)\b/);
    }
  });
});
