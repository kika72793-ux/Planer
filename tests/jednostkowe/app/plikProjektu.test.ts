import 'fake-indexeddb/auto';
import { clear } from 'idb-keyval';
import type * as Autozapis from '@/zapis/autozapis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { otworzPlik, przywrocWersje, wyczyscHistorie, type Komunikat } from '@/app/plikProjektu';
import { zapytajOBrakKopii } from '@/app/zgodaBezKopii';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import { listaMigawek, magazynAutozapisu, utworzMigawke } from '@/zapis/autozapis';
import { MAKS_ROZMIAR_PLIKU, serializuj } from '@/zapis/plik';
import type { Projekt } from '@/projekt/schemat';
import { porazka } from '@/wspolne/wynik';

// Prawdziwy zapis (fake-indexeddb), ale z możliwością wymuszenia porażki kopii w pojedynczym teście.
vi.mock('@/app/zgodaBezKopii', () => ({ zapytajOBrakKopii: vi.fn() }));
vi.mock('@/zapis/autozapis', async (oryginal) => {
  const m = await oryginal<typeof Autozapis>();
  return { ...m, utworzMigawke: vi.fn(m.utworzMigawke) };
});

beforeEach(() => clear(magazynAutozapisu()));
afterEach(() => vi.unstubAllGlobals());

function przygotuj() {
  const magazyn = utworzMagazyn(projektDemo());
  const komunikaty: (Komunikat | null)[] = [];
  const z = { magazyn, ustawKomunikat: (k: Komunikat | null) => void komunikaty.push(k) };
  return { magazyn, komunikaty, z };
}

/** Projekt demo bez obiektów — odróżnialny od obecnego (demo ma obiekty) i od jego migawki. */
function projektInny() {
  return { ...projektDemo(), objects: [] };
}

describe('otworzPlik', () => {
  it('za duży plik: komunikat o błędzie, projekt bez zmian', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const przed = magazyn.getState().historia.projekt;
    const plik = { size: MAKS_ROZMIAR_PLIKU + 1, name: 'x.json' } as File;
    await otworzPlik(plik, z);
    expect(komunikaty).toEqual([
      { rodzaj: 'blad', tresc: 'Plik jest za duży, by był projektem działki' },
    ]);
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });

  it('nieczytelny plik: komunikat z powodem', async () => {
    const { komunikaty, z } = przygotuj();
    const plik = {
      size: 1,
      name: 'x.json',
      text: () => Promise.reject(new Error('dysk')),
    } as unknown as File;
    await otworzPlik(plik, z);
    expect(komunikaty[0]).toMatchObject({
      rodzaj: 'blad',
      tresc: 'Nie udało się odczytać pliku x.json',
      szczegoly: ['dysk'],
    });
  });

  it('plik, który nie jest projektem: komunikat, projekt bez zmian', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const przed = magazyn.getState().historia.projekt;
    await otworzPlik(new File(['to nie jest json'], 'zly.json'), z);
    expect(komunikaty).toHaveLength(1);
    expect(komunikaty[0]?.rodzaj).toBe('blad');
    expect(magazyn.getState().historia.projekt).toBe(przed);
  });

  it('poprawny plik: najpierw migawka obecnego projektu, potem podmiana i komunikat', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const nowy = projektInny();
    expect(magazyn.getState().historia.projekt.objects.length).toBeGreaterThan(0);
    await otworzPlik(new File([serializuj(nowy)], 'dzialka.json'), z);
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(nowy.objects.length);
    expect(komunikaty).toEqual([
      {
        rodzaj: 'info',
        tresc: 'Otwarto plik dzialka.json. Poprzedni stan jest w historii wersji.',
      },
    ]);
    const migawki = await listaMigawek();
    expect(migawki.ok && migawki.wartosc.map((m) => m.powod)).toContain('przed-wczytaniem');
  });
});

