import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { schematListyEtapu, type ListaEtapu } from '@/budowa/listy';
import {
  coTeraz,
  filtruj,
  postepCalosci,
  postepEtapu,
  propozycjaZamknieciaKroku,
  punktyEtapu,
  terminyPunktow,
  type FiltrList,
} from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const plik = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));
const proces = schematProcesu.parse(surowyProces);
const stanZero = schematListyEtapu.parse(
  plik(fileURLToPath(new URL('../../../dane/budowa/listy/stan-zero.json', import.meta.url))),
);
const fikcyjne = (plik(KATALOG + 'listy-fikcyjne.json') as unknown[]).map((l) =>
  schematListyEtapu.parse(l),
);
const listy: ListaEtapu[] = [...fikcyjne, stanZero];
const w = wczytajTekst(readFileSync(KATALOG + 'listy-dom.planer.json', 'utf8'));
if (!w.ok) throw new Error(w.blad.komunikat);
const projekt: Projekt = w.wartosc.projekt;
interface Oczekiwane {
  procedura: string;
  postepEtapow: Record<string, unknown>;
  postepCalosci: unknown;
  ostrzezenia: unknown[];
  filtryStanZero: {
    'do-zrobienia': number;
    doZrobieniaPoziomProsty: number;
    krytyczne: string[];
    'przed-zakryciem': string[];
    moje: string[];
  };
  coTeraz: Record<string, unknown[]>;
  terminy: Record<string, { zalegle: unknown[]; dzis: string[]; nadchodzace?: unknown[] }>;
}
const oczekiwane = plik(KATALOG + 'listy-dom.listy-oczekiwane.json') as Oczekiwane;
const wymagany = <T>(x: T | undefined): T => {
  if (x === undefined) throw new Error('Brak wartości');
  return x;
};

const widokDla = (p: Projekt, procedura = proceduraDomu(p)) =>
  punktyEtapu(listy, p, procedura, proces);
const widok = widokDla(projekt);
const ids = (punkty: readonly { id: string }[]) => punkty.map((p) => p.id);

