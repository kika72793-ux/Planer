import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { ProjektSchemat, WERSJA_SCHEMATU } from '@/projekt/schemat';
import { MIGRACJE, migruj } from '@/zapis/migracje';

const staryPlik = (): unknown =>
  JSON.parse(
    readFileSync(
      new URL('../../wzorcowe/stary-format-v0-metry.planer.json', import.meta.url),
      'utf8',
    ),
  );

describe('migruj', () => {
  it('wersja 0 (metry, stopnie) → 1 (mm, setne stopnia) → 2 → 3 → 4 → 5 → 6 daje projekt demo', () => {
    const w = migruj(staryPlik());
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.zastosowane).toEqual([0, 1, 2, 3, 4, 5]);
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
    expect(m({ ...projektDemo(), schemaVersion: 5 })).toEqual(projektDemo());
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
