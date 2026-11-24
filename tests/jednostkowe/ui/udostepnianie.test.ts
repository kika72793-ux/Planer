// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { czyMoznaUdostepnic, pobierzPlik, udostepnijPlik } from '@/ui/udostepnianie';

const plik = () => new File(['abc'], 'plan.pdf', { type: 'application/pdf' });

function podstawNavigator(wartosci: Record<string, unknown>) {
  vi.stubGlobal('navigator', wartosci);
}

function blad(nazwa: string) {
  return new DOMException('x', nazwa);
}

let klikniete: HTMLAnchorElement[];
let utworzone: Blob[];
let zwolnione: string[];

beforeEach(() => {
  vi.useFakeTimers();
  klikniete = [];
  utworzone = [];
  zwolnione = [];
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    klikniete.push(this);
  });
  URL.createObjectURL = (b: Blob | MediaSource) => {
    utworzone.push(b as Blob);
    return 'blob:test';
  };
  URL.revokeObjectURL = (u: string) => {
    zwolnione.push(u);
  };
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('czyMoznaUdostepnic', () => {
  it('bez share albo canShare → false', () => {
    podstawNavigator({});
    expect(czyMoznaUdostepnic(plik())).toBe(false);
    podstawNavigator({ share: vi.fn() });
    expect(czyMoznaUdostepnic(plik())).toBe(false);
  });
  it('canShare → false oraz wyjątek canShare → false', () => {
    podstawNavigator({ share: vi.fn(), canShare: () => false });
    expect(czyMoznaUdostepnic(plik())).toBe(false);
    podstawNavigator({
      share: vi.fn(),
      canShare: () => {
        throw new TypeError('x');
      },
    });
    expect(czyMoznaUdostepnic(plik())).toBe(false);
  });
  it('canShare → true', () => {
    podstawNavigator({ share: vi.fn(), canShare: () => true });
    expect(czyMoznaUdostepnic(plik())).toBe(true);
  });
  it('bez navigatora → false', () => {
    vi.stubGlobal('navigator', undefined);
    vi.stubGlobal('navigator', undefined);
    expect(czyMoznaUdostepnic(plik())).toBe(false);
  });
});

describe('udostepnijPlik', () => {
  it('brak share → pobranie z nazwą pliku, URL zwolniony', async () => {
    podstawNavigator({});
    const p = plik();
    expect(await udostepnijPlik(p, 'Plan')).toEqual({ ok: true, wartosc: 'pobrano' });
    expect(klikniete).toHaveLength(1);
    expect(klikniete[0]?.download).toBe('plan.pdf');
    expect(utworzone[0]).toBe(p);
    expect(utworzone[0]?.type).toBe('application/pdf');
    expect(zwolnione).toEqual([]);
    vi.advanceTimersByTime(30_000);
    expect(zwolnione).toEqual(['blob:test']);
    expect(document.querySelector('a[download]')).toBeNull();
  });
  it('canShare false → pobranie, share nie wywołane', async () => {
    const share = vi.fn();
    podstawNavigator({ share, canShare: () => false });
    expect(await udostepnijPlik(plik(), 'Plan')).toEqual({ ok: true, wartosc: 'pobrano' });
    expect(share).not.toHaveBeenCalled();
  });
  it('sukces → udostepniono, plik i tytuł przekazane bez zmian', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    podstawNavigator({ share, canShare: () => true });
    const p = plik();
    expect(await udostepnijPlik(p, 'Plan')).toEqual({ ok: true, wartosc: 'udostepniono' });
    expect(share).toHaveBeenCalledWith({ files: [p], title: 'Plan' });
    expect((share.mock.calls[0]?.[0] as { files: File[] }).files[0]?.name).toBe('plan.pdf');
    expect(klikniete).toHaveLength(0);
  });
  it('AbortError → anulowano bez pobrania', async () => {
    podstawNavigator({
      share: vi.fn().mockRejectedValue(blad('AbortError')),
      canShare: () => true,
    });
    expect(await udostepnijPlik(plik(), 'Plan')).toEqual({ ok: true, wartosc: 'anulowano' });
    expect(klikniete).toHaveLength(0);
  });
  it('NotAllowedError → pobranie', async () => {
    podstawNavigator({
      share: vi.fn().mockRejectedValue(blad('NotAllowedError')),
      canShare: () => true,
    });
    expect(await udostepnijPlik(plik(), 'Plan')).toEqual({ ok: true, wartosc: 'pobrano' });
    expect(klikniete).toHaveLength(1);
  });
  it('inny błąd → porażka z komunikatem; nie-błąd też', async () => {
    podstawNavigator({ share: vi.fn().mockRejectedValue(new Error('x')), canShare: () => true });
    const w = await udostepnijPlik(plik(), 'Plan');
    expect(w.ok).toBe(false);
    podstawNavigator({ share: vi.fn().mockRejectedValue('tekst'), canShare: () => true });
    expect((await udostepnijPlik(plik(), 'Plan')).ok).toBe(false);
    expect(klikniete).toHaveLength(0);
  });
});

describe('pobierzPlik', () => {
  it('zachowuje nazwę i ukrywa element', () => {
    pobierzPlik(new File(['x'], 'a b.csv', { type: 'text/csv' }));
    expect(klikniete[0]?.download).toBe('a b.csv');
    expect(klikniete[0]?.style.display).toBe('none');
  });
});