describe('wzorzec listy-dom: postęp', () => {
  it('procedura domu i ostrzeżenia', () => {
    expect(widok.procedura).toBe(oczekiwane.procedura);
    expect(widok.ostrzezenia.map((o) => ({ rodzaj: o.rodzaj, punktId: o.punktId }))).toEqual(
      oczekiwane.ostrzezenia,
    );
  });

  it('postęp etapów i całości', () => {
    for (const [etap, oczek] of Object.entries(oczekiwane.postepEtapow)) {
      expect(postepEtapu(widok, etap), etap).toEqual(oczek);
    }
    expect(postepCalosci(widok)).toEqual(oczekiwane.postepCalosci);
  });

  it('punkt z listą kontrolną E4-09 ma status z checklist, nie ze stanu', () => {
    const mpzp = widok.punkty.find((p) => p.id === 't-dz-mpzp');
    expect(mpzp?.status).toBe('done');
    // Odhaczenie w stanie bez wpisu w checklist: liczy się checklist (i jest ostrzeżenie).
    const bez: Projekt = { ...projekt, checklist: ['mapa-do-celow-projektowych'] };
    const v = widokDla(bez);
    expect(v.punkty.find((p) => p.id === 't-dz-mpzp')?.status).toBe('todo');
    expect(v.ostrzezenia.some((o) => o.rodzaj === 'rozbieznosc-listy-kontrolnej')).toBe(true);
    // Wpis w checklist bez stanu: done, bez ostrzeżenia.
    const mapa = v.punkty.find((p) => p.id === 't-dz-mapa');
    expect(mapa?.status).toBe('done');
    expect(v.ostrzezenia.filter((o) => o.punktId === 't-dz-mapa')).toEqual([]);
    // „nie dotyczy” w stanie wygrywa z checklist.
    const na: Projekt = {
      ...projekt,
      checks: {
        custom: projekt.checks?.custom ?? [],
        state: { ...projekt.checks?.state, 't-dz-mapa': { status: 'na' } },
      },
    };
    expect(widokDla(na).punkty.find((p) => p.id === 't-dz-mapa')?.status).toBe('na');
  });

  it('procedura zmienia tylko punkty z polem „procedura”', () => {
    const permit = widokDla(projekt, 'permit');
    const zgloszenie = widokDla(projekt, 'notification');
    const brak = widokDla(projekt, null);
    const obow = (v: typeof widok) => ids(v.punkty.filter((p) => p.obowiazuje));
    const rozne = (a: string[], b: string[]) => [
      ...a.filter((x) => !b.includes(x)),
      ...b.filter((x) => !a.includes(x)),
    ];
    expect(rozne(obow(permit), obow(zgloszenie)).sort()).toEqual([
      't-pr-uzgodnienia',
      't-pz-wniosek',
      't-pz-zgloszenie',
    ]);
    expect(postepEtapu(zgloszenie, 'pozwolenie-zgloszenie').obowiazujace).toBe(3);
    expect(obow(brak)).toEqual(expect.arrayContaining(['t-pz-wniosek', 't-pz-zgloszenie']));
    expect(postepEtapu(brak, 'pozwolenie-zgloszenie').obowiazujace).toBe(4);
    // Całość = suma etapów.
    const suma = listy.reduce((s, l) => s + postepEtapu(zgloszenie, l.etap).obowiazujace, 0);
    expect(postepCalosci(zgloszenie).obowiazujace).toBe(suma);
  });

  it('etap bez obowiązujących → procent null; wycofany punkt ze stanem osobno', () => {
    const wycofana: ListaEtapu[] = [
      {
        ...wymagany(fikcyjne[0]),
        punkty: wymagany(fikcyjne[0]).punkty.map((p) => ({ ...p, wycofany: true as const })),
      },
    ];
    const v = punktyEtapu(wycofana, { ...projekt, checks: undefined }, null);
    expect(v.punkty).toEqual([]);
    expect(v.wycofane).toHaveLength(3);
    expect(postepEtapu(v, 'finanse')).toEqual({
      zrobione: 0,
      obowiazujace: 0,
      pominiete: 0,
      procent: null,
    });
    expect(postepCalosci(v).procent).toBeNull();
  });

  it('ostrzeżenie: własny punkt w nieznanym etapie; bez procesu brak ostrzeżeń o kroku', () => {
    const v = punktyEtapu([stanZero], projekt, 'permit');
    expect(v.ostrzezenia.map((o) => o.rodzaj)).toContain('nieznany-etap-wlasnego');
    expect(v.ostrzezenia.map((o) => o.rodzaj)).not.toContain('krok-wlasnego-spoza-etapu');
  });
});

describe('wzorzec listy-dom: filtry', () => {
  const sz = widok.punkty.filter((p) => p.etapId === 'stan-zero');
  const o = oczekiwane.filtryStanZero;

  it('do zrobienia, krytyczne, przed zakryciem, moje', () => {
    expect(filtruj(sz, 'do-zrobienia')).toHaveLength(o['do-zrobienia']);
    expect(ids(filtruj(sz, 'krytyczne'))).toEqual(o.krytyczne);
    expect(ids(filtruj(sz, 'przed-zakryciem'))).toEqual(o['przed-zakryciem']);
    expect(ids(filtruj(sz, 'moje'))).toEqual(o.moje);
    expect(filtruj(sz, 'wszystkie')).toHaveLength(20);
  });

  it('poziom prosty ukrywa zaawansowane, ale nie własne; pełny i ekspert pokazują wszystko', () => {
    expect(filtruj(sz, 'do-zrobienia', 'prosty')).toHaveLength(o.doZrobieniaPoziomProsty);
    expect(filtruj(sz, 'do-zrobienia', 'ekspert')).toHaveLength(o['do-zrobienia']);
    const wszystkie = filtruj(widok.punkty, 'wszystkie', 'prosty');
    expect(wszystkie.some((p) => p.wlasny)).toBe(true);
    expect(wszystkie.some((p) => p.poziom === 'zaawansowany' && !p.wlasny)).toBe(false);
    // Poziom nie wpływa na postęp.
    expect(postepCalosci(widok)).toEqual(oczekiwane.postepCalosci);
  });

  it('„moje” uwzględnia nadpisanie mine w stanie', () => {
    const wszystkie = filtruj(widok.punkty, 'moje');
    expect(ids(wszystkie)).toContain('t-dz-przylaczenia');
    expect(ids(wszystkie)).not.toContain('moj-zdjecia1'); // mine: false
    expect(ids(wszystkie)).not.toContain('t-pr-koncepcja'); // projektant
  });
});

