import 'fake-indexeddb/auto';
import { createStore, type UseStore } from 'idb-keyval';
import { describe, expect, it } from 'vitest';
import {
  dodajZdjecie,
  sprzatnijZdjecia,
  wczytajZdjecie,
  type Przetwarzacz,
} from '@/app/zdjeciaBudowy';
import { projektDemo } from '@/projekt/demo';
import { nowaHistoria, wykonaj, type StanHistorii } from '@/projekt/historia';
import { utworzMigawke } from '@/zapis/autozapis';

/** Sprzątanie zdjęć a skany wydatków (E17-03b): zdjęcie używane przez wydatek nie jest usuwane. */
let licznik = 0;
const magazyn = (): UseStore => createStore(`zdj-wyd-${++licznik}`, 'zdjecia');
const autozapis = (): UseStore => createStore(`zdj-wyd-az-${++licznik}`, 'autozapis');
const CZAS = new Date('2026-11-10T12:00:00.000Z');
const PLIK = new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' });
const P: Przetwarzacz = {
  wymiary: async () => ({ szerokosc: 100, wysokosc: 100 }),
  zmniejsz: async () => new Blob([new Uint8Array([1])], { type: 'image/jpeg' }),
};
const ID = {
  a: 'zdj-aaaaaaaaaaaa',
  b: 'zdj-bbbbbbbbbbbb',
  c: 'zdj-cccccccccccc',
  d: 'zdj-dddddddddddd',
};

function zWydatkiem(id: string, wydatek: string): StanHistorii {
  let h = nowaHistoria(projektDemo());
  const ops = [
    { type: 'setCostPlan', plan: { priceSetId: 'ceny-pl', region: 'PL' } },
    {
      type: 'setExpense',
      expense: {
        id: wydatek,
        date: '2027-05-12',
        stageId: 'stan-zero',
        kind: 'expense',
        amount: 12345,
        includesVat: true,
        description: 'Beton',
        photos: [id],
      },
    },
  ];
  for (const op of ops) {
    const w = wykonaj(h, op, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    h = w.wartosc;
  }
  return h;
}

describe('sprzątanie zdjęć a skany wydatków', () => {
  it('nie usuwa skanu wydatku (bieżący projekt), ze stosu cofnij ani z migawki; usuwa nieużywany', async () => {
    const sklep = magazyn();
    const az = autozapis();
    for (const id of Object.values(ID)) {
      expect((await dodajZdjecie(PLIK, { id, sklep, przetwarzacz: P, czas: CZAS })).ok).toBe(true);
    }
    const h = zWydatkiem(ID.a, 'wydatek-a');
    expect(
      (await utworzMigawke(zWydatkiem(ID.b, 'wydatek-b').projekt, 'reczna', CZAS, az)).ok,
    ).toBe(true);
    // c: wydatek usunięty, ale dostępny przez cofnij
    const usun = wykonaj(
      zWydatkiem(ID.c, 'wydatek-c'),
      { type: 'removeExpense', expenseId: 'wydatek-c' },
      CZAS,
    );
    if (!usun.ok) throw new Error('usunięcie');
    expect(JSON.stringify(usun.wartosc.projekt.costs)).not.toContain(ID.c);

    const w = await sprzatnijZdjecia({
      projekt: h.projekt,
      historia: { ...h, cofnij: [...h.cofnij, ...usun.wartosc.cofnij] },
      sklep,
      sklepAutozapisu: az,
      teraz: new Date(CZAS.getTime() + 86_400_000),
    });
    expect(w).toEqual({ ok: true, wartosc: { usuniete: 1, zachowane: 3 } });
    const jest = async (id: string) => {
      const o = await wczytajZdjecie(id, sklep);
      return o.ok && o.wartosc !== null;
    };
    expect(await jest(ID.a)).toBe(true);
    expect(await jest(ID.b)).toBe(true);
    expect(await jest(ID.c)).toBe(true);
    expect(await jest(ID.d)).toBe(false);
  });
});
