import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import bazaCenDane from '@dane/ceny/baza-cen.json';
import materialyDane from '@dane/ceny/materialy.json';
import type { UstawieniaBazyCen } from '@/koszty/bazaCen';
import { schematZestawuMaterialow, bledyMaterialow, type Material } from '@/koszty/materialy';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import {
  koszyki,
  listaZakupow,
  porownanie,
  type PozycjaZakupu,
  type StawkiVat,
  type TrybKoszyka,
  type WynikKoszykow,
} from '@/koszty/zakupy';
import type { Notowanie, Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, wczytajWzorzec } from './pomocnicze';

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const USTAWIENIA: Pick<UstawieniaBazyCen, 'dniAktualnosci'> = {
  dniAktualnosci: bazaCenDane.dniAktualnosci,
};

interface Wejscie {
  stawki: StawkiVat;
  pozycje: { element: string; miary: Record<string, number> }[];
  purchases: Record<string, unknown>;
  scenariusze: { nazwa: string; dzien: string; takzeNieaktualne: boolean }[];
}
const wejscie = czytaj('ceny-dom.zakupy-wejscie.json') as Wejscie;
const oczekiwane = czytaj('ceny-dom.zakupy-oczekiwane.json') as {
  scenariusze: {
    nazwa: string;
    lista: unknown[];
    porownanie: unknown[];
    koszyki: Record<string, unknown>;
  }[];
};
const zestaw = schematZestawuMaterialow.parse(czytaj('ceny-dom.materialy-fikcyjne.json'));
const dom = wczytajWzorzec('ceny-dom');
const costsDom = dom.costs as NonNullable<Projekt['costs']>;
const STAWKI: StawkiVat = { 'vat-podstawowa': 1000 };

const pozycjeWzorca = wejscie.pozycje.map((p, i): PozycjaPrzedmiaru => ({
  klucz: `o/${p.element}/${i}`,
  element: p.element as PozycjaPrzedmiaru['element'],
  obiektId: 'o',
  dopasowanie: {},
  miary: p.miary,
  opis: '',
  ostrzezenia: [],
}));
const projektZ = (costs: Partial<NonNullable<Projekt['costs']>>): Pick<Projekt, 'costs'> => ({
  costs: { ...costsDom, ...costs } as NonNullable<Projekt['costs']>,
});
const wzorzec = projektZ({ purchases: wejscie.purchases as never });
const TRYBY: TrybKoszyka[] = ['jeden-sklep', 'najtaniej', 'reczny'];

const tekstKwoty = (x: bigint | null) => (x === null ? null : x.toString());
const koszyk = (w: WynikKoszykow) => ({
  koszyki: w.koszyki.map((k) => ({
    sklepId: k.sklepId,
    pozycje: k.pozycje.map((p) => p.materialId),
    sumaPozycjiGr: k.sumaPozycjiGr.toString(),
    dostawaGr: k.dostawaGr,
    suma: tekstKwoty(k.suma),
    brakujace: k.brakujace,
    komplet: k.komplet,
  })),
  bezCeny: w.bezCeny,
  bezIlosci: w.bezIlosci,
  nieprzypisane: w.nieprzypisane,
  kupione: w.kupione,
  sumaDoKupienia: w.tryb === 'jeden-sklep' ? null : (tekstKwoty(w.sumaDoKupieniaGr) ?? String(0)),
});

