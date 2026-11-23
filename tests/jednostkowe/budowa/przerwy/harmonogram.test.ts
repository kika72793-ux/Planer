import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import surowePrzerwy from '@dane/budowa/przerwy.json';
import { harmonogram, planPrzejsciemWPrzod } from '@/budowa/harmonogram';
import { schematProcesu, wszystkieKroki, type KrokProcesu, type Proces } from '@/budowa/proces';
import {
  schematDanychPrzerw,
  przerwyObowiazujace,
  type PrzerwaObowiazujaca,
} from '@/budowa/przerwy';
import type { KrokBudowy, Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import { najlepszyCzasMs } from '../../pomocnicze/czas';

const KATALOG = fileURLToPath(new URL('../../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(KATALOG + nazwa, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
const wzorzec = wczytaj('budowa-plan.planer.json');
const proces: Proces = schematProcesu.parse(surowyProces);
const dane = schematDanychPrzerw.parse(surowePrzerwy);
const oczekiwane = JSON.parse(
  readFileSync(new URL('../../../wzorcowe/przerwy-plan.oczekiwane.json', import.meta.url), 'utf8'),
) as {
  plan: Record<string, [string, string]>;
  bezPrzerw: Record<string, [string, string]>;
  koniecOstatniegoZRezerwa: string;
};
const oczekiwaneWzorca = JSON.parse(
  readFileSync(KATALOG + 'budowa-plan.oczekiwane.json', 'utf8'),
) as { plan: Record<string, [string, string]> };

const krok = (id: string, max: number, zal: string[] = []): KrokProcesu => ({
  id,
  nazwa: id,
  opis: id,
  czasTypowyDni: { min: 0, max },
  zaleznosci: zal,
  dokumenty: [],
});
const maly = (kroki: KrokProcesu[]): Proces => ({
  id: 'dom-jednorodzinny',
  nazwa: 'm',
  wersja: '1.0.0',
  zrodloCzasu: { opis: 'x', zweryfikowane: false },
  etapy: [{ id: 'e1', nazwa: 'e1', opis: 'e1', kroki }],
});
const zBudowa = (
  steps: Record<string, KrokBudowy> = {},
  reszta: Partial<NonNullable<Projekt['construction']>> = {},
): Projekt => ({
  ...wzorzec,
  construction: {
    processId: 'dom-jednorodzinny',
    start: '2027-03-01',
    steps,
    contractors: [],
    journal: [],
    ...reszta,
  },
});
const przerwa = (po: string, przed: string, dni: number): PrzerwaObowiazujaca => ({
  po,
  przed,
  dni,
  zrodlo: 'karta',
});
const mapa = (...p: [string, PrzerwaObowiazujaca][]) => new Map(p);

const LANCUCH = [krok('a', 10), krok('b', 5, ['a']), krok('c', 3, ['b'])];

describe('planPrzejsciemWPrzod: przerwy i rezerwa', () => {
  it('bez opcji i z pustymi opcjami — identycznie', () => {
    const k = LANCUCH;
    const a = planPrzejsciemWPrzod(k, '2027-03-01');
    expect(planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), {})).toEqual(a);
    expect(
      planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), {
        przerwy: new Map(),
        rezerwaDni: 0,
      }),
    ).toEqual(a);
  });
  it('krok `przed` zaczyna najwcześniej koniec(po) + dni, następne liczą się od niego', () => {
    const p = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), {
      przerwy: mapa(['x', przerwa('a', 'b', 7)]),
    });
    expect(p.get('a')).toEqual({ start: '2027-03-01', koniec: '2027-03-11' });
    expect(p.get('b')).toEqual({ start: '2027-03-18', koniec: '2027-03-23' });
    expect(p.get('c')).toEqual({ start: '2027-03-23', koniec: '2027-03-26' });
  });
  it('przerwa przez granicę lat i rok przestępny (daty kalendarzowe)', () => {
    const p = planPrzejsciemWPrzod(LANCUCH, '2027-12-20', new Map(), new Set(), {
      przerwy: mapa(['x', przerwa('a', 'b', 60)]),
    });
    expect(p.get('a')?.koniec).toBe('2027-12-30');
    expect(p.get('b')?.start).toBe('2028-02-28');
    expect(p.get('c')?.koniec).toBe('2028-03-07');
  });
  it('przerwa krótsza niż czas oczekiwania na inne zależności nie zmienia planu', () => {
    const k = [krok('a', 10), krok('d', 30), krok('b', 5, ['a', 'd'])];
    const bez = planPrzejsciemWPrzod(k, '2027-03-01');
    const z = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), {
      przerwy: mapa(['x', przerwa('a', 'b', 5)]),
    });
    expect(z).toEqual(bez);
  });
  it('kilka przerw przed jednym krokiem — wygrywa najdłuższa', () => {
    const k = [krok('a', 10), krok('d', 4), krok('b', 5, ['a', 'd'])];
    const p = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), {
      przerwy: mapa(['x', przerwa('a', 'b', 2)], ['y', przerwa('d', 'b', 20)]),
    });
    expect(p.get('b')?.start).toBe('2027-03-25');
  });
  it('0 dni i ujemne = brak przerwy; po/przed spoza zbioru ignorowane', () => {
    const bez = planPrzejsciemWPrzod(LANCUCH, '2027-03-01');
    for (const dni of [0, -3]) {
      expect(
        planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), {
          przerwy: mapa(['x', przerwa('a', 'b', dni)]),
        }),
      ).toEqual(bez);
    }
    expect(
      planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), {
        przerwy: mapa(['x', przerwa('nie-ma', 'b', 9)], ['y', przerwa('a', 'nie-ma', 9)]),
      }),
    ).toEqual(bez);
  });
  it('przerwa przy kroku pominiętym (po albo przed) nie działa', () => {
    const bez = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['a']));
    expect(
      planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['a']), {
        przerwy: mapa(['x', przerwa('a', 'b', 9)]),
      }),
    ).toEqual(bez);
    const bezB = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['b']));
    expect(
      planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['b']), {
        przerwy: mapa(['x', przerwa('a', 'b', 9)]),
      }),
    ).toEqual(bezB);
  });
  it('przerwa „po” pojawiająca się później w kolejności jest ignorowana (bez wyjątku)', () => {
    const p = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), {
      przerwy: mapa(['x', przerwa('c', 'a', 9)]),
    });
    expect(p.get('a')?.start).toBe('2027-03-01');
  });
  it('data zapisana ma pierwszeństwo (start ręczny), następne od jej końca', () => {
    const p = planPrzejsciemWPrzod(
      LANCUCH,
      '2027-03-01',
      new Map([['b', { start: '2027-03-12' }]]),
      new Set(),
      { przerwy: mapa(['x', przerwa('a', 'b', 7)]) },
    );
    expect(p.get('b')).toEqual({ start: '2027-03-12', koniec: '2027-03-17' });
    expect(p.get('c')?.start).toBe('2027-03-17');
  });
  it('bez startu planu przerwy nie działają (jak zależności)', () => {
    expect(
      planPrzejsciemWPrzod(LANCUCH, undefined, new Map(), new Set(), {
        przerwy: mapa(['x', przerwa('a', 'b', 7)]),
      }).size,
    ).toBe(0);
  });
  it('rezerwa pogodowa wydłuża tylko koniec ostatniego kroku, reszta bez zmian', () => {
    const bez = planPrzejsciemWPrzod(LANCUCH, '2027-03-01');
    const z = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), { rezerwaDni: 14 });
    expect(z.get('a')).toEqual(bez.get('a'));
    expect(z.get('b')).toEqual(bez.get('b'));
    expect(z.get('c')).toEqual({ start: '2027-03-16', koniec: '2027-04-02' });
  });
  it('rezerwa: ostatni krok to ten z najpóźniejszym końcem, pominięty nie jest ostatni, brak kroków = nic', () => {
    const k = [krok('a', 10), krok('b', 20), krok('c', 2, ['a'])];
    const z = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), { rezerwaDni: 5 });
    expect(z.get('b')?.koniec).toBe('2027-03-26');
    expect(z.get('c')?.koniec).toBe('2027-03-13');
    const p = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['c']), {
      rezerwaDni: 5,
    });
    expect(p.get('b')?.koniec).toBe('2027-03-21');
    expect(p.get('c')?.koniec).toBe('2027-03-16');
    expect(
      planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(['a', 'b', 'c']), {
        rezerwaDni: 5,
      }).get('a')?.koniec,
    ).toBe('2027-03-01');
  });
  it('cykl → pusta mapa również z opcjami', () => {
    const cykl = [krok('a', 1, ['b']), krok('b', 1, ['a'])];
    expect(
      planPrzejsciemWPrzod(cykl, '2027-03-01', new Map(), new Set(), { rezerwaDni: 3 }).size,
    ).toBe(0);
  });
});

