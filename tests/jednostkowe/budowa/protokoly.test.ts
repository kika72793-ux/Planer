import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { dodajMiesiace, numerDnia } from '@/budowa/daty';
import { schematIndeksuList, schematListyEtapu, type PunktListy } from '@/budowa/listy';
import {
  bledyProtokolow,
  rodzajeDlaPunktu,
  schematDanychProtokolow,
  schematPolaProtokolu,
  walidujProtokol,
  wczytajProtokoly,
  type DaneProtokolow,
  type RodzajProtokolu,
} from '@/budowa/protokoly';
import { HORYZONT_PO_OKRESIE_DNI, przypomnieniaOkresowe } from '@/budowa/przypomnienia';
import type { Projekt } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';

const json = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../${sciezka}`, import.meta.url), 'utf8'));

const surowe = json('dane/budowa/protokoly.json');
const dane: DaneProtokolow = schematDanychProtokolow.parse(surowe);
const indeks = schematIndeksuList.parse(json('dane/budowa/listy/indeks.json'));
const punktyListy = indeks.etapy.flatMap(
  (e) => schematListyEtapu.parse(json(`dane/budowa/listy/${e.id}.json`)).punkty,
);

describe('dodajMiesiace', () => {
  it.each([
    ['2027-01-31', 1, '2027-02-28'],
    ['2028-01-31', 1, '2028-02-29'],
    ['2027-12-15', 1, '2028-01-15'],
    ['2027-01-15', -1, '2026-12-15'],
    ['2028-02-29', 12, '2029-02-28'],
    ['2027-03-31', 1, '2027-04-30'],
    ['2027-05-10', 0, '2027-05-10'],
    ['2027-05-10', 24, '2029-05-10'],
    ['2027-05-10', -17, '2025-12-10'],
  ])('%s + %i = %s', (od, n, oczekiwane) => {
    expect(dodajMiesiace(od, n)).toBe(oczekiwane);
  });

  it('niepoprawne wejście i zakres lat → null', () => {
    expect(dodajMiesiace('2027-02-29', 1)).toBeNull();
    expect(dodajMiesiace('2027-01-01', 1.5)).toBeNull();
    expect(dodajMiesiace('9999-12-01', 1)).toBeNull();
    expect(dodajMiesiace('0001-01-01', -1)).toBeNull();
  });

  it('własność: monotoniczne w n, wynik poprawny', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2000, max: 2100 }),
        fc.integer({ min: 1, max: 12 }),
        fc.integer({ min: 1, max: 28 }),
        fc.integer({ min: -300, max: 300 }),
        (r, m, d, n) => {
          const data = `${r}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const a = dodajMiesiace(data, n) as string;
          const b = dodajMiesiace(data, n + 1) as string;
          expect(numerDnia(a)).not.toBeNull();
          expect(numerDnia(b) as number).toBeGreaterThan(numerDnia(a) as number);
        },
      ),
    );
  });
});

