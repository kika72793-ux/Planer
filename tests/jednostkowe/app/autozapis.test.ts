import 'fake-indexeddb/auto';
import { clear, get, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autozapisWylaczony, uruchomAutozapis } from '@/app/autozapis';
import { projektStartowy } from '@/app/start';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import { listaMigawek, magazynAutozapisu, wczytajBiezacy, zapiszBiezacy } from '@/zapis/autozapis';
import { pierwszyDom } from '../pomocnicze';

beforeEach(() => clear(magazynAutozapisu()));

const pozycja = async () => {
  const w = await wczytajBiezacy();
  return w.ok ? pierwszyDom(w.wartosc.wczytany?.projekt)?.pos : w.blad;
};

function pamiecTestowa() {
  const mapa = new Map<string, string>();
  const pamiec = {
    get length() {
      return mapa.size;
    },
    key: (i: number) => [...mapa.keys()][i] ?? null,
    getItem: (k: string) => mapa.get(k) ?? null,
    setItem: (k: string, v: string) => void mapa.set(k, v),
    removeItem: (k: string) => void mapa.delete(k),
  };
  return { mapa, pamiec };
}

/** Ręczne „zamknięcie strony” zamiast zdarzeń przeglądarki. */
function zamkniecie() {
  let zapisz = () => {};
  let odpieto = false;
  return {
    naZamkniecie: (f: () => void) => {
      zapisz = f;
      return () => {
        odpieto = true;
      };
    },
    zamknij: () => zapisz(),
    odpieto: () => odpieto,
  };
}

