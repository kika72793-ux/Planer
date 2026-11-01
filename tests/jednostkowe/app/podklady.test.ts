import 'fake-indexeddb/auto';
import { createStore, set, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { sprawdzPodklady, wczytajPodklady, zapiszPodklady } from '@/app/podklady';
import type { StanPodkladow } from '@/ui/podklad';

let licznik = 0;
const nowy = () => createStore(`podklady-test-${++licznik}`, 'podklady');
const niedostepny: UseStore = () => Promise.reject(new Error('IndexedDB wyłączone'));

const stan: StanPodkladow = {
  rzut: {
    id: 'r1',
    obraz: 'data:image/png;base64,AAAA',
    szerokoscPx: 100,
    wysokoscPx: 50,
    pos: [0, 0],
    rot: 0,
    skala: 12.5,
    przezroczystosc: 0.4,
    widoczny: true,
  },
  zdjecie: {
    id: 'z1',
    obraz: 'data:image/jpeg;base64,BBBB',
    szerokoscPx: 400,
    wysokoscPx: 300,
    pos: [10, 20],
    kierunek: 9000,
    szerokosc: 8000,
    widoczny: false,
  },
};

describe('zapis podkładów', () => {
  it('zapisuje i odczytuje ten sam stan', async () => {
    const sklep = nowy();
    expect(await zapiszPodklady(stan, sklep)).toBe(true);
    expect(await wczytajPodklady(sklep)).toEqual(stan);
  });
  it('pusty magazyn daje pusty stan', async () => {
    expect(await wczytajPodklady(nowy())).toEqual({ rzut: null, zdjecie: null });
  });
  it('uszkodzone dane są pomijane, poprawna część zostaje', async () => {
    const sklep = nowy();
    await set('globalne', { rzut: { ...stan.rzut, skala: -1 }, zdjecie: stan.zdjecie }, sklep);
    const wczytany = await wczytajPodklady(sklep);
    expect(wczytany.rzut).toBeNull();
    expect(wczytany.zdjecie).toEqual(stan.zdjecie);
    expect(sprawdzPodklady('śmieci')).toEqual({ rzut: null, zdjecie: null });
    expect(sprawdzPodklady({ rzut: { obraz: 'http://x' } }).rzut).toBeNull();
  });
  it('przycina przezroczystość do 0–1', () => {
    const s = sprawdzPodklady({ rzut: { ...stan.rzut, przezroczystosc: 7 } });
    expect(s.rzut?.przezroczystosc).toBe(1);
  });
  it('niedostępny IndexedDB: brak wyjątków', async () => {
    expect(await wczytajPodklady(niedostepny)).toEqual({ rzut: null, zdjecie: null });
    expect(await zapiszPodklady(stan, niedostepny)).toBe(false);
  });
});
