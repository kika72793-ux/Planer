import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  czyAktualny,
  dataPobrania,
  doUsuniecia,
  kluczNmt,
  kluczOrto,
  kluczPlanu,
  LIMIT_BAJTOW,
  TTL_MS,
  utworzMagazynWPamieci,
  utworzPamiec,
  type MetaWpisu,
  type RodzajDanych,
} from '@/gis/pamiec';

const DZIEN = 24 * 3600 * 1000;
const meta = (klucz: string, rozmiar: number, uzyto: number, pobrano = 0): MetaWpisu => ({
  klucz,
  rodzaj: 'orto',
  rozmiar,
  pobrano,
  uzyto,
});

describe('klucze i ważność', () => {
  it('klucze wg ADR-045', () => {
    expect(kluczOrto(13, 5000, 8000)).toBe('orto:13:5000:8000');
    expect(kluczNmt(1000, 637_000_000, 487_000_000, 50, 40)).toBe(
      'nmt:1000:637000000:487000000:50x40',
    );
    expect(kluczPlanu(637_928_125, 487_123_456)).toBe('plan:637928125:487123456');
  });

  it('limit 50 MB; TTL 180 / 365 / 30 dni', () => {
    expect(LIMIT_BAJTOW).toBe(50 * 1024 * 1024);
    expect(TTL_MS).toEqual({ orto: 180 * DZIEN, nmt: 365 * DZIEN, plan: 30 * DZIEN });
  });

  it.each([
    ['orto', 180],
    ['nmt', 365],
    ['plan', 30],
  ] as const)('%s: aktualny do końca %d. dnia, potem nie', (rodzaj, dni) => {
    const w: MetaWpisu = { klucz: 'k', rodzaj, rozmiar: 1, pobrano: 1000, uzyto: 1000 };
    expect(czyAktualny(w, 1000 + dni * DZIEN)).toBe(true);
    expect(czyAktualny(w, 1000 + dni * DZIEN + 1)).toBe(false);
  });

  it('data pobrania RRRR-MM-DD (UTC)', () => {
    expect(dataPobrania(Date.UTC(2026, 10, 12, 23, 59))).toBe('2026-11-12');
  });
});

describe('doUsuniecia (LRU)', () => {
  it('wzorzec ręczny: od najdawniej używanych, aż suma się zmieści', () => {
    // a: uzyto 5, b: 1, c: 3 (po 10 B); nowy 15 B, limit 30 → suma 45 → b (35) → c (25) ✓
    const spis = [meta('a', 10, 5), meta('b', 10, 1), meta('c', 10, 3)];
    expect(doUsuniecia(spis, 15, 30)).toEqual(['b', 'c']);
    expect(doUsuniecia(spis, 10, 35)).toEqual(['b']);
    expect(doUsuniecia(spis, 0, 30)).toEqual([]);
  });

  it('remis: starsze pobranie, potem klucz', () => {
    const spis = [meta('z', 10, 1, 5), meta('b', 10, 1, 5), meta('m', 10, 1, 2)];
    expect(doUsuniecia(spis, 10, 20)).toEqual(['m', 'b']);
  });

  it('wpis nadpisywany nie liczy się do sumy; nowy ponad limit → null', () => {
    const spis = [meta('a', 25, 1), meta('b', 25, 2)];
    expect(doUsuniecia(spis, 30, 55, 'a')).toEqual([]);
    expect(doUsuniecia(spis, 51, 50)).toBeNull();
  });

  it('własność: po usunięciu suma ≤ limit i usunięto minimum (prefiks kolejności LRU)', () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: 1, max: 100 }), fc.integer({ min: 0, max: 50 })), {
          maxLength: 15,
        }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 100, max: 600 }),
        (wiersze, nowy, limit) => {
          const spis = wiersze.map(([r, u], i) => meta(`k${String(i).padStart(2, '0')}`, r, u));
          const usun = doUsuniecia(spis, nowy, limit) ?? [];
          const zostaje = spis.filter((w) => !usun.includes(w.klucz));
          expect(zostaje.reduce((s, w) => s + w.rozmiar, 0) + nowy).toBeLessThanOrEqual(limit);
          // żaden pozostały wpis nie był używany dawniej niż usunięty
          const maxUsuniety = Math.max(
            -1,
            ...spis.filter((w) => usun.includes(w.klucz)).map((w) => w.uzyto),
          );
          for (const w of zostaje) expect(w.uzyto).toBeGreaterThanOrEqual(maxUsuniety);
        },
      ),
    );
  });
});