describe('lista zakupów — wzorzec ceny-dom (niezależny skrypt zakupy-licz.py)', () => {
  it('materiały fikcyjne są spójne', () => {
    expect(bledyMaterialow(zestaw)).toEqual([]);
  });

  for (const sc of wejscie.scenariusze) {
    describe(`scenariusz ${sc.nazwa}`, () => {
      const oczek = oczekiwane.scenariusze.find((s) => s.nazwa === sc.nazwa);
      if (!oczek) throw new Error('Brak scenariusza');
      const lista = listaZakupow(pozycjeWzorca, zestaw, wzorzec);
      const opcje = { takzeNieaktualne: sc.takzeNieaktualne };
      const por = porownanie(lista, wzorzec, STAWKI, sc.dzien, USTAWIENIA, opcje);

      it('lista zakupów', () => {
        expect(
          lista.map((p) => ({
            materialId: p.materialId,
            zrodloIlosci: p.zrodloIlosci,
            ilosc: p.ilosc,
            bezNormy: p.bezNormy.map((b) => b.klucz),
            kupione: p.kupione,
            sklepId: p.sklepId ?? undefined,
          })),
        ).toEqual(
          (oczek.lista as { sklepId: string | null }[]).map((l) => ({
            ...l,
            sklepId: l.sklepId ?? undefined,
          })),
        );
      });

      it('porównanie', () => {
        expect(
          por.map((w) => ({
            materialId: w.materialId,
            ceny: w.ceny.map((c) => ({
              sklepId: c.sklepId,
              notowanieId: c.notowanieId,
              nieaktualne: c.nieaktualne,
              bruttoGr: c.bruttoGr,
              powodBraku: c.powodBraku ?? null,
              wartoscGr: tekstKwoty(c.wartoscGr),
            })),
            najtanszy: w.najtanszy?.sklepId ?? null,
            najtanszyGr: w.najtanszy?.bruttoGr ?? null,
            roznicaGr: w.roznicaDoNajdrozszegoGr,
            roznicaWartosciGr: tekstKwoty(w.roznicaWartosciGr),
            brakNotowania: w.brakNotowania,
          })),
        ).toEqual(oczek.porownanie);
      });

      for (const tryb of TRYBY) {
        it(`koszyki: ${tryb}`, () => {
          expect(koszyk(koszyki(por, wzorzec, tryb, STAWKI, opcje))).toEqual(oczek.koszyki[tryb]);
        });
      }
    });
  }
});

const zrodlo = { opis: 'Test', url: 'https://example.com/n', dostep: '2026-01-01' };
const mat = (
  id: string,
  jednostka: Material['jednostkaZakupu'],
  zuzycie?: { ilosc: number; na: number },
  miara: 'poleMm2' | 'objetoscMm3' | 'dlugoscMm' | 'sztuki' = 'poleMm2',
  element: Material['zrodla'][number]['element'] = 'posadzka',
  zapasBp?: number,
): Material => ({
  id,
  nazwa: id,
  jednostkaZakupu: jednostka,
  stawkaVat: 'vat-podstawowa',
  fraza: id,
  zrodla: [{ element, miara, ...(zuzycie ? { zuzycie: { ...zuzycie, zrodlo } } : {}) }],
  ...(zapasBp === undefined ? {} : { zapasBp }),
});
const poz = (element: string, miary: PozycjaPrzedmiaru['miary'], dop = {}): PozycjaPrzedmiaru => ({
  klucz: `o/${element}`,
  element: element as PozycjaPrzedmiaru['element'],
  obiektId: 'o',
  dopasowanie: dop,
  miary,
  opis: '',
  ostrzezenia: [],
});
const zestawZ = (...m: Material[]) => ({ materialy: m });
const bezKosztow = projektZ({ purchases: undefined, shops: [], quotes: [] });

