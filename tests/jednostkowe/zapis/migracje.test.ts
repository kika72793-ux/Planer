import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import type { Budynek } from '@/projekt/obiekty';
import { nazwaSciany } from '@/projekt/otwory';
import { ProjektSchemat, WERSJA_SCHEMATU, type Projekt } from '@/projekt/schemat';
import { scianyDomu } from '@/projekt/sciany';
import { MIGRACJE, migruj } from '@/zapis/migracje';

const staryPlik = (): unknown =>
  JSON.parse(
    readFileSync(
      new URL('../../wzorcowe/stary-format-v0-metry.planer.json', import.meta.url),
      'utf8',
    ),
  );

describe('migruj', () => {
  it('wersja 0 (metry, stopnie) → 1 (mm, setne stopnia) → 2 → … → 19 daje projekt demo', () => {
    const w = migruj(staryPlik());
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18,
    ]);
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(projektDemo());
  });

  it('wersja 1 → 2 zmienia tylko numer wersji (historia zostaje)', () => {
    const v1 = JSON.parse(
      readFileSync(
        new URL('../../wzorcowe/stary-format-v1-historia.planer.json', import.meta.url),
        'utf8',
      ),
    ) as Record<string, unknown>;
    const w = migruj(v1, MIGRACJE, 2);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([1]);
    expect(w.wartosc.dane).toEqual({ ...v1, schemaVersion: 2 });
    const doKonca = migruj(v1);
    expect(doKonca.ok && ProjektSchemat.safeParse(doKonca.wartosc.dane).success).toBe(true);
  });

  it('wersja 2 → 3: kalenica wzdłuż dłuższego boku, spadek jednospadowego na S, okna []', () => {
    const m = MIGRACJE[2];
    if (!m) throw new Error('brak migracji 2');
    const dach = (size: unknown, roof: Record<string, unknown>) =>
      (m({ schemaVersion: 2, objects: [{ size, roof }] }).objects as { roof: unknown }[])[0]?.roof;
    expect(dach([12_000, 8000], { type: 'gable', pitch: 1 })).toEqual({
      type: 'gable',
      pitch: 1,
      ridge: 'x',
      windows: [],
    });
    expect(dach([10_000, 10_000], { type: 'gable' })).toMatchObject({ ridge: 'x' });
    expect(dach([8000, 12_000], { type: 'gable' })).toMatchObject({ ridge: 'y' });
    expect(dach([8000, 12_000], { type: 'shed' })).toEqual({
      type: 'shed',
      fall: 'S',
      windows: [],
    });
    expect(dach([1, 1], { type: 'hip' })).toEqual({ type: 'hip', windows: [] });
    // Odporność na dziwne dane: brak obiektów, obiekt bez dachu, rozmiar nie-liczbowy.
    expect(m({ schemaVersion: 2 })).toEqual({ schemaVersion: 3 });
    expect(m({ schemaVersion: 2, objects: [null, { id: 'a' }] }).objects).toEqual([
      null,
      { id: 'a' },
    ]);
    expect(dach('x', { type: 'gable' })).toMatchObject({ ridge: 'x' });
    // Pola już obecne zostają (migracja nie nadpisuje).
    expect(dach([8000, 12_000], { type: 'gable', ridge: 'x', windows: [1] })).toMatchObject({
      ridge: 'x',
      windows: [1],
    });
  });

  // Recenzja E2-02 (uwaga 1): historię też waliduje schemat, więc migruje się i ona.
  it('wersja 2 → 3 uzupełnia dachy w historii (addObject, setRoof); inne wpisy bez zmian', () => {
    const m = MIGRACJE[2];
    if (!m) throw new Error('brak migracji 2');
    const wynik = m({
      schemaVersion: 2,
      objects: [{ id: 'dom-1', size: [8000, 12_000], roof: { type: 'gable' } }],
      history: [
        { op: { type: 'setRoof', id: 'dom-1', roof: { type: 'gable' } }, time: 't' },
        { op: { type: 'setRoof', id: 'usuniety', roof: { type: 'gable' } }, time: 't' },
        { op: { type: 'setRoof', id: 'dom-1', roof: { type: 'shed' } }, time: 't' },
        {
          op: { type: 'addObject', object: { size: [12_000, 8000], roof: { type: 'gable' } } },
          time: 't',
        },
        { op: { type: 'move', id: 'dom-1', to: [0, 0] }, time: 't' },
        null,
        { op: null },
        { op: { type: 'setRoof', id: 'dom-1', roof: 'zly' } },
        { op: { type: 'addObject', object: null } },
      ],
    });
    expect(wynik.history).toEqual([
      {
        op: { type: 'setRoof', id: 'dom-1', roof: { type: 'gable', ridge: 'y', windows: [] } },
        time: 't',
      },
      {
        op: { type: 'setRoof', id: 'usuniety', roof: { type: 'gable', ridge: 'x', windows: [] } },
        time: 't',
      },
      {
        op: { type: 'setRoof', id: 'dom-1', roof: { type: 'shed', fall: 'S', windows: [] } },
        time: 't',
      },
      {
        op: {
          type: 'addObject',
          object: { size: [12_000, 8000], roof: { type: 'gable', ridge: 'x', windows: [] } },
        },
        time: 't',
      },
      { op: { type: 'move', id: 'dom-1', to: [0, 0] }, time: 't' },
      null,
      { op: null },
      { op: { type: 'setRoof', id: 'dom-1', roof: 'zly' } },
      { op: { type: 'addObject', object: null } },
    ]);
    expect(m({ schemaVersion: 2, history: 'zla' }).history).toBe('zla');
  });

  it('wersja 3 → 4 zmienia tylko numer wersji', () => {
    const m = MIGRACJE[3];
    if (!m) throw new Error('brak migracji 3');
    const { dimensions: _, ...bezWymiarow } = projektDemo();
    const v3 = { ...bezWymiarow, schemaVersion: 3 };
    expect(m(v3)).toEqual({ ...v3, schemaVersion: 4 });
  });

  it('wersja 5 → 6 zmienia tylko numer wersji', () => {
    const m = MIGRACJE[5];
    if (!m) throw new Error('brak migracji 5');
    const v5 = { ...projektDemo(), schemaVersion: 5 };
    expect(m(v5)).toEqual({ ...v5, schemaVersion: 6 });
  });

  it('wersja 4 → 5 dodaje pustą listę wymiarów ręcznych', () => {
    const m = MIGRACJE[4];
    if (!m) throw new Error('brak migracji 4');
    const { dimensions: _, ...bezWymiarow } = projektDemo();
    expect(m({ ...bezWymiarow, schemaVersion: 4 })).toEqual({ ...projektDemo(), schemaVersion: 5 });
    expect(m({ schemaVersion: 4, dimensions: [{ id: 'w' }] }).dimensions).toEqual([]);
  });

  it('plik wersji 1 nie przechodzi schematu bez migracji', () => {
    expect(ProjektSchemat.safeParse({ ...projektDemo(), schemaVersion: 1 }).success).toBe(false);
  });

  it('aktualny plik przechodzi bez zmian', () => {
    const demo = projektDemo();
    expect(migruj(demo)).toEqual({ ok: true, wartosc: { dane: demo, zastosowane: [] } });
  });

  it('migracja 0 → 1 jest odporna na brakujące i dziwne pola', () => {
    const m = MIGRACJE[0];
    if (!m) throw new Error('brak migracji 0');
    expect(m({})).toMatchObject({ schemaVersion: 1, units: 'mm', objects: [], history: [] });
    const wynik = m({
      site: { boundary: [[1.5, 'x'], 'zly'], north: 90 },
      objects: [
        null,
        {
          id: 'a',
          roof: { type: 'flat', pitch: 0 },
          walls: [
            null,
            { side: 'S' },
            { side: 'N', openings: [null, { at: 1, width: 1, sill: 0.9 }] },
          ],
        },
      ],
    });
    expect(wynik).toMatchObject({
      site: { boundary: [[1500, 'x'], 'zly'], north: 9000 },
      objects: [
        null,
        {
          id: 'a',
          rot: 0,
          roof: { type: 'flat', pitch: 0, overhang: 0 },
          walls: [
            null,
            { side: 'S' },
            { side: 'N', openings: [null, { at: 1000, width: 1000, sill: 900 }] },
          ],
        },
      ],
    });
  });

  it('progi z MPZP/WZ (rules.overrides) też są przeliczane z metrów', () => {
    const m = MIGRACJE[0];
    if (!m) throw new Error('brak migracji 0');
    expect(
      m({ site: { rules: { preset: 'WT-2024', overrides: { front: 6, bok: 4.5 } } } }),
    ).toMatchObject({
      site: { rules: { preset: 'WT-2024', overrides: { front: 6000, bok: 4500 } } },
    });
    expect(m({ site: { rules: { preset: 'WT-2024' } } })).toMatchObject({
      site: { rules: { preset: 'WT-2024' } },
    });
  });

  it.each([
    [null, 'nie-obiekt', /obiektu JSON/],
    [[1, 2], 'nie-obiekt', /obiektu JSON/],
    [{ schemaVersion: 'jeden' }, 'nieznana-wersja', /Nieznana wersja/],
    [{ schemaVersion: -1 }, 'nieznana-wersja', /Nieznana wersja/],
    [{ schemaVersion: 1.5 }, 'nieznana-wersja', /Nieznana wersja/],
    [{ schemaVersion: WERSJA_SCHEMATU + 1 }, 'nowsza-wersja', /nowszej wersji aplikacji/],
  ])('odrzuca %j (%s)', (dane, kod, komunikat) => {
    const w = migruj(dane);
    expect(w.ok).toBe(false);
    if (!w.ok) {
      expect(w.blad.kod).toBe(kod);
      expect(w.blad.komunikat).toMatch(komunikat);
    }
  });

  it('łańcuch migracji: brak ogniwa daje błąd, pełny łańcuch stosuje kolejno', () => {
    const plus = (v: number) => (d: Record<string, unknown>) => ({
      ...d,
      schemaVersion: v + 1,
      [`m${v}`]: true,
    });
    expect(migruj({ schemaVersion: 0 }, { 0: plus(0) }, 2)).toEqual({
      ok: false,
      blad: { kod: 'brak-migracji', komunikat: 'Brak migracji ze schematu 1 do 2' },
    });
    expect(migruj({ schemaVersion: 0 }, { 0: plus(0), 1: plus(1) }, 2)).toEqual({
      ok: true,
      wartosc: { dane: { schemaVersion: 2, m0: true, m1: true }, zastosowane: [0, 1] },
    });
  });
});

