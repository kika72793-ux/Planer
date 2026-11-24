import { describe, expect, it } from 'vitest';
import pb from '@reguly-dane/PB-procedury.json';
import vat from '@reguly-dane/VAT.json';
import wt from '@reguly-dane/WT-2024.json';
import { OPIS_RODZAJU } from '@/reguly/rodzaje';
import { schematProgu, type Zestaw } from '@/reguly/schemat';
import { BRAK_DANYCH_STAWKI, informacjaOStawce } from '@/reguly/stawki';
import { informacjaOZestawie, wczytajZestaw } from '@/reguly/zestaw';

// Fikstury wyłącznie fikcyjne: akt „TEST”, stawki, powierzchnie i cytaty przykładowe — nie są
// to przepisy ani prawdziwe stawki podatku.
const AKT_TESTOWY = { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' };
const DZIEN = '2027-03-01';
const KLUCZE_VAT = ['vat-podstawowa', 'vat-obnizona-budownictwo'];

function regula(zmiany: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'stawka-testowa-v1',
    klucz: 'stawka-testowa',
    nazwa: 'Stawka testowa',
    rodzaj: 'stawka-vat',
    akt: AKT_TESTOWY,
    jednostka: { artykul: '1', ustep: '2' },
    cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
    progi: [{ nazwa: 'stawka', wartosc: 1234, jednostka: 'punkty-bazowe' }],
    obowiazujeOd: '2001-01-01',
    obowiazujeDo: '2030-12-31',
    weryfikacja: {
      status: 'zweryfikowana',
      data: '2026-01-01',
      kto: 'test',
      tekstJednolity: AKT_TESTOWY,
    },
    ...zmiany,
  };
}

function planowana(zmiany: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    klucz: 'stawka-planowana',
    opis: 'Stawka testowa do wpisania z tekstu jednolitego',
    zadanie: 'E17-01d',
    akt: { publikator: 'Dz.U.', rok: null, pozycja: null, tytul: 'Akt TEST (fikcyjny)' },
    rodzaj: 'stawka-vat',
    miejsce: { jednostka: null, doPotwierdzenia: 'Numer jednostki do ustalenia' },
    progiDoWpisania: [{ nazwa: 'stawka', jednostka: 'punkty-bazowe' }],
    obowiazujeOd: null,
    obowiazujeDo: null,
    ...zmiany,
  };
}