describe('lista zakupów — przypadki graniczne', () => {
  it('1 mm² × norma → 1 szt w górę', () => {
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 1 })],
      zestawZ(mat('a', 'szt', { ilosc: 1, na: 1 })),
      bezKosztow,
    );
    expect(l[0]?.ilosc).toBe(1);
  });

  it('norma „na” 3 bez ułamków: 5 na 3 m² dla 1 m² → 2', () => {
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 1_000_000 })],
      zestawZ(mat('a', 'kg', { ilosc: 5, na: 3 })),
      bezKosztow,
    );
    expect(l[0]?.ilosc).toBe(2); // ⌈5/3⌉
  });

  it('10¹⁵ mm³ bez utraty dokładności (zapas 1 bp)', () => {
    const miara = 10 ** 15 + 1;
    const l = listaZakupow(
      [poz('fundament', { objetoscMm3: miara })],
      zestawZ(mat('a', 'm3', { ilosc: 3, na: 7 }, 'objetoscMm3', 'fundament', 1)),
      bezKosztow,
    );
    const dokladnie =
      (BigInt(miara) * 3n * 10_001n + 7n * 10n ** 9n * 10_000n - 1n) / (7n * 10n ** 9n * 10_000n);
    expect(BigInt(l[0]?.ilosc ?? 0)).toBe(dokladnie);
  });

  it('ilość większa niż 2⁵³ → null z ostrzeżeniem', () => {
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 9_000_000_000_000_000 })],
      zestawZ(mat('a', 'szt', { ilosc: 2_000_000, na: 1 })),
      bezKosztow,
    );
    expect(l[0]?.ilosc).toBeNull();
    expect(l[0]?.ostrzezenia).toHaveLength(1);
  });

  it('bez normy: ilość null, miary przedmiaru i klucz „do uzupełnienia”, bez zgadywania', () => {
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 5_000_000 })],
      zestawZ(mat('a', 'szt')),
      bezKosztow,
    );
    expect(l[0]).toMatchObject({
      zrodloIlosci: 'brak-normy',
      ilosc: null,
      bezNormy: [{ klucz: 'a-posadzka', miara: 'poleMm2', wartosc: 5_000_000 }],
    });
  });

  it('norma tylko dla części źródeł: ilość z pokrytych i ostrzeżenie', () => {
    const m = mat('a', 'szt', { ilosc: 1, na: 1 });
    m.zrodla.push({ element: 'sufit', miara: 'poleMm2' });
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 2_000_000 }), poz('sufit', { poleMm2: 3_000_000 })],
      zestawZ(m),
      bezKosztow,
    );
    expect(l[0]).toMatchObject({ ilosc: 2, zrodloIlosci: 'norma-z-danych' });
    expect(l[0]?.bezNormy).toHaveLength(1);
    expect(l[0]?.ostrzezenia).toHaveLength(1);
  });

  it('usage zastępuje normę (w tym brak normy), quantity — całą ilość, 0 też', () => {
    const p = [poz('posadzka', { poleMm2: 2_000_000 })];
    const z = zestawZ(mat('a', 'szt', { ilosc: 1, na: 1 }), mat('b', 'szt'));
    const costs = (purchases: Record<string, unknown>) =>
      projektZ({ purchases: purchases as never });
    const a = listaZakupow(
      p,
      z,
      costs({ a: { usage: { qty: 7, per: 1 } }, b: { usage: { qty: 3, per: 2 } } }),
    );
    expect(a.map((x) => [x.ilosc, x.zrodloIlosci])).toEqual([
      [14, 'norma-wpisana'],
      [3, 'norma-wpisana'],
    ]);
    const b = listaZakupow(
      p,
      z,
      costs({ a: { quantity: 0 }, b: { quantity: 9, bought: true, shopId: 's' } }),
    );
    expect(b.map((x) => [x.ilosc, x.zrodloIlosci, x.kupione, x.sklepId])).toEqual([
      [0, 'ilosc-wpisana', false, null],
      [9, 'ilosc-wpisana', true, 's'],
    ]);
  });

  it('materiał bez pozycji w przedmiarze znika, chyba że ma wpisaną ilość', () => {
    const z = zestawZ(mat('a', 'szt', { ilosc: 1, na: 1 }));
    expect(listaZakupow([], z, bezKosztow)).toEqual([]);
    const w = listaZakupow([], z, projektZ({ purchases: { a: { quantity: 4 } } as never }));
    expect(w[0]).toMatchObject({ ilosc: 4, bezNormy: [] });
  });

  it('dopasowanie źródła (wykończenie) i miara nieobecna w pozycji', () => {
    const m = mat('a', 'szt', { ilosc: 1, na: 1 });
    m.zrodla[0] = {
      ...(m.zrodla[0] as Material['zrodla'][number]),
      dopasowanie: { wykonczenie: 'x' },
    };
    const l = listaZakupow(
      [
        poz('posadzka', { poleMm2: 1_000_000 }, { wykonczenie: 'y' }),
        poz('posadzka', { poleMm2: 3_000_000 }, { wykonczenie: 'x' }),
        poz('posadzka', { dlugoscMm: 5 }, { wykonczenie: 'x' }),
      ],
      zestawZ(m),
      bezKosztow,
    );
    expect(l[0]?.ilosc).toBe(3);
  });

  it('klucze constructor/__proto__ jako id materiału — bez wyjątku', () => {
    const l = listaZakupow(
      [poz('posadzka', { poleMm2: 1_000_000 })],
      zestawZ(mat('constructor', 'szt', { ilosc: 1, na: 1 }), mat('proto', 'szt')),
      projektZ({ purchases: {} }),
    );
    expect(l.map((x) => x.kupione)).toEqual([false, false]);
    const p = porownanie(l, bezKosztow, Object.create(null) as StawkiVat, '2026-06-01', USTAWIENIA);
    expect(p.every((w) => w.brakNotowania)).toBe(true);
  });

  it('dane produkcyjne: lista z materiałami bez norm to „do uzupełnienia”', () => {
    const prawdziwe = schematZestawuMaterialow.parse(materialyDane);
    const l = listaZakupow(pozycjeWzorca, prawdziwe, bezKosztow);
    expect(l.length).toBeGreaterThan(0);
    expect(l.every((x) => x.ilosc === null && x.zrodloIlosci === 'brak-normy')).toBe(true);
  });
});