describe('dane protokołów', () => {
  it('schemat, status, sześć rodzajów z wymaganych', () => {
    expect(dane.status).toBe('do-recenzji');
    expect(dane.rodzaje.map((r) => r.id)).toEqual([
      'woda',
      'co',
      'gaz',
      'kanalizacja',
      'elektryczny',
      'kominiarski',
    ]);
    const el = dane.rodzaje.find((r) => r.id === 'elektryczny') as RodzajProtokolu;
    expect(el.pola.map((p) => p.id)).toEqual(
      expect.arrayContaining([
        'rezystancja-izolacji',
        'impedancja-petli',
        'ciaglosc-polaczen-wyrownawczych',
        'rcd-prad-zadzialania',
        'rcd-czas-zadzialania',
      ]),
    );
  });

  it('punkty istnieją w listach', () => {
    expect(bledyProtokolow(dane, new Set(punktyListy.map((p) => p.id)))).toEqual([]);
    expect(bledyProtokolow(dane, new Set())).not.toEqual([]);
  });

  it('brak liczb poza min/max i w tekstach; każdy rodzaj odsyła do „doUzupelnienia”', () => {
    const liczby: string[] = [];
    const przejdz = (v: unknown, sciezka: string): void => {
      if (typeof v === 'number') liczby.push(sciezka);
      else if (Array.isArray(v)) v.forEach((x, i) => przejdz(x, `${sciezka}[${i}]`));
      else if (v && typeof v === 'object') {
        for (const [k, x] of Object.entries(v)) przejdz(x, `${sciezka}.${k}`);
      } else if (typeof v === 'string' && !/\.wersja$/.test(sciezka)) {
        expect(v, sciezka).not.toMatch(/\d/);
      }
    };
    przejdz(surowe, '$');
    expect(liczby.filter((s) => !/\.(min|max)$/.test(s))).toEqual([]);
    for (const r of dane.rodzaje) expect(r.doUzupelnienia, r.id).toMatch(/wg projektu/);
  });

  it('rodzajeDlaPunktu', () => {
    expect(rodzajeDlaPunktu(dane, 'in-gaz-proba').map((r) => r.id)).toEqual(['gaz']);
    expect(rodzajeDlaPunktu(dane, 'od-protokol-gazowy').map((r) => r.id)).toEqual(['gaz']);
    expect(rodzajeDlaPunktu(dane, 'brak')).toEqual([]);
  });

  it('schemat odrzuca błędne dane', () => {
    const r = JSON.parse(JSON.stringify(surowe)) as {
      rodzaje: Record<string, unknown>[];
    };
    const zly = (zmiana: (x: (typeof r.rodzaje)[number]) => void) => {
      const kopia = JSON.parse(JSON.stringify(r)) as typeof r;
      zmiana(kopia.rodzaje[0] as Record<string, unknown>);
      return schematDanychProtokolow.safeParse(kopia).success;
    };
    expect(zly(() => {})).toBe(true);
    expect(zly((x) => (((x.pola as unknown[])[3] as Record<string, unknown>).min = 0))).toBe(false);
    expect(
      zly((x) => (((x.pola as unknown[])[3] as Record<string, unknown>).jednostka = 'kPa')),
    ).toBe(false);
    expect(zly((x) => (((x.pola as unknown[])[0] as Record<string, unknown>).min = 20000))).toBe(
      false,
    );
    expect(zly((x) => delete x.doUzupelnienia)).toBe(false);
    expect(zly((x) => (x.punkty = ['a', 'a']))).toBe(false);
    expect(zly((x) => (x.pola = [(x.pola as unknown[])[0], (x.pola as unknown[])[0]]))).toBe(false);
    const dubel = { ...(r as object), rodzaje: [r.rodzaje[0], r.rodzaje[0]] };
    expect(schematDanychProtokolow.safeParse(dubel).success).toBe(false);
    expect(
      zly((x) => {
        x.zrodla = [{ opis: 'x', karta: true }];
      }),
    ).toBe(false);
    expect(
      zly((x) => {
        x.zrodla = [{ opis: 'x', karta: true }];
        delete x.doUzupelnienia;
      }),
    ).toBe(true);
  });

  it('wczytajProtokoly: źródło poprawne, z default, uszkodzone, rzucające', async () => {
    expect((await wczytajProtokoly(async () => surowe)).ok).toBe(true);
    expect((await wczytajProtokoly(async () => ({ default: surowe }))).ok).toBe(true);
    const zle = await wczytajProtokoly(async () => ({ wersja: 'x' }));
    expect(zle.ok).toBe(false);
    const zle2 = await wczytajProtokoly(async () => {
      throw new Error('x');
    });
    expect(zle2).toEqual({ ok: false, blad: ['Nie udało się wczytać rodzajów protokołów.'] });
  });
});

