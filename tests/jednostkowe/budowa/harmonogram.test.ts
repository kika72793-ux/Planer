import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { coBlokuje } from '@/budowa/blokery';
import { harmonogram, planPrzejsciemWPrzod, proceduraDomu } from '@/budowa/harmonogram';
import { operacjeStatusuKroku, operacjeZaplanuj } from '@/budowa/operacje';
import { HORYZONT_PRZYPOMNIEN_DNI, przypomnienia } from '@/budowa/przypomnienia';
import { schematProcesu, wszystkieKroki, type KrokProcesu, type Proces } from '@/budowa/proces';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import type { KrokBudowy, Projekt } from '@/projekt/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajTekst } from '@/zapis/plik';
import { najlepszyCzasMs } from '../pomocnicze/czas';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string) => {
  const w = wczytajTekst(readFileSync(KATALOG + nazwa, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
const wzorzec = wczytaj('budowa-plan.planer.json');
const oczekiwane = JSON.parse(readFileSync(KATALOG + 'budowa-plan.oczekiwane.json', 'utf8')) as {
  plan: Record<string, [string, string]>;
};
const proces: Proces = schematProcesu.parse(surowyProces);

const krok = (
  id: string,
  min: number,
  max: number,
  zal: string[] = [],
  reszta: Partial<KrokProcesu> = {},
): KrokProcesu => ({
  id,
  nazwa: id,
  opis: id,
  czasTypowyDni: { min, max },
  zaleznosci: zal,
  dokumenty: [],
  ...reszta,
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
  start: string | undefined = '2027-03-01',
  reszta: Partial<Projekt> = {},
): Projekt => ({
  ...wzorzec,
  ...reszta,
  construction: {
    processId: 'dom-jednorodzinny',
    ...(start ? { start } : {}),
    steps,
    contractors: [],
    journal: [],
  },
});
const stan = (h: ReturnType<typeof harmonogram>, id: string) => {
  const s = h.kroki.find((k) => k.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('wzorzec budowa-plan', () => {
  it('daty planu wszystkich kroków = ręczny .oczekiwane.json', () => {
    expect(proceduraDomu(wzorzec)).toBe('permit');
    const h = harmonogram(proces, wzorzec, '2027-03-01');
    const plan = Object.fromEntries(h.kroki.map((k) => [k.id, [k.plan?.start, k.plan?.koniec]]));
    expect(plan).toEqual(oczekiwane.plan);
    expect(h.ostrzezenia).toEqual([]);
  });

  it('operacjeZaplanuj: jeden batch, daty jak w harmonogramie, jedno „cofnij”', () => {
    const bez: Projekt = { ...wzorzec };
    delete bez.construction;
    const op = operacjeZaplanuj(proces, bez, '2027-03-01');
    expect(op.ok && op.wartosc.type).toBe('batch');
    if (!op.ok) return;
    const h0 = nowaHistoria(bez);
    const w = wykonaj(h0, op.wartosc);
    expect(w.ok).toBe(true);
    if (!w.ok) return;
    const h = harmonogram(proces, w.wartosc.projekt, '2027-03-01');
    expect(Object.fromEntries(h.kroki.map((k) => [k.id, [k.plan?.start, k.plan?.koniec]]))).toEqual(
      oczekiwane.plan,
    );
    expect(h.kroki.every((k) => k.planZapisany)).toBe(true);
    expect(cofnij(w.wartosc).projekt.construction).toBeUndefined();
  });
});

describe('plan przejściem w przód', () => {
  it('29 lutego i koniec roku', () => {
    const k = [krok('a', 1, 2), krok('b', 1, 3, ['a'])];
    expect(planPrzejsciemWPrzod(k, '2028-02-27').get('b')).toEqual({
      start: '2028-02-29',
      koniec: '2028-03-03',
    });
    expect(planPrzejsciemWPrzod(k, '2027-12-30').get('b')).toEqual({
      start: '2028-01-01',
      koniec: '2028-01-04',
    });
  });

  it('bez startu i bez zapisów — pusty plan; zły start i cykl — pusty plan', () => {
    const k = [krok('a', 1, 2)];
    expect(planPrzejsciemWPrzod(k, undefined).size).toBe(0);
    expect(planPrzejsciemWPrzod(k, '2027-02-29').size).toBe(0);
    expect(
      planPrzejsciemWPrzod([krok('a', 1, 1, ['b']), krok('b', 1, 1, ['a'])], '2027-03-01').size,
    ).toBe(0);
  });

  it('zapisane daty mają pierwszeństwo, następne kroki liczą się od ich końca', () => {
    const k = [krok('a', 1, 2), krok('b', 1, 3, ['a']), krok('c', 1, 1)];
    const p = planPrzejsciemWPrzod(
      k,
      '2027-03-01',
      new Map([['a', { start: '2027-03-10', koniec: '2027-03-12' }]]),
    );
    expect(p.get('b')).toEqual({ start: '2027-03-12', koniec: '2027-03-15' });
    // tylko koniec: start z czasu typowego wstecz; koniec nie przed startem
    const q = planPrzejsciemWPrzod(k, undefined, new Map([['a', { koniec: '2027-03-10' }]]));
    expect(q.get('a')).toEqual({ start: '2027-03-08', koniec: '2027-03-10' });
    expect(q.has('c')).toBe(false);
    const r = planPrzejsciemWPrzod(k, '2027-03-01', new Map([['a', { koniec: '2027-02-01' }]]));
    expect(r.get('a')).toEqual({ start: '2027-03-01', koniec: '2027-03-01' });
    expect(
      planPrzejsciemWPrzod(k, '2027-03-01', new Map([['a', { start: 'zła' }]])).get('a')?.start,
    ).toBe('2027-03-01');
  });

  it('krok pominięty trwa 0 dni — zależne nie czekają na niego', () => {
    const k = [krok('a', 1, 4), krok('b', 1, 9, ['a']), krok('c', 1, 1, ['b'])];
    const p = planPrzejsciemWPrzod(k, '2027-03-01', new Map(), new Set(['b']));
    expect(p.get('b')).toEqual({ start: '2027-03-05', koniec: '2027-03-05' });
    expect(p.get('c')?.start).toBe('2027-03-05');
  });

  it('własność: plan nigdy nie zaczyna kroku przed końcem zależności', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.tuple(fc.nat(30), fc.nat(30), fc.array(fc.nat(100), { maxLength: 4 }), fc.boolean()),
          { minLength: 1, maxLength: 25 },
        ),
        fc.integer({ min: 0, max: 20000 }),
        (spec, n) => {
          const k = spec.map(([a, b, z], i) =>
            krok(`k${i}`, Math.min(a, b), Math.max(a, b), [
              ...new Set(i === 0 ? [] : z.map((x) => `k${x % i}`)),
            ]),
          );
          const pominiete = new Set(spec.flatMap(([, , , p], i) => (p ? [`k${i}`] : [])));
          const start = new Date(n * 86_400_000).toISOString().slice(0, 10);
          const plan = planPrzejsciemWPrzod(k, start, new Map(), pominiete);
          expect(plan.size).toBe(k.length);
          for (const x of k) {
            const t = plan.get(x.id) as { start: string; koniec: string };
            expect(t.start >= start && t.koniec >= t.start).toBe(true);
            for (const z of x.zaleznosci) {
              expect(t.start >= (plan.get(z) as { koniec: string }).koniec).toBe(true);
            }
          }
        },
      ),
    );
  });

  it('100 kroków < 10 ms', () => {
    const k = Array.from({ length: 100 }, (_, i) => krok(`k${i}`, 1, 3, i ? [`k${i - 1}`] : []));
    expect(najlepszyCzasMs(() => planPrzejsciemWPrzod(k, '2027-03-01'))).toBeLessThan(10);
  });
});

describe('statusy, postęp, opóźnienie, ostrzeżenia', () => {
  it('lista kontrolna: wygrywa checklist; postęp etapu i pominięcie', () => {
    const p = zBudowa(
      {
        'wypis-mpzp-wz': { status: 'doing', start: '2027-03-01' },
        'ocena-dzialki': { status: 'skipped' },
      },
      '2027-03-01',
      { checklist: ['wypis-mpzp-wz'] },
    );
    const h = harmonogram(proces, p, '2027-03-02');
    expect(stan(h, 'wypis-mpzp-wz').status).toBe('done');
    expect(h.ostrzezenia.map((o) => o.rodzaj)).toContain('niezgodnosc-listy-kontrolnej');
    const e = h.etapy.find((x) => x.id === 'dzialka-formalnosci');
    expect(e).toMatchObject({ zrobione: 1, pominiete: 1, obowiazujace: 5 });
    expect(e?.plan?.start).toBe('2027-03-01');
    // zapisany „done”, a w checklist brak: wraca do todo/doing
    const q = zBudowa({
      'wypis-mpzp-wz': { status: 'done' },
    });
    expect(stan(harmonogram(proces, q, '2027-03-02'), 'wypis-mpzp-wz').status).toBe('todo');
    const r = zBudowa({ 'wypis-mpzp-wz': { status: 'done', start: '2027-03-01' } });
    expect(stan(harmonogram(proces, r, '2027-03-02'), 'wypis-mpzp-wz').status).toBe('doing');
    // sam checklist, bez planu budowy
    const bez: Projekt = { ...wzorzec, checklist: ['odbior'] };
    delete bez.construction;
    const hb = harmonogram(proces, bez, '2027-03-02');
    expect(stan(hb, 'zakonczenie-budowy-i-odbior').status).toBe('done');
    expect(stan(hb, 'ocena-dzialki').plan).toBeNull();
    expect(hb.ostrzezenia.map((o) => o.rodzaj)).toEqual([
      'kolejnosc-sprzeczna',
      'kolejnosc-sprzeczna',
    ]);
  });

  it('opóźnienie: niezrobiony po końcu planu i zrobiony po planie', () => {
    const m = maly([krok('a', 1, 5), krok('b', 1, 5, ['a'])]);
    const h = harmonogram(
      m,
      zBudowa({ a: { status: 'doing', start: '2027-03-01' } }),
      '2027-03-09',
    );
    expect(stan(h, 'a').opoznienieDni).toBe(3);
    const g = harmonogram(
      m,
      zBudowa({ a: { status: 'done', start: '2027-03-01', end: '2027-03-08' } }),
      '2027-03-09',
    );
    expect(stan(g, 'a').opoznienieDni).toBe(2);
    const f = harmonogram(
      m,
      zBudowa({ a: { status: 'done', start: '2027-03-01', end: '2027-03-05' } }),
      '2027-03-09',
    );
    expect(stan(f, 'a').opoznienieDni).toBe(0);
    expect(stan(harmonogram(m, zBudowa(), '2027-03-02'), 'a').opoznienieDni).toBe(0);
    expect(stan(harmonogram(m, zBudowa(), 'zła'), 'a').opoznienieDni).toBe(0);
  });

  it('ostrzeżenia: nieznany krok/dokument/proces, zrobiony bez dat, kolejność sprzeczna', () => {
    const m = maly([
      krok('a', 1, 5, [], { dokumenty: [{ id: 'd1', nazwa: 'D1', kiedy: 'zawsze' }] }),
      krok('b', 1, 5, ['a']),
    ]);
    const p = zBudowa({
      nie: { status: 'todo' },
      a: { status: 'doing', start: '2027-03-03', documents: ['obcy'] },
      b: { status: 'done' },
    });
    const rodzaje = harmonogram(m, p, '2027-03-09')
      .ostrzezenia.map((o) => o.rodzaj)
      .sort();
    expect(rodzaje).toEqual([
      'kolejnosc-sprzeczna',
      'nieznany-dokument',
      'nieznany-krok',
      'zrobiony-bez-dat',
    ]);
    const inny: Projekt = {
      ...p,
      construction: {
        ...(p.construction as NonNullable<Projekt['construction']>),
        processId: 'inny',
      },
    };
    const h = harmonogram(m, inny, '2027-03-09');
    expect(h.ostrzezenia.map((o) => o.rodzaj)).toEqual(['nieznany-proces']);
    // start przed faktycznym końcem zależności
    const q = zBudowa({
      a: { status: 'done', start: '2027-03-01', end: '2027-03-10' },
      b: { status: 'doing', start: '2027-03-05' },
    });
    expect(harmonogram(m, q, '2027-03-11').ostrzezenia.map((o) => o.rodzaj)).toEqual([
      'kolejnosc-sprzeczna',
    ]);
    const ok = zBudowa({
      a: { status: 'skipped' },
      b: { status: 'doing', start: '2027-03-05' },
    });
    expect(harmonogram(m, ok, '2027-03-11').ostrzezenia).toEqual([]);
  });
});

describe('co blokuje (5 przypadków)', () => {
  const dok = { id: 'd1', nazwa: 'Dokument 1', kiedy: 'zawsze' as const };
  const m = maly([
    krok('a', 1, 5, [], {
      dokumenty: [
        dok,
        { id: 'dz', nazwa: 'Zal', kiedy: 'zalecany' },
        { id: 'dp', nazwa: 'Pozw', kiedy: 'pozwolenie' },
        { id: 'dg', nazwa: 'Zgl', kiedy: 'zgloszenie' },
      ],
    }),
    krok('b', 1, 5, ['a']),
    krok('c', 1, 5, ['b']),
    krok('p', 1, 5, [], { procedura: ['permit'] }),
    krok('t', 1, 5, [], { terminy: [{ zestaw: 'PB-PROCEDURY', klucz: 'termin-x' }] }),
  ]);

  it('zależność', () => {
    const h = harmonogram(
      m,
      zBudowa({}, '2027-03-01', { procedures: { 'dom-1': 'permit' } }),
      '2027-03-01',
    );
    expect(stan(h, 'b').blokery).toEqual([{ rodzaj: 'zaleznosc', waga: 'twarda', krokId: 'a' }]);
    expect(stan(h, 'b').zablokowany).toBe(true);
    expect(stan(h, 'a').zablokowany).toBe(false);
  });

  it('brak wyboru procedury (przycisk do kreatora), oba kroki widoczne', () => {
    const p = zBudowa();
    expect(proceduraDomu(p)).toBe('permit');
    const bez = { ...p };
    delete bez.procedures;
    const h = harmonogram(m, bez, '2027-03-01');
    expect(h.procedura).toBeNull();
    expect(stan(h, 'p').blokery).toEqual([{ rodzaj: 'procedura', waga: 'twarda' }]);
    expect(harmonogram(m, p, '2027-03-01').kroki.find((k) => k.id === 'p')?.blokery).toEqual([]);
    const bezDomu: Projekt = { ...bez, objects: [] };
    expect(proceduraDomu(bezDomu)).toBeNull();
  });

  it('brak dokumentu wymaganego przez zrobioną zależność (zalecany nie blokuje; zgłoszenie — nie przy pozwoleniu)', () => {
    const p = zBudowa({ a: { status: 'done', start: '2027-03-01', end: '2027-03-02' } });
    const h = harmonogram(m, p, '2027-03-03');
    expect(stan(h, 'b').blokery.map((b) => b.rodzaj === 'dokument' && b.dokumentId)).toEqual([
      'd1',
      'dp',
    ]);
    const zebrane = zBudowa({
      a: { status: 'done', start: '2027-03-01', end: '2027-03-02', documents: ['d1', 'dp'] },
    });
    expect(stan(harmonogram(m, zebrane, '2027-03-03'), 'b').blokery).toEqual([]);
    const bezProc = { ...p };
    delete bezProc.procedures;
    expect(
      stan(harmonogram(m, bezProc, '2027-03-03'), 'b').blokery.map(
        (b) => b.rodzaj === 'dokument' && b.dokumentId,
      ),
    ).toEqual(['d1']);
    const zgl = zBudowa(
      { a: { status: 'done', start: '2027-03-01', end: '2027-03-02' } },
      '2027-03-01',
      { procedures: { 'dom-1': 'notification' } },
    );
    expect(
      stan(harmonogram(m, zgl, '2027-03-03'), 'b').blokery.map(
        (b) => b.rodzaj === 'dokument' && b.dokumentId,
      ),
    ).toEqual(['d1', 'dg']);
  });

  it('termin bez danych: informacja „sprawdź w urzędzie”, nie blokuje', () => {
    const h = harmonogram(m, zBudowa(), '2027-03-01');
    const t = stan(h, 't');
    expect(t.blokery).toEqual([
      expect.objectContaining({
        rodzaj: 'termin',
        waga: 'informacyjna',
        komunikat: 'brak-danych — sprawdź w urzędzie'.replace('brak-', 'brak '),
        powod: 'nieznany-klucz',
      }),
    ]);
    expect(t.zablokowany).toBe(false);
  });

  it('termin z danymi nie jest blokerem; zestaw bez wpisu — powód z reguł', () => {
    const z = (reguly: unknown[], dopelnienia: unknown[]): Zestaw => {
      const w = wczytajZestaw({
        id: 'PB-PROCEDURY',
        nazwa: 'T',
        wersja: '1.0.0',
        stanPrawnyNa: null,
        tekstyJednolite: [],
        doUzupelnienia: dopelnienia,
        reguly,
      });
      if (!w.ok) throw new Error(w.blad.join());
      return w.wartosc;
    };
    const regula = {
      id: 'termin-x-v1',
      klucz: 'termin-x',
      nazwa: 'T',
      rodzaj: 'termin-ustawowy',
      akt: { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' },
      jednostka: { artykul: '1', ustep: '2' },
      cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
      progi: [{ nazwa: 'termin', wartosc: 7, jednostka: 'dni' }],
      obowiazujeOd: '2001-01-01',
      obowiazujeDo: '2030-12-31',
      weryfikacja: { status: 'niezweryfikowana' },
    };
    const znany = harmonogram(m, zBudowa(), '2027-03-01', {
      zestawy: new Map([['PB-PROCEDURY', z([regula], [])]]),
    });
    expect(stan(znany, 't').blokery).toEqual([]);
    const doUz = harmonogram(m, zBudowa(), '2027-03-01', {
      zestawy: new Map([
        ['PB-PROCEDURY', z([], [{ klucz: 'termin-x', opis: 'o', zadanie: 'E16-01d' }])],
      ]),
    });
    expect(stan(doUz, 't').blokery[0]).toMatchObject({ powod: 'do-uzupelnienia' });
  });

  it('krok pominięty odblokowuje zależne; zależność od kroku wyłączonego procedurą spełniona', () => {
    const h = harmonogram(m, zBudowa({ a: { status: 'skipped' } }), '2027-03-01');
    expect(stan(h, 'b').blokery).toEqual([]);
    const m2 = maly([krok('p', 1, 5, [], { procedura: ['notification'] }), krok('q', 1, 5, ['p'])]);
    const hp = harmonogram(m2, zBudowa(), '2027-03-01');
    expect(hp.kroki.map((k) => k.id)).toEqual(['q']);
    expect(stan(hp, 'q').blokery).toEqual([]);
    // zrobiony i pominięty nie mają blokerów
    expect(
      stan(
        harmonogram(
          m,
          zBudowa({ b: { status: 'done', start: '2027-03-01', end: '2027-03-01' } }),
          '2027-03-01',
        ),
        'b',
      ).blokery,
    ).toEqual([]);
  });

  it('coBlokuje bezpośrednio: zależność nieobowiązująca jest pomijana', () => {
    const k = krok('x', 1, 1, ['brak']);
    expect(
      coBlokuje(
        {
          obowiazujace: new Map(),
          statusy: new Map(),
          zebrane: new Map(),
          procedura: null,
          zestawy: new Map(),
          dzien: '2027-03-01',
        },
        k,
      ),
    ).toEqual([]);
  });
});

describe('przypomnienia', () => {
  const m = maly([
    krok('a', 1, 5, [], { dokumenty: [{ id: 'd1', nazwa: 'D1', kiedy: 'zawsze' }] }),
    krok('b', 1, 5, ['a']),
    krok('c', 1, 5, ['b']),
  ]);

  it('trzy dni wzorcowe: przed startem, w trakcie, po terminie', () => {
    const p = zBudowa({
      a: { status: 'done', start: '2027-03-01', end: '2027-03-05' },
      c: { status: 'todo', remindOn: '2027-03-12' },
    });
    // plan: a 03-01..03-06 (zapisany tylko faktyczny), b 03-06..03-11, c 03-11..03-16
    expect(HORYZONT_PRZYPOMNIEN_DNI).toBe(7);
    const d1 = przypomnienia(harmonogram(m, p, '2027-03-01'), '2027-03-01');
    expect(d1).toEqual([
      { rodzaj: 'brak-dokumentu', krokId: 'b', dni: 5, dokumentId: 'd1' },
      { rodzaj: 'start-wkrotce', krokId: 'b', dni: 5 },
    ]);
    const d2 = przypomnienia(harmonogram(m, p, '2027-03-05'), '2027-03-05');
    expect(d2).toEqual([
      { rodzaj: 'brak-dokumentu', krokId: 'b', dni: 1, dokumentId: 'd1' },
      { rodzaj: 'start-wkrotce', krokId: 'b', dni: 1 },
      { rodzaj: 'start-wkrotce', krokId: 'c', dni: 6 },
    ]);
    const d3 = przypomnienia(harmonogram(m, p, '2027-03-13'), '2027-03-13');
    expect(d3).toEqual([
      { rodzaj: 'po-terminie', krokId: 'b', dni: 2 },
      { rodzaj: 'brak-dokumentu', krokId: 'b', dni: -7, dokumentId: 'd1' },
      { rodzaj: 'wlasne', krokId: 'c', dni: 1 },
    ]);
  });

  it('granica horyzontu i zły dzień', () => {
    const p = zBudowa({ a: { status: 'done', start: '2027-03-01', end: '2027-03-01' } });
    const dzien = (d: string) =>
      przypomnienia(harmonogram(m, p, d), d).filter(
        (x) => x.rodzaj === 'start-wkrotce' && x.krokId === 'c',
      );
    // c startuje 2027-03-11: dokładnie 7 dni wcześniej — jest, 8 dni — nie ma
    expect(dzien('2027-03-04')).toEqual([{ rodzaj: 'start-wkrotce', krokId: 'c', dni: 7 }]);
    expect(dzien('2027-03-03')).toEqual([]);
    const daleko = harmonogram(m, zBudowa({}, '2027-03-08'), '2027-03-01');
    expect(przypomnienia(daleko, '2027-03-01').map((x) => x.krokId)).toEqual(['a']);
    expect(przypomnienia(daleko, '2027-03-02').length).toBe(1);
    expect(
      przypomnienia(harmonogram(m, zBudowa({}, '2027-03-09'), '2027-03-01'), '2027-03-01'),
    ).toEqual([]);
    expect(przypomnienia(daleko, 'zła')).toEqual([]);
    // bez planu: brak przypomnień o starcie; krok zrobiony — żadnych
    const bez = harmonogram(
      m,
      zBudowa({ a: { status: 'done', start: '2027-03-01', end: '2027-03-01' } }, undefined),
      '2027-03-01',
    );
    expect(przypomnienia(bez, '2027-03-01').filter((x) => x.krokId === 'a')).toEqual([]);
  });
});

describe('operacje statusu kroku', () => {
  it('krok listy kontrolnej: jeden batch z setChecklistStep i setConstructionStep, cofnij cofa całość', () => {
    const p = zBudowa({ 'wypis-mpzp-wz': { status: 'doing', start: '2027-03-01', notes: 'n' } });
    const op = operacjeStatusuKroku(proces, p, 'wypis-mpzp-wz', 'done', '2027-03-10');
    expect(op.ok && op.wartosc).toEqual({
      type: 'batch',
      ops: [
        { type: 'setChecklistStep', step: 'wypis-mpzp-wz', done: true },
        {
          type: 'setConstructionStep',
          stepId: 'wypis-mpzp-wz',
          step: { status: 'done', start: '2027-03-01', end: '2027-03-10', notes: 'n' },
        },
      ],
    });
    if (!op.ok) return;
    const w = wykonaj(nowaHistoria(p), op.wartosc);
    expect(w.ok && w.wartosc.projekt.checklist).toEqual(['wypis-mpzp-wz']);
    if (!w.ok) return;
    expect(stan(harmonogram(proces, w.wartosc.projekt, '2027-03-10'), 'wypis-mpzp-wz').status).toBe(
      'done',
    );
    // odwrotnie: cofnięcie do „w trakcie” zdejmuje znacznik listy i datę końca
    const wstecz = operacjeStatusuKroku(
      proces,
      w.wartosc.projekt,
      'wypis-mpzp-wz',
      'doing',
      '2027-03-11',
    );
    expect(wstecz.ok && wstecz.wartosc).toMatchObject({
      ops: [
        { type: 'setChecklistStep', done: false },
        { step: { status: 'doing', start: '2027-03-01' } },
      ],
    });
    const cofniety = cofnij(w.wartosc);
    expect(cofniety.projekt.checklist).toBeUndefined();
    expect(cofniety.projekt.construction?.steps['wypis-mpzp-wz']?.status).toBe('doing');
  });

  it('krok bez listy: tylko setConstructionStep; todo czyści daty; skipped zachowuje; nowy krok z dniem', () => {
    const p = zBudowa({
      'ocena-dzialki': { status: 'done', start: '2027-03-01', end: '2027-03-02' },
    });
    const todo = operacjeStatusuKroku(proces, p, 'ocena-dzialki', 'todo', '2027-03-10');
    expect(todo.ok && todo.wartosc).toEqual({
      type: 'batch',
      ops: [{ type: 'setConstructionStep', stepId: 'ocena-dzialki', step: { status: 'todo' } }],
    });
    const skip = operacjeStatusuKroku(proces, p, 'ocena-dzialki', 'skipped', '2027-03-10');
    expect(skip.ok && skip.wartosc).toMatchObject({
      ops: [{ step: { status: 'skipped', start: '2027-03-01', end: '2027-03-02' } }],
    });
    const skip2 = operacjeStatusuKroku(proces, zBudowa(), 'ocena-dzialki', 'skipped', '2027-03-10');
    expect(skip2.ok && skip2.wartosc).toMatchObject({ ops: [{ step: { status: 'skipped' } }] });
    const doing = operacjeStatusuKroku(proces, zBudowa(), 'ocena-dzialki', 'doing', '2027-03-10');
    expect(doing.ok && doing.wartosc).toMatchObject({
      ops: [{ step: { status: 'doing', start: '2027-03-10' } }],
    });
    // „zrobione” przed `start` — koniec nie wcześniej niż start
    const wczesniej = operacjeStatusuKroku(
      proces,
      zBudowa({ 'ocena-dzialki': { status: 'doing', start: '2027-03-20' } }),
      'ocena-dzialki',
      'done',
      '2027-03-10',
    );
    expect(wczesniej.ok && wczesniej.wartosc).toMatchObject({
      ops: [{ step: { start: '2027-03-20', end: '2027-03-20' } }],
    });
    // lista już zgodna — bez setChecklistStep
    const zgodna = operacjeStatusuKroku(
      proces,
      zBudowa({}, '2027-03-01', { checklist: ['wypis-mpzp-wz'] }),
      'wypis-mpzp-wz',
      'done',
      '2027-03-10',
    );
    expect(zgodna.ok && zgodna.wartosc).toMatchObject({ ops: [{ type: 'setConstructionStep' }] });
  });

  it('błędy: brak planu, nieznany krok, zła data', () => {
    const bez: Projekt = { ...wzorzec };
    delete bez.construction;
    expect(operacjeStatusuKroku(proces, bez, 'ocena-dzialki', 'done', '2027-03-10')).toEqual({
      ok: false,
      blad: 'Najpierw utwórz plan budowy.',
    });
    expect(operacjeStatusuKroku(proces, wzorzec, 'nie-ma', 'done', '2027-03-10').ok).toBe(false);
    expect(operacjeStatusuKroku(proces, wzorzec, 'ocena-dzialki', 'done', 'zła').ok).toBe(false);
  });

  it('operacjeZaplanuj: nie rusza zrobionych i pominiętych, zachowuje pola; błędy', () => {
    const p = zBudowa({
      'ocena-dzialki': { status: 'done', start: '2027-02-01', end: '2027-02-05' },
      'ksiega-wieczysta': { status: 'doing', notes: 'x' },
      'badania-geotechniczne': { status: 'skipped' },
    });
    const op = operacjeZaplanuj(proces, p, '2027-04-01');
    expect(op.ok).toBe(true);
    if (!op.ok || op.wartosc.type !== 'batch') return;
    const ids = op.wartosc.ops.flatMap((o) => (o.type === 'setConstructionStep' ? [o.stepId] : []));
    expect(ids).not.toContain('ocena-dzialki');
    expect(ids).not.toContain('badania-geotechniczne');
    expect(op.wartosc.ops[0]).toEqual({
      type: 'setConstructionPlan',
      plan: { processId: 'dom-jednorodzinny', start: '2027-04-01' },
    });
    const kw = op.wartosc.ops.find(
      (o) => o.type === 'setConstructionStep' && o.stepId === 'ksiega-wieczysta',
    );
    expect(kw).toMatchObject({ step: { status: 'doing', notes: 'x', planStart: '2027-04-01' } });
    const w = wykonaj(nowaHistoria(p), op.wartosc);
    expect(w.ok).toBe(true);
    expect(operacjeZaplanuj(proces, p, '2027-02-29').ok).toBe(false);
    const cykl: Proces = maly([krok('a', 1, 1, ['b']), krok('b', 1, 1, ['a'])]);
    expect(operacjeZaplanuj(cykl, p, '2027-04-01')).toEqual({
      ok: false,
      blad: 'Nie da się wyliczyć planu (cykl zależności).',
    });
  });

  it('operacjeZaplanuj: krok pominięty ma 0 dni — daty zależnych jak w harmonogramie bez zapisu', () => {
    const p = zBudowa({ 'ocena-dzialki': { status: 'skipped' } }, '2027-04-01');
    const h = harmonogram(proces, p, '2027-04-01');
    const op = operacjeZaplanuj(proces, p, '2027-04-01');
    expect(op.ok).toBe(true);
    if (!op.ok || op.wartosc.type !== 'batch') return;
    const kroki = op.wartosc.ops.filter((o) => o.type === 'setConstructionStep');
    expect(kroki.length).toBeGreaterThan(0);
    for (const o of kroki) {
      if (o.type !== 'setConstructionStep') continue;
      const s = h.kroki.find((k) => k.id === o.stepId);
      expect([o.step?.planStart, o.step?.planEnd]).toEqual([s?.plan?.start, s?.plan?.koniec]);
    }
  });

  it('operacjeZaplanuj: status z harmonogramu — checklist wygrywa z zapisanym „done”', () => {
    const p = zBudowa({ 'wypis-mpzp-wz': { status: 'done', start: '2027-03-01' } }, '2027-03-01', {
      checklist: [],
    });
    const op = operacjeZaplanuj(proces, p, '2027-03-01');
    expect(op.ok).toBe(true);
    if (!op.ok || op.wartosc.type !== 'batch') return;
    const o = op.wartosc.ops.find(
      (x) => x.type === 'setConstructionStep' && x.stepId === 'wypis-mpzp-wz',
    );
    expect(o).toMatchObject({ step: { status: 'doing' } });
  });

  it('operacjeZaplanuj: zrobiony krok z częścią dat (start, koniec, plan, brak) wyznacza zależne', () => {
    const planStartKsiegi = (krok: KrokBudowy) => {
      const op = operacjeZaplanuj(
        proces,
        zBudowa({ 'ocena-dzialki': krok }, '2027-04-01'),
        '2027-04-01',
      );
      expect(op.ok).toBe(true);
      if (!op.ok || op.wartosc.type !== 'batch') return undefined;
      const o = op.wartosc.ops.find(
        (x) => x.type === 'setConstructionStep' && x.stepId === 'ksiega-wieczysta',
      );
      return o?.type === 'setConstructionStep' ? o.step?.planStart : undefined;
    };
    // tylko faktyczny koniec po starcie planu
    expect(planStartKsiegi({ status: 'done', end: '2027-06-01' })).toBe('2027-06-01');
    // tylko faktyczny start: koniec = start + czas max kroku
    expect(planStartKsiegi({ status: 'done', start: '2027-05-10' })).toBe('2027-06-09');
    // brak faktycznych dat — daty planu kroku
    expect(
      planStartKsiegi({ status: 'done', planStart: '2027-05-01', planEnd: '2027-05-20' }),
    ).toBe('2027-05-20');
    // brak jakichkolwiek dat — krok liczony od startu planu, czas max
    expect(planStartKsiegi({ status: 'done' })).toBe('2027-05-01');
  });

  it('operacjeZaplanuj: za wiele kroków na jedną operację → błąd', () => {
    const wiele = maly(Array.from({ length: 1000 }, (_, i) => krok(`k${i}`, 1, 1)));
    expect(operacjeZaplanuj(wiele, wzorzec, '2027-04-01')).toEqual({
      ok: false,
      blad: 'Za dużo kroków na jedną operację.',
    });
  });
});

describe('integralność danych procesu w harmonogramie', () => {
  it('każdy obowiązujący krok ma plan, a postęp etapów sumuje się do liczby kroków', () => {
    const h = harmonogram(proces, wzorzec, '2027-03-01');
    expect(h.kroki.every((k) => k.plan !== null)).toBe(true);
    expect(h.etapy.reduce((s, e) => s + e.obowiazujace, 0)).toBe(h.kroki.length);
    expect(wszystkieKroki(proces).length).toBeGreaterThan(h.kroki.length);
  });
});
