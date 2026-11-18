import 'fake-indexeddb/auto';
import { clear } from 'idb-keyval';
import type * as Autozapis from '@/zapis/autozapis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wstawGotowiec } from '@/app/wstawGotowiec';
import { zapytajOBrakKopii } from '@/app/zgodaBezKopii';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import { operacjaWstawUklad } from '@/projekt/przeksztalcenia';
import { BEZ_PRZEKSZTALCENIA } from '@/projekt/przeksztalcenia';
import { porazka } from '@/wspolne/wynik';
import { listaMigawek, magazynAutozapisu, utworzMigawke } from '@/zapis/autozapis';

vi.mock('@/app/zgodaBezKopii', () => ({ zapytajOBrakKopii: vi.fn() }));
vi.mock('@/zapis/autozapis', async (oryginal) => {
  const m = await oryginal<typeof Autozapis>();
  return { ...m, utworzMigawke: vi.fn(m.utworzMigawke) };
});

beforeEach(() => clear(magazynAutozapisu()));
afterEach(() => vi.unstubAllGlobals());

function przygotuj() {
  const magazyn = utworzMagazyn(projektDemo());
  const demo = magazyn.getState().historia.projekt;
  const dom = demo.objects.find((o) => o.type === 'house');
  if (!dom) throw new Error('demo bez domu');
  const wstawienie = operacjaWstawUklad([dom], demo.objects, {
    ...BEZ_PRZEKSZTALCENIA,
    przesuniecie: [0, 20_000],
  });
  if (!wstawienie) throw new Error('brak operacji');
  return { magazyn, op: wstawienie.op, przed: demo };
}

describe('wstawGotowiec', () => {
  it('migawka „przed-gotowcem”, jedna operacja i jedno Cofnij', async () => {
    const { magazyn, op, przed } = przygotuj();
    expect(await wstawGotowiec(op, magazyn)).toEqual({ rodzaj: 'wstawiono' });
    const migawki = await listaMigawek();
    expect(migawki.ok && migawki.wartosc.map((m) => m.powod)).toEqual(['przed-gotowcem']);
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(przed.objects.length + 1);
    magazyn.getState().cofnij();
    expect(magazyn.getState().historia.projekt).toEqual(przed);
  });

  it('kopii nie da się zrobić, użytkownik odmawia: projekt bez zmian', async () => {
    const { magazyn, op, przed } = przygotuj();
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    const potwierdz = vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(false);
    expect(await wstawGotowiec(op, magazyn)).toEqual({ rodzaj: 'anulowano' });
    expect(potwierdz.mock.calls[0]?.[0]).toContain('brak miejsca');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });

  it('kopii nie da się zrobić, użytkownik się zgadza: układ wstawiony', async () => {
    const { magazyn, op, przed } = przygotuj();
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(true);
    expect(await wstawGotowiec(op, magazyn)).toEqual({ rodzaj: 'wstawiono' });
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(przed.objects.length + 1);
  });

  it('operacja odrzucona przez walidację: komunikat, projekt bez zmian', async () => {
    const { magazyn, przed } = przygotuj();
    const wynik = await wstawGotowiec({ type: 'removeObject', id: 'nie-ma' }, magazyn);
    expect(wynik.rodzaj).toBe('blad');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });

  it('operacja liczona z projektu po migawce (funkcja od projektu)', async () => {
    const { magazyn, op, przed } = przygotuj();
    const widziane: unknown[] = [];
    const wynik = await wstawGotowiec((p) => {
      widziane.push(p);
      return op;
    }, magazyn);
    expect(wynik).toEqual({ rodzaj: 'wstawiono' });
    expect(widziane).toEqual([przed]);
    // Wywołana po zapisaniu migawki, nie przed.
    expect((await listaMigawek()).ok).toBe(true);
  });

  it('projekt zmienił się w trakcie zapisu migawki: nic nie wstawiono', async () => {
    const { magazyn, op, przed } = przygotuj();
    const funkcja = vi.fn(() => op);
    vi.mocked(utworzMigawke).mockImplementationOnce(async (p, powod) => {
      magazyn.getState().sprobuj({ type: 'removeObject', id: przed.objects[0]?.id ?? '' });
      const m = await vi.importActual<typeof Autozapis>('@/zapis/autozapis');
      return m.utworzMigawke(p, powod);
    });
    const wynik = await wstawGotowiec(funkcja, magazyn);
    expect(wynik.rodzaj).toBe('blad');
    expect(funkcja).not.toHaveBeenCalled();
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(przed.objects.length - 1);
  });

  it('funkcja zwraca null: komunikat, projekt bez zmian', async () => {
    const { magazyn, przed } = przygotuj();
    const wynik = await wstawGotowiec(() => null, magazyn);
    expect(wynik.rodzaj).toBe('blad');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });
});
