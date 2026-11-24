import { describe, expect, it } from 'vitest';
import { schematJednostkiRedakcyjnej, type Regula, type Zestaw } from '@/reguly/schemat';
import {
  informacjaOZestawie,
  opisPodstawy,
  regulyNaDzien,
  wczytajZestaw,
  zastosujNadpisania,
} from '@/reguly/zestaw';
import wt2024 from '@reguly-dane/WT-2024.json';

// Fikstury wyłącznie fikcyjne: akt „TEST”, cytaty przykładowe — nie są to przepisy.
const AKT_TESTOWY = { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' };

function regula(zmiany: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'test-odleglosc',
    klucz: 'test-odleglosc',
    nazwa: 'Reguła testowa',
    rodzaj: 'sciana-od-granicy',
    akt: AKT_TESTOWY,
    jednostka: { paragraf: '1', ustep: '2', punkt: '3', litera: 'a' },
    cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
    progi: [{ nazwa: 'odleglosc', wartosc: 1234, jednostka: 'mm' }],
    warunki: { otwory: 'z-otworami' },
    obowiazujeOd: '2001-01-01',
    obowiazujeDo: null,
    weryfikacja: { status: 'niezweryfikowana' },
    ...zmiany,
  };
}

function zestaw(reguly: unknown[], zmiany: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'TEST-1',
    nazwa: 'Zestaw testowy',
    wersja: '1.0.0',
    stanPrawnyNa: null,
    tekstyJednolite: [],
    doUzupelnienia: [],
    reguly,
    ...zmiany,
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

describe('wczytajZestaw', () => {
  it('przyjmuje poprawny zestaw', () => {
    const z = wczytaj(zestaw([regula()]));
    expect(z.reguly[0]?.progi[0]?.wartosc).toBe(1234);
  });

  it('odrzuca regułę bez cytatu, z pustym i ze zbyt krótkim cytatem', () => {
    const { cytat: _, ...bezCytatu } = regula();
    expect(bledy(zestaw([bezCytatu]))).toContain('reguly.0.cytat');
    expect(bledy(zestaw([regula({ cytat: '   ' })]))).toContain('reguly.0.cytat');
    expect(bledy(zestaw([regula({ cytat: '…' })]))).toContain('reguly.0.cytat');
  });

  it('odrzuca regułę bez daty „obowiązuje od” i z datą niepoprawną', () => {
    const { obowiazujeOd: _, ...bezDaty } = regula();
    expect(bledy(zestaw([bezDaty]))).toContain('reguly.0.obowiazujeOd');
    expect(bledy(zestaw([regula({ obowiazujeOd: '2001-02-30' })]))).toContain('obowiazujeOd');
    const { obowiazujeDo: __, ...bezDo } = regula();
    expect(bledy(zestaw([bezDo]))).toContain('reguly.0.obowiazujeDo');
  });

  it('odrzuca „do” wcześniejsze niż „od”', () => {
    expect(bledy(zestaw([regula({ obowiazujeDo: '2000-12-31' })]))).toContain('wcześniejsza');
  });

  it('odrzuca próg ułamkowy, ujemny i w nieznanej jednostce', () => {
    const prog = (p: Record<string, unknown>) =>
      regula({ progi: [{ nazwa: 'odleglosc', wartosc: 1, jednostka: 'mm', ...p }] });
    expect(bledy(zestaw([prog({ wartosc: 3.5 })]))).toContain('progi.0.wartosc');
    expect(bledy(zestaw([prog({ wartosc: -1 })]))).toContain('progi.0.wartosc');
    expect(bledy(zestaw([prog({ jednostka: 'm' })]))).toContain('progi.0.jednostka');
    const powtorzony = regula({
      progi: [
        { nazwa: 'a', wartosc: 1, jednostka: 'mm' },
        { nazwa: 'a', wartosc: 2, jednostka: 'setne-stopnia' },
      ],
    });
    expect(bledy(zestaw([powtorzony]))).toContain('Powtórzony próg');
  });

  it('odrzuca regułę bez aktu albo z aktem niepełnym', () => {
    const { akt: _, ...bezAktu } = regula();
    expect(bledy(zestaw([bezAktu]))).toContain('reguly.0.akt');
    expect(bledy(zestaw([regula({ akt: { ...AKT_TESTOWY, pozycja: 0 } })]))).toContain('pozycja');
  });

  it('wymaga dokładnie jednego: artykułu albo paragrafu', () => {
    expect(schematJednostkiRedakcyjnej.safeParse({ ustep: '1' }).success).toBe(false);
    expect(schematJednostkiRedakcyjnej.safeParse({ artykul: '1', paragraf: '2' }).success).toBe(
      false,
    );
    expect(schematJednostkiRedakcyjnej.safeParse({ artykul: '29' }).success).toBe(true);
  });

  it('odrzuca powtórzony identyfikator reguły', () => {
    const druga = regula({ klucz: 'inny', obowiazujeOd: '2005-01-01' });
    expect(bledy(zestaw([regula(), druga]))).toContain('Powtórzony identyfikator');
  });

  it('odrzuca nakładające się wersje tej samej reguły', () => {
    const stara = regula({ id: 'test-v1', obowiazujeDo: '2010-12-31' });
    const nowa = regula({ id: 'test-v2', obowiazujeOd: '2010-12-31' });
    expect(bledy(zestaw([stara, nowa]))).toContain('w tym samym czasie');
    const bezKonca = regula({ id: 'test-v0' });
    expect(bledy(zestaw([bezKonca, nowa]))).toContain('w tym samym czasie');
  });

  it('odrzuca zły identyfikator i wersję zestawu', () => {
    expect(bledy(zestaw([], { wersja: '1.0' }))).toContain('semver');
    expect(bledy(zestaw([], { id: 'test' }))).toContain('id');
    expect(bledy(null)).toContain('(zestaw)');
  });

  it('weryfikacja: zweryfikowana reguła wymaga daty, osoby i tekstu jednolitego', () => {
    const weryfikacja = {
      status: 'zweryfikowana',
      data: '2002-01-01',
      kto: 'Tester',
      tekstJednolity: AKT_TESTOWY,
    };
    const zweryfikowana = regula({ weryfikacja });
    expect(bledy(zestaw([zweryfikowana]))).toContain('stanu prawnego na');
    const z = wczytaj(
      zestaw([zweryfikowana], { stanPrawnyNa: '2002-01-01', tekstyJednolite: [AKT_TESTOWY] }),
    );
    expect(informacjaOZestawie(z).kompletny).toBe(true);
    const { kto: _, ...bezOsoby } = weryfikacja;
    expect(bledy(zestaw([regula({ weryfikacja: bezOsoby })]))).toContain('weryfikacja.kto');
  });
});

describe('regulyNaDzien', () => {
  const z = wczytaj(
    zestaw([
      regula({ id: 'test-v1', obowiazujeDo: '2010-12-31' }),
      regula({ id: 'test-v2', obowiazujeOd: '2011-01-01' }),
    ]),
  );
  const ids = (dzien: string) => regulyNaDzien(z, dzien).map((r) => r.id);

  it('wybiera wersję obowiązującą w danym dniu (granice włącznie)', () => {
    expect(ids('2000-12-31')).toEqual([]);
    expect(ids('2001-01-01')).toEqual(['test-v1']);
    expect(ids('2010-12-31')).toEqual(['test-v1']);
    expect(ids('2011-01-01')).toEqual(['test-v2']);
    expect(ids('2099-01-01')).toEqual(['test-v2']);
  });

  it('niepoprawna data to błąd programisty', () => {
    expect(() => regulyNaDzien(z, '2011-13-01')).toThrow('Niepoprawna data');
  });
});

describe('informacjaOZestawie i opisPodstawy', () => {
  it('zestaw WT-2024 przechodzi walidację i jest oznaczony jako niekompletny', () => {
    const info = informacjaOZestawie(wczytaj(wt2024));
    expect(info).toMatchObject({ id: 'WT-2024', stanPrawnyNa: null, kompletny: false });
    expect(info.wersja).toMatch(/^\d+\.\d+\.\d+$/);
    expect(info.liczbaRegul).toBe(0);
    expect(info.doUzupelnienia).toContain('wt-12-sciana-z-otworami');
  });

  it('niezweryfikowana reguła albo plan do uzupełnienia → niekompletny', () => {
    const z = wczytaj(zestaw([regula()], { stanPrawnyNa: '2002-01-01' }));
    expect(informacjaOZestawie(z)).toMatchObject({
      kompletny: false,
      liczbaNiezweryfikowanych: 1,
      stanPrawnyNa: '2002-01-01',
    });
  });

  it('opisuje podstawę prawną z danych reguły', () => {
    const z = wczytaj(zestaw([regula()]));
    const r = z.reguly[0] as Regula;
    expect(opisPodstawy(r)).toBe('§ 1 ust. 2 pkt 3 lit. a (Dz.U. 2000 poz. 9999)');
    expect(opisPodstawy({ ...r, jednostka: { artykul: '7' } })).toBe(
      'art. 7 (Dz.U. 2000 poz. 9999)',
    );
  });
});

describe('zastosujNadpisania', () => {
  const reguly = wczytaj(zestaw([regula()])).reguly;
  const nadpisanie = (zmiany: Record<string, unknown> = {}) => ({
    klucz: 'test-odleglosc',
    prog: 'odleglosc',
    wartosc: 5000,
    jednostka: 'mm',
    zrodlo: { rodzaj: 'MPZP', oznaczenie: 'Uchwała TEST/1', data: '2003-01-01' },
    ...zmiany,
  });

  it('podmienia próg i zachowuje wartość pierwotną oraz źródło', () => {
    const w = zastosujNadpisania(reguly, [nadpisanie(), nadpisanie({ wartosc: 6000 })]);
    expect(w.ok).toBe(true);
    const prog = w.ok ? w.wartosc[0]?.progi[0] : undefined;
    expect(prog).toMatchObject({ wartosc: 6000, nadpisanie: { pierwotnaWartosc: 1234 } });
    expect(reguly[0]?.progi[0]?.wartosc).toBe(1234);
  });

  it('odrzuca nieznany próg, złą jednostkę i niepoprawne dane', () => {
    const w = zastosujNadpisania(reguly, [
      nadpisanie({ klucz: 'brak' }),
      nadpisanie({ prog: 'brak' }),
      nadpisanie({ jednostka: 'setne-stopnia' }),
    ]);
    expect(w.ok ? [] : w.blad).toHaveLength(3);
    const zle = zastosujNadpisania(reguly, [nadpisanie({ wartosc: 1.5 })]);
    expect(zle.ok ? '' : zle.blad.join()).toContain('wartosc');
  });
});