describe('uruchomAutozapis', () => {
  it('zapisuje projekt po zmianie, z opóźnieniem, i zgłasza status', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 10, okresMigawki: 60_000 });
    expect(a.status.getState().stan).toBe('zapisano');
    magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] });
    expect(a.status.getState().stan).toBe('oczekuje');
    await vi.waitFor(() => expect(a.status.getState().stan).toBe('zapisano'));
    expect(await pozycja()).toEqual([4000, 12000]);
    a.zatrzymaj();
  });

  it('seria szybkich zmian daje zapis ostatniego stanu, bez migawek konfliktu', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 5, okresMigawki: 60_000 });
    for (let x = 1; x <= 5; x++) {
      magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [x, 0] });
      await new Promise((r) => setTimeout(r, x * 3));
    }
    await vi.waitFor(() => expect(a.status.getState().stan).toBe('zapisano'));
    expect(await pozycja()).toEqual([5, 0]);
    expect(await listaMigawek()).toEqual({ ok: true, wartosc: [] });
    a.zatrzymaj();
  });

  it('nie reaguje na zmiany stanu bez zmiany projektu (np. błąd operacji)', () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 10, okresMigawki: 60_000 });
    magazyn.getState().wykonaj({ type: 'move', id: 'nie-ma', to: [0, 0] });
    expect(a.status.getState().stan).toBe('zapisano');
    a.zatrzymaj();
  });

  it('zamknięcie strony zapisuje oczekującą zmianę od razu', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const z = zamkniecie();
    const a = uruchomAutozapis(magazyn, {
      znacznik: null,
      opoznienie: 60_000,
      okresMigawki: 60_000,
      naZamkniecie: z.naZamkniecie,
    });
    z.zamknij(); // nic nie czeka — nic nie zapisuje
    expect(await wczytajBiezacy()).toMatchObject({ ok: true, wartosc: { wczytany: null } });
    magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    z.zamknij();
    await vi.waitFor(async () => expect(await pozycja()).toEqual([5400, 12000]));
    a.zatrzymaj();
    expect(z.odpieto()).toBe(true);
  });

  it('zamknięcie strony: kopia w pamięci awaryjnej, usuwana po udanym zapisie', async () => {
    const { mapa, pamiec } = pamiecTestowa();
    const magazyn = utworzMagazyn(projektDemo());
    const z = zamkniecie();
    const a = uruchomAutozapis(magazyn, {
      znacznik: null,
      opoznienie: 60_000,
      okresMigawki: 60_000,
      naZamkniecie: z.naZamkniecie,
      pamiec,
    });
    magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] });
    z.zamknij();
    expect(mapa.size).toBe(1); // synchronicznie, zanim IndexedDB cokolwiek zrobi
    await vi.waitFor(() => expect(mapa.size).toBe(0));
    expect(await pozycja()).toEqual([4000, 12000]);
    a.zatrzymaj();
  });

  it('zamknięcie w trakcie zapisu, bez oczekujących zmian (recenzja W2b): wpis awaryjny powstaje', async () => {
    const { mapa, pamiec } = pamiecTestowa();
    const magazyn = utworzMagazyn(projektDemo());
    const z = zamkniecie();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const a = uruchomAutozapis(magazyn, {
        znacznik: null,
        opoznienie: 500,
        okresMigawki: 60_000,
        naZamkniecie: z.naZamkniecie,
        pamiec,
      });
      magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] });
      vi.advanceTimersByTime(500); // zapis wysłany, jeszcze niepotwierdzony
      z.zamknij();
      expect(mapa.size).toBe(1);
      const wpis = JSON.parse([...mapa.values()][0] ?? '{}');
      expect(wpis.znane).toHaveLength(2); // potwierdzony (null) + zapis w toku
      expect(wpis.znane[0]).toBeNull();
      expect(JSON.parse(wpis.zapis.tekst).objects[0].pos).toEqual([4000, 12000]);
      a.zatrzymaj();
    } finally {
      vi.useRealTimers();
    }
  });

  it('bez niepotwierdzonych zmian zamknięcie niczego nie zapisuje', () => {
    const { mapa, pamiec } = pamiecTestowa();
    const z = zamkniecie();
    const a = uruchomAutozapis(utworzMagazyn(projektDemo()), {
      znacznik: null,
      naZamkniecie: z.naZamkniecie,
      pamiec,
    });
    z.zamknij();
    expect(mapa.size).toBe(0);
    a.zatrzymaj();
  });

  it('druga karta: zmiany zapisane w międzyczasie trafiają do migawek', async () => {
    const start = await zapiszBiezacy(projektDemo(), null);
    if (!start.ok) throw new Error(start.blad);
    // Inna karta zapisuje swoją pracę po naszym starcie.
    await zapiszBiezacy({ ...projektDemo(), objects: [] }, start.wartosc.znacznik);
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, {
      znacznik: start.wartosc.znacznik,
      opoznienie: 5,
      okresMigawki: 60_000,
    });
    magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    await vi.waitFor(() => expect(a.status.getState().stan).toBe('konflikt'));
    expect(a.status.getState()).toMatchObject({
      komunikat: expect.stringMatching(/historii wersji/),
    });
    const lista = await listaMigawek();
    expect(lista.ok && lista.wartosc.map((m) => m.powod)).toEqual(['konflikt-kart']);
    a.zatrzymaj();
  });

  it('nieudany zapis A, gdy B już wysłany (recenzja 3/5): bez fałszywego konfliktu', async () => {
    const start = await zapiszBiezacy(projektDemo(), null);
    if (!start.ok) throw new Error(start.blad);
    const magazyn = utworzMagazyn(projektDemo());
    const put = IDBObjectStore.prototype.put;
    let pierwszy = true;
    IDBObjectStore.prototype.put = function (wartosc: unknown, klucz?: IDBValidKey) {
      if (pierwszy && klucz === 'biezacy') {
        pierwszy = false;
        throw new Error('QuotaExceededError');
      }
      return put.call(this, wartosc, klucz);
    };
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const a = uruchomAutozapis(magazyn, {
      znacznik: start.wartosc.znacznik,
      opoznienie: 5,
      okresMigawki: 60_000,
    });
    try {
      // A i B wysłane jedno po drugim, zanim A się zakończy (niepowodzeniem).
      magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
      vi.advanceTimersByTime(5);
      magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 200 });
      vi.advanceTimersByTime(5);
      vi.useRealTimers();
      await vi.waitFor(async () => {
        const w = await wczytajBiezacy();
        expect(w.ok && pierwszyDom(w.wartosc.wczytany?.projekt)?.rot).toBe(200);
      });
      expect(a.status.getState().stan).not.toBe('konflikt');
      expect(await listaMigawek()).toEqual({ ok: true, wartosc: [] });
    } finally {
      vi.useRealTimers();
      IDBObjectStore.prototype.put = put;
      a.zatrzymaj();
    }
  });

  it('błąd zapisu daje status „blad”', async () => {
    await set('biezacy', { zapisano: 'cudzy', tekst: 'x' }, magazynAutozapisu());
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 5, okresMigawki: 60_000 });
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (wartosc: unknown, klucz?: IDBValidKey) {
      if (String(klucz).startsWith('migawk')) throw new Error('QuotaExceededError');
      return put.call(this, wartosc, klucz);
    };
    try {
      magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
      await vi.waitFor(() => expect(a.status.getState().stan).toBe('blad'));
      expect(await get('biezacy', magazynAutozapisu())).toEqual({ zapisano: 'cudzy', tekst: 'x' });
    } finally {
      IDBObjectStore.prototype.put = put;
      a.zatrzymaj();
    }
  });

  it('okresowa migawka tylko gdy projekt się zmienił', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 1000, okresMigawki: 15 });
    await new Promise((r) => setTimeout(r, 50));
    expect(await listaMigawek()).toEqual({ ok: true, wartosc: [] });
    magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    await vi.waitFor(async () => {
      const lista = await listaMigawek();
      expect(lista.ok && lista.wartosc.map((m) => m.powod)).toEqual(['okresowa']);
    });
    a.zatrzymaj();
  });

  it('po zatrzymaniu nic nie zapisuje', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { znacznik: null, opoznienie: 5, okresMigawki: 60_000 });
    a.zatrzymaj();
    magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    await new Promise((r) => setTimeout(r, 30));
    expect(await wczytajBiezacy()).toMatchObject({ ok: true, wartosc: { wczytany: null } });
  });

  it('domyślne opcje (bez okna przeglądarki) i autozapis wyłączony', () => {
    const a = uruchomAutozapis(utworzMagazyn(projektDemo()), { znacznik: null });
    expect(a.status.getState().stan).toBe('zapisano');
    a.zatrzymaj();
    const w = autozapisWylaczony('powód');
    expect(w.status.getState()).toEqual({ stan: 'wylaczony', komunikat: 'powód' });
    w.zatrzymaj();
  });
});

