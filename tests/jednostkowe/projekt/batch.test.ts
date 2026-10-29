import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny, TYPY_OBIEKTOW } from '@/projekt/domyslne';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { zastosuj } from '@/projekt/operacje';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { noweIdObiektu, operacjaUsunWiele, operacjaWklej } from '@/projekt/schowek';

const CZAS = new Date('2026-10-29T10:00:00.000Z');
const ID = ['dom-1', 'dom-2', 'obiekt-1', 'obiekt-2', 'nie-ma'] as const;
const id = fc.constantFrom(...ID);
const mm = fc.integer({ min: -30_000, max: 60_000 });
const dodatnie = fc.integer({ min: 1, max: 20_000 });

/** Losowe operacje na obiektach: poprawne i niepoprawne (brak obiektu, duplikat id, zero). */
const operacja = fc.oneof(
  fc
    .tuple(fc.constantFrom(...TYPY_OBIEKTOW), id, mm, mm)
    .map(([typ, i, x, y]) => ({ type: 'addObject', object: obiektDomyslny(typ, i, [x, y]) })),
  fc.record({ type: fc.constant('removeObject'), id }),
  fc.record({ type: fc.constant('move'), id, to: fc.tuple(mm, mm) }),
  fc.record({ type: fc.constant('rotate'), id, rot: fc.integer({ min: 0, max: 35_999 }) }),
  fc.record({ type: fc.constant('resize'), id, size: fc.tuple(dodatnie, dodatnie) }),
  fc.record({ type: fc.constant('setHeight'), id, height: dodatnie }),
  fc.record({ type: fc.constant('rotate'), id, rot: fc.constant(99_999) }),
  fc.record({ type: fc.constant('teleport'), id }),
);

/** Bez nazwy i czasu zmian — porównujemy to, co użytkownik widzi w projekcie. */
const tresc = (p: Projekt) => ({ site: p.site, objects: p.objects, dimensions: p.dimensions });

describe('batch — własności (E2-09)', () => {
  it('cały ciąg działa jak wykonanie po kolei albo projekt zostaje bez zmian', () => {
    fc.assert(
      fc.property(fc.array(operacja, { minLength: 1, maxLength: 8 }), (ops) => {
        const start = projektDemo();
        const kopia = structuredClone(start);
        const zbiorcza = zastosuj(start, { type: 'batch', ops }, CZAS);
        // Wejście nigdy się nie zmienia (ani przy sukcesie, ani przy błędzie).
        expect(start).toEqual(kopia);

        let po: Projekt = start;
        let wszystkieOk = true;
        for (const op of ops) {
          const w = zastosuj(po, op, CZAS);
          if (!w.ok) {
            wszystkieOk = false;
            break;
          }
          po = w.wartosc.projekt;
        }
        if (zbiorcza.ok) {
          // Batch waliduje tylko wynik (ADR-019), więc stan pośredni może być niepoprawny
          // (np. wysokość ściany chwilowo niższa niż drzwi) — wtedy po kolei się nie da.
          // Gdy po kolei się da, wynik jest ten sam.
          if (wszystkieOk) expect(tresc(zbiorcza.wartosc.projekt)).toEqual(tresc(po));
          expect(zbiorcza.wartosc.projekt.history).toHaveLength(start.history.length + 1);
          expect(ProjektSchemat.safeParse(zbiorcza.wartosc.projekt).success).toBe(true);
        } else {
          // Błąd w którymkolwiek kroku → nic się nie zmieniło.
          expect(zbiorcza.blad.komunikaty.length).toBeGreaterThan(0);
          expect(start).toEqual(kopia);
        }
        // Odwrotnie: gdy każdy krok z osobna jest poprawny, batch też jest poprawny.
        if (wszystkieOk) expect(zbiorcza.ok).toBe(true);
      }),
      { numRuns: 300 },
    );
  });

  it('batch dopuszcza niepoprawny stan pośredni — walidowany jest tylko wynik (ADR-019)', () => {
    // Przykład znaleziony przez fast-check: wysokość 1 mm jest niższa niż drzwi domu demo.
    const ops = [
      { type: 'setHeight', id: 'dom-1', height: 1 },
      { type: 'setHeight', id: 'dom-1', height: 2100 },
    ] as const;
    const start = projektDemo();
    expect(zastosuj(start, ops[0], CZAS).ok).toBe(false);
    const w = zastosuj(start, { type: 'batch', ops: [...ops] }, CZAS);
    expect(w.ok).toBe(true);
    if (w.ok)
      expect(w.wartosc.projekt.objects.find((o) => o.id === 'dom-1')).toMatchObject({
        height: 2100,
      });
  });

  it('batch zawierający choć jedną niepoprawną operację nigdy nie zmienia projektu', () => {
    fc.assert(
      fc.property(
        fc.array(operacja, { maxLength: 4 }),
        fc.array(operacja, { maxLength: 4 }),
        (przed, po) => {
          const start = projektDemo();
          const w = zastosuj(
            start,
            { type: 'batch', ops: [...przed, { type: 'removeObject', id: 'brak-takiego' }, ...po] },
            CZAS,
          );
          expect(w.ok).toBe(false);
          expect(start).toEqual(projektDemo());
        },
      ),
      { numRuns: 100 },
    );
  });
});

