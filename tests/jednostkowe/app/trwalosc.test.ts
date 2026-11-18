import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZDARZENIE_PLIKU } from '@/ui/udostepnianie';
import { ROZSZERZENIE } from '@/zapis/plikLekki';
import { utworzMagazyn } from '@/projekt/magazyn';
import { projektDemo } from '@/projekt/demo';
import {
  KLUCZ_TRWALOSCI,
  KLUCZ_ZAPISU_PLIKU,
  dniDoPrzypomnienia,
  odczytajStan,
  odczytajTrwalosc,
  odlozPrzypomnienie,
  oznaczZapisPliku,
  oznaczZmiane,
  start,
  zapytajOTrwalosc,
} from '@/app/trwalosc';

const DZIEN = 86_400_000;
const T0 = Date.UTC(2026, 10, 18, 12);

function pamiec(poczatek: Record<string, string> = {}) {
  const m = new Map(Object.entries(poczatek));
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    m,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('przypomnienie o zapisie pliku', () => {
  it('pierwsza zmiana ustawia punkt odniesienia, kolejne go nie przesuwają', () => {
    const p = pamiec();
    oznaczZmiane(T0, p);
    oznaczZmiane(T0 + 5 * DZIEN, p);
    expect(odczytajStan(p)).toEqual({ zapis: T0, zmiany: true });
  });

  it('pojawia się po 7 dniach przy zmianach, nie wcześniej', () => {
    const stan = { zapis: T0, zmiany: true };
    expect(dniDoPrzypomnienia(stan, T0 + 7 * DZIEN - 1)).toBeNull();
    expect(dniDoPrzypomnienia(stan, T0 + 8 * DZIEN)).toBe(8);
  });

  it('bez zmian od zapisu — cisza, także po latach', () => {
    expect(dniDoPrzypomnienia({ zapis: T0, zmiany: false }, T0 + 400 * DZIEN)).toBeNull();
    expect(dniDoPrzypomnienia(null, T0)).toBeNull();
  });

  it('zapis pliku zeruje, „Przypomnij później” odkłada o 7 dni', () => {
    const p = pamiec();
    oznaczZmiane(T0, p);
    const pozniej = T0 + 8 * DZIEN;
    odlozPrzypomnienie(pozniej, p);
    expect(dniDoPrzypomnienia(odczytajStan(p), pozniej + 6 * DZIEN)).toBeNull();
    expect(dniDoPrzypomnienia(odczytajStan(p), pozniej + 7 * DZIEN)).toBe(15);
    oznaczZapisPliku(pozniej, p);
    expect(odczytajStan(p)).toEqual({ zapis: pozniej, zmiany: false });
  });

  it('uszkodzony albo niedostępny localStorage nie rzuca', () => {
    expect(odczytajStan(pamiec({ [KLUCZ_ZAPISU_PLIKU]: '{zepsute' }))).toBeNull();
    expect(odczytajStan(pamiec({ [KLUCZ_ZAPISU_PLIKU]: '{"zapis":"x"}' }))).toBeNull();
    const rzuca = {
      getItem: () => {
        throw new Error('zablokowany');
      },
      setItem: () => {
        throw new Error('zablokowany');
      },
    };
    expect(odczytajStan(rzuca)).toBeNull();
    expect(() => oznaczZmiane(T0, rzuca)).not.toThrow();
  });
});

describe('trwały magazyn', () => {
  it('pyta raz i zapamiętuje wynik', async () => {
    const p = pamiec();
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('localStorage', p);
    vi.stubGlobal('navigator', { storage: { persist } });
    expect(await zapytajOTrwalosc()).toBe(true);
    expect(await zapytajOTrwalosc()).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    expect(p.m.get(KLUCZ_TRWALOSCI)).toBe('tak');
    expect(odczytajTrwalosc()).toBe(true);
  });

  it('bez API albo przy odmowie nie rzuca', async () => {
    vi.stubGlobal('localStorage', pamiec());
    vi.stubGlobal('navigator', {});
    expect(await zapytajOTrwalosc()).toBeNull();
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.reject(new Error('x')) } });
    expect(await zapytajOTrwalosc()).toBeNull();
    vi.stubGlobal('navigator', { storage: { persist: () => Promise.resolve(false) } });
    expect(await zapytajOTrwalosc()).toBe(false);
    expect(odczytajTrwalosc()).toBe(false);
  });
});

describe('start: pierwsza zmiana użytkownika', () => {
  it('persist po zmianie (raz), nie po wczytaniu projektu', () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('localStorage', pamiec());
    vi.stubGlobal('navigator', { storage: { persist } });
    vi.stubGlobal('window', new EventTarget());
    const magazyn = utworzMagazyn(projektDemo());
    const odepnij = start(magazyn, () => T0);
    magazyn.getState().wczytaj(projektDemo());
    expect(persist).not.toHaveBeenCalled();
    expect(magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] })).toBe(true);
    magazyn.getState().cofnij();
    expect(persist).toHaveBeenCalledTimes(1);
    expect(odczytajStan()).toEqual({ zapis: T0, zmiany: true });
    odepnij();
  });

  it('zmiana → zapis pliku → zmiana: przypomnienie znów wie o zmianach (persist nadal raz)', () => {
    const persist = vi.fn().mockResolvedValue(true);
    vi.stubGlobal('localStorage', pamiec());
    vi.stubGlobal('navigator', { storage: { persist } });
    const okno = new EventTarget();
    vi.stubGlobal('window', okno);
    const magazyn = utworzMagazyn(projektDemo());
    const odepnij = start(magazyn, () => T0);
    expect(magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] })).toBe(true);
    expect(odczytajStan()).toEqual({ zapis: T0, zmiany: true });
    okno.dispatchEvent(new CustomEvent(ZDARZENIE_PLIKU, { detail: `dom${ROZSZERZENIE}` }));
    expect(odczytajStan()).toEqual({ zapis: T0, zmiany: false });
    expect(magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [5000, 12000] })).toBe(true);
    expect(odczytajStan()?.zmiany).toBe(true);
    expect(persist).toHaveBeenCalledTimes(1);
    odepnij();
  });
});