describe('przerwyObowiazujace', () => {
  const projekt = (gaps?: Record<string, { days: number }>): Projekt =>
    zBudowa({}, gaps === undefined ? {} : { gaps });
  it('dane produkcyjne bez wartości: pusta mapa (z projektem bez przerw i bez danych)', () => {
    expect(przerwyObowiazujace(dane, projekt()).size).toBe(0);
    expect(przerwyObowiazujace(dane, wzorzec).size).toBe(0);
    expect(przerwyObowiazujace(null, projekt({ x: { days: 3 } })).size).toBe(0);
    expect(przerwyObowiazujace(undefined, projekt()).size).toBe(0);
  });
  it('przerwa z projektu uzupełnia dane bez dni (zrodlo „karta”); id spoza danych ignorowane', () => {
    const id = dane.przerwy[0]?.id as string;
    const m = przerwyObowiazujace(dane, projekt({ [id]: { days: 12 }, 'obce-id': { days: 3 } }));
    expect([...m.keys()]).toEqual([id]);
    expect(m.get(id)).toEqual({
      po: dane.przerwy[0]?.po,
      przed: dane.przerwy[0]?.przed,
      dni: 12,
      zrodlo: 'karta',
    });
  });
  it('klucz z prototypu (constructor) nie jest przerwą', () => {
    expect(przerwyObowiazujace(dane, projekt()).has('constructor')).toBe(false);
  });
  const zWartoscia = schematDanychPrzerw.parse({
    ...surowePrzerwy,
    przerwy: [
      {
        ...surowePrzerwy.przerwy[0],
        dni: 7,
        zrodla: [{ opis: 'Karta', karta: true }],
        warunekTemperatury: { zrodla: [{ opis: 'Karta', karta: true }], miesiace: [12, 1, 2] },
      },
      {
        ...surowePrzerwy.przerwy[1],
        warunekTemperatury: { doUzupelnienia: 'x' },
      },
    ],
  });
  it('przerwa z danych ze źródłem: zrodlo „dane”, miesiące warunku; projekt wygrywa z danymi', () => {
    const a = przerwyObowiazujace(zWartoscia, projekt());
    const id = zWartoscia.przerwy[0]?.id as string;
    expect(a.get(id)).toMatchObject({ dni: 7, zrodlo: 'dane', miesiace: [12, 1, 2] });
    expect(a.size).toBe(1);
    const b = przerwyObowiazujace(zWartoscia, projekt({ [id]: { days: 3 } }));
    expect(b.get(id)).toMatchObject({ dni: 3, zrodlo: 'karta' });
    const c = przerwyObowiazujace(zWartoscia, projekt({ [id]: { days: 0 } }));
    expect(c.get(id)?.dni).toBe(0);
  });
  it('miesiące warunku bez źródła nie trafiają do wyniku', () => {
    const id = zWartoscia.przerwy[1]?.id as string;
    const m = przerwyObowiazujace(zWartoscia, projekt({ [id]: { days: 4 } }));
    expect(m.get(id)).not.toHaveProperty('miesiace');
  });
});