function surowyZestaw(reguly: unknown[], doUzupelnienia: unknown[] = []): Record<string, unknown> {
  return {
    id: 'TEST-1',
    nazwa: 'Zestaw testowy',
    wersja: '1.0.0',
    stanPrawnyNa: '2026-01-01',
    tekstyJednolite: [AKT_TESTOWY],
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

describe('jednostka progu „punkty-bazowe”', () => {
  const prog = (wartosc: number) =>
    schematProgu.safeParse({ nazwa: 'stawka', wartosc, jednostka: 'punkty-bazowe' });

  it('przyjmuje całkowite 0…10 000 (granice włącznie)', () => {
    expect(prog(0).success).toBe(true);
    expect(prog(1250).success).toBe(true);
    expect(prog(10_000).success).toBe(true);
  });

  it('odrzuca ułamek, 10 001 i wartość ujemną', () => {
    expect(prog(12.5).success).toBe(false);
    expect(prog(10_001).success).toBe(false);
    expect(prog(-1).success).toBe(false);
    expect(bledy(surowyZestaw([regula({ progi: [] })]))).toContain('Brak progu „stawka”');
    const zaDuzo = [{ nazwa: 'stawka', wartosc: 10_001, jednostka: 'punkty-bazowe' }];
    expect(bledy(surowyZestaw([regula({ progi: zaDuzo })]))).toContain('reguly.0.progi.0.wartosc');
  });

  it('zakres dotyczy tylko punktów bazowych — mm bez górnej granicy', () => {
    expect(schematProgu.safeParse({ nazwa: 'x', wartosc: 10_001, jednostka: 'mm' }).success).toBe(
      true,
    );
  });
});

describe('rodzaj „stawka-vat” w schemacie', () => {
  it('przyjmuje próg powierzchni użytkowej w mm² i warunek tekstowy', () => {
    const z = wczytaj(
      surowyZestaw([
        regula({
          progi: [
            { nazwa: 'stawka', wartosc: 1234, jednostka: 'punkty-bazowe' },
            { nazwa: 'powierzchnia-uzytkowa-maks', wartosc: 5_000_000, jednostka: 'mm2' },
          ],
          warunki: { warunek: 'Warunek testowy' },
        }),
      ]),
    );
    expect(z.reguly[0]?.progi).toHaveLength(2);
  });

  it('odrzuca stawkę w złej jednostce, nieznany próg i pusty warunek', () => {
    const wMm = [{ nazwa: 'stawka', wartosc: 1, jednostka: 'mm' }];
    expect(bledy(surowyZestaw([regula({ progi: wMm })]))).toContain('nie ma progu „stawka” w mm');
    const obcy = [
      { nazwa: 'stawka', wartosc: 1, jednostka: 'punkty-bazowe' },
      { nazwa: 'odleglosc', wartosc: 1, jednostka: 'mm' },
    ];
    expect(bledy(surowyZestaw([regula({ progi: obcy })]))).toContain('progu „odleglosc”');
    expect(bledy(surowyZestaw([regula({ warunki: { warunek: '  ' } })]))).toContain(
      'Niepoprawny warunek „warunek”',
    );
  });
});

describe('doUzupelnienia z aktem, miejscem i datami do uzupełnienia', () => {
  it('przyjmuje wpis z pustymi rokiem, pozycją, jednostką i datami', () => {
    const z = wczytaj(surowyZestaw([], [planowana()]));
    expect(z.doUzupelnienia[0]?.akt?.rok).toBeNull();
    expect(z.doUzupelnienia[0]?.obowiazujeOd).toBeNull();
  });

  it('odrzuca próg do wpisania niezgodny z rodzajem, bez rodzaju albo powtórzony', () => {
    const zly = [{ nazwa: 'stawka', jednostka: 'mm' }];
    expect(bledy(surowyZestaw([], [planowana({ progiDoWpisania: zly })]))).toContain(
      'doUzupelnienia.0.progiDoWpisania.0',
    );
    const { rodzaj: _, ...bezRodzaju } = planowana();
    expect(bledy(surowyZestaw([], [bezRodzaju]))).toContain('doUzupelnienia.0.rodzaj');
    const dwa = [
      { nazwa: 'stawka', jednostka: 'punkty-bazowe' },
      { nazwa: 'stawka', jednostka: 'punkty-bazowe' },
    ];
    expect(bledy(surowyZestaw([], [planowana({ progiDoWpisania: dwa })]))).toContain(
      'Powtórzony próg',
    );
  });

  it('odrzuca wartość progu w planie i powtórzony klucz', () => {
    const zWartoscia = [{ nazwa: 'stawka', jednostka: 'punkty-bazowe', wartosc: 1 }];
    expect(bledy(surowyZestaw([], [planowana({ progiDoWpisania: zWartoscia })]))).toContain(
      'progiDoWpisania.0',
    );
    expect(bledy(surowyZestaw([], [planowana(), planowana()]))).toContain(
      'Powtórzony klucz do uzupełnienia',
    );
  });
});

describe('informacjaOStawce', () => {
  it('zweryfikowana reguła → stawka w punktach bazowych z podstawą', () => {
    const z = wczytaj(surowyZestaw([regula()]));
    const w = informacjaOStawce(z, 'stawka-testowa', DZIEN);
    expect(w).toMatchObject({
      status: 'znana',
      stawkaBp: 1234,
      regulaId: 'stawka-testowa-v1',
      podstawa: { opis: 'art. 1 ust. 2 (Dz.U. 2000 poz. 9999)', akt: AKT_TESTOWY },
      zestaw: { id: 'TEST-1', wersja: '1.0.0' },
    });
    expect(w).not.toHaveProperty('warunek');
    expect(w).not.toHaveProperty('powierzchniaUzytkowaMaksMm2');
  });

  it('podaje warunek i próg powierzchni z reguły (bez rozstrzygania)', () => {
    const z = wczytaj(
      surowyZestaw([
        regula({
          progi: [
            { nazwa: 'stawka', wartosc: 1234, jednostka: 'punkty-bazowe' },
            { nazwa: 'powierzchnia-uzytkowa-maks', wartosc: 5_000_000, jednostka: 'mm2' },
          ],
          warunki: { warunek: 'Warunek testowy' },
        }),
      ]),
    );
    expect(informacjaOStawce(z, 'stawka-testowa', DZIEN)).toMatchObject({
      status: 'znana',
      warunek: 'Warunek testowy',
      powierzchniaUzytkowaMaksMm2: 5_000_000,
    });
  });

  it('brak danych: do uzupełnienia, nie obowiązuje, niezweryfikowana, nieznany klucz', () => {
    const z = wczytaj(
      surowyZestaw(
        [regula(), regula({ id: 'n-v1', klucz: 'n', weryfikacja: { status: 'niezweryfikowana' } })],
        [planowana()],
      ),
    );
    const powod = (klucz: string, dzien = DZIEN) => {
      const w = informacjaOStawce(z, klucz, dzien);
      expect(w.status).toBe('brak-danych');
      if (w.status === 'brak-danych') expect(w.komunikat).toBe(BRAK_DANYCH_STAWKI);
      return w.status === 'brak-danych' ? w.powod : null;
    };
    expect(powod('stawka-planowana')).toBe('do-uzupelnienia');
    expect(powod('stawka-testowa', '2031-01-01')).toBe('nie-obowiazuje');
    expect(powod('n')).toBe('niezweryfikowana');
    expect(powod('inny')).toBe('nieznany-klucz');
  });

  it('niepoprawna data to błąd programisty', () => {
    const z = wczytaj(surowyZestaw([regula()]));
    expect(() => informacjaOStawce(z, 'stawka-testowa', '2027-02-30')).toThrow();
  });
});

describe('dane reguly/VAT.json', () => {
  const zestaw = wczytaj(vat);

  it('przechodzi schemat, jest niekompletny i nie ma żadnej reguły', () => {
    expect(zestaw.reguly).toEqual([]);
    expect(zestaw.stanPrawnyNa).toBeNull();
    expect(zestaw.tekstyJednolite).toEqual([]);
    expect(informacjaOZestawie(zestaw)).toMatchObject({ kompletny: false, liczbaRegul: 0 });
  });

  it('ma dokładnie klucze z planu, unikalne', () => {
    const klucze = zestaw.doUzupelnienia.map((d) => d.klucz);
    expect(klucze).toEqual(KLUCZE_VAT);
    expect(new Set(klucze).size).toBe(klucze.length);
  });

  it('każdy wpis: akt ustawy bez roku i pozycji, miejsce do potwierdzenia, daty do uzupełnienia', () => {
    for (const d of zestaw.doUzupelnienia) {
      expect(d.akt, d.klucz).toEqual({
        publikator: 'Dz.U.',
        rok: null,
        pozycja: null,
        tytul: 'Ustawa o podatku od towarów i usług',
      });
      expect(d.rodzaj, d.klucz).toBe('stawka-vat');
      expect(d.miejsce?.jednostka, d.klucz).toBeNull();
      expect(d.miejsce?.doPotwierdzenia, d.klucz).toMatch(/tekstu jednolitego/);
      expect(d.obowiazujeOd, d.klucz).toBeNull();
      expect(d.obowiazujeDo, d.klucz).toBeNull();
      expect(d.zadanie, d.klucz).toBe('E17-01d');
    }
  });

  it('stawka obniżona ma zaplanowany próg powierzchni użytkowej (bez wartości)', () => {
    const obnizona = zestaw.doUzupelnienia.find((d) => d.klucz === 'vat-obnizona-budownictwo');
    expect(obnizona?.progiDoWpisania).toEqual([
      { nazwa: 'stawka', jednostka: 'punkty-bazowe' },
      { nazwa: 'powierzchnia-uzytkowa-maks', jednostka: 'mm2' },
    ]);
    const nazwy = Object.keys({
      ...OPIS_RODZAJU['stawka-vat'].progi,
      ...OPIS_RODZAJU['stawka-vat'].progiOpcjonalne,
    });
    expect(nazwy).toEqual(['stawka', 'powierzchnia-uzytkowa-maks']);
  });

  it('brak liczb, procentów i numerów przepisów w tekstach (nic z pamięci)', () => {
    const WZORCE_ZAKAZANE = [
      /\d/, // żadnej cyfry: stawki, progi, numery artykułów i Dz.U. tylko z tekstu jednolitego
      /%/,
      /procent/i,
      /\bproc\./i,
      /\bart\.\s/i,
      /§/,
      /\bm²|\bm2\b/i,
      /\bpoz\./i,
    ];
    const teksty = [
      zestaw.nazwa,
      ...zestaw.doUzupelnienia.flatMap((d) => [
        d.opis,
        d.akt?.tytul ?? '',
        d.miejsce?.doPotwierdzenia ?? '',
      ]),
    ];
    for (const t of teksty) {
      for (const w of WZORCE_ZAKAZANE) expect(t, `${w} w „${t}”`).not.toMatch(w);
    }
    expect(JSON.stringify(vat)).not.toMatch(/"wartosc"|"cytat"/);
  });

  it('każda stawka z zestawu daje „brak danych — wpisz stawkę”', () => {
    for (const klucz of KLUCZE_VAT) {
      expect(informacjaOStawce(zestaw, klucz, DZIEN)).toMatchObject({
        status: 'brak-danych',
        komunikat: BRAK_DANYCH_STAWKI,
        powod: 'do-uzupelnienia',
      });
    }
  });

  it('zestawy WT-2024 i PB-procedury nadal przechodzą schemat', () => {
    expect(wczytajZestaw(wt).ok).toBe(true);
    expect(wczytajZestaw(pb).ok).toBe(true);
  });
});