const N = (
  id: string,
  shopId: string,
  amount: number,
  extra: Partial<Notowanie> = {},
): Notowanie => ({
  id,
  target: { kind: 'material', id: 'm1' },
  shopId,
  amount,
  includesVat: true,
  unit: 'szt',
  date: '2026-05-20',
  source: { kind: 'shelf' },
  ...extra,
});
const sklep = (id: string, dostawaGr?: number, zVat = true) => ({
  id,
  name: id,
  region: '14' as const,
  kind: 'store' as const,
  ...(dostawaGr === undefined ? {} : { delivery: { amount: dostawaGr, includesVat: zVat } }),
});
const pz = (
  id: string,
  ilosc: number | null,
  extra: Partial<PozycjaZakupu> = {},
): PozycjaZakupu => ({
  materialId: id,
  nazwa: id,
  jednostka: 'szt',
  stawkaVat: 'vat-podstawowa',
  zapasBp: 0,
  zrodloIlosci: ilosc === null ? 'brak-normy' : 'norma-z-danych',
  ilosc,
  bezNormy: [],
  kupione: false,
  sklepId: null,
  ostrzezenia: [],
  ...extra,
});
const DZIEN = '2026-06-01';
const cenyDla = (...kw: [string, string, number, Partial<Notowanie>?][]): Notowanie[] =>
  kw.map(([mid, sid, kwota, ex], i) =>
    N(`n${i}`, sid, kwota, { ...ex, target: { kind: 'material', id: mid } }),
  );

