import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { schematIndeksuList, schematListyEtapu } from '@/budowa/listy';
import { schematProcesu, type Proces } from '@/budowa/proces';
import { schematDanychProtokolow } from '@/budowa/protokoly';
import {
  csvWpisow,
  informacjaODzienniku,
  PLAKIETKA_DZIENNIKA,
  zestawienieWpisow,
  type WpisZestawienia,
} from '@/budowa/wpisyDziennika';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';
import { najlepszyCzasMs } from '../pomocnicze/czas';

/** E22-05a — wzorzec `protokoly-dom`; oczekiwania z `tests/wzorcowe/wpisy-dom-licz.py`. */
const tekst = (s: string): string => readFileSync(new URL(`../../${s}`, import.meta.url), 'utf8');
const czytaj = (s: string): unknown => JSON.parse(tekst(s));

const w = wczytajTekst(tekst('wzorcowe/protokoly-dom.planer.json'));
if (!w.ok) throw new Error('protokoly-dom');
const projekt = w.wartosc.projekt;
const proces = schematProcesu.parse(czytaj('../dane/budowa/proces.json'));
const indeks = schematIndeksuList.parse(czytaj('../dane/budowa/listy/indeks.json'));
const listy = indeks.etapy.map((e) =>
  schematListyEtapu.parse(czytaj(`../dane/budowa/listy/${e.id}.json`)),
);
const protokoly = schematDanychProtokolow.parse(czytaj('../dane/budowa/protokoly.json'));
const oczekiwane = czytaj('wzorcowe/wpisy-dom.oczekiwane.json') as {
  pelne: WpisZestawienia[];
  filtrowane: Record<string, { filtr: Record<string, unknown>; wpisy: WpisZestawienia[] }>;
};

describe('zestawienieWpisow — wzorzec protokoly-dom', () => {
  it('zestawienie pełne = oczekiwane', () => {
    expect(zestawienieWpisow(projekt, proces, listy, protokoly)).toEqual(oczekiwane.pelne);
  });

  it.each(['etapy', 'daty', 'etapyIDaty'])('filtr %s = oczekiwane', (nazwa) => {
    const o = oczekiwane.filtrowane[nazwa] as (typeof oczekiwane.filtrowane)[string];
    expect(zestawienieWpisow(projekt, proces, listy, protokoly, o.filtr)).toEqual(o.wpisy);
  });

  it('CSV = oczekiwane bajt w bajt', () => {
    expect(csvWpisow(oczekiwane.pelne)).toBe(tekst('wzorcowe/wpisy-dom.oczekiwane.csv'));
    expect(csvWpisow(zestawienieWpisow(projekt, proces, listy, protokoly))).toBe(
      tekst('wzorcowe/wpisy-dom.oczekiwane.csv'),
    );
  });

  it('bez list i protokołów: notatnik, odbiory ze znacznikiem i protokoły z id rodzaju', () => {
    const z = zestawienieWpisow(projekt, proces, null, null);
    expect(z.filter((x) => x.rodzaj === 'notatnik')).toHaveLength(6);
    // znacznik „wpis w dzienniku” mają 3 odbiory; punkty tylko z listy bez znacznika odpadają
    expect(z.filter((x) => x.rodzaj === 'odbior').map((x) => x.id)).toEqual([
      'odbior:sz-podloze-gruntowe',
      'odbior:sz-szalunki',
      'odbior:in-kanalizacja-odbior',
    ]);
    const woda = z.find((x) => x.id === 'protokol:pr-woda-1') as WpisZestawienia;
    expect(woda.tytul).toBe('woda');
    expect(woda.etap).toBe('');
    expect(woda.tresc).toContain('brak-przeciekow: 1');
    expect(woda.wynik).toBe('pass');
  });

  it('pusta lista etapów = żaden wpis; od > do = żaden', () => {
    expect(zestawienieWpisow(projekt, proces, listy, protokoly, { etapy: [] })).toEqual([]);
    expect(
      zestawienieWpisow(projekt, proces, listy, protokoly, { od: '2028-01-01', do: '2027-01-01' }),
    ).toEqual([]);
  });

  it('punkt własny: odbiór tylko ze znacznikiem, etap i krok z punktu', () => {
    const p = {
      checks: {
        state: {
          'moj-abcdef': { status: 'done' as const, on: '2027-01-02', logbook: true },
          'moj-ghijkl': { status: 'done' as const, on: '2027-01-03' },
        },
        custom: [
          {
            id: 'moj-abcdef',
            stageId: 'projekt',
            stepId: 'wybor-projektanta',
            title: 'Mój odbiór',
          },
          { id: 'moj-ghijkl', stageId: 'projekt', title: 'Zwykły' },
        ],
      },
    };
    const z = zestawienieWpisow(p, proces, listy, protokoly);
    expect(z).toHaveLength(1);
    expect(z[0]).toMatchObject({
      tytul: 'Mój odbiór',
      etap: 'projekt',
      krok: 'wybor-projektanta',
      zdjec: 0,
      tresc: '',
      podpisal: null,
    });
  });
});

