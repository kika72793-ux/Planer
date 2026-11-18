import 'fake-indexeddb/auto';
import { clear } from 'idb-keyval';
import type * as Autozapis from '@/zapis/autozapis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { importujDzialke } from '@/app/importDzialki';
import { zapytajOBrakKopii } from '@/app/zgodaBezKopii';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import type { Operacja } from '@/projekt/schemat';
import { porazka } from '@/wspolne/wynik';
import { listaMigawek, magazynAutozapisu, utworzMigawke } from '@/zapis/autozapis';

// Prawdziwy zapis (fake-indexeddb), z możliwością wymuszenia porażki kopii w pojedynczym teście.
vi.mock('@/app/zgodaBezKopii', () => ({ zapytajOBrakKopii: vi.fn() }));
vi.mock('@/zapis/autozapis', async (oryginal) => {
  const m = await oryginal<typeof Autozapis>();
  return { ...m, utworzMigawke: vi.fn(m.utworzMigawke) };
});
vi.mock('@/uslugi/analityka', () => ({ wyslijZdarzenie: vi.fn() }));

beforeEach(() => clear(magazynAutozapisu()));
afterEach(() => vi.unstubAllGlobals());

const NOWA_GRANICA: Operacja = {
  type: 'setBoundary',
  boundary: [
    [0, 0],
    [30_000, 0],
    [30_000, 20_000],
    [0, 20_000],
  ],
};

describe('importujDzialke', () => {
  it('tworzy migawkę „przed-importem”, podmienia granicę jedną operacją i można ją cofnąć', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const przedGranica = magazyn.getState().historia.projekt.site.boundary;
    const wynik = await importujDzialke(NOWA_GRANICA, magazyn);
    expect(wynik).toEqual({ rodzaj: 'zaimportowano' });
    expect(magazyn.getState().historia.projekt.site.boundary).toEqual(
      NOWA_GRANICA.type === 'setBoundary' ? NOWA_GRANICA.boundary : [],
    );
    const migawki = await listaMigawek();
    expect(migawki.ok && migawki.wartosc.map((m) => m.powod)).toEqual(['przed-importem']);
    magazyn.getState().cofnij();
    expect(magazyn.getState().historia.projekt.site.boundary).toEqual(przedGranica);
  });

  it('kopii nie da się zrobić, użytkownik odmawia: nic się nie zmienia', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const przed = magazyn.getState().historia.projekt;
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    const potwierdz = vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(false);
    expect(await importujDzialke(NOWA_GRANICA, magazyn)).toEqual({ rodzaj: 'anulowano' });
    expect(potwierdz.mock.calls[0]?.[0]).toContain('brak miejsca');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });

  it('kopii nie da się zrobić, użytkownik się zgadza: granica zastąpiona', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(true);
    expect(await importujDzialke(NOWA_GRANICA, magazyn)).toEqual({ rodzaj: 'zaimportowano' });
    expect(magazyn.getState().historia.projekt.site.boundary).toHaveLength(4);
  });

  it('operacja odrzucona przez projekt: komunikat błędu, projekt bez zmian', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const przed = magazyn.getState().historia.projekt;
    const zla: Operacja = {
      type: 'setBoundary',
      boundary: [
        [0, 0],
        [1000, 0],
        [2000, 0],
      ],
    };
    const wynik = await importujDzialke(zla, magazyn);
    expect(wynik.rodzaj).toBe('blad');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });
});