describe('walidujProtokol', () => {
  const woda = dane.rodzaje.find((r) => r.id === 'woda') as RodzajProtokolu;
  it('poprawny wpis', () => {
    const w = walidujProtokol(woda, {
      kind: 'woda',
      values: { 'cisnienie-proby': 900, 'brak-przeciekow': 1 },
    });
    expect(w.ok).toBe(true);
  });
  it('błędy: rodzaj, puste, nieznane pole, ułamek, tak-nie, granice', () => {
    const blad = (kind: string, values: Record<string, number>) => {
      const w = walidujProtokol(woda, { kind, values });
      return w.ok ? [] : w.blad;
    };
    expect(blad('co', { 'czas-proby': 1 }).join()).toContain('nie pasuje');
    expect(blad('woda', {}).join()).toContain('co najmniej jedną');
    expect(blad('woda', { xx: 1 }).join()).toContain('Nieznane pole');
    expect(blad('woda', { 'czas-proby': 1.5 }).join()).toContain('całkowitą');
    expect(blad('woda', { 'brak-przeciekow': 2 }).join()).toContain('tak (1)');
    expect(blad('woda', { 'czas-proby': -1 }).join()).toContain('poniżej');
    expect(blad('woda', { 'czas-proby': 99999 }).join()).toContain('powyżej');
  });
  it('jednostka „brak” tylko dla pól „tak-nie”, a „tak-nie” tylko z „brak”', () => {
    const pole = (rodzaj: string, jednostka: string) =>
      schematPolaProtokolu.safeParse({ id: 'p', nazwa: 'P', rodzaj, jednostka }).success;
    expect(pole('tak-nie', 'brak')).toBe(true);
    expect(pole('tak-nie', 'szt')).toBe(false);
    expect(pole('liczba', 'brak')).toBe(false);
    expect(pole('liczba', 'szt')).toBe(true);
  });
  it('pole bez granic przyjmuje dowolną całkowitą', () => {
    const r = {
      ...woda,
      pola: [{ id: 'p', nazwa: 'P', jednostka: 'V' as const, rodzaj: 'liczba' as const }],
    };
    expect(walidujProtokol(r, { kind: 'woda', values: { p: -5 } }).ok).toBe(true);
  });
});

