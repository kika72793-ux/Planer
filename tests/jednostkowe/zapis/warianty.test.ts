// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { createStore, get, keys, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { usunWszystkieDane } from '@/app/usunDane';
import { projektDemo } from '@/projekt/demo';
import { listaMigawek, magazynAutozapisu, utworzMigawke } from '@/zapis/autozapis';
import {
  LIMIT_WARIANTOW,
  listaWariantow,
  usunWariant,
  wczytajWariant,
  zapiszWariant,
  zmienOpisWariantu,
} from '@/zapis/warianty';

let licznik = 0;
const nowyMagazyn = () => createStore(`warianty-${++licznik}`, 'autozapis');
const czas = (s: number) => new Date(Date.UTC(2026, 10, 23, 12, 0, s));
const opis = (name = 'A', note = '') => ({ name, note });

const zHistoria = () => {
  const p = projektDemo();
  return p.history.length > 0 ? p : { ...p, history: [{ op: 'x' }] as never };
};

const id = (w: { ok: boolean; wartosc?: string }) => {
  if (!w.ok || w.wartosc === undefined) throw new Error('brak id');
  return w.wartosc;
};

describe('magazyn wariantów', () => {
  it('zapis i odczyt: toEqual projekt bez historii', async () => {
    const m = nowyMagazyn();
    const p = zHistoria();
    const i = id(await zapiszWariant(p, opis('Wariant 1', 'notatka'), czas(1), m));
    const w = await wczytajWariant(i, m);
    expect(w.ok && w.wartosc.projekt).toEqual({ ...p, history: [] });
    const l = await listaWariantow(m);
    expect(l).toEqual({
      ok: true,
      wartosc: [{ id: i, name: 'Wariant 1', note: 'notatka', zapisano: czas(1).toISOString() }],
    });
  });

  it('lista od najnowszego, nazwa przycinana', async () => {
    const m = nowyMagazyn();
    const a = id(await zapiszWariant(projektDemo(), opis('  A  '), czas(1), m));
    const b = id(await zapiszWariant(projektDemo(), opis('B'), czas(2), m));
    const l = await listaWariantow(m);
    expect(l.ok && l.wartosc.map((x) => [x.id, x.name])).toEqual([
      [b, 'B'],
      [a, 'A'],
    ]);
  });

  it('limit: 10 przechodzi, 11. odrzucony z komunikatem, nic nie usunięte', async () => {
    const m = nowyMagazyn();
    for (let n = 0; n < LIMIT_WARIANTOW; n++)
      expect((await zapiszWariant(projektDemo(), opis(`W${n}`), czas(n), m)).ok).toBe(true);
    const jedenasty = await zapiszWariant(projektDemo(), opis('W10'), czas(11), m);
    expect(jedenasty.ok ? '' : jedenasty.blad).toMatch(/najwyżej 10/);
    const l = await listaWariantow(m);
    expect(l.ok && l.wartosc.map((x) => x.name).sort()).toEqual(
      Array.from({ length: 10 }, (_, n) => `W${n}`).sort(),
    );
    expect((await keys(m)).filter((k) => String(k).startsWith('wariant:'))).toHaveLength(10);
  });

  it('walidacja opisu: nazwa 1…80, notatka ≤ 500', async () => {
    const m = nowyMagazyn();
    expect((await zapiszWariant(projektDemo(), opis(''), czas(1), m)).ok).toBe(false);
    expect((await zapiszWariant(projektDemo(), opis('   '), czas(1), m)).ok).toBe(false);
    expect((await zapiszWariant(projektDemo(), opis('x'.repeat(81)), czas(1), m)).ok).toBe(false);
    expect((await zapiszWariant(projektDemo(), opis('a', 'n'.repeat(501)), czas(1), m)).ok).toBe(
      false,
    );
    expect(
      (await zapiszWariant(projektDemo(), opis('x'.repeat(80), 'n'.repeat(500)), czas(1), m)).ok,
    ).toBe(true);
    expect(await keys(m)).toHaveLength(2);
  });

  it('przerwana transakcja nie zostawia indeksu bez wariantu', async () => {
    const baza = nowyMagazyn();
    const pierwszy = id(await zapiszWariant(projektDemo(), opis('A'), czas(1), baza));
    const przerywajacy: UseStore = (tryb, cb) =>
      baza(tryb, (sklep) => {
        if (tryb === 'readwrite') {
          const put = sklep.put.bind(sklep);
          sklep.put = (w, k) => {
            const r = put(w, k);
            if (k === 'warianty:indeks') throw new Error('brak miejsca');
            return r;
          };
        }
        return cb(sklep);
      });
    const w = await zapiszWariant(projektDemo(), opis('B'), czas(2), przerywajacy);
    expect(w.ok ? '' : w.blad).toMatch(/niedostępna.*brak miejsca/);
    const l = await listaWariantow(baza);
    expect(l.ok && l.wartosc.map((x) => x.id)).toEqual([pierwszy]);
    expect(await keys(baza)).toHaveLength(2);
  });

  it('usunięcie: klucz i wpis indeksu; nieznany id → błąd', async () => {
    const m = nowyMagazyn();
    const a = id(await zapiszWariant(projektDemo(), opis('A'), czas(1), m));
    const b = id(await zapiszWariant(projektDemo(), opis('B'), czas(2), m));
    expect((await usunWariant(a, m)).ok).toBe(true);
    expect(await get(`wariant:${a}`, m)).toBeUndefined();
    const l = await listaWariantow(m);
    expect(l.ok && l.wartosc.map((x) => x.id)).toEqual([b]);
    expect((await usunWariant(a, m)).ok).toBe(false);
    expect((await wczytajWariant(a, m)).ok).toBe(false);
  });

  it('zmiana opisu: nazwa i notatka, projekt bez zmian; błędy', async () => {
    const m = nowyMagazyn();
    const i = id(await zapiszWariant(projektDemo(), opis('A', 'x'), czas(1), m));
    expect((await zmienOpisWariantu(i, opis('Nowa', 'inna'), m)).ok).toBe(true);
    const l = await listaWariantow(m);
    expect(l.ok && l.wartosc[0]).toMatchObject({ name: 'Nowa', note: 'inna' });
    const w = await wczytajWariant(i, m);
    expect(w.ok && w.wartosc.projekt).toEqual({ ...projektDemo(), history: [] });
    expect((await zmienOpisWariantu(i, opis(''), m)).ok).toBe(false);
    expect((await zmienOpisWariantu('brak', opis('B'), m)).ok).toBe(false);
  });

  it('wariant v18 wstawiony ręcznie migruje przy odczycie', async () => {
    const m = nowyMagazyn();
    const tekst = readFileSync('tests/wzorcowe/stary-format-v18-listy.planer.json', 'utf8');
    const wpis = { id: 'r1', name: 'Stary', note: '', zapisano: czas(1).toISOString() };
    await set('wariant:r1', { ...wpis, tekst }, m);
    await set('warianty:indeks', [{ ...wpis, rozmiar: tekst.length }], m);
    const w = await wczytajWariant('r1', m);
    expect(w.ok && w.wartosc.migracje.length).toBeGreaterThan(0);
  });

  it('uszkodzony wariant → błąd, nie wyjątek', async () => {
    const m = nowyMagazyn();
    const wpis = { id: 'u', name: 'U', note: '', zapisano: czas(1).toISOString() };
    await set('wariant:u', { ...wpis, tekst: '{nie json' }, m);
    await set('warianty:indeks', [{ ...wpis, rozmiar: 9 }], m);
    const w = await wczytajWariant('u', m);
    expect(w.ok ? '' : w.blad).toMatch(/uszkodzony/);
  });

  it('niedostępna pamięć → błąd we wszystkich funkcjach', async () => {
    const zepsuty: UseStore = () => Promise.reject(new Error('tryb prywatny'));
    for (const w of [
      await zapiszWariant(projektDemo(), opis('A'), czas(1), zepsuty),
      await listaWariantow(zepsuty),
      await wczytajWariant('a', zepsuty),
      await usunWariant('a', zepsuty),
      await zmienOpisWariantu('a', opis('A'), zepsuty),
    ])
      expect(w.ok ? '' : w.blad).toMatch(/niedostępna.*tryb prywatny/);
  });

  it('migawki bez zmian: warianty nie trafiają na ich listę', async () => {
    const m = nowyMagazyn();
    await utworzMigawke(projektDemo(), 'reczna', czas(1), m);
    await zapiszWariant(projektDemo(), opis('A'), czas(2), m);
    const l = await listaMigawek(m);
    expect(l.ok && l.wartosc).toHaveLength(1);
    const k = (await keys(m)).map(String);
    expect(k.filter((x) => x.startsWith('migawka:'))).toHaveLength(1);
    expect(k.filter((x) => x.startsWith('wariant:'))).toHaveLength(1);
    expect(k).toContain('migawki:indeks');
    expect(k).toContain('warianty:indeks');
    expect(k).toHaveLength(4);
  });

  it('„Usuń wszystkie dane” usuwa warianty z domyślnej bazy', async () => {
    const i = id(await zapiszWariant(projektDemo(), opis('A'), czas(1)));
    expect((await keys(magazynAutozapisu())).map(String)).toContain(`wariant:${i}`);
    await usunWszystkieDane({ idb: indexedDB });
    const l = await listaWariantow();
    expect(l.ok && l.wartosc).toEqual([]);
    expect(await keys(magazynAutozapisu())).toEqual([]);
  });
});