describe('batch w historii — cofnij i ponów (E2-09)', () => {
  const batch = {
    type: 'batch',
    ops: [
      { type: 'addObject', object: obiektDomyslny('garage', 'garaz-1', [1000, 1000]) },
      { type: 'addObject', object: obiektDomyslny('well', 'studnia-1', [2000, 2000]) },
      { type: 'removeObject', id: 'dom-1' },
    ],
  };

  it('jedna pozycja historii; jedno cofnięcie przywraca cały stan; ponów wykonuje wszystko', () => {
    const start = nowaHistoria(projektDemo());
    const w = wykonaj(start, batch, CZAS);
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    expect(w.wartosc.cofnij).toHaveLength(1);
    expect(w.wartosc.projekt.objects.map((o) => o.id)).toEqual(['garaz-1', 'studnia-1']);
    const wstecz = cofnij(w.wartosc);
    expect(wstecz.projekt).toEqual(projektDemo());
    expect(wstecz.ponow).toHaveLength(1);
    const naprzod = ponow(wstecz);
    expect(naprzod.projekt).toEqual(w.wartosc.projekt);
    expect(naprzod.cofnij).toHaveLength(1);
  });

  it('własność: cofnięcie dowolnego udanego batcha daje stan sprzed, ponowienie — stan po', () => {
    fc.assert(
      fc.property(fc.array(operacja, { minLength: 1, maxLength: 6 }), (ops) => {
        const start = nowaHistoria(projektDemo());
        const w = wykonaj(start, { type: 'batch', ops }, CZAS);
        fc.pre(w.ok);
        if (!w.ok) return;
        expect(w.wartosc.cofnij).toHaveLength(1);
        const wstecz = cofnij(w.wartosc);
        expect(wstecz.projekt).toEqual(start.projekt);
        expect(ponow(wstecz).projekt).toEqual(w.wartosc.projekt);
      }),
      { numRuns: 200 },
    );
  });

  it('nieudany batch nie zmienia historii ani nie czyści „ponów”', () => {
    const start = nowaHistoria(projektDemo());
    const w = wykonaj(start, batch, CZAS);
    if (!w.ok) throw new Error('batch');
    const wstecz = cofnij(w.wartosc);
    const zly = wykonaj(
      wstecz,
      { type: 'batch', ops: [{ type: 'removeObject', id: 'nie-ma' }] },
      CZAS,
    );
    expect(zly.ok).toBe(false);
    expect(wstecz.ponow).toHaveLength(1);
    expect(wstecz.cofnij).toHaveLength(0);
  });
});