describe('porównanie i koszyki — przypadki', () => {
  it('stare notowanie i netto bez stawki nie wchodzą do „najtańszego”; opcja je dopuszcza', () => {
    const p = projektZ({
      shops: [sklep('a'), sklep('b'), sklep('c')],
      quotes: cenyDla(
        ['m1', 'a', 1000, { date: '2025-01-01' }],
        ['m1', 'b', 2000],
        ['m1', 'c', 500, { includesVat: false }],
      ),
    });
    const l = [pz('m1', 2)];
    const bez = porownanie(l, p, {}, DZIEN, USTAWIENIA)[0];
    expect(bez?.najtanszy).toEqual({ sklepId: 'b', bruttoGr: 2000 });
    expect(bez?.ceny.map((c) => c.powodBraku)).toEqual([undefined, undefined, 'netto-bez-stawki']);
    const z = porownanie(l, p, {}, DZIEN, USTAWIENIA, { takzeNieaktualne: true })[0];
    expect(z?.najtanszy).toEqual({ sklepId: 'a', bruttoGr: 1000 });
    expect(z?.roznicaDoNajdrozszegoGr).toBe(1000);
    expect(z?.roznicaWartosciGr).toBe(2000n);
    const ze = porownanie(l, p, { 'vat-podstawowa': 2300 }, DZIEN, USTAWIENIA, {
      takzeNieaktualne: true,
    })[0];
    expect(ze?.najtanszy).toEqual({ sklepId: 'c', bruttoGr: 615 });
    for (const tryb of ['jeden-sklep', 'najtaniej'] as const) {
      const k = koszyki(bez ? [bez] : [], p, tryb, {});
      expect(k.koszyki.map((x) => x.sklepId)).toEqual(tryb === 'najtaniej' ? ['b'] : ['b']);
    }
    const kz = koszyki(z ? [z] : [], p, 'najtaniej', {}, { takzeNieaktualne: true });
    expect(kz.koszyki.map((x) => x.sklepId)).toEqual(['a']);
  });

  it('jednostka notowania ≠ jednostka zakupu: widoczna, ale nieliczona', () => {
    const p = projektZ({
      shops: [sklep('a')],
      quotes: cenyDla(['m1', 'a', 1000, { unit: 'kg' }]),
    });
    const w = porownanie([pz('m1', 1)], p, STAWKI, DZIEN, USTAWIENIA)[0];
    expect(w?.ceny[0]).toMatchObject({
      bruttoGr: null,
      powodBraku: 'inna-jednostka',
      wartoscGr: null,
    });
    expect(w?.najtanszy).toBeNull();
    expect(koszyki(w ? [w] : [], p, 'jeden-sklep', STAWKI).bezCeny).toEqual(['m1']);
  });

  it('pozycja bez ilości: cena jednostkowa porównana, bez wartości; poza koszykami', () => {
    const p = projektZ({
      shops: [sklep('a'), sklep('b')],
      quotes: cenyDla(['m1', 'a', 300], ['m1', 'b', 200]),
    });
    const w = porownanie([pz('m1', null)], p, STAWKI, DZIEN, USTAWIENIA);
    expect(w[0]?.najtanszy?.sklepId).toBe('b');
    expect(w[0]?.roznicaWartosciGr).toBeNull();
    const k = koszyki(w, p, 'najtaniej', STAWKI);
    expect(k.bezIlosci).toEqual(['m1']);
    expect(k.koszyki).toEqual([]);
    expect(k.sumaDoKupieniaGr).toBe(0n);
  });

  it('dostawa decyduje o podziale; kupione poza sumą', () => {
    const p = projektZ({
      shops: [sklep('a', 10_000), sklep('b')],
      quotes: cenyDla(['m1', 'a', 100], ['m1', 'b', 150], ['m2', 'a', 100], ['m2', 'b', 150]),
    });
    const lista = [pz('m1', 10), pz('m2', 10, { kupione: true })];
    const w = porownanie(lista, p, STAWKI, DZIEN, USTAWIENIA);
    const k = koszyki(w, p, 'najtaniej', STAWKI);
    // a: 1000 + 10000 dostawy = 11000, b: 1500 → b
    expect(k.koszyki.map((x) => [x.sklepId, x.suma])).toEqual([['b', 1500n]]);
    expect(k.kupione).toEqual(['m2']);
    expect(k.sumaDoKupieniaGr).toBe(1500n);
  });

  it('dostawa netto: z VAT ze stawki; bez stawki → suma null, sklep pominięty w „najtaniej”', () => {
    const p = projektZ({
      shops: [sklep('a', 1000, false), sklep('b')],
      quotes: cenyDla(['m1', 'a', 100], ['m1', 'b', 500]),
    });
    const w = porownanie([pz('m1', 1)], p, STAWKI, DZIEN, USTAWIENIA);
    const z = koszyki(w, p, 'jeden-sklep', STAWKI);
    expect(z.koszyki[0]).toMatchObject({ sklepId: 'a', dostawaGr: 1100, suma: 1200n });
    const bez = koszyki(w, p, 'jeden-sklep', {});
    expect(bez.koszyki[0]).toMatchObject({ dostawaGr: null, suma: null });
    const naj = koszyki(w, p, 'najtaniej', {});
    expect(naj.koszyki.map((x) => x.sklepId)).toEqual(['b']);
    expect(naj.koszyki[0]?.pozycje[0]?.cenaGr).toBe(500);
    const wA = porownanie([pz('m1', 1, { sklepId: 'a' })], p, {}, DZIEN, USTAWIENIA);
    const reczny = koszyki(wA, p, 'reczny', {});
    expect(reczny.sumaDoKupieniaGr).toBeNull();
  });

  it('tryb ręczny: nieprzypisane, nieznany sklep, brak ceny w wybranym, cena nieaktualna dozwolona', () => {
    const costs = {
      shops: [sklep('a'), sklep('b')],
      quotes: cenyDla(['m1', 'a', 100, { date: '2025-01-01' }], ['m2', 'a', 70]),
      purchases: {
        m1: { shopId: 'a' },
        m2: { shopId: 'b' },
        m3: { shopId: 'nie-ma' },
      },
    };
    const p = projektZ(costs as never);
    const lista = listaZakupow(
      [poz('posadzka', { poleMm2: 1_000_000 })],
      zestawZ(
        mat('m1', 'szt', { ilosc: 1, na: 1 }),
        mat('m2', 'szt', { ilosc: 1, na: 1 }),
        mat('m3', 'szt', { ilosc: 1, na: 1 }),
        mat('m4', 'szt', { ilosc: 1, na: 1 }),
      ),
      p,
    );
    const w = porownanie(lista, p, STAWKI, DZIEN, USTAWIENIA);
    const k = koszyki(w, p, 'reczny', STAWKI);
    expect(k.nieprzypisane).toEqual(['m3', 'm4']);
    expect(
      k.koszyki.map((x) => [x.sklepId, x.pozycje.map((y) => y.nieaktualne), x.brakujace]),
    ).toEqual([
      ['a', [true], []],
      ['b', [], ['m2']],
    ]);
    expect(k.koszyki[1]).toMatchObject({ dostawaGr: 0, komplet: false });
    // m2 ma cenę tylko w sklepie a (wybrano b) — brak w b, więc suma = tylko m1
    expect(k.sumaDoKupieniaGr).toBe(100n);
  });

  it('więcej niż 12 sklepów: ostrzeżenie zamiast przeglądu', () => {
    const sklepy = Array.from({ length: 13 }, (_, i) => sklep(`s${i}`));
    const p = projektZ({
      shops: sklepy,
      quotes: sklepy.map((s, i) => N(`n${i}`, s.id, 100 + i)),
    });
    const w = porownanie([pz('m1', 1)], p, STAWKI, DZIEN, USTAWIENIA);
    const k = koszyki(w, p, 'najtaniej', STAWKI);
    expect(k.koszyki).toEqual([]);
    expect(k.ostrzezenia).toHaveLength(1);
  });

  it('sumy większe niż 2⁵³ (ścieżka bigint) liczone dokładnie', () => {
    const p = projektZ({
      shops: [sklep('a', 1), sklep('b')],
      quotes: cenyDla(['m1', 'a', 99_999_999_999], ['m1', 'b', 99_999_999_998]),
    });
    const w = porownanie([pz('m1', 9_000_000_000_000_000)], p, STAWKI, DZIEN, USTAWIENIA);
    const k = koszyki(w, p, 'najtaniej', STAWKI);
    expect(k.koszyki[0]?.sklepId).toBe('b');
    expect(k.koszyki[0]?.suma).toBe(9_000_000_000_000_000n * 99_999_999_998n);
    expect(w[0]?.roznicaWartosciGr).toBe(9_000_000_000_000_000n);
  });

  it('nic do kupienia, brak sklepów i remisy', () => {
    const p = projektZ({
      shops: [sklep('a'), sklep('b')],
      quotes: cenyDla(['m1', 'a', 100], ['m1', 'b', 100]),
    });
    const w = porownanie([pz('m1', 1)], p, STAWKI, DZIEN, USTAWIENIA);
    expect(w[0]?.najtanszy?.sklepId).toBe('a');
    expect(w[0]?.roznicaDoNajdrozszegoGr).toBe(0);
    expect(koszyki(w, p, 'najtaniej', STAWKI).koszyki.map((x) => x.sklepId)).toEqual(['a']);
    const wszystkoKupione = porownanie(
      [pz('m1', 1, { kupione: true })],
      p,
      STAWKI,
      DZIEN,
      USTAWIENIA,
    );
    for (const t of TRYBY) {
      const k = koszyki(wszystkoKupione, p, t, STAWKI);
      expect(k.koszyki).toEqual([]);
      expect(k.kupione).toEqual(['m1']);
    }
    expect(koszyki([], bezKosztow, 'jeden-sklep', STAWKI).koszyki).toEqual([]);
  });
});

