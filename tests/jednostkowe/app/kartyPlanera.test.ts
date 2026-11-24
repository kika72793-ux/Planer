// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  NAZWA_KANALU,
  ZDARZENIE_ZATRZYMAJ_AUTOZAPIS,
  nasluchujInnychKart,
  ogloszUsunieteDane,
  poprosInneKartyOUsuniecie,
  zatrzymajAutozapisTejKarty,
} from '@/app/kartyPlanera';

// Poprawka po recenzji etapu 23: usuwanie danych prosi inne karty o zatrzymanie autozapisu i przeładowanie.

/** Prosty kanał w pamięci: wiadomość trafia do innych instancji o tej samej nazwie (nie do nadawcy). */
const kanaly = new Set<FakeKanal>();
class FakeKanal {
  onmessage: ((e: MessageEvent) => void) | null = null;
  constructor(readonly nazwa: string) {
    kanaly.add(this);
  }
  postMessage(dane: unknown) {
    for (const k of kanaly)
      if (k !== this && k.nazwa === this.nazwa) k.onmessage?.({ data: dane } as MessageEvent);
  }
  close() {
    kanaly.delete(this);
  }
}

afterEach(() => {
  kanaly.clear();
  vi.unstubAllGlobals();
});

describe('łączność kart', () => {
  it('prośba z jednej karty zatrzymuje autozapis i przeładowuje drugą; nadawcy nie rusza', () => {
    vi.stubGlobal('BroadcastChannel', FakeKanal);
    const przeladuj = vi.fn();
    const zatrzymaj = vi.fn();
    const nadawca = nasluchujInnychKart(vi.fn(), vi.fn()); // ta sama „karta”, co wysyłająca
    const odbiorca = nasluchujInnychKart(przeladuj, zatrzymaj, 'inna-karta');
    expect(poprosInneKartyOUsuniecie()).toBe(true);
    expect(zatrzymaj).toHaveBeenCalledTimes(1);
    expect(przeladuj).toHaveBeenCalledTimes(1);
    odbiorca();
    nadawca();
    expect(kanaly.size).toBe(0);
  });

  it('po usunięciu danych inne karty przeładowują się jeszcze raz (bez zatrzymywania autozapisu), nadawca nie', () => {
    vi.stubGlobal('BroadcastChannel', FakeKanal);
    const przeladujNadawca = vi.fn();
    const przeladuj = vi.fn();
    const zatrzymaj = vi.fn();
    const nadawca = nasluchujInnychKart(przeladujNadawca, vi.fn());
    const odbiorca = nasluchujInnychKart(przeladuj, zatrzymaj, 'inna-karta');
    expect(ogloszUsunieteDane()).toBe(true);
    expect(przeladuj).toHaveBeenCalledTimes(1);
    expect(zatrzymaj).not.toHaveBeenCalled();
    expect(przeladujNadawca).not.toHaveBeenCalled();
    odbiorca();
    nadawca();
  });

  it('obce wiadomości na kanale są ignorowane, kanał nazywa się „planer”', () => {
    vi.stubGlobal('BroadcastChannel', FakeKanal);
    const przeladuj = vi.fn();
    const odbiorca = nasluchujInnychKart(przeladuj, vi.fn());
    const obcy = new FakeKanal(NAZWA_KANALU);
    obcy.postMessage({ typ: 'cos-innego' });
    obcy.postMessage(null);
    expect(przeladuj).not.toHaveBeenCalled();
    expect(NAZWA_KANALU).toBe('planer');
    odbiorca();
  });

  it('bez BroadcastChannel: brak próśb i brak wyjątków', () => {
    vi.stubGlobal('BroadcastChannel', undefined);
    expect(poprosInneKartyOUsuniecie()).toBe(false);
    expect(() => nasluchujInnychKart(vi.fn())()).not.toThrow();
  });

  it('zatrzymanie autozapisu tej karty to zdarzenie na window', () => {
    const sluchacz = vi.fn();
    window.addEventListener(ZDARZENIE_ZATRZYMAJ_AUTOZAPIS, sluchacz);
    zatrzymajAutozapisTejKarty();
    expect(sluchacz).toHaveBeenCalledTimes(1);
    window.removeEventListener(ZDARZENIE_ZATRZYMAJ_AUTOZAPIS, sluchacz);
  });
});
