import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Rysowanie from '@/widok2d/rysowanie';

/*
 * Kolejka zdarzeń rysowania przed wczytaniem modułu `widok2d/rysowanie` i ponowna próba po błędzie
 * wczytania (E18-04). Moduł stanu trzyma pamięć obietnicy, więc każdy test wczytuje go od nowa.
 */

type Ustaw = (
  f: (s: { punkty: [number, number][]; kursor: [number, number] | null } | null) => never,
) => void;

async function swiezy(zaladuj: () => unknown) {
  vi.resetModules();
  vi.doMock('@/widok2d/rysowanie', zaladuj as never);
  return import('@/app/stanRysowania');
}

const prawdziwy = () => vi.importActual<typeof Rysowanie>('@/widok2d/rysowanie');
const pusto = () => new Promise<void>((r) => setTimeout(r, 0));

afterEach(() => {
  vi.doUnmock('@/widok2d/rysowanie');
  vi.restoreAllMocks();
});

describe('trybRysowania — kolejka przed wczytaniem modułu', () => {
  it('zdarzenia przed wczytaniem wykonują się po nim, w kolejności, jako funkcyjne ustaw', async () => {
    let wczytaj!: (m: unknown) => void;
    const opoznione = new Promise((r) => (wczytaj = r));
    const { trybRysowania } = await swiezy(() => opoznione);
    let stan: { punkty: [number, number][]; kursor: [number, number] | null } | null = {
      punkty: [],
      kursor: null,
    };
    const ustaw: Ustaw = (f) => {
      stan = f(stan as never) as never;
    };
    const tryb = trybRysowania({ punkty: [], kursor: null }, ustaw as never);
    tryb.naKlik([1230, 4560], false);
    tryb.naKursor([2000, 2000], false);
    tryb.naKlik([5001, 5001], true);
    await pusto();
    expect(stan).toEqual({ punkty: [], kursor: null });
    wczytaj(await prawdziwy());
    await pusto();
    expect(stan).toEqual({
      punkty: [
        [1250, 4550],
        [5000, 5000],
      ],
      kursor: [2000, 2000],
    });
  });
});

describe('trybRysowania — błąd wczytania', () => {
  it('czyści pamięć obietnicy, daje komunikat raz i ponawia przy następnym kliknięciu', async () => {
    let proby = 0;
    const { trybRysowania, KOMUNIKAT_BLEDU_RYSOWANIA } = await swiezy(async () => {
      proby++;
      if (proby === 1) throw new Error('sieć');
      return prawdziwy();
    });
    const nieobsluzone = vi.fn();
    process.on('unhandledRejection', nieobsluzone);
    const komunikaty: string[] = [];
    let stan: { punkty: [number, number][]; kursor: null } | null = { punkty: [], kursor: null };
    const ustaw: Ustaw = (f) => {
      stan = f(stan as never) as never;
    };
    const tryb = trybRysowania({ punkty: [], kursor: null }, ustaw as never, (t) =>
      komunikaty.push(t),
    );
    tryb.naKlik([1000, 1000], false);
    tryb.naKlik([2000, 2000], false);
    await pusto();
    await pusto();
    expect(proby).toBe(1);
    expect(komunikaty).toEqual([KOMUNIKAT_BLEDU_RYSOWANIA]);
    expect(stan).toEqual({ punkty: [], kursor: null });
    // Render po błędzie ani ruch kursora nie ponawiają i nie powtarzają komunikatu.
    trybRysowania({ punkty: [], kursor: null }, ustaw as never, (t) => komunikaty.push(t));
    tryb.naKursor([3000, 3000], false);
    await pusto();
    expect(proby).toBe(1);
    expect(komunikaty).toHaveLength(1);
    // Kliknięcie ponawia próbę i tym razem działa.
    tryb.naKlik([3000, 3000], false);
    await vi.waitFor(() => expect(stan).toEqual({ punkty: [[3000, 3000]], kursor: null }));
    expect(proby).toBe(2);
    expect(komunikaty).toHaveLength(1);
    process.off('unhandledRejection', nieobsluzone);
    expect(nieobsluzone).not.toHaveBeenCalled();
  });
});