describe('wzorzec listy-dom: „co teraz” i terminy', () => {
  it.each(['2027-06-19', '2027-06-30', '2027-09-05'])('co teraz, dzień %s', (dzien) => {
    const h = harmonogram(proces, projekt, dzien);
    const wynik = coTeraz(listy, widok, proces, h, dzien).map((x) => [
      x.punkt.id,
      x.powod,
      x.termin,
    ]);
    expect(wynik).toEqual(oczekiwane.coTeraz[dzien]);
  });

  it.each(Object.keys(oczekiwane.terminy))('terminy, dzień %s', (dzien) => {
    const h = harmonogram(proces, projekt, dzien);
    const t = terminyPunktow(widok, h, dzien);
    const oczek = wymagany(oczekiwane.terminy[dzien]);
    const kat = (k: string) => t.filter((x) => x.kategoria === k);
    expect(ids(kat('dzis').map((x) => ({ id: x.punktId })))).toEqual(oczek.dzis);
    if (oczek.zalegle.length > 0 || dzien === '2027-06-19') {
      expect(kat('zalegly').map((x) => [x.punktId, x.dniDo])).toEqual(
        oczek.zalegle.map((z: unknown) => z),
      );
    }
    if (oczek.nadchodzace !== undefined) {
      expect(kat('nadchodzacy').map((x) => [x.punktId, x.termin, x.zrodlo, x.dniDo])).toEqual(
        oczek.nadchodzace,
      );
    }
  });

  it('bez harmonogramu terminem jest tylko własny due; pilna decyzja z planu', () => {
    const t = terminyPunktow(widok, null, '2027-06-30');
    expect(t.every((x) => x.zrodlo === 'wlasny')).toBe(true);
    expect(t).toHaveLength(3);

    // Bez własnych terminów i z krokiem „wykopy” w toku: decyzja o przepustach pilna (≤ 14 dni).
    const bezDue: Projekt = {
      ...projekt,
      checks: {
        custom: projekt.checks?.custom ?? [],
        state: {
          ...Object.fromEntries(
            Object.entries(projekt.checks?.state ?? {}).map(([k, s]) => [
              k,
              { ...s, due: undefined },
            ]),
          ),
          't-fin-budzet': { status: 'done' as const },
          't-pz-kierownik': { status: 'done' as const },
          't-pr-decyzja-posadowienie': { status: 'done' as const },
        },
      },
    };
    const v = widokDla(bezDue);
    const dzien = '2028-07-25';
    const h = harmonogram(proces, bezDue, dzien);
    const wynik = coTeraz(listy, v, proces, h, dzien);
    expect(wynik[0]).toMatchObject({ powod: 'pilna-decyzja', termin: '2028-08-01' });
    expect(wynik[0]?.punkt.id).toBe('sz-decyzja-przepusty');
  });

  it('krok w toku wyznacza etap bieżący; filtr „moje”; limit; rozpoczęty krok = zaległa decyzja', () => {
    const budowa = wymagany(projekt.construction);
    const wToku: Projekt = {
      ...projekt,
      construction: {
        ...budowa,
        steps: {
          ...budowa.steps,
          'warunki-przylaczenia': { status: 'skipped' },
          'wybor-projektanta': { status: 'done', start: '2027-06-21', end: '2027-07-01' },
          'oswiadczenie-o-prawie-do-nieruchomosci': { status: 'done' },
          wykopy: { status: 'doing', start: '2027-09-01' },
        },
      },
    };
    const dzien = '2027-09-05';
    const h = harmonogram(proces, wToku, dzien);
    const wynik = coTeraz(listy, widokDla(wToku), proces, h, dzien, { limit: 5 });
    // Decyzja „najpóźniej przed wykopy”: krok ruszył 2027-09-01 → zaległa; etap bieżący = stan-zero.
    expect(wynik.map((x) => [x.punkt.id, x.powod])).toEqual([
      ['moj-bank001', 'zalegly'],
      ['moj-zgoda01', 'zalegly'],
      ['t-dz-przylaczenia', 'zalegly'],
      ['t-pr-decyzja-posadowienie', 'zalegly'],
      ['sz-uziom-polaczenie', 'krytyczny'],
    ]);
    const moje = coTeraz(listy, widokDla(wToku), proces, h, dzien, { tylkoMoje: true, limit: 50 });
    expect(moje.every((x) => x.punkt.mine)).toBe(true);
    expect(coTeraz(listy, widok, proces, null, '2027-09-05', { limit: 0 })).toEqual([]);
  });

  it('wszystko zrobione → pusto; etapy tylko list dopiero po procesowych', () => {
    const zrobione: Projekt = {
      ...projekt,
      checklist: ['wypis-mpzp-wz', 'mapa-do-celow-projektowych'],
      checks: {
        custom: [],
        state: Object.fromEntries(
          listy.flatMap((l) => l.punkty).map((p) => [p.id, { status: 'done' as const }]),
        ),
      },
    };
    // Dwa punkty z listą kontrolną są done przez checklist, reszta przez stan.
    const v = widokDla(zrobione);
    expect(postepCalosci(v).procent).toBe(100);
    expect(coTeraz(listy, v, proces, null, '2027-09-05')).toEqual([]);

    // Etap procesowy ukończony, finanse (etap listy, pierwszy w indeksie) niedokończone.
    const stan = wymagany(zrobione.checks).state;
    const z2 = widokDla({
      ...zrobione,
      checks: {
        custom: [],
        state: Object.fromEntries(Object.entries(stan).filter(([k]) => k !== 't-fin-rezerwa')),
      },
    });
    expect(coTeraz(listy, z2, proces, null, '2027-09-05').map((x) => x.punkt.id)).toEqual([
      't-fin-rezerwa',
    ]);
  });

  it('krytyczny punkt przygotowania (etap listy przed procesem) zajmuje ostatnie miejsce', () => {
    // Fikcyjny `finanse` stoi w indeksie przed pierwszym etapem procesu; oznaczamy dwa punkty jako krytyczne.
    const zKrytycznymi: ListaEtapu[] = listy.map((l) =>
      l.etap === 'finanse'
        ? {
            ...l,
            punkty: l.punkty.map((p) => (p.id === 't-fin-bank' ? p : { ...p, krytyczny: true })),
          }
        : l,
    );
    const widokK = punktyEtapu(zKrytycznymi, projekt, proceduraDomu(projekt), proces);
    const dzien = '2027-06-19';
    const h = harmonogram(proces, projekt, dzien);
    const wynik = coTeraz(zKrytycznymi, widokK, proces, h, dzien);
    // Pierwsze dwa miejsca jak dotąd, trzecie = pierwszy krytyczny punkt przygotowania.
    expect(wynik.map((x) => [x.punkt.id, x.powod])).toEqual([
      ['t-dz-przylaczenia', 'krytyczny'],
      ['t-dz-sasiedzi', 'kolejny'],
      ['t-fin-budzet', 'krytyczny'],
    ]);
    // Limit 1: bez rezerwacji; limit 10: punkt dopisany na końcu, tylko raz (bez duplikatu).
    expect(
      coTeraz(zKrytycznymi, widokK, proces, h, dzien, { limit: 1 }).map((x) => x.punkt.id),
    ).toEqual(['t-dz-przylaczenia']);
    const duzy = coTeraz(zKrytycznymi, widokK, proces, h, dzien, { limit: 10 }).map(
      (x) => x.punkt.id,
    );
    expect(duzy.filter((id) => id === 't-fin-budzet')).toHaveLength(1);
    expect(duzy.at(-1)).toBe('t-fin-budzet');
    // Zrobiony albo „nie dotyczy” → następny krytyczny; po wszystkich → bez rezerwacji.
    const stan = wymagany(projekt.checks).state;
    const bezBudzetu = punktyEtapu(
      zKrytycznymi,
      {
        ...projekt,
        checks: {
          custom: projekt.checks?.custom ?? [],
          state: { ...stan, 't-fin-budzet': { status: 'na' as const } },
        },
      },
      proceduraDomu(projekt),
      proces,
    );
    expect(coTeraz(zKrytycznymi, bezBudzetu, proces, h, dzien).map((x) => x.punkt.id)[2]).toBe(
      't-fin-rezerwa',
    );
    // Etap list stojący po etapach procesu (jak `po-budowie`) nie jest przygotowaniem.
    const finanse = zKrytycznymi.filter((l) => l.etap === 'finanse');
    const naKoncu = [...zKrytycznymi.filter((l) => l.etap !== 'finanse'), ...finanse];
    const widokN = punktyEtapu(naKoncu, projekt, proceduraDomu(projekt), proces);
    expect(coTeraz(naKoncu, widokN, proces, h, dzien).map((x) => x.punkt.id)).toEqual(
      coTeraz(listy, widok, proces, h, dzien).map((x) => x.punkt.id),
    );
  });

  it('propozycja zamknięcia kroku', () => {
    expect(propozycjaZamknieciaKroku(widok, 'ocena-dzialki')).toBe(false); // sąsiedzi do zrobienia
    expect(propozycjaZamknieciaKroku(widok, 'ksiega-wieczysta')).toBe(true);
    expect(propozycjaZamknieciaKroku(widok, 'badania-geotechniczne')).toBe(false); // tylko „nie dotyczy”
    expect(propozycjaZamknieciaKroku(widok, 'nie-ma-takiego-kroku')).toBe(false);
  });
});