describe('koszyki — właściwości', () => {
  const dostawaZ = (s: { delivery?: { amount: number } }) => s.delivery?.amount ?? 0;
  const generator = fc.record({
    sklepy: fc.integer({ min: 1, max: 5 }),
    dostawy: fc.array(fc.integer({ min: 0, max: 3000 }), { minLength: 5, maxLength: 5 }),
    ilosci: fc.array(fc.integer({ min: 1, max: 40 }), { minLength: 1, maxLength: 6 }),
    ceny: fc.array(fc.option(fc.integer({ min: 1, max: 900 }), { nil: null }), {
      minLength: 30,
      maxLength: 30,
    }),
  });

  it('najtaniej ≤ każdy jeden-sklep z kompletem; sumy = pozycje + dostawy', () => {
    fc.assert(
      fc.property(generator, (g) => {
        const sklepy = Array.from({ length: g.sklepy }, (_, i) => sklep(`s${i}`, g.dostawy[i]));
        const quotes: Notowanie[] = [];
        g.ilosci.forEach((_, m) =>
          sklepy.forEach((s, j) => {
            const kwota = g.ceny[m * 5 + j];
            if (kwota !== null && kwota !== undefined) {
              quotes.push(
                N(`n${m}-${j}`, s.id, kwota, { target: { kind: 'material', id: `m${m}` } }),
              );
            }
          }),
        );
        const p = projektZ({ shops: sklepy, quotes });
        const lista = g.ilosci.map((q, m) => pz(`m${m}`, q));
        const w = porownanie(lista, p, STAWKI, DZIEN, USTAWIENIA);
        const naj = koszyki(w, p, 'najtaniej', STAWKI);
        const jeden = koszyki(w, p, 'jeden-sklep', STAWKI);
        for (const k of [...naj.koszyki, ...jeden.koszyki]) {
          const s = sklepy.find((x) => x.id === k.sklepId);
          expect(k.suma).toBe(k.sumaPozycjiGr + BigInt(dostawaZ(s ?? {})));
          expect(k.sumaPozycjiGr).toBe(k.pozycje.reduce((a, x) => a + x.wartoscGr, 0n));
        }
        expect(naj.sumaDoKupieniaGr).toBe(naj.koszyki.reduce((a, k) => a + (k.suma ?? 0n), 0n));
        const bezCeny = new Set(naj.bezCeny);
        for (const k of jeden.koszyki) {
          if (k.komplet && naj.sumaDoKupieniaGr !== null && bezCeny.size === 0) {
            expect(naj.sumaDoKupieniaGr <= (k.suma ?? 0n)).toBe(true);
          }
        }
        // każdy materiał z ceną trafia dokładnie do jednego koszyka najtaniej
        const wKoszykach = naj.koszyki.flatMap((k) => k.pozycje.map((x) => x.materialId));
        expect(new Set(wKoszykach).size).toBe(wKoszykach.length);
        expect(wKoszykach.length + naj.bezCeny.length).toBe(lista.length);
      }),
      { numRuns: 150 },
    );
  });
});