describe('migracja 6 → 7 (E2-11, ADR-020): ściany numerowane bokami', () => {
  const wzorcowy = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;
  const m = (dane: Record<string, unknown>) => {
    const z6na7 = MIGRACJE[6];
    if (!z6na7) throw new Error('brak migracji 6');
    return z6na7(dane);
  };
  /**
   * 6 → 7, a potem 7 → 8 → … → 12 (tylko numer, ADR-023, ADR-028, ADR-030, ADR-033, E8-01) i
   * 12 → 13 (parter, ADR-039) 13 → 14 (meble, ADR-040) 14 → 15 (numer, ADR-041) i 15 → 16 (numer, ADR-042) — do walidacji aktualnym schematem.
   */
  const m8 = (dane: Record<string, unknown>) => {
    const z7na8 = MIGRACJE[7];
    const z8na9 = MIGRACJE[8];
    const z9na10 = MIGRACJE[9];
    const z10na11 = MIGRACJE[10];
    const z11na12 = MIGRACJE[11];
    const z12na13 = MIGRACJE[12];
    const z13na14 = MIGRACJE[13];
    const z14na15 = MIGRACJE[14];
    const z15na16 = MIGRACJE[15];
    const z16na17 = MIGRACJE[16];
    const z17na18 = MIGRACJE[17];
    const z18na19 = MIGRACJE[18];
    if (
      !z7na8 ||
      !z8na9 ||
      !z9na10 ||
      !z10na11 ||
      !z11na12 ||
      !z12na13 ||
      !z13na14 ||
      !z14na15 ||
      !z15na16 ||
      !z16na17 ||
      !z17na18 ||
      !z18na19
    ) {
      throw new Error('brak migracji 7–13');
    }
    return z18na19(
      z17na18(
        z16na17(
          z15na16(z14na15(z13na14(z12na13(z11na12(z10na11(z9na10(z8na9(z7na8(m(dane)))))))))),
        ),
      ),
    );
  };

  it('plik wzorcowy v6 → oczekiwany projekt v7 (przeliczony ręcznie; oczekiwany zapisany w v16)', () => {
    // Oczekiwany podbity do v16 (ADR-039…042): porównujemy po całym łańcuchu 6 → … → 16.
    expect(m8(wzorcowy('stary-format-v6-sciany.planer.json'))).toEqual(
      wzorcowy('stary-format-v6-sciany.oczekiwane.json'),
    );
    expect(
      ProjektSchemat.safeParse(m8(wzorcowy('stary-format-v6-sciany.planer.json'))).success,
    ).toBe(true);
  });

  /** Para końców otworu na działce (bez kolejności) i nazwa ściany, na której leży. */
  function otwory(p: Projekt, id: string) {
    const b = p.objects.find((o) => o.id === id) as Budynek;
    return Object.fromEntries(
      scianyDomu(b).flatMap((s) =>
        s.otwory.map((o) => [
          o.otwor.id,
          {
            konce: [o.od, o.do].sort((x, y) => x[0] - y[0] || x[1] - y[1]),
            sciana: nazwaSciany(b, s.bok, p.site.north),
          },
        ]),
      ),
    );
  }

  it('kryterium: otwory na tych samych miejscach działki i na ścianach o tych samych nazwach co w v6', () => {
    const p = ProjektSchemat.parse(m8(wzorcowy('stary-format-v6-sciany.planer.json')));
    // Wartości z v6 policzone ręcznie (docs/DZIENNIK.md, E2-11): dom-1 w (6000, 10 000),
    // 12 × 9 m; N — y = 19 000, `at` od x = 6000; W — x = 6000, `at` od y = 10 000.
    expect(otwory(p, 'dom-1')).toEqual({
      'okno-1': {
        konce: [
          [7000, 10_000],
          [8200, 10_000],
        ],
        sciana: 'ściana południowa',
      },
      'drzwi-1': {
        konce: [
          [11_000, 10_000],
          [11_900, 10_000],
        ],
        sciana: 'ściana południowa',
      },
      'okno-2': {
        konce: [
          [18_000, 12_000],
          [18_000, 13_200],
        ],
        sciana: 'ściana wschodnia',
      },
      'okno-3': {
        konce: [
          [7000, 19_000],
          [8200, 19_000],
        ],
        sciana: 'ściana północna',
      },
      'okno-4': {
        konce: [
          [14_000, 19_000],
          [15_500, 19_000],
        ],
        sciana: 'ściana północna',
      },
      'drzwi-2': {
        konce: [
          [6000, 16_000],
          [6000, 16_900],
        ],
        sciana: 'ściana zachodnia',
      },
    });
    // Garaż obrócony o 90°: ściana W (v6) patrzy na południe, N — na zachód.
    expect(otwory(p, 'garaz-1')).toEqual({
      'okno-1': {
        konce: [
          [20_200, 5000],
          [21_000, 5000],
        ],
        sciana: 'ściana południowa',
      },
      'drzwi-1': {
        konce: [
          [16_000, 5200],
          [16_000, 7700],
        ],
        sciana: 'ściana zachodnia',
      },
    });
  });

  it('kolejność ścian i otworów bez zmian, `outline` nie powstaje', () => {
    const wynik = m(wzorcowy('stary-format-v6-sciany.planer.json')) as {
      objects: { walls?: { side: number; openings: { id: string }[] }[]; outline?: unknown }[];
    };
    const dom = wynik.objects[0];
    expect(dom?.walls?.map((s) => s.side)).toEqual([2, 3, 0, 1]);
    expect(dom?.walls?.[0]?.openings.map((o) => o.id)).toEqual(['okno-3', 'okno-4']);
    expect(wynik.objects.some((o) => 'outline' in o)).toBe(false);
  });

  it('odporna na dziwne dane: brak/tekstowe size, nieznana strona, walls nie tablicą, at > długości', () => {
    const okno = { id: 'o', kind: 'window', at: 1000, width: 1000 };
    const wynik = m({
      schemaVersion: 6,
      objects: [
        null,
        { id: 'a', walls: [{ side: 'N', openings: [okno] }] },
        { id: 'b', size: ['12', 9000], walls: [{ side: 'W', openings: [okno] }] },
        { id: 'c', size: [5000, 5000], walls: [{ side: 'X', openings: [okno] }, null, 'zla'] },
        { id: 'd', size: [5000, 5000], walls: 'zle' },
        { id: 'e', size: [1500, 1500], walls: [{ side: 'N', openings: [okno, null] }] },
        { id: 'f', size: [5000, 5000], walls: [{ side: 'W', openings: [{ ...okno, at: '1' }] }] },
        { id: 'g', size: [5000, 5000], walls: [{ side: 'S' }] },
        { id: 'h', roof: { type: 'shed', fall: 'Q' } },
        { id: 'i', roof: 'zly' },
      ],
    });
    expect(wynik.objects).toEqual([
      null,
      // Bez rozmiaru — tylko numer ściany.
      { id: 'a', walls: [{ side: 2, openings: [okno] }] },
      { id: 'b', size: ['12', 9000], walls: [{ side: 3, openings: [okno] }] },
      { id: 'c', size: [5000, 5000], walls: [{ side: 'X', openings: [okno] }, null, 'zla'] },
      { id: 'd', size: [5000, 5000], walls: 'zle' },
      // 1500 − 1000 − 1000 < 0 — bez zmian (odrzuci walidacja).
      { id: 'e', size: [1500, 1500], walls: [{ side: 2, openings: [okno, null] }] },
      { id: 'f', size: [5000, 5000], walls: [{ side: 3, openings: [{ ...okno, at: '1' }] }] },
      { id: 'g', size: [5000, 5000], walls: [{ side: 0 }] },
      { id: 'h', roof: { type: 'shed', fall: 'Q' } },
      { id: 'i', roof: 'zly' },
    ]);
    expect(m({ schemaVersion: 6 })).toEqual({ schemaVersion: 7 });
    expect(m({ schemaVersion: 6, objects: 'zle', history: 'zla' })).toEqual({
      schemaVersion: 7,
      objects: 'zle',
      history: 'zla',
    });
  });

  it('historia: nieobiektowe wpisy, operacje bez danych i batch bez listy zostają', () => {
    const wynik = m({
      schemaVersion: 6,
      objects: [{ id: 'dom-1', size: [10_000, 8000], walls: [] }],
      history: [
        null,
        { op: null },
        { op: { type: 'batch', ops: 'zle' } },
        { op: { type: 'setOpening', objectId: 'dom-1', side: 'W', opening: null } },
        {
          op: {
            type: 'setOpening',
            objectId: 'dom-1',
            side: 'W',
            opening: { id: 'o', at: 1000, width: 1000 },
          },
        },
        { op: { type: 'setRoof', id: 'dom-1', roof: { type: 'flat' } } },
        { op: { type: 'move', id: 'dom-1', to: [0, 0] } },
      ],
    });
    expect(wynik.history).toEqual([
      null,
      { op: null },
      { op: { type: 'batch', ops: 'zle' } },
      { op: { type: 'setOpening', objectId: 'dom-1', side: 3, opening: null } },
      {
        op: {
          type: 'setOpening',
          objectId: 'dom-1',
          side: 3,
          opening: { id: 'o', at: 6000, width: 1000 },
        },
      },
      { op: { type: 'setRoof', id: 'dom-1', roof: { type: 'flat' } } },
      { op: { type: 'move', id: 'dom-1', to: [0, 0] } },
    ]);
  });

  it('migracja 6 → 7 na pliku wersji 7 nie jest wywoływana; projekt v6 bez ścian zmienia tylko numer', () => {
    const v6 = { ...projektDemo(), schemaVersion: 6, objects: [] };
    expect(m(v6)).toEqual({ ...v6, schemaVersion: 7 });
    expect(migruj(projektDemo())).toEqual({
      ok: true,
      wartosc: { dane: projektDemo(), zastosowane: [] },
    });
  });
});