describe('utworzPamiec', () => {
  function srodowisko(limit: number, kwota?: number) {
    let t = 1_000;
    const magazyn = utworzMagazynWPamieci(kwota);
    const pamiec = utworzPamiec(magazyn, { teraz: () => t, limitBajtow: limit });
    return { magazyn, pamiec, czas: (x: number) => (t = x) };
  }

  it('zapis i odczyt; odczyt odświeża `uzyto` i wskazuje aktualność', async () => {
    const { pamiec, magazyn, czas } = srodowisko(1000);
    expect(await pamiec.zapisz('orto:1:2:3', 'orto', { x: 1 }, 10)).toBe(true);
    czas(5_000);
    const o = await pamiec.odczytaj('orto:1:2:3');
    expect(o?.aktualny).toBe(true);
    expect(o?.wpis.dane).toEqual({ x: 1 });
    expect(magazyn.wpisy.get('orto:1:2:3')?.uzyto).toBe(5_000);
    expect(magazyn.wpisy.get('orto:1:2:3')?.pobrano).toBe(1_000);
    czas(1_000 + 181 * DZIEN);
    expect((await pamiec.odczytaj('orto:1:2:3'))?.aktualny).toBe(false);
    expect(await pamiec.odczytaj('brak')).toBeUndefined();
  });

  it('kolejność usuwania po przekroczeniu limitu = wzorzec ręczny', async () => {
    const { pamiec, magazyn, czas } = srodowisko(100);
    for (const [k, t] of [
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ] as const) {
      czas(t);
      await pamiec.zapisz(k, 'orto', k, 40);
      if (k === 'b') await pamiec.zapisz('b', 'orto', k, 40); // nadpisanie nie podwaja sumy
    }
    // a(40, uzyto 1) b(40, 2) → c(40) → 120 > 100: usuwamy a
    expect([...magazyn.wpisy.keys()].sort()).toEqual(['b', 'c']);
    czas(10);
    await pamiec.odczytaj('b'); // b użyty najpóźniej
    czas(11);
    await pamiec.zapisz('d', 'orto', 'd', 40); // usuwa c (uzyto 3), nie b (uzyto 10)
    expect([...magazyn.wpisy.keys()].sort()).toEqual(['b', 'd']);
  });

  it('odczyt tylko dotyka `uzyto` — nie przepisuje wpisu z danymi', async () => {
    const magazyn = utworzMagazynWPamieci();
    const wywolania: string[] = [];
    const sledzony = {
      ...magazyn,
      zapisz: (w: Parameters<typeof magazyn.zapisz>[0]) => {
        wywolania.push(`zapisz:${w.klucz}`);
        return magazyn.zapisz(w);
      },
      dotknij: (k: string, u: number) => {
        wywolania.push(`dotknij:${k}:${u}`);
        return magazyn.dotknij(k, u);
      },
    };
    const pamiec = utworzPamiec(sledzony, { teraz: () => 777 });
    await pamiec.zapisz('a', 'orto', { duze: 1 }, 10);
    wywolania.length = 0;
    const o = await pamiec.odczytaj('a');
    expect(wywolania).toEqual(['dotknij:a:777']);
    expect(o?.wpis.uzyto).toBe(777);
    expect(magazyn.wpisy.get('a')?.uzyto).toBe(777);
    wywolania.length = 0;
    expect(await pamiec.odczytaj('brak')).toBeUndefined();
    expect(wywolania).toEqual([]);
  });

  it('magazyn w pamięci: dotknij zmienia tylko uzyto; brak wpisu — nic', async () => {
    const m = utworzMagazynWPamieci();
    await m.zapisz({ klucz: 'k', rodzaj: 'plan', dane: 'd', rozmiar: 3, pobrano: 5, uzyto: 5 });
    await m.dotknij('k', 99);
    await m.dotknij('nie-ma', 1);
    expect(m.wpisy.get('k')).toEqual({
      klucz: 'k',
      rodzaj: 'plan',
      dane: 'd',
      rozmiar: 3,
      pobrano: 5,
      uzyto: 99,
    });
    expect(m.wpisy.has('nie-ma')).toBe(false);
  });

  it('wpis większy niż limit: niezapisany, bez trybu „bez zapisu”', async () => {
    const { pamiec, magazyn } = srodowisko(100);
    expect(await pamiec.zapisz('duzy', 'orto', 1, 101)).toBe(false);
    expect(pamiec.bezZapisu()).toBe(false);
    expect(magazyn.wpisy.size).toBe(0);
  });

  it('błąd kwoty: usunięcie najdawniej używanych i jedno ponowienie', async () => {
    const { pamiec, magazyn, czas } = srodowisko(1000, 100);
    czas(1);
    await pamiec.zapisz('a', 'orto', 1, 40);
    czas(2);
    await pamiec.zapisz('b', 'orto', 2, 40);
    czas(3);
    expect(await pamiec.zapisz('c', 'orto', 3, 40)).toBe(true);
    expect([...magazyn.wpisy.keys()]).toEqual(['c']);
    expect(pamiec.bezZapisu()).toBe(false);
  });

  it('błąd kwoty mimo ponowienia: tryb „bez zapisu” do `wlaczZapis`', async () => {
    const { pamiec, magazyn } = srodowisko(1000, 30);
    expect(await pamiec.zapisz('a', 'orto', 1, 40)).toBe(false);
    expect(pamiec.bezZapisu()).toBe(true);
    expect(await pamiec.zapisz('b', 'orto', 1, 10)).toBe(false); // nawet mały: tryb trwa
    expect(magazyn.wpisy.size).toBe(0);
    pamiec.wlaczZapis();
    expect(await pamiec.zapisz('b', 'orto', 1, 10)).toBe(true);
  });

  it('inny błąd magazynu: niezapisane, ale nie „bez zapisu”', async () => {
    const magazyn = {
      ...utworzMagazynWPamieci(),
      zapisz: () => Promise.resolve({ ok: false as const, blad: 'blad' as const }),
    };
    const pamiec = utworzPamiec(magazyn);
    expect(await pamiec.zapisz('a', 'orto', 1, 1)).toBe(false);
    expect(pamiec.bezZapisu()).toBe(false);
  });

  it('zmiana limitu i czyszczenie', async () => {
    const { pamiec, magazyn } = srodowisko(100);
    await pamiec.zapisz('a', 'orto', 1, 60);
    pamiec.ustawLimit(50);
    expect(await pamiec.zapisz('b', 'orto', 1, 60)).toBe(false);
    await pamiec.wyczysc();
    expect(magazyn.wpisy.size).toBe(0);
  });

  it('klucze constructor / __proto__ / toString są zwykłymi kluczami', async () => {
    const { pamiec } = srodowisko(1000);
    for (const k of ['constructor', '__proto__', 'toString']) {
      expect(await pamiec.odczytaj(k)).toBeUndefined();
      await pamiec.zapisz(k, 'plan' as RodzajDanych, k, 1);
      expect((await pamiec.odczytaj(k))?.wpis.dane).toBe(k);
    }
  });

  it('domyślny zegar i limit', async () => {
    const pamiec = utworzPamiec(utworzMagazynWPamieci());
    expect(await pamiec.zapisz('a', 'nmt', 1, 1)).toBe(true);
    expect((await pamiec.odczytaj('a'))?.aktualny).toBe(true);
  });
});