describe('koszyki najtaniej — optimum względem pełnego przeglądu przydziałów', () => {
  it('suma równa minimum po wszystkich przydziałach materiałów do sklepów', () => {
    fc.assert(
      fc.property(
        fc.record({
          dostawy: fc.array(fc.integer({ min: 0, max: 2000 }), { minLength: 4, maxLength: 4 }),
          ilosci: fc.array(fc.integer({ min: 1, max: 30 }), { minLength: 1, maxLength: 4 }),
          ceny: fc.array(fc.option(fc.integer({ min: 1, max: 500 }), { nil: null }), {
            minLength: 16,
            maxLength: 16,
          }),
        }),
        (g) => {
          const sklepy = g.dostawy.map((d, i) => sklep(`s${i}`, d));
          const cena = (m: number, j: number) => g.ceny[m * 4 + j] ?? null;
          const quotes = g.ilosci.flatMap((_, m) =>
            sklepy.flatMap((s, j) => {
              const c = cena(m, j);
              return c === null
                ? []
                : [N(`n${m}-${j}`, s.id, c, { target: { kind: 'material', id: `m${m}` } })];
            }),
          );
          const p = projektZ({ shops: sklepy, quotes });
          const lista = g.ilosci.map((q, m) => pz(`m${m}`, q));
          const w = porownanie(lista, p, STAWKI, DZIEN, USTAWIENIA);
          const wynik = koszyki(w, p, 'najtaniej', STAWKI);
          const cenione = g.ilosci
            .map((_, m) => m)
            .filter((m) => [0, 1, 2, 3].some((j) => cena(m, j) !== null));
          let minimum: number | null = null;
          const przydzial = (m: number, wybrane: number[]): void => {
            if (m === cenione.length) {
              const uzyte = new Set(wybrane);
              const koszt =
                wybrane.reduce(
                  (a, j, i) =>
                    a +
                    (g.ilosci[cenione[i] as number] as number) *
                      (cena(cenione[i] as number, j) as number),
                  0,
                ) + [...uzyte].reduce((a, j) => a + (g.dostawy[j] as number), 0);
              if (minimum === null || koszt < minimum) minimum = koszt;
              return;
            }
            for (let j = 0; j < 4; j++) {
              if (cena(cenione[m] as number, j) !== null) przydzial(m + 1, [...wybrane, j]);
            }
          };
          if (cenione.length > 0) przydzial(0, []);
          expect(wynik.sumaDoKupieniaGr).toBe(BigInt(minimum ?? 0));
        },
      ),
      { numRuns: 200 },
    );
  });
});

