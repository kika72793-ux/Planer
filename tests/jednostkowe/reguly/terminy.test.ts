import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import pb from '@reguly-dane/PB-procedury.json';
import wt from '@reguly-dane/WT-2024.json';
import { schematProgu, type Zestaw } from '@/reguly/schemat';
import {
  BRAK_DANYCH_TERMINU,
  informacjaOTerminie,
  odwolanieTerminuRozwiazywalne,
} from '@/reguly/terminy';
import { wczytajZestaw } from '@/reguly/zestaw';

// Fikstury wyłącznie fikcyjne: akt „TEST”, liczby dni i cytaty przykładowe — nie są to przepisy.
const AKT_TESTOWY = { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' };
const DZIEN = '2027-03-01';

function regula(zmiany: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'termin-testowy-v1',
    klucz: 'termin-testowy',
    nazwa: 'Termin testowy',
    rodzaj: 'termin-ustawowy',
    akt: AKT_TESTOWY,
    jednostka: { artykul: '1', ustep: '2' },
    cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
    progi: [{ nazwa: 'termin', wartosc: 7, jednostka: 'dni' }],
    obowiazujeOd: '2001-01-01',
    obowiazujeDo: '2030-12-31',
    weryfikacja: { status: 'niezweryfikowana' },
    ...zmiany,
  };
}

function surowyZestaw(reguly: unknown[], doUzupelnienia: unknown[] = []): Record<string, unknown> {
  return {
    id: 'TEST-1',
    nazwa: 'Zestaw testowy',
    wersja: '1.0.0',
    stanPrawnyNa: null,
    tekstyJednolite: [],
    doUzupelnienia,
    reguly,
  };
}

function wczytaj(surowe: unknown): Zestaw {
  const w = wczytajZestaw(surowe);
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}

function bledy(surowe: unknown): string {
  const w = wczytajZestaw(surowe);
  expect(w.ok).toBe(false);
  return w.ok ? '' : w.blad.join('\n');
}

interface Odwolanie {
  zestaw: string;
  klucz: string;
  prog?: string;
}
const proces = surowyProces as { etapy: { kroki: { id: string; terminy?: Odwolanie[] }[] }[] };
const odwolania = proces.etapy.flatMap((e) =>
  e.kroki.flatMap((k) => (k.terminy ?? []).map((t) => ({ krok: k.id, ...t }))),
);
const zestawy = new Map([pb, wt].map((s) => [s.id, wczytaj(s)]));

describe('schemat reguł: jednostka progu „dni”', () => {
  it('przyjmuje całkowitą liczbę dni ≥ 0, odrzuca ułamek i liczbę ujemną', () => {
    expect(schematProgu.safeParse({ nazwa: 'termin', wartosc: 0, jednostka: 'dni' }).success).toBe(
      true,
    );
    expect(
      schematProgu.safeParse({ nazwa: 'termin', wartosc: 7.5, jednostka: 'dni' }).success,
    ).toBe(false);
    expect(schematProgu.safeParse({ nazwa: 'termin', wartosc: -1, jednostka: 'dni' }).success).toBe(
      false,
    );
  });

  it('reguła „termin-ustawowy” z progiem w dniach przechodzi; ułamek dni odrzucony', () => {
    expect(wczytaj(surowyZestaw([regula()])).reguly).toHaveLength(1);
    expect(
      bledy(
        surowyZestaw([regula({ progi: [{ nazwa: 'termin', wartosc: 0.5, jednostka: 'dni' }] })]),
      ),
    ).toContain('progi.0.wartosc');
  });

  it('termin musi być w dniach; dni nie są dozwolone w innych rodzajach', () => {
    expect(
      bledy(surowyZestaw([regula({ progi: [{ nazwa: 'termin', wartosc: 7, jednostka: 'mm' }] })])),
    ).toContain('Brak progu „termin” (dni)');
    expect(
      bledy(
        surowyZestaw([
          regula({
            rodzaj: 'szerokosc-dojazdu',
            progi: [{ nazwa: 'szerokosc', wartosc: 7, jednostka: 'dni' }],
          }),
        ]),
      ),
    ).toContain('nie ma progu „szerokosc” w dni');
  });

  it('wpis do uzupełnienia przyjmuje ID podzadania (E16-01d)', () => {
    const z = wczytaj(surowyZestaw([], [{ klucz: 'termin-x', opis: 'Opis', zadanie: 'E16-01d' }]));
    expect(z.doUzupelnienia[0]?.zadanie).toBe('E16-01d');
    expect(
      bledy(surowyZestaw([], [{ klucz: 'termin-x', opis: 'Opis', zadanie: 'E16-1' }])),
    ).toContain('doUzupelnienia.0.zadanie');
  });
});

