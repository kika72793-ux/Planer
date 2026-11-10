import { describe, expect, it } from 'vitest';
import {
  etapyKrokow,
  IKONA_STATUSU,
  losowyId,
  nazwyKrokow,
  NAZWA_STATUSU,
  noweIdWykonawcy,
  opisBlokera,
  opisZakresu,
  STATUSY,
  zapisKroku,
  zKrokiem,
} from '@/app/budowaUi';
import { wczytajProces } from '@/budowa/proces';
import procesDane from '../../../dane/budowa/proces.json';

describe('panel planu budowy — logika (E16-02b)', () => {
  it('każdy status ma słowo i ikonę', () => {
    for (const s of STATUSY) {
      expect(NAZWA_STATUSU[s].length).toBeGreaterThan(0);
      expect(IKONA_STATUSU[s].length).toBeGreaterThan(0);
    }
  });

  it('opisy blokerów: zależność, procedura, dokument i termin bez liczb prawnych', () => {
    const nazwa = (id: string) => `krok ${id}`;
    expect(opisBlokera({ rodzaj: 'zaleznosc', waga: 'twarda', krokId: 'a' }, nazwa)).toContain(
      'krok a',
    );
    expect(opisBlokera({ rodzaj: 'procedura', waga: 'twarda' }, nazwa)).toContain('procedurę');
    expect(
      opisBlokera(
        { rodzaj: 'dokument', waga: 'twarda', krokId: 'a', dokumentId: 'd', nazwa: 'Odpis' },
        nazwa,
      ),
    ).toContain('Odpis');
    expect(
      opisBlokera(
        {
          rodzaj: 'termin',
          waga: 'informacyjna',
          klucz: 'k',
          komunikat: 'brak danych — sprawdź w urzędzie',
          powod: 'nieznany-klucz',
        },
        nazwa,
      ),
    ).toBe('Termin ustawowy — sprawdź w urzędzie');
  });

  it('zapis kroku, zmiany pól i identyfikator wykonawcy', () => {
    expect(zapisKroku(undefined, 'x')).toEqual({ status: 'todo' });
    expect(
      zKrokiem({ status: 'todo', notes: 'a' }, { notes: undefined, remindOn: '2026-12-01' }),
    ).toEqual({
      status: 'todo',
      remindOn: '2026-12-01',
    });
    // Id wykonawcy jest losowe i nie wraca po usunięciu (cofnij/ponów go nie zderza).
    const a = noweIdWykonawcy({ contractors: [] });
    expect(a).toMatch(/^wykonawca-[a-z0-9]{8}$/);
    expect(noweIdWykonawcy({ contractors: [] })).not.toBe(a);
    expect(losowyId('x', new Set())).toMatch(/^x-[a-z0-9]{8}$/);
    expect(opisZakresu(null, null)).toBe('—');
    expect(opisZakresu('2026-01-01', undefined)).toBe('2026-01-01 — …');
  });

  it('nazwy i etapy kroków z procesu', async () => {
    const w = await wczytajProces(async () => procesDane);
    if (!w.ok) throw new Error(w.blad.join('; '));
    expect(nazwyKrokow(w.wartosc).get('ocena-dzialki')).toBe('Ocena działki');
    expect(etapyKrokow(w.wartosc).get('ocena-dzialki')).toBe('dzialka-formalnosci');
  });
});
