import 'fake-indexeddb/auto';
import { createStore, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import {
  LIMIT_MIGAWEK,
  listaMigawek,
  magazynAutozapisu,
  utworzMigawke,
  wczytajBiezacy,
  wczytajMigawke,
  zapiszBiezacy,
} from '@/zapis/autozapis';

let licznik = 0;
const nowyMagazyn = () => createStore(`test-${++licznik}`, 'autozapis');
const czas = (s: number) => new Date(Date.UTC(2026, 9, 27, 12, 0, s));

const niedostepny: UseStore = () => Promise.reject(new Error('IndexedDB wyłączone'));

describe('autozapis bieżącego projektu', () => {
  it('brak autozapisu → null', async () => {
    expect(await wczytajBiezacy(nowyMagazyn())).toEqual({ ok: true, wartosc: null });
  });

  it('zapis → odczyt daje identyczny projekt', async () => {
    const m = nowyMagazyn();
    expect((await zapiszBiezacy(projektDemo(), czas(0), m)).ok).toBe(true);
    expect(await wczytajBiezacy(m)).toEqual({
      ok: true,
      wartosc: { projekt: projektDemo(), migracje: [] },
    });
  });

  it('autozapis w starym formacie (po aktualizacji aplikacji) przechodzi migrację', async () => {
    const m = nowyMagazyn();
    const stary = {
      units: 'm',
      site: {
        source: 'demo',
        boundary: [
          [0, 0],
          [20.8, 0],
          [20.8, 48.1],
          [0, 48.1],
        ],
        rules: { preset: 'WT-2024', overrides: {} },
      },
      objects: [],
    };
    await set('biezacy', { zapisano: '', tekst: JSON.stringify(stary) }, m);
    const w = await wczytajBiezacy(m);
    if (!w.ok || !w.wartosc) throw new Error('brak autozapisu');
    expect(w.wartosc.migracje).toEqual([0]);
    expect(w.wartosc.projekt.site.boundary[2]).toEqual([20800, 48100]);
    // Oryginał sprzed migracji zostaje w migawkach.
    const lista = await listaMigawek(m);
    expect(lista.ok && lista.wartosc.map((x) => x.powod)).toEqual(['przed-migracja']);
  });

  it('uszkodzony autozapis daje błąd', async () => {
    const m = nowyMagazyn();
    await set('biezacy', { zapisano: '', tekst: 'nie json' }, m);
    const w = await wczytajBiezacy(m);
    expect(!w.ok && w.blad).toMatch(/^Autozapis jest uszkodzony/);
    const lista = await listaMigawek(m);
    expect(lista.ok && lista.wartosc.map((x) => x.powod)).toEqual(['uszkodzony-autozapis']);
  });

  it('niedostępne IndexedDB daje błąd zamiast wyjątku', async () => {
    const z = await zapiszBiezacy(projektDemo(), czas(0), niedostepny);
    expect(!z.ok && z.blad).toMatch(/IndexedDB wyłączone/);
    expect((await wczytajBiezacy(niedostepny)).ok).toBe(false);
    expect((await utworzMigawke(projektDemo(), 'reczna', czas(0), niedostepny)).ok).toBe(false);
    expect((await listaMigawek(niedostepny)).ok).toBe(false);
    expect((await wczytajMigawke('x', niedostepny)).ok).toBe(false);
  });

  it('błąd, który nie jest obiektem Error, też daje komunikat', async () => {
    const dziwny: UseStore = () => Promise.reject('awaria');
    const w = await listaMigawek(dziwny);
    expect(!w.ok && w.blad).toBe('Pamięć przeglądarki jest niedostępna: awaria');
  });
});

describe('migawki — przywracanie poprzednich wersji', () => {
  it('tworzy, listuje od najnowszej i przywraca', async () => {
    const m = nowyMagazyn();
    const a = await utworzMigawke(projektDemo(), 'reczna', czas(1), m);
    const b = await utworzMigawke(
      { ...projektDemo(), objects: [] },
      'przed-wczytaniem',
      czas(2),
      m,
    );
    if (!a.ok || !b.ok) throw new Error('migawka nieutworzona');
    const lista = await listaMigawek(m);
    if (!lista.ok) throw new Error(lista.blad);
    expect(lista.wartosc.map((x) => x.powod)).toEqual(['przed-wczytaniem', 'reczna']);
    expect(lista.wartosc[0]).toEqual({
      id: b.wartosc.id,
      zapisano: czas(2).toISOString(),
      powod: 'przed-wczytaniem',
    });
    const przywrocona = await wczytajMigawke(a.wartosc.id, m);
    expect(przywrocona.ok && przywrocona.wartosc.projekt).toEqual(projektDemo());
  });

  it('migawka z surowego tekstu (np. pliku przed migracją)', async () => {
    const m = nowyMagazyn();
    const s = await utworzMigawke('{"zepsuty": ', 'przed-migracja', czas(0), m);
    if (!s.ok) throw new Error('migawka nieutworzona');
    const w = await wczytajMigawke(s.wartosc.id, m);
    expect(!w.ok && w.blad).toMatch(/^Migawka jest uszkodzona/);
  });

  it(`trzyma najwyżej ${LIMIT_MIGAWEK} najnowszych migawek`, async () => {
    const m = nowyMagazyn();
    for (let i = 0; i < LIMIT_MIGAWEK + 3; i++) {
      await utworzMigawke(projektDemo(), 'okresowa', czas(i), m);
    }
    const lista = await listaMigawek(m);
    if (!lista.ok) throw new Error(lista.blad);
    expect(lista.wartosc).toHaveLength(LIMIT_MIGAWEK);
    expect(lista.wartosc.at(-1)?.zapisano).toBe(czas(3).toISOString());
  });

  it('nieznana migawka i pusta lista', async () => {
    const m = nowyMagazyn();
    expect(await listaMigawek(m)).toEqual({ ok: true, wartosc: [] });
    expect(await wczytajMigawke('nie-ma', m)).toEqual({
      ok: false,
      blad: 'Nie ma migawki „nie-ma”',
    });
  });

  it('domyślny magazyn i domyślny czas', async () => {
    expect(magazynAutozapisu()).toBe(magazynAutozapisu());
    expect((await zapiszBiezacy(projektDemo())).ok).toBe(true);
    expect((await utworzMigawke(projektDemo(), 'reczna')).ok).toBe(true);
    expect((await wczytajBiezacy()).ok).toBe(true);
    const lista = await listaMigawek();
    expect(lista.ok && lista.wartosc).toHaveLength(1);
    const id = lista.ok ? (lista.wartosc[0]?.id ?? '') : '';
    expect((await wczytajMigawke(id)).ok).toBe(true);
  });
});
