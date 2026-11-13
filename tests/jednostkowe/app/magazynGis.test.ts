import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { dostosujLimit, utworzMagazynIndexedDb, zajetoscMagazynu } from '@/app/magazynGis';
import { LIMIT_BAJTOW_MALY, utworzPamiec, type WpisGis } from '@/gis/pamiec';

const wpis = (klucz: string, zmiana: Partial<WpisGis> = {}): WpisGis => ({
  klucz,
  rodzaj: 'orto',
  dane: new Uint8Array([1, 2, 3]).buffer,
  rozmiar: 3,
  pobrano: 1000,
  uzyto: 1000,
  ...zmiana,
});

describe('magazyn IndexedDB planer-gis (E11-02c)', () => {
  it('zapis, odczyt, spis bez danych, usunięcie i wyczyszczenie', async () => {
    const m = utworzMagazynIndexedDb(new IDBFactory());
    expect(await m.pobierz('orto:1:2:3')).toBeUndefined();
    expect((await m.zapisz(wpis('orto:1:2:3'))).ok).toBe(true);
    expect((await m.zapisz(wpis('nmt:1', { rodzaj: 'nmt', dane: { h: [1, null] } }))).ok).toBe(
      true,
    );
    const w = await m.pobierz('orto:1:2:3');
    expect(new Uint8Array(w?.dane as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect((await m.pobierz('nmt:1'))?.dane).toEqual({ h: [1, null] });
    const spis = await m.spis();
    expect(spis.map((s) => s.klucz).sort()).toEqual(['nmt:1', 'orto:1:2:3']);
    expect(spis.every((s) => !('dane' in s))).toBe(true);
    expect(await zajetoscMagazynu(m)).toEqual({ bajty: 6, wpisy: 2 });
    await m.usun([]);
    await m.usun(['nmt:1']);
    expect((await m.spis()).map((s) => s.klucz)).toEqual(['orto:1:2:3']);
    expect(await m.pobierz('nmt:1')).toBeUndefined();
    await m.wyczysc();
    expect(await m.spis()).toEqual([]);
    expect(await m.pobierz('orto:1:2:3')).toBeUndefined();
  });

  it('dotknij ustawia tylko uzyto w metadanych, dane zostają, brak wpisu — nic', async () => {
    const m = utworzMagazynIndexedDb(new IDBFactory());
    await m.zapisz(wpis('orto:a'));
    await m.dotknij('orto:a', 5000);
    await m.dotknij('brak', 7);
    const spis = await m.spis();
    expect(spis).toHaveLength(1);
    expect(spis[0]?.uzyto).toBe(5000);
    expect(spis[0]?.pobrano).toBe(1000);
    const w = await m.pobierz('orto:a');
    expect(new Uint8Array(w?.dane as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await m.pobierz('brak')).toBeUndefined();
    // bez IndexedDB nie rzuca
    await utworzMagazynIndexedDb(null).dotknij('x', 1);
  });

  it('klucze z nazwami z prototypu to zwykłe klucze', async () => {
    const m = utworzMagazynIndexedDb(new IDBFactory());
    for (const k of ['constructor', '__proto__', 'toString']) await m.zapisz(wpis(k));
    expect((await m.spis()).map((s) => s.klucz).sort()).toEqual([
      '__proto__',
      'constructor',
      'toString',
    ]);
    expect((await m.pobierz('__proto__'))?.klucz).toBe('__proto__');
  });

  it('bez IndexedDB nie rzuca: odczyt pusty, zapis zwraca błąd', async () => {
    const m = utworzMagazynIndexedDb(null);
    expect(await m.pobierz('x')).toBeUndefined();
    expect(await m.spis()).toEqual([]);
    expect(await m.zapisz(wpis('x'))).toEqual({ ok: false, blad: 'blad' });
    await m.usun(['x']);
    await m.wyczysc();
  });

  it('QuotaExceededError → błąd „kwota”', async () => {
    const m = utworzMagazynIndexedDb(new IDBFactory());
    await m.spis(); // baza utworzona
    const proto = IDBObjectStore.prototype;
    const stare = proto.put;
    proto.put = () => {
      throw new DOMException('pełno', 'QuotaExceededError');
    };
    try {
      expect(await m.zapisz(wpis('a'))).toEqual({ ok: false, blad: 'kwota' });
    } finally {
      proto.put = stare;
    }
  });

  it('działa pod polityką pamięci (LRU usuwa najdawniej używane)', async () => {
    const m = utworzMagazynIndexedDb(new IDBFactory());
    const p = utworzPamiec(m, { limitBajtow: 8, teraz: () => 5000 });
    expect(await p.zapisz('orto:a', 'orto', new ArrayBuffer(3), 3)).toBe(true);
    expect(await p.zapisz('orto:b', 'orto', new ArrayBuffer(3), 3)).toBe(true);
    expect(await p.zapisz('orto:c', 'orto', new ArrayBuffer(3), 3)).toBe(true);
    expect((await m.spis()).length).toBe(2);
    expect((await p.odczytaj('orto:c'))?.aktualny).toBe(true);
  });

  it('mało wolnego miejsca w przeglądarce → limit 10 MB', async () => {
    const p = utworzPamiec(utworzMagazynIndexedDb(new IDBFactory()), { limitBajtow: 99 });
    const maly = { storage: { estimate: async () => ({ quota: 150e6, usage: 100e6 }) } };
    await dostosujLimit(p, maly as unknown as Navigator);
    // 11 MB nie mieści się w limicie 10 MB
    expect(await p.zapisz('orto:x', 'orto', 0, 11 * 1024 * 1024)).toBe(false);
    expect(LIMIT_BAJTOW_MALY).toBe(10 * 1024 * 1024);
    // brak oszacowania albo błąd — bez wyjątku
    await dostosujLimit(p, undefined);
    await dostosujLimit(p, {
      storage: { estimate: () => Promise.reject(new Error('x')) },
    } as never);
  });
});
