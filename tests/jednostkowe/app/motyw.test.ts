import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  KLUCZ_MOTYWU,
  MOTYW_DOMYSLNY,
  wczytajMotyw,
  zapiszMotyw,
  zastosujMotyw,
} from '@/app/motyw';

const pamiec = (dane: Record<string, string>) => ({
  getItem: (k: string) => dane[k] ?? null,
  setItem: (k: string, v: string) => void (dane[k] = v),
});
const rzuca = () => {
  throw new DOMException('x', 'SecurityError');
};

describe('wczytajMotyw', () => {
  it('klucz zgodny z planem', () => {
    expect(KLUCZ_MOTYWU).toBe('planer-dzialki-motyw');
  });
  it('brak pamięci i puste dane → systemowy', () => {
    expect(wczytajMotyw(undefined)).toBe(MOTYW_DOMYSLNY);
    expect(wczytajMotyw(pamiec({}))).toBe('systemowy');
  });
  it.each(['jasny', 'ciemny', 'systemowy'] as const)('poprawna wartość %s', (m) => {
    expect(wczytajMotyw(pamiec({ [KLUCZ_MOTYWU]: m }))).toBe(m);
  });
  it.each(['dark', '', 'Ciemny', ' jasny', 'jasny '])('zła wartość %j → systemowy', (v) => {
    expect(wczytajMotyw(pamiec({ [KLUCZ_MOTYWU]: v }))).toBe('systemowy');
  });
  it('getItem rzuca (SecurityError) → systemowy', () => {
    expect(wczytajMotyw({ getItem: rzuca })).toBe('systemowy');
  });
});

describe('zapiszMotyw', () => {
  it('zapisuje wybór pod właściwym kluczem', () => {
    const dane: Record<string, string> = {};
    expect(zapiszMotyw(pamiec(dane), 'ciemny')).toBe(true);
    expect(dane).toEqual({ [KLUCZ_MOTYWU]: 'ciemny' });
  });
  it('brak pamięci lub błąd setItem → false', () => {
    expect(zapiszMotyw(undefined, 'jasny')).toBe(false);
    expect(zapiszMotyw({ setItem: rzuca }, 'jasny')).toBe(false);
  });
});

describe('zastosujMotyw', () => {
  it('ustawia data-motyw', () => {
    const korzen = { dataset: {} as DOMStringMap };
    zastosujMotyw('ciemny', korzen);
    expect(korzen.dataset['motyw']).toBe('ciemny');
    zastosujMotyw('systemowy', korzen);
    expect(korzen.dataset['motyw']).toBe('systemowy');
  });
});

/**
 * Skrypt w index.html ustawia motyw przed pierwszym malowaniem; musi dawać to samo co
 * `wczytajMotyw` + `zastosujMotyw` — także przy błędach pamięci.
 */
describe('skrypt motywu w index.html', () => {
  const html = readFileSync(new URL('../../../index.html', import.meta.url), 'utf8');
  const kod = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];

  const uruchom = (getItem: (k: string) => string | null) => {
    const ustawione: Record<string, string> = {};
    const dokument = {
      documentElement: { setAttribute: (k: string, v: string) => void (ustawione[k] = v) },
    };
    new Function('localStorage', 'document', kod as string)({ getItem }, dokument);
    return ustawione;
  };

  it('jest w index.html przed arkuszem stylów (przed malowaniem)', () => {
    expect(kod).toBeDefined();
    expect(html.indexOf('<script>')).toBeLessThan(html.indexOf('src/app/main.tsx'));
  });

  it.each([
    ['jasny', 'jasny'],
    ['ciemny', 'ciemny'],
    ['systemowy', 'systemowy'],
    ['dark', 'systemowy'],
    ['', 'systemowy'],
    [null, 'systemowy'],
  ])('zapisane %j → data-motyw=%s, tak jak wczytajMotyw', (zapisane, oczekiwane) => {
    const dane: Record<string, string> = zapisane === null ? {} : { [KLUCZ_MOTYWU]: zapisane };
    expect(uruchom((k) => dane[k] ?? null)).toEqual({
      'data-motyw': oczekiwane,
    });
    expect(wczytajMotyw(pamiec(dane))).toBe(oczekiwane);
  });

  it('localStorage rzuca → systemowy', () => {
    expect(uruchom(rzuca)).toEqual({ 'data-motyw': 'systemowy' });
  });
});
