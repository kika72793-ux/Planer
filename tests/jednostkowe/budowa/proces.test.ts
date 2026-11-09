import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import lista from '@reguly-dane/lista-kontrolna.json';
import pb from '@reguly-dane/PB-procedury.json';
import wt from '@reguly-dane/WT-2024.json';
import surowyProces from '@dane/budowa/proces.json';
import {
  bledyProcesu,
  krokiObowiazujace,
  schematProcesu,
  wczytajProces,
  wszystkieKroki,
  type KrokProcesu,
  type Proces,
} from '@/budowa/proces';
import { coBlokuje, kolejnoscTopologiczna, maCykl, planujOdDaty } from '@/budowa/graf';
import {
  dataZNumeru,
  dniWMiesiacu,
  dodajDni,
  jestPrzestepny,
  numerDnia,
  poprawnaData,
  roznicaDni,
} from '@/budowa/daty';

const ETAPY = [
  'dzialka-formalnosci',
  'projekt',
  'pozwolenie-zgloszenie',
  'przylacza',
  'stan-zero',
  'stan-surowy-otwarty',
  'dach',
  'stan-surowy-zamkniety',
  'instalacje',
  'tynki-wylewki',
  'elewacja',
  'wykonczenie',
  'zagospodarowanie',
  'odbior',
  'przeprowadzka-meble',
];

const proces: Proces = schematProcesu.parse(surowyProces);
const kroki = wszystkieKroki(proces);
const zestawy = new Map(
  [pb, wt].map((z) => [
    z.id,
    new Set([
      ...(z.reguly as { klucz: string }[]).map((r) => r.klucz),
      ...z.doUzupelnienia.map((d) => d.klucz),
    ]),
  ]),
);

const et = (p: Proces, e: number) => p.etapy[e] as Proces['etapy'][number];
const kr = (p: Proces, e: number, k: number) => et(p, e).kroki[k] as KrokProcesu;
const krok = (id: string, min: number, max: number, zal: string[] = []): KrokProcesu => ({
  id,
  nazwa: id,
  opis: id,
  czasTypowyDni: { min, max },
  zaleznosci: zal,
  dokumenty: [],
});