describe('harmonogram z przerwami i rezerwą', () => {
  it('dane produkcyjne (przerwy bez wartości) — wzorzec budowa-plan bez zmian, także bez przerw w opcjach', () => {
    const h = harmonogram(proces, wzorzec, '2027-03-01', {
      przerwy: przerwyObowiazujace(dane, wzorzec),
    });
    for (const [id, [start, koniec]] of Object.entries(oczekiwaneWzorca.plan)) {
      expect(h.kroki.find((k) => k.id === id)?.plan, id).toEqual({ start, koniec });
    }
    expect(h).toEqual(harmonogram(proces, wzorzec, '2027-03-01'));
    expect(h.ostrzezenia.map((o) => o.rodzaj)).not.toContain('lamie-przerwe');
  });
  const gapsProjektu = (): Projekt => ({
    ...wzorzec,
    construction: {
      ...(wzorzec.construction as NonNullable<Projekt['construction']>),
      gaps: {
        'lawy-przed-scianami-fundamentowymi': { days: 10, sheet: { url: 'https://example.org/a' } },
        'plyta-przed-murami': { days: 14 },
        'strop-przed-murami-pietra': { days: 7 },
      },
      weatherReserve: 14,
    },
  });
  it('wzorzec przerwy-plan: 3 przerwy z karty w projekcie + rezerwa 14 dni = ręczny .oczekiwane.json', () => {
    const projekt = gapsProjektu();
    const h = harmonogram(proces, projekt, '2027-03-01', {
      przerwy: przerwyObowiazujace(dane, projekt),
    });
    const ostatni = 'gwarancje-i-przeglady';
    for (const [id, [start, koniec]] of Object.entries(oczekiwane.plan)) {
      const plan = h.kroki.find((k) => k.id === id)?.plan;
      expect(plan?.start, id).toBe(start);
      expect(plan?.koniec, id).toBe(id === ostatni ? oczekiwane.koniecOstatniegoZRezerwa : koniec);
    }
    expect(h.kroki.length).toBe(Object.keys(oczekiwane.plan).length);
    expect(h.ostrzezenia).toEqual([]);
  });
  it('rezerwa z opcji ma pierwszeństwo przed `weatherReserve`; bez przerw rezerwa działa sama', () => {
    const projekt = gapsProjektu();
    const h = harmonogram(proces, projekt, '2027-03-01', { rezerwaDni: 0 });
    const ostatni = h.kroki.find((k) => k.id === 'gwarancje-i-przeglady');
    expect(ostatni?.plan?.koniec).toBe(oczekiwane.bezPrzerw['gwarancje-i-przeglady']?.[1]);
    const z = harmonogram(proces, projekt, '2027-03-01');
    expect(z.kroki.find((k) => k.id === 'gwarancje-i-przeglady')?.plan?.koniec).toBe(
      oczekiwane.koniecOstatniegoZRezerwa.replace('03-18', '02-20'),
    );
  });
  it('wynik bez przerw i rezerwy = plan bez przerw z oczekiwanych', () => {
    const h = harmonogram(proces, wzorzec, '2027-03-01');
    for (const [id, [start, koniec]] of Object.entries(oczekiwane.bezPrzerw)) {
      expect(h.kroki.find((k) => k.id === id)?.plan, id).toEqual({ start, koniec });
    }
  });

  describe('ostrzeżenie lamie-przerwe', () => {
    const p = maly(LANCUCH);
    const przerwy = mapa(['x', przerwa('a', 'b', 7)]);
    const rodzaje = (h: ReturnType<typeof harmonogram>) => h.ostrzezenia.map((o) => o.rodzaj);
    it('ręczna data planu `przed` przed końcem przerwy → ostrzeżenie przy kroku `przed`', () => {
      const h = harmonogram(
        p,
        zBudowa({ b: { status: 'todo', planStart: '2027-03-12' } }),
        '2027-03-01',
        {
          przerwy,
        },
      );
      expect(h.ostrzezenia).toHaveLength(1);
      expect(h.ostrzezenia[0]).toMatchObject({ rodzaj: 'lamie-przerwe', krokId: 'b' });
    });
    it('faktyczny start `przed` przed końcem faktycznym `po` + dni → ostrzeżenie; równo z końcem przerwy — nie', () => {
      const steps = (start: string): Record<string, KrokBudowy> => ({
        a: { status: 'done', start: '2027-03-01', end: '2027-03-10' },
        b: { status: 'doing', start },
      });
      expect(
        rodzaje(harmonogram(p, zBudowa(steps('2027-03-16')), '2027-03-20', { przerwy })),
      ).toContain('lamie-przerwe');
      expect(
        rodzaje(harmonogram(p, zBudowa(steps('2027-03-17')), '2027-03-20', { przerwy })),
      ).not.toContain('lamie-przerwe');
    });
    it('plan wyliczony zawsze zachowuje przerwę — bez ostrzeżenia; bez przerw w opcjach — bez ostrzeżenia', () => {
      expect(rodzaje(harmonogram(p, zBudowa(), '2027-03-01', { przerwy }))).toEqual([]);
      const reczny = zBudowa({ b: { status: 'todo', planStart: '2027-03-02' } });
      expect(rodzaje(harmonogram(p, reczny, '2027-03-01'))).toEqual([]);
    });
    it('0 dni, krok pominięty i nieobowiązujący — bez ostrzeżenia', () => {
      const reczny = zBudowa({ b: { status: 'todo', planStart: '2027-03-12' } });
      const bez = (m: ReturnType<typeof mapa>) =>
        rodzaje(harmonogram(p, reczny, '2027-03-01', { przerwy: m }));
      expect(bez(mapa(['x', przerwa('a', 'b', 0)]))).toEqual([]);
      expect(bez(mapa(['x', przerwa('a', 'nie-ma', 5)]))).toEqual([]);
      const pominiety = zBudowa({ b: { status: 'skipped', planStart: '2027-03-12' } });
      expect(rodzaje(harmonogram(p, pominiety, '2027-03-01', { przerwy }))).toEqual([]);
    });
  });

  describe('informacja sezon-zimowy', () => {
    const p = maly(LANCUCH);
    const zMiesiacami = (miesiace?: number[]) =>
      mapa([
        'x',
        { ...przerwa('a', 'b', 7), zrodlo: 'dane', ...(miesiace ? { miesiace } : {}) } as const,
      ]);
    it('tylko gdy przerwa ma miesiące warunku (ze źródłem) i wypada w nich', () => {
      const r = (m?: number[], start = '2027-03-01') =>
        harmonogram(p, zBudowa({}, { start }), start, { przerwy: zMiesiacami(m) }).ostrzezenia.map(
          (o) => o.rodzaj,
        );
      expect(r([3])).toEqual(['sezon-zimowy']);
      expect(r([7, 8])).toEqual([]);
      expect(r(undefined)).toEqual([]);
      // koniec `po` 2027-12-27, przerwa do 2028-01-03 — styczeń ma dzień przerwy
      expect(r([1], '2027-12-17')).toEqual(['sezon-zimowy']);
      expect(r([2], '2027-12-17')).toEqual([]);
    });
    it('komunikat wskazuje krok `przed`', () => {
      const h = harmonogram(p, zBudowa(), '2027-03-01', { przerwy: zMiesiacami([3]) });
      expect(h.ostrzezenia[0]?.krokId).toBe('b');
    });
  });
});