describe('czas (rozgrzewka 3 + najlepszy z 7)', () => {
  const najlepszy = (f: () => void, razy = 7): number => {
    for (let i = 0; i < 3; i++) f();
    let min = Infinity;
    for (let i = 0; i < razy; i++) {
      const t0 = performance.now();
      f();
      min = Math.min(min, performance.now() - t0);
    }
    return min;
  };
  const sklepy = Array.from({ length: 12 }, (_, i) => sklep(`s${i}`, i * 100, i % 2 === 0));
  const materialy = Array.from({ length: 500 }, (_, i) => `m${i}`);
  const quotes = materialy.flatMap((id, m) =>
    sklepy.map((s, j) =>
      N(`n${m}-${j}`, s.id, 100 + ((m * 7 + j * 13) % 400), { target: { kind: 'material', id } }),
    ),
  );
  const p = projektZ({ shops: sklepy, quotes: quotes.slice(0, 2000) });
  const lista = materialy.map((id, i) => pz(id, 1 + (i % 50)));

  it('500 materiałów × 12 sklepów: porównanie + trzy koszyki < 50 ms', () => {
    const czas = najlepszy(() => {
      const w = porownanie(lista, p, STAWKI, DZIEN, USTAWIENIA);
      for (const t of TRYBY) koszyki(w, p, t, STAWKI);
    });
    expect(czas).toBeLessThan(50);
  });
});