describe('csvWpisow', () => {
  const baza: WpisZestawienia = {
    id: 'notatnik:a',
    data: '2027-01-01',
    rodzaj: 'notatnik',
    etap: '',
    etapNazwa: '',
    krok: null,
    krokNazwa: null,
    tytul: '=SUMA(A1)',
    tresc: 'a;b "c"\nd',
    wynik: 'fail',
    podpisal: null,
    zdjec: 0,
  };
  it('BOM, CRLF, zabezpieczenie formuł i cudzysłowy; pusta lista = sam nagłówek', () => {
    expect(csvWpisow([])).toMatch(/^\uFEFFData;Rodzaj;.*\r\n$/);
    const csv = csvWpisow([baza]);
    expect(csv).toContain(';\'=SUMA(A1);"a;b ""c""\nd";negatywny (wpisał podpisujący);');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

describe('właściwości', () => {
  const dzien = fc
    .integer({ min: 0, max: 2000 })
    .map((n) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10));
  const rodzajeId = ['woda', 'co', 'gaz', 'elektryczny', 'nieznany'];
  const projektLosowy = fc
    .record({
      journal: fc.array(
        fc.record({
          date: dzien,
          stageId: fc.constantFrom('projekt', 'dach', 'x'),
          kind: fc.constantFrom('note', 'decision', 'problem', 'acceptance' as const),
        }),
        { maxLength: 30 },
      ),
      protokoly: fc.array(
        fc.record({ on: dzien, kind: fc.constantFrom(...rodzajeId), v: fc.integer() }),
        { maxLength: 30 },
      ),
    })
    .map((r) => ({
      construction: {
        processId: 'p',
        steps: {},
        contractors: [],
        journal: r.journal.map((j, i) => ({
          id: `w${i}`,
          date: j.date,
          stageId: j.stageId,
          kind: j.kind,
          text: `t${i}`,
          photos: [],
        })),
      },
      checks: {
        state: Object.fromEntries(
          r.protokoly.map((p, i) => [
            `pkt-${i}`,
            {
              protocols: [
                {
                  id: `pr${i}`,
                  kind: p.kind,
                  on: p.on,
                  values: { 'czas-proby': p.v },
                  result: 'pass' as const,
                },
              ],
            },
          ]),
        ),
        custom: [],
      },
    }));

  it('posortowane, bez duplikatów, filtr ⊆ pełne', () => {
    fc.assert(
      fc.property(
        projektLosowy,
        dzien,
        dzien,
        fc.subarray(['projekt', 'dach', 'x', '']),
        (p, a, b, etapy) => {
          const pelne = zestawienieWpisow(p, proces, listy, protokoly);
          const ids = pelne.map((x) => x.id);
          expect(new Set(ids).size).toBe(ids.length);
          const klucz = (x: WpisZestawienia) =>
            [x.data, { notatnik: 0, odbior: 1, protokol: 2 }[x.rodzaj], x.id] as const;
          for (let i = 1; i < pelne.length; i++) {
            const [d1, r1, i1] = klucz(pelne[i - 1] as WpisZestawienia);
            const [d2, r2, i2] = klucz(pelne[i] as WpisZestawienia);
            expect(d1 < d2 || (d1 === d2 && (r1 < r2 || (r1 === r2 && i1 < i2)))).toBe(true);
          }
          const filtr = { od: a < b ? a : b, do: a < b ? b : a, etapy };
          const wFiltrze = zestawienieWpisow(p, proces, listy, protokoly, filtr);
          const zbior = new Set(ids);
          expect(wFiltrze.every((x) => zbior.has(x.id))).toBe(true);
          expect(wFiltrze).toEqual(
            pelne.filter((x) => x.data >= filtr.od && x.data <= filtr.do && etapy.includes(x.etap)),
          );
        },
      ),
      { numRuns: 60 },
    );
  });

  it('2000 wpisów < 10 ms', () => {
    const journal = Array.from({ length: 2000 }, (_, i) => ({
      id: `w${i}`,
      date: '2027-01-01',
      stageId: 'projekt',
      kind: 'note' as const,
      text: 'x',
      photos: [],
    }));
    const p = { construction: { processId: 'p', steps: {}, contractors: [], journal } };
    let z: ReturnType<typeof zestawienieWpisow> = [];
    const czas = najlepszyCzasMs(() => {
      z = zestawienieWpisow(p, proces, listy, protokoly, { od: '2027-01-01' });
    });
    expect(czas).toBeLessThan(10);
    expect(z).toHaveLength(2000);
  });
});

describe('informacjaODzienniku', () => {
  const zestawZRegula = (): Zestaw => {
    const z = wczytajZestaw({
      id: 'PB-PROCEDURY',
      nazwa: 'Zestaw FIKCYJNY (test)',
      wersja: '1.0.0',
      stanPrawnyNa: null,
      tekstyJednolite: [],
      doUzupelnienia: [],
      reguly: [
        {
          id: 'dziennik-v1',
          klucz: 'termin-dziennik-budowy',
          nazwa: 'Regula testowa',
          rodzaj: 'termin-ustawowy',
          akt: { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' },
          jednostka: { artykul: '1', ustep: '2' },
          cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
          progi: [{ nazwa: 'termin', wartosc: 7, jednostka: 'dni' }],
          obowiazujeOd: '2001-01-01',
          obowiazujeDo: '2030-12-31',
          weryfikacja: { status: 'niezweryfikowana' },
        },
      ],
    });
    if (!z.ok) throw new Error(z.blad.join());
    return z.wartosc;
  };

  it('produkcyjne reguły puste → plakietka, odwołania z procesu bez duplikatów', () => {
    const produkcyjny = wczytajZestaw(czytaj('../reguly/PB-procedury.json'));
    if (!produkcyjny.ok) throw new Error('PB-procedury');
    const i = informacjaODzienniku(
      proces,
      new Map([['PB-PROCEDURY', produkcyjny.wartosc]]),
      '2027-01-01',
    );
    expect(i.plakietka).toBe(PLAKIETKA_DZIENNIKA);
    expect(i.plakietka).not.toMatch(/EDB/);
    expect(i.reguly).toEqual([]);
    expect(i.odwolania.map((o) => o.klucz).sort()).toEqual([
      'pb-dok-dziennik-budowy-urzedowy',
      'termin-dziennik-budowy',
    ]);
  });

  it('brak zestawu → plakietka; reguła obowiązująca w dniu → bez plakietki, poza zakresem → plakietka', () => {
    expect(informacjaODzienniku(proces, new Map(), '2027-01-01').plakietka).toBe(
      PLAKIETKA_DZIENNIKA,
    );
    const z = new Map([['PB-PROCEDURY', zestawZRegula()]]);
    const ok = informacjaODzienniku(proces, z, '2027-01-01');
    expect(ok.plakietka).toBeNull();
    expect(ok.reguly).toEqual([
      {
        zestaw: 'PB-PROCEDURY',
        klucz: 'termin-dziennik-budowy',
        nazwa: 'Regula testowa',
        cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
      },
    ]);
    expect(informacjaODzienniku(proces, z, '2031-01-01').plakietka).toBe(PLAKIETKA_DZIENNIKA);
  });

  it('proces bez odwołań do dziennika → plakietka', () => {
    const etap0 = proces.etapy[0] as Proces['etapy'][number];
    const krok0 = etap0.kroki[0] as Proces['etapy'][number]['kroki'][number];
    const goly: Proces = {
      ...proces,
      etapy: [
        {
          ...etap0,
          kroki: [{ ...krok0, reguly: undefined, terminy: undefined, dokumenty: [] }],
        },
      ],
    };
    const i = informacjaODzienniku(goly, new Map(), '2027-01-01');
    expect(i.odwolania).toEqual([]);
    expect(i.plakietka).toBe(PLAKIETKA_DZIENNIKA);
  });
});