describe('informacjaOTerminie', () => {
  const z = wczytaj(
    surowyZestaw(
      [
        regula(),
        regula({ id: 'termin-stary-v1', klucz: 'termin-stary', obowiazujeDo: '2002-01-01' }),
      ],
      [{ klucz: 'termin-pusty', opis: 'Czeka na tekst jednolity', zadanie: 'E16-01d' }],
    ),
  );
  const ZESTAW = { id: 'TEST-1', wersja: '1.0.0', stanPrawnyNa: null };

  it('wartość z reguły z podstawą prawną i flagą „wymaga sprawdzenia”', () => {
    expect(informacjaOTerminie(z, 'termin-testowy', DZIEN)).toEqual({
      status: 'znany',
      klucz: 'termin-testowy',
      dni: 7,
      podstawa: {
        opis: 'art. 1 ust. 2 (Dz.U. 2000 poz. 9999)',
        cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
        akt: AKT_TESTOWY,
        nazwaReguly: 'Termin testowy',
      },
      regulaId: 'termin-testowy-v1',
      wymagaSprawdzenia: true,
      zestaw: ZESTAW,
    });
  });

  it('„brak danych” dla pustego wpisu, reguły poza datą, nieznanego klucza i progu', () => {
    const brak = (klucz: string, prog?: string) => informacjaOTerminie(z, klucz, DZIEN, prog);
    expect(brak('termin-pusty')).toEqual({
      status: 'brak-danych',
      klucz: 'termin-pusty',
      komunikat: 'brak danych — sprawdź w urzędzie',
      powod: 'do-uzupelnienia',
      zestaw: ZESTAW,
    });
    expect(brak('termin-stary')).toMatchObject({ powod: 'nie-obowiazuje' });
    expect(brak('termin-nieznany')).toMatchObject({ powod: 'nieznany-klucz' });
    expect(brak('termin-testowy', 'inny')).toMatchObject({ powod: 'nieznany-prog' });
  });

  it('rozwiązywalne: reguła albo wpis do uzupełnienia; nieznany klucz — nie', () => {
    expect(odwolanieTerminuRozwiazywalne(z, 'termin-testowy')).toBe(true);
    expect(odwolanieTerminuRozwiazywalne(z, 'termin-pusty')).toBe(true);
    expect(odwolanieTerminuRozwiazywalne(z, 'termin-nieznany')).toBe(false);
  });

  it('niepoprawna data to błąd programisty', () => {
    expect(() => informacjaOTerminie(z, 'termin-testowy', '2027-02-29')).toThrow();
  });
});

describe('dane: terminy procesu budowy w PB-procedury', () => {
  it('proces ma odwołania do terminów', () => {
    expect(odwolania.length).toBeGreaterThan(0);
  });

  it('każde odwołanie „terminy” procesu jest rozwiązywalne w zestawie', () => {
    for (const o of odwolania) {
      const zestaw = zestawy.get(o.zestaw);
      expect(zestaw, `${o.krok}: zestaw ${o.zestaw}`).toBeDefined();
      if (!zestaw) continue;
      expect(odwolanieTerminuRozwiazywalne(zestaw, o.klucz), `${o.krok}: ${o.klucz}`).toBe(true);
      expect(informacjaOTerminie(zestaw, o.klucz, DZIEN, o.prog)).not.toMatchObject({
        powod: 'nieznany-klucz',
      });
    }
  });

  it('dopóki brak tekstu jednolitego: każdy termin procesu to „brak danych”, bez liczb', () => {
    const pbZestaw = zestawy.get('PB-PROCEDURY') as Zestaw;
    expect(pbZestaw.reguly.filter((r) => r.rodzaj === 'termin-ustawowy')).toEqual([]);
    for (const o of odwolania) {
      expect(informacjaOTerminie(pbZestaw, o.klucz, DZIEN, o.prog)).toMatchObject({
        status: 'brak-danych',
        komunikat: BRAK_DANYCH_TERMINU,
        powod: 'do-uzupelnienia',
      });
    }
    const wpisy = pbZestaw.doUzupelnienia.filter((d) => d.klucz.startsWith('termin-'));
    expect(wpisy.map((d) => d.klucz).sort()).toEqual(
      [...new Set(odwolania.map((o) => o.klucz))].sort(),
    );
    for (const d of wpisy) {
      expect(d.zadanie).toBe('E16-01d');
      expect(d.opis, d.klucz).not.toMatch(/\d/);
    }
  });

  it('zestaw WT-2024 bez terminów', () => {
    const w = zestawy.get('WT-2024') as Zestaw;
    expect(w.doUzupelnienia.some((d) => d.klucz.startsWith('termin-'))).toBe(false);
  });
});