describe('projektStartowy', () => {
  it('bez autozapisu: demo, autozapis dozwolony', async () => {
    expect(await projektStartowy()).toEqual({
      projekt: projektDemo(),
      komunikat: null,
      znacznik: null,
      autozapisDozwolony: true,
      przyklad: true,
    });
  });

  it('z autozapisem: ostatni stan i jego znacznik', async () => {
    const p = { ...projektDemo(), objects: [] };
    const z = await zapiszBiezacy(p, null);
    const s = await projektStartowy();
    expect(s).toEqual({
      projekt: p,
      komunikat: null,
      znacznik: z.ok ? z.wartosc.znacznik : null,
      autozapisDozwolony: true,
      przyklad: false,
    });
  });

  it('uszkodzony autozapis: demo, komunikat o kopii, autozapis dozwolony (kopia jest)', async () => {
    await set('biezacy', { zapisano: '', tekst: '{' }, magazynAutozapisu());
    const s = await projektStartowy();
    expect(s.projekt).toEqual(projektDemo());
    expect(s.komunikat).toMatch(/uszkodzony.*historii wersji/);
    expect(s.autozapisDozwolony).toBe(true);
  });

  it('nieudany odczyt pamięci: demo i autozapis wyłączony', async () => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = () => {
      throw new Error('UnknownError');
    };
    try {
      const s = await projektStartowy();
      expect(s.projekt).toEqual(projektDemo());
      expect(s.autozapisDozwolony).toBe(false);
      expect(s.komunikat).toMatch(/UnknownError.*autozapis jest wyłączony/);
    } finally {
      IDBObjectStore.prototype.get = get;
    }
  });
});