describe('dane procesu: kompletność', () => {
  it('ma 15 etapów w ustalonej kolejności i 60–100 kroków', () => {
    expect(proces.etapy.map((e) => e.id)).toEqual(ETAPY);
    expect(kroki.length).toBeGreaterThanOrEqual(60);
    expect(kroki.length).toBeLessThanOrEqual(100);
  });

  it('id są unikalne, zależności istnieją i nie wskazują etapu późniejszego', () => {
    expect(new Set(kroki.map((k) => k.id)).size).toBe(kroki.length);
    expect(bledyProcesu(proces)).toEqual([]);
  });

  it('graf jest acykliczny, a kolejność topologiczna obejmuje wszystkie kroki', () => {
    const w = kolejnoscTopologiczna(kroki);
    expect(w.wCyklu).toEqual([]);
    expect(w.kolejnosc).toHaveLength(kroki.length);
    expect(maCykl(kroki)).toBe(false);
  });

  it('czas typowy: liczby całkowite, min ≤ max; źródło czasu niezweryfikowane', () => {
    for (const k of kroki) {
      expect(Number.isInteger(k.czasTypowyDni.min)).toBe(true);
      expect(Number.isInteger(k.czasTypowyDni.max)).toBe(true);
      expect(k.czasTypowyDni.min).toBeLessThanOrEqual(k.czasTypowyDni.max);
    }
    expect(proces.zrodloCzasu.zweryfikowane).toBe(false);
  });

  it('każdy krok listy kontrolnej ma dokładnie jeden krok procesu', () => {
    for (const kl of lista.kroki) {
      expect(kroki.filter((k) => k.listaKontrolna === kl.id).map((k) => k.id)).toHaveLength(1);
    }
    for (const k of kroki) {
      if (k.listaKontrolna) expect(lista.kroki.map((x) => x.id)).toContain(k.listaKontrolna);
    }
  });

  it('kroki listy kontrolnej nie mają ograniczenia procedury (zawsze obowiązują)', () => {
    for (const k of kroki.filter((x) => x.listaKontrolna)) expect(k.procedura).toBeUndefined();
  });

  it('odwołania reguły istnieją w zestawie albo w doUzupelnienia; terminy — tylko format', () => {
    for (const k of kroki) {
      const odw = [...(k.reguly ?? []), ...k.dokumenty.flatMap((d) => d.reguly ?? [])];
      for (const o of odw) {
        expect(zestawy.has(o.zestaw), `${k.id}: zestaw ${o.zestaw}`).toBe(true);
        expect(zestawy.get(o.zestaw)?.has(o.klucz), `${k.id}: ${o.klucz}`).toBe(true);
      }
      for (const t of k.terminy ?? []) {
        expect(t.zestaw).toMatch(/^[A-Z0-9]+(-[A-Z0-9]+)*$/);
        expect(t.klucz).toMatch(/^termin-[a-z0-9-]+$/);
      }
    }
  });

  it('brak liczb dni i przepisów w tekstach oraz nazw firm', () => {
    const teksty = kroki.flatMap((k) => [
      k.nazwa,
      k.opis,
      ...k.dokumenty.flatMap((d) => [d.nazwa, d.wydaje ?? '']),
    ]);
    for (const t of teksty) {
      expect(t, t).not.toMatch(/\d+\s*(dni|dzień|dnia|tygod|miesi|lat)/i);
      expect(t, t).not.toMatch(/\bart\.|§|\bust\./i);
      expect(t, t).not.toMatch(
        /leroy|castorama|budimex|tauron|\bpge\b|enea|energa|orlen|pgnig|velux|rockwool|knauf|ytong|baumit/i,
      );
    }
  });

  it('poradniki: slugi w formacie, etapy i kroki', () => {
    const slugi = [...proces.etapy.map((e) => e.poradnik), ...kroki.map((k) => k.poradnik)];
    for (const s of slugi) if (s !== undefined) expect(s).toMatch(/^[a-z0-9-]+$/);
  });

  it('procedury: notification i permit różnią się tylko krokami z `procedura`', () => {
    const n = krokiObowiazujace(proces, 'notification');
    const p = krokiObowiazujace(proces, 'permit');
    const ze = (l: KrokProcesu[]) => new Set(l.map((k) => k.id));
    const zProcedura = kroki.filter((k) => k.procedura !== undefined).map((k) => k.id);
    expect(zProcedura.length).toBeGreaterThanOrEqual(2);
    const roznica = [...ze(n)]
      .filter((i) => !ze(p).has(i))
      .concat([...ze(p)].filter((i) => !ze(n).has(i)));
    expect(roznica.sort()).toEqual([...zProcedura].sort());
    expect(ze(n).has('zgloszenie-budowy')).toBe(true);
    expect(ze(n).has('wniosek-o-pozwolenie')).toBe(false);
    expect(ze(p).has('wniosek-o-pozwolenie')).toBe(true);
    // bez wyboru — oba widoczne; bez formalności — żaden
    expect(krokiObowiazujace(proces, null)).toHaveLength(kroki.length);
    expect(krokiObowiazujace(proces, undefined)).toHaveLength(kroki.length);
    expect(krokiObowiazujace(proces, 'exempt')).toHaveLength(kroki.length - zProcedura.length);
  });

  it('plan od daty wypełnia każdy krok dla każdej procedury', () => {
    for (const pr of ['exempt', 'notification', 'permit'] as const) {
      const obow = krokiObowiazujace(proces, pr);
      const plan = planujOdDaty(obow, '2027-03-01');
      expect(plan?.size).toBe(obow.length);
    }
  });
});

describe('wczytajProces', () => {
  it('przyjmuje poprawne dane i moduł z `default`', async () => {
    expect((await wczytajProces(async () => surowyProces)).ok).toBe(true);
    expect((await wczytajProces(async () => ({ default: surowyProces }))).ok).toBe(true);
  });

  it('błąd źródła, schematu i spójności → porażka z komunikatami', async () => {
    const a = await wczytajProces(async () => {
      throw new Error('sieć');
    });
    expect(a.ok).toBe(false);
    const b = await wczytajProces(async () => ({ id: 1 }));
    expect(b.ok && b).toBe(false);
    const c = await wczytajProces(async () => null);
    expect(c.ok).toBe(false);
    const zly = structuredClone(surowyProces) as Proces;
    kr(zly, 0, 0).zaleznosci = ['nie-ma'];
    const d = await wczytajProces(async () => zly);
    expect(!d.ok && d.blad[0]).toContain('nieznana zależność');
  });

  it('wykrywa duplikaty, zależność od siebie i zależność w przód', () => {
    const p = structuredClone(proces);
    et(p, 1).id = et(p, 0).id;
    kr(p, 1, 0).id = kr(p, 0, 0).id;
    kr(p, 0, 1).zaleznosci = [kr(p, 0, 1).id, 'projekt-budowlany'];
    const b = bledyProcesu(p).join('\n');
    expect(b).toContain('Powtórzony etap');
    expect(b).toContain('Powtórzony krok');
    expect(b).toContain('samego siebie');
    expect(b).toContain('późniejszego etapu');
  });

  it('schemat odrzuca min > max i ułamki', () => {
    const p = structuredClone(surowyProces) as Proces;
    kr(p, 0, 0).czasTypowyDni = { min: 5, max: 2 };
    expect(schematProcesu.safeParse(p).success).toBe(false);
    kr(p, 0, 0).czasTypowyDni = { min: 1.5, max: 2 };
    expect(schematProcesu.safeParse(p).success).toBe(false);
  });
});

