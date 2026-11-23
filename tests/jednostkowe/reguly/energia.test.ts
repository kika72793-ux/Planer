import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { zastosuj } from '@/projekt/operacje';
import type { Przegroda, Projekt } from '@/projekt/schemat';
import { CZEKA_NA_TEKST_JEDNOLITY, ocenPrzegrody } from '@/reguly/energia';
import { OPIS_RODZAJU, KIERUNEK_PROGU } from '@/reguly/rodzaje';
import { schematProgu, type Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';
import wt2024 from '@reguly-dane/WT-2024.json';

// Zestaw FIKCYJNY: akt „TEST”, granice U zmyślone — nie są to przepisy (tests/fikstury/reguly/README.md).
const DZIEN = '2027-03-01';
const AKT = { publikator: 'Dz.U.', rok: 2000, pozycja: 9999, tytul: 'Akt TEST (fikcyjny)' };

function regula(kind: string, uMax: number, zmiany: Record<string, unknown> = {}) {
  return {
    id: `u-${kind}-v1`,
    klucz: `u-${kind}`,
    nazwa: `U ${kind} (fikcyjne)`,
    rodzaj: 'przenikanie-przegrody',
    akt: AKT,
    jednostka: { paragraf: '2', ustep: '1' },
    cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
    progi: [{ nazwa: 'u-max', wartosc: uMax, jednostka: 'mW-m2K' }],
    warunki: { przegrody: [kind] },
    obowiazujeOd: '2001-01-01',
    obowiazujeDo: null,
    weryfikacja: {
      status: 'zweryfikowana',
      data: '2026-01-01',
      kto: 'test',
      tekstJednolity: AKT,
    },
    ...zmiany,
  };
}

const PLAN_PODLOGI = {
  klucz: 'wt-u-floor-ground',
  opis: 'U podłogi na gruncie — czeka na tekst jednolity',
  zadanie: 'E22-06d',
  rodzaj: 'przenikanie-przegrody',
  progiDoWpisania: [{ nazwa: 'u-max', jednostka: 'mW-m2K' }],
};

function zestaw(reguly: unknown[], doUzupelnienia: unknown[] = [PLAN_PODLOGI], id = 'TEST-U') {
  const w = wczytajZestaw({
    id,
    nazwa: 'Zestaw testowy U',
    wersja: '1.0.0',
    stanPrawnyNa: '2026-01-01',
    tekstyJednolite: [AKT],
    doUzupelnienia,
    reguly,
  });
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}

const FIKCYJNY = zestaw([regula('wall', 3000), regula('roof', 100), regula('window', 1100)]);

const przegroda = (id: string, reszta: Omit<Przegroda, 'id' | 'name'>): Przegroda => ({
  id,
  name: `Przegroda ${id}`,
  ...reszta,
});
const warstwa = (thickness: number, lambda: number) => ({ name: 'w', thickness, lambda });

function zPrzegrodami(...ps: Przegroda[]): Projekt {
  let p = projektDemo();
  for (const partition of ps) {
    const w = zastosuj(p, { type: 'setPartition', partition });
    if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
    p = w.wartosc.projekt;
  }
  return p;
}

// Ręcznie: ściana 200/800 = 0,25 + 0,17 = 0,42 → U = 2380,95 → 2381.
// Dach 300/40 = 7,5 + 0,10 = 7,6 → 131,58 → 132. Podłoga 100/1000 = 0,1 + 0,17 = 0,27 → 3703,7 → 3704.
const PROJEKT = zPrzegrodami(
  przegroda('sciana', { kind: 'wall', rs: 1700, layers: [warstwa(200, 800)] }),
  przegroda('dach', { kind: 'roof', rs: 1000, layers: [warstwa(300, 40)] }),
  przegroda('okno', { kind: 'window', uValue: 1100 }),
  przegroda('sciana-bez-rs', { kind: 'wall', layers: [warstwa(200, 800)] }),
  przegroda('podloga', { kind: 'floor-ground', rs: 1700, layers: [warstwa(100, 1000)] }),
);

describe('ocenPrzegrody — zestaw fikcyjny', () => {
  const wyniki = ocenPrzegrody(PROJEKT, [FIKCYJNY], DZIEN);
  const w = (id: string) => {
    const x = wyniki.find((r) => r.przegrodaId === id);
    if (!x) throw new Error(id);
    return x;
  };

  it('zwraca wyniki w kolejności przegród projektu', () => {
    expect(wyniki.map((r) => r.przegrodaId)).toEqual([
      'sciana',
      'dach',
      'okno',
      'sciana-bez-rs',
      'podloga',
    ]);
  });

  it('spełnia: U poniżej granicy, z odległością i podstawą prawną', () => {
    expect(w('sciana')).toMatchObject({
      status: 'spelnia',
      uMW: 2381,
      uMaxMW: 3000,
      odlegloscMW: 619,
      regulaId: 'u-wall-v1',
      zestaw: { id: 'TEST-U', wersja: '1.0.0', stanPrawnyNa: '2026-01-01' },
    });
    expect(w('sciana').podstawa).toMatchObject({
      opis: '§ 2 ust. 1 (Dz.U. 2000 poz. 9999)',
      cytat: 'Przykładowy tekst testowy, który nie jest przepisem prawa.',
    });
  });

  it('nie spełnia: U powyżej granicy, odległość ujemna', () => {
    expect(w('dach')).toMatchObject({
      status: 'nie-spelnia',
      uMW: 132,
      uMaxMW: 100,
      odlegloscMW: -32,
    });
  });

  it('okno: U z karty (uValue), równe granicy spełnia', () => {
    expect(w('okno')).toMatchObject({ status: 'spelnia', uMW: 1100, uMaxMW: 1100, odlegloscMW: 0 });
  });

  it('brak rs: brak-danych bez U i bez zgadywania oporów', () => {
    expect(w('sciana-bez-rs')).toMatchObject({
      status: 'brak-danych',
      powod: 'brak-rs',
      uMW: null,
      uMaxMW: null,
      odlegloscMW: null,
      podstawa: null,
      regulaId: null,
    });
  });

  it('próg w planie (doUzupelnienia) bez reguły: czeka na tekst jednolity, U policzone', () => {
    expect(w('podloga')).toMatchObject({
      status: 'brak-danych',
      powod: 'czeka-na-tekst',
      opis: CZEKA_NA_TEKST_JEDNOLITY,
      uMW: 3704,
      uMaxMW: null,
    });
  });

  it('projekt bez energii daje pustą listę', () => {
    expect(ocenPrzegrody(projektDemo(), [FIKCYJNY], DZIEN)).toEqual([]);
  });

  it('reguła niezweryfikowana: co najwyżej wymaga sprawdzenia (także przy przekroczeniu)', () => {
    const nz = zestaw([
      regula('wall', 3000, { weryfikacja: { status: 'niezweryfikowana' } }),
      regula('roof', 100, { weryfikacja: { status: 'niezweryfikowana' } }),
    ]);
    const r = ocenPrzegrody(PROJEKT, [nz], DZIEN);
    expect(r.find((x) => x.przegrodaId === 'sciana')?.status).toBe('wymaga-sprawdzenia');
    expect(r.find((x) => x.przegrodaId === 'dach')).toMatchObject({
      status: 'wymaga-sprawdzenia',
      odlegloscMW: -32,
    });
  });

  it('reguła poza datą obowiązywania: brak-danych „nie-obowiazuje”', () => {
    const stary = zestaw([regula('wall', 3000, { obowiazujeDo: '2020-12-31' })]);
    const r = ocenPrzegrody(PROJEKT, [stary], DZIEN);
    expect(r.find((x) => x.przegrodaId === 'sciana')).toMatchObject({
      status: 'brak-danych',
      powod: 'nie-obowiazuje',
    });
    expect(ocenPrzegrody(PROJEKT, [stary], '2020-06-01')[0]).toMatchObject({ status: 'spelnia' });
  });

  it('brak reguły i brak wpisu do uzupełnienia: „brak-reguly”', () => {
    const pusty = zestaw([], []);
    expect(ocenPrzegrody(PROJEKT, [pusty], DZIEN)[0]).toMatchObject({
      status: 'brak-danych',
      powod: 'brak-reguly',
    });
    expect(ocenPrzegrody(PROJEKT, [], DZIEN)[1]).toMatchObject({ powod: 'brak-reguly' });
  });

  it('wiele zestawów: reguła z drugiego, wpis do uzupełnienia z pierwszego', () => {
    const a = zestaw([], [PLAN_PODLOGI], 'A');
    const b = zestaw([regula('roof', 200)], [], 'B');
    const r = ocenPrzegrody(PROJEKT, [a, b], DZIEN);
    expect(r.find((x) => x.przegrodaId === 'dach')).toMatchObject({
      status: 'spelnia',
      zestaw: { id: 'B' },
    });
    expect(r.find((x) => x.przegrodaId === 'podloga')?.powod).toBe('czeka-na-tekst');
  });

  it('reguła z jednym warunkiem dla kilku rodzajów, pierwsza reguła wygrywa', () => {
    const z = zestaw([
      regula('wall', 5000, { warunki: { przegrody: ['wall', 'roof'] } }),
      regula('roof', 1),
    ]);
    const r = ocenPrzegrody(PROJEKT, [z], DZIEN);
    expect(r.find((x) => x.przegrodaId === 'dach')).toMatchObject({
      uMaxMW: 5000,
      status: 'spelnia',
    });
  });

  it('U = 0 (skrajnie duży opór) to poprawny wynik, nie błąd', () => {
    const p = zPrzegrodami(
      przegroda('super', {
        kind: 'wall',
        rs: 1,
        layers: Array.from({ length: 12 }, () => warstwa(2000, 1)),
      }),
    );
    expect(ocenPrzegrody(p, [FIKCYJNY], DZIEN)[0]).toMatchObject({
      status: 'spelnia',
      uMW: 0,
      odlegloscMW: 3000,
    });
  });
});

describe('schemat progu mW-m2K', () => {
  const prog = (wartosc: number) => ({ nazwa: 'u-max', wartosc, jednostka: 'mW-m2K' });
  it('przyjmuje 1 i 10 000', () => {
    expect(schematProgu.safeParse(prog(1)).success).toBe(true);
    expect(schematProgu.safeParse(prog(10_000)).success).toBe(true);
  });
  it('odrzuca ułamek, 0 i 10 001', () => {
    for (const v of [0.5, 1.5, 0, 10_001, -3]) {
      expect(schematProgu.safeParse(prog(v)).success, String(v)).toBe(false);
    }
  });
  it('reguła bez progu u-max albo bez warunku przegrody jest odrzucona', () => {
    const bezProgu = wczytajZestaw({
      ...JSON.parse(JSON.stringify(wt2024)),
      reguly: [regula('wall', 3000, { progi: [] })],
    });
    expect(bezProgu.ok).toBe(false);
    const bezWarunku = wczytajZestaw({
      ...JSON.parse(JSON.stringify(wt2024)),
      reguly: [regula('wall', 3000, { warunki: {} })],
    });
    expect(bezWarunku.ok).toBe(false);
  });
  it('próg u-max ma kierunek łagodzenia', () => {
    expect(OPIS_RODZAJU['przenikanie-przegrody'].progi).toEqual({ 'u-max': 'mW-m2K' });
    expect(KIERUNEK_PROGU['u-max']).toBe('max');
  });
});

describe('zestaw produkcyjny WT-2024', () => {
  const w = wczytajZestaw(wt2024);
  if (!w.ok) throw new Error(w.blad.join('\n'));
  const wt: Zestaw = w.wartosc;
  const KINDY = ['wall', 'roof', 'floor-ground', 'ceiling-unheated', 'window', 'door'] as const;

  it('przechodzi schemat i ma wpis do uzupełnienia dla każdego rodzaju przegrody', () => {
    for (const k of KINDY) {
      const d = wt.doUzupelnienia.find((x) => x.klucz === `wt-u-${k}`);
      expect(d, k).toMatchObject({
        rodzaj: 'przenikanie-przegrody',
        zadanie: 'E22-06d',
        progiDoWpisania: [{ nazwa: 'u-max', jednostka: 'mW-m2K' }],
        akt: { rok: null, pozycja: null },
      });
    }
    expect(wt.reguly).toEqual([]);
  });

  it('nie ma wartości granicznych U — wszystkie przegrody „czeka na tekst jednolity”', () => {
    const p = zPrzegrodami(
      przegroda('a', { kind: 'wall', rs: 1700, layers: [warstwa(200, 800)] }),
      przegroda('b', { kind: 'roof', rs: 1000, layers: [warstwa(300, 40)] }),
      przegroda('c', { kind: 'floor-ground', rs: 1700, layers: [warstwa(100, 1000)] }),
      przegroda('d', { kind: 'ceiling-unheated', rs: 1000, layers: [warstwa(100, 40)] }),
      przegroda('e', { kind: 'window', uValue: 1100 }),
      przegroda('f', { kind: 'door', uValue: 1500 }),
    );
    const wyniki = ocenPrzegrody(p, [wt], DZIEN);
    expect(wyniki).toHaveLength(6);
    for (const r of wyniki) {
      expect(r).toMatchObject({
        status: 'brak-danych',
        powod: 'czeka-na-tekst',
        opis: 'czeka na tekst jednolity',
        uMaxMW: null,
      });
      expect(r.uMW).not.toBeNull();
    }
  });

  it('nie zawiera liczbowych wartości progów u-max', () => {
    expect(JSON.stringify(wt2024)).not.toMatch(/"wartosc"/);
  });
});

describe('wzorzec energia-dom (zestaw FIKCYJNY, U policzone niezależnie: energia-licz.py)', () => {
  const KAT = new URL('../../wzorcowe/', import.meta.url);
  const czytaj = (plik: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(plik, KAT), 'utf8')) as Record<string, unknown>;
  const wczytanyProjekt = wczytajTekst(
    readFileSync(new URL('energia-dom.planer.json', KAT), 'utf8'),
  );
  if (!wczytanyProjekt.ok) throw new Error('energia-dom.planer.json');
  const wczytanyZestaw = wczytajZestaw(czytaj('energia-dom.reguly-fikcyjne.json')['zestaw']);
  if (!wczytanyZestaw.ok) throw new Error(wczytanyZestaw.blad.join('\n'));
  const oczekiwane = czytaj('energia-dom.oczekiwane.json') as {
    dzien: string;
    przegrody: Record<string, unknown>[];
  };

  it('wyniki ocenPrzegrody = oczekiwane z niezależnego skryptu', () => {
    const wyniki = ocenPrzegrody(
      wczytanyProjekt.wartosc.projekt,
      [wczytanyZestaw.wartosc],
      oczekiwane.dzien,
    );
    expect(wyniki).toHaveLength(5);
    expect(
      wyniki.map((r) => ({
        przegrodaId: r.przegrodaId,
        uMW: r.uMW,
        uMaxMW: r.uMaxMW,
        status: r.status,
        odlegloscMW: r.odlegloscMW,
        ...(r.powod !== undefined && { powod: r.powod }),
      })),
    ).toEqual(oczekiwane.przegrody);
  });

  it('z zestawem produkcyjnym WT-2024 wszystkie przegrody to brak-danych', () => {
    const w = wczytajZestaw(wt2024);
    if (!w.ok) throw new Error('WT-2024');
    const wyniki = ocenPrzegrody(wczytanyProjekt.wartosc.projekt, [w.wartosc], oczekiwane.dzien);
    expect(wyniki.map((r) => r.status)).toEqual(Array(5).fill('brak-danych'));
    expect(wyniki.map((r) => r.powod)).toEqual([
      'czeka-na-tekst',
      'czeka-na-tekst',
      'czeka-na-tekst',
      'brak-rs',
      'czeka-na-tekst',
    ]);
  });
});
