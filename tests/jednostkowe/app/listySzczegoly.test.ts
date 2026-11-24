import 'fake-indexeddb/auto';
import { createStore, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import { ostrzezenieEksportu } from '@/app/eksportRodo';
import { operacjaPolaPunktu } from '@/app/listyUi';
import {
  dodajZdjecie,
  sprzatnijZdjecia,
  wczytajZdjecie,
  type Przetwarzacz,
} from '@/app/zdjeciaBudowy';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat } from '@/projekt/schemat';
import { utworzMigawke } from '@/zapis/autozapis';

/** E21-05b: sprzątanie zdjęć a zdjęcia punktów list, ostrzeżenie RODO o `who`/`notes`, plik z odbiorem bez zdjęcia. */
let licznik = 0;
const magazyn = (): UseStore => createStore(`zdj-listy-${++licznik}`, 'zdjecia');
const autozapis = (): UseStore => createStore(`zdj-listy-az-${++licznik}`, 'autozapis');
const CZAS = new Date('2027-05-10T12:00:00.000Z');
const PLIK = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
const P: Przetwarzacz = {
  wymiary: async () => ({ szerokosc: 100, wysokosc: 100 }),
  zmniejsz: async () => new Blob([new Uint8Array([1])], { type: 'image/jpeg' }),
};
const ID = {
  punkt: 'zdj-aaaaaaaaaaaa',
  przed: 'zdj-bbbbbbbbbbbb',
  migawka: 'zdj-cccccccccccc',
  luzem: 'zdj-dddddddddddd',
};

const zPunktem = (zdjecia: Record<string, unknown>) => {
  const op = operacjaPolaPunktu('sz-szalunki', { checks: undefined }, zdjecia);
  if (!op) throw new Error('brak operacji');
  const w = wykonaj(nowaHistoria(projektDemo()), op, CZAS);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
  return w.wartosc;
};

describe('sprzątanie zdjęć a zdjęcia punktów list', () => {
  it('nie usuwa zdjęcia punktu, zdjęcia przed zakryciem ani zdjęcia z migawki; usuwa nieużywane', async () => {
    const sklep = magazyn();
    const az = autozapis();
    for (const id of Object.values(ID)) {
      expect((await dodajZdjecie(PLIK, { id, sklep, przetwarzacz: P, czas: CZAS })).ok).toBe(true);
    }
    const h = zPunktem({ photos: [ID.punkt], coveredPhotos: [ID.przed] });
    expect(
      (await utworzMigawke(zPunktem({ photos: [ID.migawka] }).projekt, 'reczna', CZAS, az)).ok,
    ).toBe(true);
    const w = await sprzatnijZdjecia({
      projekt: h.projekt,
      historia: h,
      sklep,
      sklepAutozapisu: az,
      teraz: new Date(CZAS.getTime() + 86_400_000),
    });
    expect(w).toEqual({ ok: true, wartosc: { usuniete: 1, zachowane: 3 } });
    const jest = async (id: string) => {
      const o = await wczytajZdjecie(id, sklep);
      return o.ok && o.wartosc !== null;
    };
    expect(await jest(ID.punkt)).toBe(true);
    expect(await jest(ID.przed)).toBe(true);
    expect(await jest(ID.migawka)).toBe(true);
    expect(await jest(ID.luzem)).toBe(false);
  });
});

describe('ostrzeżenie RODO: notatki i wykonawcy w listach kontrolnych', () => {
  const projekt = (stan: Record<string, unknown>) =>
    ({ construction: undefined, checks: { state: stan, custom: [] } }) as never;
  it('brak who/notes — brak ostrzeżenia (same zdjęcia i statusy)', () => {
    expect(
      ostrzezenieEksportu(projekt({ a: { status: 'done', on: '2027-07-01', photos: [ID.punkt] } })),
    ).toBeNull();
  });
  it('notatka albo „kto” — ostrzeżenie z liczbą punktów i zdjęć poza plikiem', () => {
    const t = ostrzezenieEksportu(
      projekt({ a: { notes: 'x', photos: [ID.punkt] }, b: { who: 'Jan' }, c: { mine: true } }),
    );
    expect(t).toContain('(2)');
    expect(t).toContain('RODO');
    expect(t).toContain('1 zdjęcie');
  });
});

describe('plik z odbiorem odhaczonym bez zdjęcia przed zakryciem', () => {
  it('przechodzi schemat (blokada `zz` działa tylko w interfejsie)', () => {
    const p = projektDemo();
    const w = ProjektSchemat.safeParse({
      ...p,
      checks: {
        state: { 'sz-podloze-gruntowe': { status: 'done', on: '2027-09-01' } },
        custom: [],
      },
    });
    expect(w.success).toBe(true);
  });
});
