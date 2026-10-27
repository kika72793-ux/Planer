import 'fake-indexeddb/auto';
import { clear, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { uruchomAutozapis } from '@/app/autozapis';
import { projektStartowy } from '@/app/start';
import { projektDemo } from '@/projekt/demo';
import { utworzMagazyn } from '@/projekt/magazyn';
import { listaMigawek, magazynAutozapisu, wczytajBiezacy, zapiszBiezacy } from '@/zapis/autozapis';

beforeEach(() => clear(magazynAutozapisu()));

describe('uruchomAutozapis', () => {
  it('zapisuje projekt po zmianie, z opóźnieniem, i zgłasza status', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { opoznienie: 10, okresMigawki: 60_000 });
    expect(a.status.getState().stan).toBe('zapisano');
    magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [4000, 12000] });
    expect(a.status.getState().stan).toBe('oczekuje');
    await vi.waitFor(() => expect(a.status.getState().stan).toBe('zapisano'));
    const zapis = await wczytajBiezacy();
    expect(zapis.ok && zapis.wartosc?.projekt.objects[0]?.pos).toEqual([4000, 12000]);
    a.zatrzymaj();
  });

  it('seria szybkich zmian daje jeden zapis ostatniego stanu', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { opoznienie: 20, okresMigawki: 60_000 });
    for (let x = 1; x <= 5; x++) {
      magazyn.getState().wykonaj({ type: 'move', id: 'dom-1', to: [x, 0] });
    }
    await vi.waitFor(() => expect(a.status.getState().stan).toBe('zapisano'));
    const zapis = await wczytajBiezacy();
    expect(zapis.ok && zapis.wartosc?.projekt.objects[0]?.pos).toEqual([5, 0]);
    a.zatrzymaj();
  });

  it('nie reaguje na zmiany stanu bez zmiany projektu (np. błąd operacji)', () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { opoznienie: 10, okresMigawki: 60_000 });
    magazyn.getState().wykonaj({ type: 'move', id: 'nie-ma', to: [0, 0] });
    expect(a.status.getState().stan).toBe('zapisano');
    a.zatrzymaj();
  });

  it('okresowa migawka tylko gdy projekt się zmienił', async () => {
    const magazyn = utworzMagazyn(projektDemo());
    const a = uruchomAutozapis(magazyn, { opoznienie: 1000, okresMigawki: 15 });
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
    const a = uruchomAutozapis(magazyn, { opoznienie: 5, okresMigawki: 60_000 });
    a.zatrzymaj();
    magazyn.getState().wykonaj({ type: 'rotate', id: 'dom-1', rot: 100 });
    await new Promise((r) => setTimeout(r, 30));
    expect(await wczytajBiezacy()).toEqual({ ok: true, wartosc: null });
  });

  it('domyślne opcje', () => {
    const a = uruchomAutozapis(utworzMagazyn(projektDemo()));
    expect(a.status.getState().stan).toBe('zapisano');
    a.zatrzymaj();
  });
});

describe('projektStartowy', () => {
  it('bez autozapisu: demo, bez komunikatu', async () => {
    expect(await projektStartowy()).toEqual({ projekt: projektDemo(), komunikat: null });
  });

  it('z autozapisem: ostatni stan', async () => {
    const p = { ...projektDemo(), objects: [] };
    await zapiszBiezacy(p);
    expect(await projektStartowy()).toEqual({ projekt: p, komunikat: null });
  });

  it('uszkodzony autozapis: demo i komunikat o historii wersji', async () => {
    await set('biezacy', { zapisano: '', tekst: '{' }, magazynAutozapisu());
    const s = await projektStartowy();
    expect(s.projekt).toEqual(projektDemo());
    expect(s.komunikat).toMatch(/uszkodzony.*historii wersji/);
  });

  it('autozapis w starym formacie: zmigrowany i komunikat o kopii', async () => {
    const stary = JSON.stringify({
      units: 'm',
      site: {
        source: 'demo',
        boundary: [
          [0, 0],
          [10, 0],
          [10, 10],
        ],
        rules: { preset: 'WT-2024', overrides: {} },
      },
      objects: [],
    });
    await set('biezacy', { zapisano: '', tekst: stary }, magazynAutozapisu());
    const s = await projektStartowy();
    expect(s.projekt.site.boundary[1]).toEqual([10000, 0]);
    expect(s.komunikat).toMatch(/Kopia sprzed aktualizacji/);
  });
});
