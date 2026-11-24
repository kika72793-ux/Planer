import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { WERSJA_SCHEMATU } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const PLIKI = readdirSync(KATALOG).filter((n) => n.endsWith('.planer.json'));
const WZORCE = PLIKI.map((n) => readFileSync(KATALOG + n, 'utf8'));

/** Wszystkie ścieżki do wartości w dokumencie (tablice i obiekty). */
function sciezki(w: unknown, droga: (string | number)[] = []): (string | number)[][] {
  if (typeof w !== 'object' || w === null) return [droga];
  const dzieci = Object.keys(w).flatMap((k) =>
    sciezki((w as Record<string, unknown>)[k], [...droga, Array.isArray(w) ? Number(k) : k]),
  );
  return [droga, ...dzieci];
}

function ustaw(dok: unknown, droga: (string | number)[], wartosc: unknown): unknown {
  if (droga.length === 0) return wartosc;
  const kopia = structuredClone(dok) as Record<string | number, unknown>;
  let w = kopia;
  for (const k of droga.slice(0, -1)) w = w[k] as Record<string | number, unknown>;
  const ostatni = droga.at(-1) as string | number;
  if (wartosc === undefined) Reflect.deleteProperty(w, ostatni);
  else w[ostatni] = wartosc;
  return kopia;
}

describe('odporność wczytajTekst (E23-05)', () => {
  it('dowolny tekst daje Wynik, nigdy wyjątek (1 000 przypadków)', () => {
    fc.assert(
      fc.property(fc.string({ maxLength: 300 }), (t) => {
        expect(typeof wczytajTekst(t).ok).toBe('boolean');
      }),
      { numRuns: 1000 },
    );
  });

  it('dowolny JSON daje Wynik (1 000 przypadków)', () => {
    fc.assert(
      fc.property(fc.json(), (t) => {
        expect(typeof wczytajTekst(t).ok).toBe('boolean');
      }),
      { numRuns: 1000 },
    );
  });

  it('zmutowane wzorce (podmieniona, usunięta wartość, ucięty tekst) — Wynik, nigdy wyjątek', () => {
    const dokumenty = WZORCE.map((t) => JSON.parse(t) as unknown);
    fc.assert(
      fc.property(
        fc.nat(dokumenty.length - 1),
        fc.nat(),
        fc.oneof(
          fc.constant(undefined),
          fc.constant(null),
          fc.integer(),
          fc.double({ noNaN: false }),
          fc.string(),
          fc.array(fc.integer(), { maxLength: 3 }),
          fc.dictionary(fc.string({ maxLength: 4 }), fc.integer(), { maxKeys: 2 }),
        ),
        fc.nat(),
        (i, ktora, nowa, ciecie) => {
          const dok = dokumenty[i];
          const drogi = sciezki(dok);
          const zmieniony = ustaw(dok, drogi[ktora % drogi.length] ?? [], nowa);
          const tekst = JSON.stringify(zmieniony) ?? 'undefined';
          expect(typeof wczytajTekst(tekst).ok).toBe('boolean');
          expect(typeof wczytajTekst(tekst.slice(0, ciecie % (tekst.length + 1))).ok).toBe(
            'boolean',
          );
        },
      ),
      { numRuns: 1000 },
    );
  });
});

describe('wzorce starych formatów (ADR-006)', () => {
  it('dla każdej wersji v < WERSJA_SCHEMATU istnieje wzorzec z schemaVersion: v', () => {
    const wersje = new Set(
      WZORCE.map((t) => (JSON.parse(t) as { schemaVersion?: number }).schemaVersion ?? 0),
    );
    const brakujace = Array.from({ length: WERSJA_SCHEMATU }, (_, v) => v).filter(
      (v) => !wersje.has(v),
    );
    expect(brakujace).toEqual([]);
  });
});