describe('własności', () => {
  const dniKroku = fc.integer({ min: 0, max: 40 });
  const scenariusz = fc
    .array(
      fc.record({
        max: dniKroku,
        zal: fc.array(fc.nat(), { maxLength: 3 }),
      }),
      { minLength: 2, maxLength: 12 },
    )
    .chain((spec) =>
      fc.record({
        spec: fc.constant(spec),
        gaps: fc.array(
          fc.record({
            po: fc.nat({ max: spec.length - 1 }),
            przed: fc.nat({ max: spec.length - 1 }),
            dni: fc.integer({ min: 0, max: 120 }),
          }),
          { maxLength: 6 },
        ),
        rezerwa: fc.integer({ min: 0, max: 60 }),
        pominiete: fc.array(fc.boolean(), { minLength: spec.length, maxLength: spec.length }),
      }),
    );
  const zbuduj = (spec: { max: number; zal: number[] }[]) =>
    spec.map((s, i) =>
      krok(`k${i}`, s.max, [
        ...new Set(s.zal.filter(() => i > 0).map((z) => `k${z % Math.max(i, 1)}`)),
      ]),
    );
  const koniecProjektu = (m: Map<string, { koniec: string }>) =>
    [...m.values()].map((v) => v.koniec).reduce((a, b) => (b > a ? b : a), '');

  it('przerwy nigdy nie skracają harmonogramu; rezerwa nie przesuwa startów; 0 dni = brak przerwy', () => {
    fc.assert(
      fc.property(scenariusz, ({ spec, gaps, rezerwa, pominiete }) => {
        const k = zbuduj(spec);
        const pom = new Set(k.filter((_, i) => pominiete[i]).map((x) => x.id));
        const przerwy = new Map(
          gaps.map((g, i) => [`g${i}`, przerwa(`k${g.po}`, `k${g.przed}`, g.dni)] as const),
        );
        const bez = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), pom);
        const z = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), pom, { przerwy });
        const zRez = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), pom, {
          przerwy,
          rezerwaDni: rezerwa,
        });
        for (const [id, p] of bez) {
          const q = z.get(id) as { start: string; koniec: string };
          expect(q.start >= p.start).toBe(true);
          expect(q.koniec >= p.koniec).toBe(true);
          expect((zRez.get(id) as { start: string }).start).toBe(q.start);
        }
        expect(koniecProjektu(z) >= koniecProjektu(bez)).toBe(true);
        if (rezerwa > 0 && k.some((x) => !pom.has(x.id))) {
          expect(koniecProjektu(zRez) > koniecProjektu(z)).toBe(true);
        }
        const zera = new Map(
          gaps.map((g, i) => [`g${i}`, przerwa(`k${g.po}`, `k${g.przed}`, 0)] as const),
        );
        expect(planPrzejsciemWPrzod(k, '2027-03-01', new Map(), pom, { przerwy: zera })).toEqual(
          bez,
        );
      }),
      { numRuns: 200 },
    );
  });
  it('zależności zawsze zachowane z przerwą: start `przed` ≥ koniec `po` + dni (gdy po przed w kolejności)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 200 }), (dni) => {
        const p = planPrzejsciemWPrzod(LANCUCH, '2027-03-01', new Map(), new Set(), {
          przerwy: mapa(['x', przerwa('a', 'c', dni)]),
        });
        const a = Date.parse(`${p.get('a')?.koniec}T00:00:00Z`);
        const c = Date.parse(`${p.get('c')?.start}T00:00:00Z`);
        expect((c - a) / 86_400_000).toBeGreaterThanOrEqual(dni);
      }),
    );
  });
  it('90 kroków × 200 przerw < 50 ms (limit luźny; plan < 10 ms na spokojnej maszynie)', () => {
    const k = Array.from({ length: 90 }, (_, i) => krok(`k${i}`, 5, i > 0 ? [`k${i - 1}`] : []));
    const przerwy = new Map(
      Array.from(
        { length: 200 },
        (_, i) => [`g${i}`, przerwa(`k${i % 45}`, `k${45 + (i % 45)}`, 2)] as const,
      ),
    );
    const czas = najlepszyCzasMs(() =>
      planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(), { przerwy, rezerwaDni: 10 }),
    );
    expect(czas).toBeLessThan(50);
  });
  it('proces produkcyjny: wszystkie przerwy z danych mają kroki, które można zaplanować', () => {
    const ids = new Set(wszystkieKroki(proces).map((x) => x.id));
    for (const g of dane.przerwy) expect(ids.has(g.po) && ids.has(g.przed)).toBe(true);
  });
});