describe('graf: kolejność, cykle, blokery', () => {
  it('wykrywa cykle i kroki zależne od cyklu', () => {
    const k = [
      krok('a', 1, 1, ['c']),
      krok('b', 1, 1, ['a']),
      krok('c', 1, 1, ['b']),
      krok('d', 1, 1),
    ];
    const w = kolejnoscTopologiczna(k);
    expect(w.kolejnosc).toEqual(['d']);
    expect(w.wCyklu).toEqual(['a', 'b', 'c']);
    expect(planujOdDaty(k, '2027-03-01')).toBeNull();
    expect(kolejnoscTopologiczna([krok('x', 1, 1, ['x'])]).wCyklu).toEqual(['x']);
  });

  it('pusty graf i zależność spoza zbioru (traktowana jako spełniona)', () => {
    expect(kolejnoscTopologiczna([])).toEqual({ kolejnosc: [], wCyklu: [] });
    const k = [krok('a', 2, 3, ['poza'])];
    expect(kolejnoscTopologiczna(k).kolejnosc).toEqual(['a']);
    expect(coBlokuje(k, 'a', new Set())).toEqual([]);
  });

  it('kolejność jest stabilna i zgodna z zależnościami', () => {
    const k = [krok('c', 1, 1, ['a', 'a']), krok('b', 1, 1), krok('a', 1, 1)];
    expect(kolejnoscTopologiczna(k).kolejnosc).toEqual(['b', 'a', 'c']);
  });

  it('coBlokuje: zależność, krok zrobiony, pominięty i nieznany', () => {
    const k = [krok('a', 1, 1), krok('b', 1, 1), krok('c', 1, 1, ['a', 'b'])];
    expect(coBlokuje(k, 'c', new Set())).toEqual([
      { rodzaj: 'zaleznosc', krokId: 'a' },
      { rodzaj: 'zaleznosc', krokId: 'b' },
    ]);
    expect(coBlokuje(k, 'c', new Set(['a']), new Set(['b']))).toEqual([]);
    expect(coBlokuje(k, 'c', new Set(['a']))).toEqual([{ rodzaj: 'zaleznosc', krokId: 'b' }]);
    expect(coBlokuje(k, 'nie-ma', new Set())).toEqual([]);
  });

  it('własność: w danych procesu kolejność respektuje zależności', () => {
    const poz = new Map(kolejnoscTopologiczna(kroki).kolejnosc.map((id, i) => [id, i]));
    for (const k of kroki)
      for (const z of k.zaleznosci) expect(poz.get(z)).toBeLessThan(poz.get(k.id) as number);
  });
});

describe('plan od daty', () => {
  it('łańcuch: start w dniu końca zależności, czas max albo min', () => {
    const k = [krok('a', 1, 10), krok('b', 2, 5, ['a']), krok('c', 0, 0, ['b'])];
    const max = planujOdDaty(k, '2027-03-01') as Map<string, { start: string; koniec: string }>;
    expect(max.get('a')).toEqual({ start: '2027-03-01', koniec: '2027-03-11' });
    expect(max.get('b')).toEqual({ start: '2027-03-11', koniec: '2027-03-16' });
    expect(max.get('c')).toEqual({ start: '2027-03-16', koniec: '2027-03-16' });
    const min = planujOdDaty(k, '2027-03-01', 'min') as typeof max;
    expect(min.get('b')).toEqual({ start: '2027-03-02', koniec: '2027-03-04' });
  });

  it('równoległe zależności: start po najpóźniejszym końcu; niepoprawny start → null', () => {
    const k = [krok('a', 1, 3), krok('b', 1, 9), krok('c', 1, 1, ['a', 'b'])];
    expect(planujOdDaty(k, '2027-03-01')?.get('c')?.start).toBe('2027-03-10');
    expect(planujOdDaty(k, '2027-02-29')).toBeNull();
    expect(planujOdDaty(k, 'jutro')).toBeNull();
  });

  it('przejście przez 29 lutego i koniec roku', () => {
    const k = [krok('a', 1, 2), krok('b', 1, 3, ['a'])];
    expect(planujOdDaty(k, '2028-02-27')?.get('b')).toEqual({
      start: '2028-02-29',
      koniec: '2028-03-03',
    });
    expect(planujOdDaty(k, '2027-02-27')?.get('b')).toEqual({
      start: '2027-03-01',
      koniec: '2027-03-04',
    });
    expect(planujOdDaty(k, '2027-12-30')?.get('b')).toEqual({
      start: '2028-01-01',
      koniec: '2028-01-04',
    });
  });

  it('własność: krok nigdy nie zaczyna się przed końcem zależności, koniec = start + czas', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.nat(30), fc.nat(30), fc.array(fc.nat(100), { maxLength: 4 })), {
          minLength: 1,
          maxLength: 25,
        }),
        fc.integer({ min: 0, max: 40000 }),
        (specyfikacja, dzien0) => {
          // zależności tylko „wstecz” → acykliczne z konstrukcji
          const k = specyfikacja.map(([a, b, z], i) =>
            krok(`k${i}`, Math.min(a, b), Math.max(a, b), [
              ...new Set(z.filter(() => i > 0).map((x) => `k${x % Math.max(i, 1)}`)),
            ]),
          );
          const start = dataZNumeru(dzien0);
          const plan = planujOdDaty(k, start, 'max');
          expect(plan).not.toBeNull();
          for (const x of k) {
            const t = plan?.get(x.id) as { start: string; koniec: string };
            expect(roznicaDni(start, t.start) as number).toBeGreaterThanOrEqual(0);
            expect(roznicaDni(t.start, t.koniec)).toBe(x.czasTypowyDni.max);
            for (const z of x.zaleznosci) {
              expect(
                roznicaDni((plan?.get(z) as { koniec: string }).koniec, t.start) as number,
              ).toBeGreaterThanOrEqual(0);
            }
          }
        },
      ),
    );
  });

  it('własność: dane procesu — kolejność topologiczna zawiera każdy krok dokładnie raz', () => {
    fc.assert(
      fc.property(fc.shuffledSubarray(kroki, { minLength: 1 }), (podzbior) => {
        const w = kolejnoscTopologiczna(podzbior);
        expect([...w.kolejnosc].sort()).toEqual(podzbior.map((k) => k.id).sort());
      }),
    );
  });

  it('100 kroków planuje się szybko', () => {
    const k = Array.from({ length: 100 }, (_, i) =>
      krok(`k${i}`, 1, 3, i > 0 ? [`k${i - 1}`] : []),
    );
    const t0 = performance.now();
    planujOdDaty(k, '2027-03-01');
    expect(performance.now() - t0).toBeLessThan(50);
  });
});