describe('właściwości i wydajność', () => {
  const FILTRY: FiltrList[] = ['wszystkie', 'do-zrobienia', 'moje', 'krytyczne', 'przed-zakryciem'];

  it('0 ≤ postęp ≤ 100, 100 tylko przy komplecie, suma etapów = całość', () => {
    const idPunktow = listy.flatMap((l) => l.punkty).map((p) => p.id);
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom('done', 'na', 'todo'), {
          minLength: idPunktow.length,
          maxLength: idPunktow.length,
        }),
        fc.constantFrom('permit' as const, 'notification' as const, null),
        (statusy, procedura) => {
          const state = Object.fromEntries(
            idPunktow.flatMap((id, i) =>
              statusy[i] === 'todo' ? [] : [[id, { status: statusy[i] as 'done' | 'na' }]],
            ),
          );
          const v = widokDla(
            { ...projekt, checklist: [], checks: { state, custom: [] } },
            procedura,
          );
          const calosc = postepCalosci(v);
          let zrobione = 0;
          let obow = 0;
          let pominiete = 0;
          for (const l of listy) {
            const e = postepEtapu(v, l.etap);
            zrobione += e.zrobione;
            obow += e.obowiazujace;
            pominiete += e.pominiete;
            if (e.procent !== null) {
              expect(e.procent).toBeGreaterThanOrEqual(0);
              expect(e.procent).toBeLessThanOrEqual(100);
              expect(e.procent === 100).toBe(e.zrobione === e.obowiazujace);
            }
          }
          expect(calosc).toMatchObject({ zrobione, obowiazujace: obow, pominiete });
          // Filtry zwracają podzbiór widoku.
          for (const f of FILTRY) {
            const wynik = filtruj(v.punkty, f);
            expect(wynik.length).toBeLessThanOrEqual(v.punkty.length);
          }
          expect(coTeraz(listy, v, proces, null, '2027-09-05').length).toBeLessThanOrEqual(3);
        },
      ),
      { numRuns: 100 },
    );
  });

  it('1000 punktów < 10 ms (po rozgrzaniu)', () => {
    const duza: ListaEtapu = {
      ...stanZero,
      punkty: Array.from({ length: 1000 }, (_, i) => ({
        ...wymagany(stanZero.punkty[0]),
        id: `x-punkt-${i}`,
        krok: undefined,
      })),
    };
    const state = Object.fromEntries(
      Array.from({ length: 300 }, (_, i) => [`x-punkt-${i * 3}`, { status: 'done' as const }]),
    );
    const p: Projekt = { ...projekt, checks: { state, custom: [] } };
    const policz = () => {
      const v = punktyEtapu([duza], p, 'permit', proces);
      postepEtapu(v, duza.etap);
      postepCalosci(v);
      filtruj(v.punkty, 'do-zrobienia', 'prosty');
      coTeraz([duza], v, proces, null, '2027-09-05');
      terminyPunktow(v, null, '2027-09-05');
    };
    // Najlepszy z kilku przebiegów (odporne na pauzy odśmiecania).
    const czasy = Array.from({ length: 7 }, () => {
      const start = performance.now();
      policz();
      return performance.now() - start;
    });
    expect(Math.min(...czasy)).toBeLessThan(10);
  });
});