describe('przypomnieniaOkresowe', () => {
  const zestaw = (okres: boolean, jednostka = 'miesiace', wartosc = 24): Zestaw => {
    const w = wczytajZestaw({
      id: 'KC',
      nazwa: 'T',
      wersja: '1.0.0',
      stanPrawnyNa: null,
      tekstyJednolite: [],
      doUzupelnienia: [{ klucz: 'okres-b', opis: 'o', zadanie: 'E22-04a' }],
      reguly: okres
        ? [
            {
              id: 'okres-a-v1',
              klucz: 'okres-a',
              nazwa: 'T',
              rodzaj: 'okres-prawny',
              akt: { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' },
              jednostka: { artykul: '1', ustep: '2' },
              cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
              progi: [{ nazwa: `okres-${jednostka}`, wartosc, jednostka }],
              obowiazujeOd: '2001-01-01',
              obowiazujeDo: '2030-12-31',
              weryfikacja: { status: 'niezweryfikowana' },
            },
          ]
        : [],
    });
    if (!w.ok) throw new Error(w.blad.join());
    return w.wartosc;
  };
  const punkt = (idp: string, klucz: string, prog?: string): PunktListy =>
    ({
      id: idp,
      tytul: 't',
      poCo: 'p',
      poziom: 'podstawowy',
      odpowiada: 'inwestor',
      okres: { zestaw: 'KC', klucz, ...(prog ? { prog } : {}) },
    }) as PunktListy;
  const proj = (state: Record<string, unknown>) =>
    ({ checks: { state, custom: [] } }) as unknown as Pick<Projekt, 'checks'>;
  const widok = [punkt('a', 'okres-a'), punkt('b', 'okres-b'), punkt('c', 'okres-a', 'okres-lata')];
  const z = (...a: Parameters<typeof zestaw>) => new Map([['KC', zestaw(...a)]]);

  it('repeat: następny termin od from, bez dryfu, horyzont', () => {
    const p = proj({ r: { repeat: { from: '2026-01-31', everyMonths: 1 } } });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-02-25')).toEqual([
      { rodzaj: 'powtorzenie', punktId: 'r', termin: '2026-02-28', dni: 3 },
    ]);
    // k·n liczone od from: 31.03, nie 28.03
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-03-30')[0]).toMatchObject({
      termin: '2026-03-31',
      dni: 1,
    });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-03-01')).toEqual([]);
    // from w przyszłości, dziś = from
    const f = proj({ r: { repeat: { from: '2026-06-10', everyMonths: 6 } } });
    expect(przypomnieniaOkresowe(f, [], z(false), '2026-06-05')[0]?.dni).toBe(5);
    expect(przypomnieniaOkresowe(f, [], z(false), '2026-06-10')[0]?.dni).toBe(0);
    expect(przypomnieniaOkresowe(f, [], z(false), '2026-05-01')).toEqual([]);
    // wiele lat od from
    const d = proj({ r: { repeat: { from: '2020-02-29', everyMonths: 12 } } });
    expect(przypomnieniaOkresowe(d, [], z(false), '2027-02-27')[0]?.termin).toBe('2027-02-28');
  });

  it('repeat: wyjście poza zakres lat pomijane', () => {
    const p = proj({ r: { repeat: { from: '9999-01-01', everyMonths: 1 } } });
    expect(przypomnieniaOkresowe(p, [], z(false), '9999-12-31')).toEqual([]);
  });

  it('period z months: koniec w horyzoncie, minął, daleko', () => {
    const p = proj({ x: { period: { from: '2025-01-15', months: 24 } } });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-12-20')[0]).toEqual({
      rodzaj: 'koniec-okresu',
      punktId: 'x',
      termin: '2027-01-15',
      dni: 26,
      zrodlo: 'projekt',
    });
    expect(przypomnieniaOkresowe(p, [], z(false), '2027-01-20')[0]).toMatchObject({
      rodzaj: 'okres-minal',
      dni: 5,
    });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-01-01')).toEqual([]);
  });

  it('period bez months: wartość z reguł (miesiące, lata, dni) albo bez daty', () => {
    const p = proj({ a: { period: { from: '2025-01-15' } } });
    expect(przypomnieniaOkresowe(p, widok, z(true), '2026-12-20')[0]).toMatchObject({
      rodzaj: 'koniec-okresu',
      termin: '2027-01-15',
      zrodlo: 'reguly',
    });
    const lata = proj({ c: { period: { from: '2025-01-15' } } });
    expect(przypomnieniaOkresowe(lata, widok, z(true, 'lata', 2), '2026-12-20')[0]?.termin).toBe(
      '2027-01-15'.replace('2027', '2027'),
    );
    // prog nie pasuje → bez daty
    expect(przypomnieniaOkresowe(lata, widok, z(true, 'miesiace'), '2026-12-20')[0]).toEqual({
      rodzaj: 'okres-bez-daty',
      punktId: 'c',
      termin: null,
      dni: null,
    });
    const dni = proj({ a: { period: { from: '2026-12-01' } } });
    expect(przypomnieniaOkresowe(dni, widok, z(true, 'dni', 40), '2026-12-20')[0]?.termin).toBe(
      '2027-01-10',
    );
    // pusty próg (doUzupelnienia), brak zestawu, brak odwołania w punkcie → bez daty
    const b = proj({ b: { period: { from: '2025-01-15' } } });
    expect(przypomnieniaOkresowe(b, widok, z(true), '2026-12-20')[0]?.rodzaj).toBe(
      'okres-bez-daty',
    );
    expect(przypomnieniaOkresowe(p, widok, new Map(), '2026-12-20')[0]?.rodzaj).toBe(
      'okres-bez-daty',
    );
    expect(przypomnieniaOkresowe(p, [], z(true), '2026-12-20')[0]?.rodzaj).toBe('okres-bez-daty');
  });

  it('okres z reguł liczony na dzień początku okresu (`from`), nie dzisiejszy', () => {
    // reguła obowiązuje 2001-01-01 … 2030-12-31
    const przed = proj({ a: { period: { from: '2000-06-01' } } });
    expect(przypomnieniaOkresowe(przed, widok, z(true), '2000-06-02')[0]?.rodzaj).toBe(
      'okres-bez-daty',
    );
    const po = proj({ a: { period: { from: '2030-12-31', months: undefined } } });
    expect(przypomnieniaOkresowe(po, widok, z(true, 'miesiace', 1), '2031-01-20')[0]).toMatchObject(
      {
        rodzaj: 'koniec-okresu',
        termin: '2031-01-31',
      },
    );
  });

  it('„okres minął” znika po horyzoncie (90 dni po końcu)', () => {
    const p = proj({ x: { period: { from: '2025-01-15', months: 12 } } });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-04-15')[0]).toMatchObject({
      rodzaj: 'okres-minal',
      dni: HORYZONT_PO_OKRESIE_DNI,
    });
    expect(przypomnieniaOkresowe(p, [], z(false), '2026-04-16')).toEqual([]);
  });

  describe('okres typu „cykl”: kolejne terminy zamiast końca', () => {
    const cykl = (id: string, klucz: string): PunktListy =>
      ({ ...punkt(id, klucz), okres: { zestaw: 'KC', klucz, typ: 'cykl' } }) as PunktListy;
    const wc = [cykl('a', 'okres-a'), cykl('b', 'okres-b')];
    it('z reguły (miesiące i dni): najbliższy termin w horyzoncie, bez „okres minął”', () => {
      const p = proj({ a: { period: { from: '2025-01-15' } } });
      // 24 mies. od 2025-01-15: 2027-01-15, 2029-01-15
      expect(przypomnieniaOkresowe(p, wc, z(true), '2027-01-10')).toEqual([
        { rodzaj: 'powtorzenie', punktId: 'a', termin: '2027-01-15', dni: 5, zrodlo: 'reguly' },
      ]);
      // po pierwszym terminie — kolejny jest daleko, nic nie wisi
      expect(przypomnieniaOkresowe(p, wc, z(true), '2027-03-01')).toEqual([]);
      expect(przypomnieniaOkresowe(p, wc, z(true), '2029-01-10')[0]).toMatchObject({
        termin: '2029-01-15',
        dni: 5,
      });
      const d = proj({ a: { period: { from: '2026-12-01' } } });
      expect(przypomnieniaOkresowe(d, wc, z(true, 'dni', 40), '2027-01-08')[0]).toMatchObject({
        termin: '2027-01-10',
        dni: 2,
      });
      expect(przypomnieniaOkresowe(d, wc, z(true, 'dni', 40), '2027-01-20')[0]).toBeUndefined();
    });
    it('z `months` projektu; punkt bez wartości dalej „bez daty”; zły odstęp pomijany', () => {
      const p = proj({ a: { period: { from: '2026-01-31', months: 1 } } });
      expect(przypomnieniaOkresowe(p, wc, z(false), '2026-02-25')[0]).toMatchObject({
        rodzaj: 'powtorzenie',
        termin: '2026-02-28',
        zrodlo: 'projekt',
      });
      const b = proj({ b: { period: { from: '2025-01-15' } } });
      expect(przypomnieniaOkresowe(b, wc, z(true), '2026-12-20')[0]?.rodzaj).toBe('okres-bez-daty');
      const zero = proj({ a: { period: { from: '2026-01-01', months: 0 } } });
      expect(przypomnieniaOkresowe(zero, wc, z(false), '2026-06-01')).toEqual([]);
    });
  });

  it('pomija „nie dotyczy”, niepoprawny dzień, brak checks; sortuje', () => {
    expect(
      przypomnieniaOkresowe({} as Pick<Projekt, 'checks'>, [], new Map(), '2026-01-01'),
    ).toEqual([]);
    expect(przypomnieniaOkresowe(proj({}), [], new Map(), 'zle')).toEqual([]);
    const p = proj({
      n: { status: 'na', period: { from: '2020-01-01', months: 1 } },
      m: { period: { from: '2025-11-01', months: 1 } },
      r2: { repeat: { from: '2026-01-05', everyMonths: 1 } },
      r1: { repeat: { from: '2026-01-03', everyMonths: 1 } },
      u: { period: { from: '2020-01-01' } },
    });
    expect(przypomnieniaOkresowe(p, [], new Map(), '2026-01-01').map((x) => x.punktId)).toEqual([
      'm',
      'u',
      'r1',
      'r2',
    ]);
  });
});

describe('okres w punktach list', () => {
  it('punkty z okres wskazują istniejące klucze zestawów', () => {
    const kc = json('reguly/KC.json') as {
      reguly: { klucz: string }[];
      doUzupelnienia: { klucz: string }[];
    };
    const pb = json('reguly/PB-procedury.json') as typeof kc;
    const z = new Map([
      ['KC', kc],
      ['PB-PROCEDURY', pb],
    ]);
    const zokresem = punktyListy.filter((p) => p.okres);
    expect(zokresem.length).toBeGreaterThanOrEqual(4);
    for (const p of zokresem) {
      const okres = p.okres as NonNullable<PunktListy['okres']>;
      const zes = z.get(okres.zestaw) as typeof kc;
      const klucze = [...zes.reguly, ...zes.doUzupelnienia].map((x) => x.klucz);
      expect(klucze, p.id).toContain(okres.klucz);
    }
  });
});