describe('daty', () => {
  it('numer dnia: epoka, lata przestępne i wieki', () => {
    expect(numerDnia('1970-01-01')).toBe(0);
    expect(numerDnia('2000-03-01')).toBe(11017);
    expect(jestPrzestepny(2000)).toBe(true);
    expect(jestPrzestepny(1900)).toBe(false);
    expect(jestPrzestepny(2028)).toBe(true);
    expect(dniWMiesiacu(2028, 2)).toBe(29);
    expect(dniWMiesiacu(2027, 2)).toBe(28);
    expect(dniWMiesiacu(2027, 4)).toBe(30);
    expect(dniWMiesiacu(2027, 1)).toBe(31);
  });

  it('niepoprawne daty', () => {
    for (const d of [
      '2027-02-29',
      '2027-13-01',
      '2027-00-10',
      '2027-04-31',
      '2027-1-1',
      '',
      'abc',
      '2027-01-00',
    ]) {
      expect(poprawnaData(d), d).toBe(false);
      expect(numerDnia(d)).toBeNull();
      expect(dodajDni(d, 1)).toBeNull();
    }
    expect(poprawnaData('2028-02-29')).toBe(true);
    expect(roznicaDni('2027-01-01', 'x')).toBeNull();
    expect(roznicaDni('x', '2027-01-01')).toBeNull();
  });

  it('dodawanie i różnica dni, także ujemne', () => {
    expect(dodajDni('2027-12-31', 1)).toBe('2028-01-01');
    expect(dodajDni('2028-03-01', -1)).toBe('2028-02-29');
    expect(dodajDni('2027-03-01', -1)).toBe('2027-02-28');
    expect(dodajDni('2027-03-01', 0)).toBe('2027-03-01');
    expect(roznicaDni('2027-03-01', '2028-03-01')).toBe(366);
    expect(dataZNumeru(-1)).toBe('1969-12-31');
    expect(dataZNumeru(-719528)).toBe('0000-01-01');
  });

  it('własność: numer ↔ data w obie strony, kolejne dni rosną o 1', () => {
    fc.assert(
      fc.property(fc.integer({ min: -100000, max: 2000000 }), (n) => {
        const d = dataZNumeru(n);
        expect(poprawnaData(d)).toBe(true);
        expect(numerDnia(d)).toBe(n);
        expect(roznicaDni(d, dataZNumeru(n + 1))).toBe(1);
      }),
    );
  });

  it('własność: dodajDni(dodajDni(d, k), −k) = d', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100000 }),
        fc.integer({ min: -5000, max: 5000 }),
        (n, k) => {
          const d = dataZNumeru(n);
          expect(dodajDni(dodajDni(d, k) as string, -k)).toBe(d);
        },
      ),
    );
  });
});