describe('przywrocWersje', () => {
  it('przywraca zapisaną wersję, zamyka historię i zostawia migawkę obecnego stanu', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const stara = projektInny();
    expect((await utworzMigawke(stara, 'reczna', new Date('2020-01-01T10:00:00Z'))).ok).toBe(true);
    const lista = await listaMigawek();
    const id = lista.ok ? lista.wartosc[0]?.id : undefined;
    expect(id).toBeDefined();
    const zamknij = vi.fn();
    await przywrocWersje(id as string, { ...z, zamknijHistorie: zamknij });
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(stara.objects.length);
    expect(zamknij).toHaveBeenCalledTimes(1);
    expect(komunikaty.at(-1)).toEqual({
      rodzaj: 'info',
      tresc: 'Przywrócono wersję. Poprzedni stan jest w historii wersji.',
    });
    const po = await listaMigawek();
    expect(po.ok && po.wartosc.map((m) => m.powod)).toContain('przed-przywroceniem');
  });

  it('nieznana wersja: komunikat o błędzie, projekt bez zmian, historia nie jest zamykana', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const przed = magazyn.getState().historia.projekt;
    const zamknij = vi.fn();
    await przywrocWersje('nie-ma-takiej', { ...z, zamknijHistorie: zamknij });
    expect(komunikaty).toHaveLength(1);
    expect(komunikaty[0]?.rodzaj).toBe('blad');
    expect(magazyn.getState().historia.projekt).toBe(przed);
    expect(zamknij).not.toHaveBeenCalled();
  });

  it('kopii nie da się zrobić i użytkownik odmawia: projekt zostaje, bez komunikatu sukcesu', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    expect(
      (await utworzMigawke(projektInny(), 'reczna', new Date('2020-01-01T10:00:00Z'))).ok,
    ).toBe(true);
    const lista = await listaMigawek();
    const id = lista.ok ? (lista.wartosc[0]?.id as string) : '';
    const przed = magazyn.getState().historia.projekt;
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    const potwierdz = vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(false);
    const zamknij = vi.fn();
    await przywrocWersje(id, { ...z, zamknijHistorie: zamknij });
    expect(potwierdz).toHaveBeenCalledTimes(1);
    expect(potwierdz.mock.calls[0]?.[0]).toContain('brak miejsca');
    expect(magazyn.getState().historia.projekt).toBe(przed);
    expect(zamknij).not.toHaveBeenCalled();
    expect(komunikaty).toEqual([]);
  });
});

describe('otworzPlik bez kopii', () => {
  it('kopii nie da się zrobić, użytkownik się zgadza: projekt podmieniony, komunikat bez „historii wersji”', async () => {
    const { magazyn, komunikaty, z } = przygotuj();
    const nowy = projektInny();
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(true);
    await otworzPlik(new File([serializuj(nowy)], 'a.json'), z);
    expect(magazyn.getState().historia.projekt.objects).toHaveLength(nowy.objects.length);
    expect(komunikaty).toEqual([{ rodzaj: 'info', tresc: 'Otwarto plik a.json.' }]);
  });
});

describe('wyczyscHistorie (E23-06a)', () => {
  /** Magazyn z kilkoma operacjami (historia i stos cofania niepuste). */
  function zHistoria() {
    const { magazyn, komunikaty, z } = przygotuj();
    const id = magazyn.getState().historia.projekt.objects[0]?.id as string;
    for (const x of [1000, 2000, 3000]) {
      expect(magazyn.getState().sprobuj({ type: 'move', id, to: [x, 5000] }).ok).toBe(true);
    }
    return { magazyn, komunikaty, z };
  }

  it('migawka, bieżący stan identyczny poza historią, stos cofania pusty, komunikat', async () => {
    const { magazyn, komunikaty, z } = zHistoria();
    const przed: Projekt = magazyn.getState().historia.projekt;
    expect(przed.history).toHaveLength(3);
    expect(await wyczyscHistorie(z)).toBe(true);
    const po = magazyn.getState().historia;
    expect(po.projekt).toEqual({ ...przed, history: [] });
    expect(po.cofnij).toEqual([]);
    expect(po.ponow).toEqual([]);
    expect(komunikaty.at(-1)).toEqual({
      rodzaj: 'info',
      tresc:
        'Wyczyszczono historię zmian. Wpisów przed wyczyszczeniem: 3. Cofnij i Ponów w tej sesji już nie działają; wcześniejszy stan przywrócisz z Historii wersji.',
    });
    const lista = await listaMigawek();
    expect(lista.ok && lista.wartosc.map((m) => m.powod)).toEqual([
      'przed-wyczyszczeniem-historii',
    ]);
  });

  it('przywrócenie migawki oddaje projekt razem z historią', async () => {
    const { magazyn, z } = zHistoria();
    const przed = magazyn.getState().historia.projekt;
    await wyczyscHistorie(z);
    const lista = await listaMigawek();
    const id = lista.ok ? (lista.wartosc[0]?.id as string) : '';
    await przywrocWersje(id, { ...z, zamknijHistorie: vi.fn() });
    expect(magazyn.getState().historia.projekt).toEqual(przed);
    expect(magazyn.getState().historia.projekt.history).toHaveLength(3);
  });

  it('kopii nie da się zrobić i użytkownik odmawia: nic się nie zmienia', async () => {
    const { magazyn, komunikaty, z } = zHistoria();
    const przed = magazyn.getState().historia;
    vi.mocked(utworzMigawke).mockResolvedValueOnce(porazka('brak miejsca'));
    vi.mocked(zapytajOBrakKopii).mockResolvedValueOnce(false);
    expect(await wyczyscHistorie(z)).toBe(false);
    expect(magazyn.getState().historia).toBe(przed);
    expect(komunikaty).toEqual([]);
  });
});