describe('migracja 7 → 8 (E3-03, ADR-023): zieleń', () => {
  const plik = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;

  it('zmienia tylko numer wersji — także na dziwnych danych', () => {
    const m = MIGRACJE[7];
    if (!m) throw new Error('brak migracji 7');
    const v7 = { ...projektDemo(), schemaVersion: 7 };
    expect(m(v7)).toEqual({ ...v7, schemaVersion: 8 });
    expect(m({ schemaVersion: 7 })).toEqual({ schemaVersion: 8 });
    expect(m({ schemaVersion: 7, objects: 'zle', history: 'zla' })).toEqual({
      schemaVersion: 8,
      objects: 'zle',
      history: 'zla',
    });
  });

  it('plik wzorcowy v7 (wszystkie 11 typów, historia) → ten sam projekt w v8', () => {
    const v7 = plik('stary-format-v7-wszystkie-typy.planer.json');
    expect(v7.schemaVersion).toBe(7);
    const w = migruj(v7);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // 8 → 9 … 11 → 12 zmieniają tylko numer (ADR-028, ADR-030, ADR-033, E8-01), 12 → 13 dodaje parter (ADR-039), 13 → 14 meble (ADR-040), 14 → 15 i 15 → 16 numer (ADR-041, ADR-042); oczekiwany w v16.
    expect(w.wartosc.zastosowane).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v7-wszystkie-typy.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('plik wersji 8 z drzewem dla aplikacji znającej schemat 7 — „nowsza-wersja”, nie „uszkodzony”', () => {
    const v8 = {
      ...projektDemo(),
      objects: [{ id: 'drzewo-1', type: 'tree', pos: [0, 0], rot: 0, size: [4000, 4000] }],
    };
    const w = migruj(v8, MIGRACJE, 7);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });

  it('plik wersji 7 z drzewem jest niepoprawny po migracji tylko wtedy, gdy drzewo jest błędne', () => {
    const z = (o: object) => {
      const w = migruj({ ...projektDemo(), schemaVersion: 7, objects: [o] });
      return w.ok && ProjektSchemat.safeParse(w.wartosc.dane).success;
    };
    const drzewo = {
      id: 'drzewo-1',
      type: 'tree',
      pos: [1000, 1000],
      rot: 0,
      size: [4000, 4000],
      kind: 'deciduous',
      height: 6000,
    };
    expect(z(drzewo)).toBe(true);
    expect(z({ ...drzewo, size: [4000, 3000] })).toBe(false);
  });
});

describe('migracja 8 → 9 (E4-02, ADR-028): operacja setParcel', () => {
  const plik = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;

  it('zmienia tylko numer wersji — także na dziwnych danych', () => {
    const m = MIGRACJE[8];
    if (!m) throw new Error('brak migracji 8');
    const v8 = { ...projektDemo(), schemaVersion: 8 };
    expect(m(v8)).toEqual({ ...v8, schemaVersion: 9 });
    expect(m({ schemaVersion: 8, history: 'zla' })).toEqual({ schemaVersion: 9, history: 'zla' });
  });

  it('plik wzorcowy v8 (działka z ULDK, historia) → ten sam projekt w v9', () => {
    const v8 = plik('stary-format-v8-uldk-historia.planer.json');
    expect(v8.schemaVersion).toBe(8);
    const w = migruj(v8);
    if (!w.ok) throw new Error(w.blad.komunikat);
    // 9 → 10 … 11 → 12 zmieniają tylko numer (ADR-030, ADR-033, E8-01), 12 → 13 dodaje parter (ADR-039), 13 → 14 meble (ADR-040), 14 → 15 i 15 → 16 numer (ADR-041, ADR-042); oczekiwany w v16.
    expect(w.wartosc.zastosowane).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v8-uldk-historia.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('plik wersji 9 z setParcel dla aplikacji znającej schemat 8 — „nowsza-wersja”', () => {
    const v9 = {
      ...projektDemo(),
      history: [
        {
          op: {
            type: 'setParcel',
            boundary: [
              [0, 0],
              [1000, 0],
              [0, 1000],
            ],
            parcelId: 'x',
            origin2180: [1, 2],
            north: 0,
          },
          time: '2026-10-30T00:00:00.000Z',
        },
      ],
    };
    const w = migruj(v9, MIGRACJE, 8);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('migracja 9 → 10 (E4-08, ADR-030): plan miejscowy / WZ', () => {
  const plik = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;

  it('zmienia tylko numer wersji — także na dziwnych danych', () => {
    const m = MIGRACJE[9];
    if (!m) throw new Error('brak migracji 9');
    const v9 = { ...projektDemo(), schemaVersion: 9 };
    expect(m(v9)).toEqual({ ...v9, schemaVersion: 10 });
    expect(m({ schemaVersion: 9, site: 'zla' })).toEqual({ schemaVersion: 10, site: 'zla' });
  });

  it('plik wzorcowy v9 → ten sam projekt (oczekiwany zapisany w v16)', () => {
    const v9 = plik('stary-format-v9-uldk.planer.json');
    expect(v9.schemaVersion).toBe(9);
    const w = migruj(v9);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v9-uldk.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('plik wersji 10 z planem dla aplikacji znającej schemat 9 — „nowsza-wersja”', () => {
    const v10 = plik('plan-miejscowy-wskazniki.planer.json');
    const w = migruj(v10, MIGRACJE, 9);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('migracja 10 → 11 (E4-09, ADR-033): procedury i lista kontrolna', () => {
  const plik = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;

  it('zmienia tylko numer wersji — także na dziwnych danych', () => {
    const m = MIGRACJE[10];
    if (!m) throw new Error('brak migracji 10');
    const v10 = { ...projektDemo(), schemaVersion: 10 };
    expect(m(v10)).toEqual({ ...v10, schemaVersion: 11 });
    expect(m({ schemaVersion: 10, objects: 'zle' })).toEqual({ schemaVersion: 11, objects: 'zle' });
  });

  it('plik wzorcowy v10 (plan miejscowy) → ten sam projekt (oczekiwany zapisany w v16)', () => {
    const v10 = plik('stary-format-v10-plan.planer.json');
    expect(v10.schemaVersion).toBe(10);
    const w = migruj(v10);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v10-plan.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('plik wersji 11 z procedurami dla aplikacji znającej schemat 10 — „nowsza-wersja”', () => {
    const v11 = { ...projektDemo(), procedures: { 'dom-1': 'permit' }, checklist: ['projekt'] };
    expect(ProjektSchemat.safeParse(v11).success).toBe(true);
    const w = migruj(v11, MIGRACJE, 10);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});

describe('migracja 11 → 12 (E8-01): ściana działowa', () => {
  const plik = (nazwa: string): Record<string, unknown> =>
    JSON.parse(readFileSync(new URL(`../../wzorcowe/${nazwa}`, import.meta.url), 'utf8')) as Record<
      string,
      unknown
    >;

  it('zmienia tylko numer wersji — także na dziwnych danych', () => {
    const m = MIGRACJE[11];
    if (!m) throw new Error('brak migracji 11');
    const v11 = { ...projektDemo(), schemaVersion: 11 };
    expect(m(v11)).toEqual({ ...v11, schemaVersion: 12 });
    expect(m({ schemaVersion: 11, objects: 'zle' })).toEqual({ schemaVersion: 12, objects: 'zle' });
  });

  it('plik wzorcowy v11 (plan, procedury, lista kontrolna) → ten sam projekt w v16', () => {
    const v11 = plik('stary-format-v11-procedury.planer.json');
    expect(v11.schemaVersion).toBe(11);
    const w = migruj(v11);
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([11, 12, 13, 14, 15, 16, 17, 18]);
    expect(w.wartosc.dane).toEqual(plik('stary-format-v11-procedury.oczekiwane.json'));
    expect(ProjektSchemat.parse(w.wartosc.dane)).toEqual(w.wartosc.dane);
  });

  it('plik wersji 12 ze ścianą działową dla aplikacji znającej schemat 11 — „nowsza-wersja”', () => {
    const v12 = plik('sciana-dzialowa-w-domu.planer.json');
    expect(ProjektSchemat.safeParse(v12).success).toBe(true);
    const w = migruj(v12, MIGRACJE, 11);
    expect(!w.ok && w.blad.kod).toBe('nowsza-wersja');
  });
});