describe('wklejanie wszystkich typów obiektów (E2-09)', () => {
  /** Projekt z obiektami wybranych typów (id wg palety). */
  function projektZ(typy: readonly (typeof TYPY_OBIEKTOW)[number][], p = projektDemo()) {
    const zajete = new Set<string>();
    const obiekty = typy.map((t, i) => {
      const nowe = noweIdObiektu(zajete, t);
      zajete.add(nowe);
      return obiektDomyslny(t, nowe, [i * 1000, i * 500]);
    });
    return { ...p, objects: obiekty };
  }

  it('każdy typ z osobna: kopia przechodzi walidację, ma nowe id i jest przesunięta', () => {
    for (const typ of TYPY_OBIEKTOW) {
      const p = projektZ([typ]);
      const w = operacjaWklej(p.objects, p.objects);
      expect(w, typ).not.toBeNull();
      const wynik = zastosuj(p, w?.op, CZAS);
      if (!wynik.ok) throw new Error(`${typ}: ${wynik.blad.komunikaty.join('; ')}`);
      expect(wynik.wartosc.projekt.objects).toHaveLength(2);
      expect(w?.ids).toHaveLength(1);
      expect(ProjektSchemat.safeParse(wynik.wartosc.projekt).success).toBe(true);
    }
  });

  it('własność: dowolny zestaw, przesunięcie i kolejne wklejenia — poprawny projekt, unikalne id', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...TYPY_OBIEKTOW), { minLength: 1, maxLength: 12 }),
        fc.tuple(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 })),
        fc.integer({ min: 1, max: 4 }),
        (typy, [dx, dy], razy) => {
          let p = projektZ(typy);
          const oryginaly = structuredClone(p.objects);
          const kopiowane = structuredClone(p.objects);
          for (let n = 1; n <= razy; n++) {
            const w = operacjaWklej(kopiowane, p.objects, [dx * 100 * n, dy * 100 * n]);
            if (!w) throw new Error('brak operacji');
            const wynik = zastosuj(p, w.op, CZAS);
            if (!wynik.ok) throw new Error(wynik.blad.komunikaty.join('; '));
            p = wynik.wartosc.projekt;
            expect(w.ids).toHaveLength(typy.length);
            expect(new Set(w.ids).size).toBe(typy.length);
            // Każde wklejenie to jedna pozycja historii.
            expect(p.history).toHaveLength(n);
          }
          const ids = p.objects.map((o) => o.id);
          expect(new Set(ids).size).toBe(ids.length);
          expect(p.objects).toHaveLength(typy.length * (razy + 1));
          // Oryginały i schowek bez zmian.
          expect(p.objects.slice(0, typy.length)).toEqual(oryginaly);
          expect(kopiowane).toEqual(oryginaly);
          expect(ProjektSchemat.safeParse(p).success).toBe(true);
          // Typy kopii zgadzają się z oryginałami.
          for (let n = 1; n <= razy; n++) {
            const grupa = p.objects.slice(n * typy.length, (n + 1) * typy.length);
            expect(grupa.map((o) => o.type)).toEqual(oryginaly.map((o) => o.type));
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('wklejone położenia są liczbami całkowitymi mm; cofnięcie wklejenia przywraca projekt', () => {
    const p = projektZ([...TYPY_OBIEKTOW]);
    const w = operacjaWklej(p.objects, p.objects);
    if (!w) throw new Error('brak operacji');
    const h = wykonaj(nowaHistoria(p), w.op, CZAS);
    if (!h.ok) throw new Error('wklejenie');
    const liczby = JSON.stringify(h.wartosc.projekt.objects);
    expect(liczby).not.toMatch(/\d\.\d/);
    expect(h.wartosc.projekt.objects).toHaveLength(TYPY_OBIEKTOW.length * 2);
    expect(cofnij(h.wartosc).projekt).toEqual(p);
  });

  it('usunięcie wielu: właściwość — wynik bez usuniętych, jedna pozycja historii', () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom(...TYPY_OBIEKTOW), { minLength: 2, maxLength: 10 }),
        fc.nat(),
        (typy, ziarno) => {
          const p = projektZ(typy);
          const wybrane = p.objects.filter((_, i) => (i + ziarno) % 2 === 0).map((o) => o.id);
          fc.pre(wybrane.length >= 2);
          const wynik = zastosuj(p, operacjaUsunWiele(wybrane), CZAS);
          if (!wynik.ok) throw new Error(wynik.blad.komunikaty.join('; '));
          const zostaly = wynik.wartosc.projekt.objects.map((o) => o.id);
          expect(zostaly).toEqual(p.objects.map((o) => o.id).filter((x) => !wybrane.includes(x)));
          expect(wynik.wartosc.projekt.history).toHaveLength(1);
        },
      ),
      { numRuns: 100 },
    );
  });
});
