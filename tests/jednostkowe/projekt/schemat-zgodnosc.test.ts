import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { OperacjaSchemat, opiszBledy, ProjektSchemat } from '@/projekt/schemat';
import {
  OperacjaSchemat as OperacjaKlasyczna,
  opiszBledy as opiszBledyKlasyczne,
  ProjektSchemat as ProjektKlasyczny,
} from './pomocnicze/schematKlasyczny';

/**
 * E23-00 (ADR-050): schematy startowe działają na `zod/mini`; `pomocnicze/schematKlasyczny.ts` to
 * zamrożona kopia schematu sprzed przejścia (klasyczny `zod`). Wynik walidacji — powodzenie,
 * dane wyjściowe i pełna lista problemów (kod, ścieżka, komunikat) — ma być identyczny.
 */
const KATALOG = join(import.meta.dirname, '../../wzorcowe');
const WZORCE = readdirSync(KATALOG)
  .filter((n) => n.endsWith('.planer.json'))
  .sort()
  .map((n) => ({ nazwa: n, dane: JSON.parse(readFileSync(join(KATALOG, n), 'utf8')) as unknown }));

type Wartosc = unknown;

function porownajProjekt(dane: Wartosc) {
  const nowy = ProjektSchemat.safeParse(dane);
  const stary = ProjektKlasyczny.safeParse(dane);
  expect(nowy.success).toBe(stary.success);
  if (nowy.success && stary.success) {
    expect(nowy.data).toEqual(stary.data);
  } else if (!nowy.success && !stary.success) {
    expect(nowy.error.issues).toEqual(stary.error.issues);
    expect(opiszBledy(nowy.error)).toEqual(opiszBledyKlasyczne(stary.error));
  }
  return nowy.success;
}

function porownajOperacje(dane: Wartosc) {
  const nowa = OperacjaSchemat.safeParse(dane);
  const stara = OperacjaKlasyczna.safeParse(dane);
  expect(nowa.success).toBe(stara.success);
  if (nowa.success && stara.success) {
    expect(nowa.data).toEqual(stara.data);
  } else if (!nowa.success && !stara.success) {
    expect(nowa.error.issues).toEqual(stara.error.issues);
  }
}

const klon = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

type Sciezka = (string | number)[];

/** Wszystkie ścieżki do wartości (liści i węzłów) w dokumencie. */
function sciezki(x: Wartosc, p: Sciezka = [], wynik: Sciezka[] = []): Sciezka[] {
  wynik.push(p);
  if (Array.isArray(x)) x.forEach((e, i) => sciezki(e, [...p, i], wynik));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) sciezki(v, [...p, k], wynik);
  }
  return wynik;
}

function pobierz(x: Wartosc, p: Sciezka): Wartosc {
  return p.reduce<Wartosc>((a, k) => (a as Record<string | number, Wartosc>)[k], x);
}

const RODZAJE = [
  'usun',
  'ulamek',
  'tekst',
  'null',
  'tablica',
  'obiekt',
  'ujemna',
  'ogromna',
  'zero',
  'pusty',
  'dodatkowy',
  'proto',
  'duplikat',
] as const;
type Rodzaj = (typeof RODZAJE)[number];

/** Zwraca zmutowaną kopię (albo null, gdy mutacja nie ma zastosowania). */
function zmutuj(dane: Wartosc, p: Sciezka, rodzaj: Rodzaj): Wartosc | null {
  const kopia = klon(dane);
  if (p.length === 0) return rodzaj === 'null' ? null : rodzaj === 'tekst' ? 'x' : null;
  const rodzic = pobierz(kopia, p.slice(0, -1)) as Record<string | number, Wartosc>;
  const klucz = p[p.length - 1] as string | number;
  const stara = rodzic[klucz];
  switch (rodzic && rodzaj) {
    case 'usun':
      if (Array.isArray(rodzic)) rodzic.splice(Number(klucz), 1);
      else Reflect.deleteProperty(rodzic, klucz);
      return kopia;
    case 'ulamek':
      if (typeof stara !== 'number') return null;
      rodzic[klucz] = stara + 0.5;
      return kopia;
    case 'tekst':
      rodzic[klucz] = typeof stara === 'string' ? 123 : 'x';
      return kopia;
    case 'null':
      rodzic[klucz] = null;
      return kopia;
    case 'tablica':
      rodzic[klucz] = [];
      return kopia;
    case 'obiekt':
      rodzic[klucz] = {};
      return kopia;
    case 'ujemna':
      if (typeof stara !== 'number') return null;
      rodzic[klucz] = -Math.abs(stara) - 1;
      return kopia;
    case 'ogromna':
      if (typeof stara !== 'number') return null;
      rodzic[klucz] = 10 ** 15;
      return kopia;
    case 'zero':
      if (typeof stara !== 'number') return null;
      rodzic[klucz] = 0;
      return kopia;
    case 'pusty':
      if (typeof stara !== 'string') return null;
      rodzic[klucz] = '';
      return kopia;
    case 'dodatkowy':
      if (!stara || typeof stara !== 'object' || Array.isArray(stara)) return null;
      (stara as Record<string, Wartosc>)['nieznane'] = 1;
      return kopia;
    case 'proto':
      if (!stara || typeof stara !== 'object' || Array.isArray(stara)) return null;
      // JSON.parse tworzy własny klucz „__proto__” (zwykłe przypisanie zmieniłoby prototyp).
      rodzic[klucz] = Object.assign(JSON.parse('{"__proto__":{"polluted":true}}') as object, stara);
      return kopia;
    case 'duplikat':
      if (!Array.isArray(rodzic) || rodzic.length === 0) return null;
      rodzic.push(klon(rodzic[Number(klucz)]));
      return kopia;
    default:
      return null;
  }
}

describe('E23-00: zod/mini daje te same wyniki i komunikaty co klasyczny zod', () => {
  it('kontrola: zbiór wzorców jest niepusty, a nowe schematy dają polskie komunikaty', () => {
    expect(WZORCE.length).toBeGreaterThan(50);
    const wynik = ProjektSchemat.safeParse({ schemaVersion: 'x' });
    expect(wynik.success).toBe(false);
    if (!wynik.success) {
      expect(opiszBledy(wynik.error).join('\n')).toMatch(/Nieprawidłow|Wymagane|Oczekiwano/);
    }
  });

  it.each(WZORCE.map((w) => [w.nazwa, w.dane] as const))('wzorzec %s', (_nazwa, dane) => {
    porownajProjekt(dane);
    // Operacje z historii tego samego pliku.
    const historia = (dane as { history?: { op?: unknown }[] }).history;
    if (Array.isArray(historia)) for (const w of historia) porownajOperacje(w.op);
  });

  it('wzorce w bieżącym schemacie (co najmniej 30) przechodzą walidację', () => {
    expect(WZORCE.filter((w) => porownajProjekt(w.dane)).length).toBeGreaterThanOrEqual(30);
  });

  it('500 losowych mutacji projektu: wynik i komunikaty identyczne', () => {
    const poprawne = WZORCE.filter((w) => ProjektSchemat.safeParse(w.dane).success);
    expect(poprawne.length).toBeGreaterThan(0);
    let zastosowane = 0;
    let odrzucone = 0;
    fc.assert(
      fc.property(
        fc.nat(poprawne.length - 1),
        fc.nat(1_000_000),
        fc.constantFrom(...RODZAJE),
        (w, losowa, rodzaj) => {
          const dane = (poprawne[w] as (typeof poprawne)[number]).dane;
          const lista = sciezki(dane);
          const zmutowane = zmutuj(dane, lista[losowa % lista.length] as Sciezka, rodzaj);
          if (zmutowane === null) return;
          zastosowane++;
          if (!porownajProjekt(zmutowane)) odrzucone++;
        },
      ),
      { numRuns: 500, seed: 20_261_118 },
    );
    expect(zastosowane).toBeGreaterThanOrEqual(200);
    // Mutacje faktycznie psują dane (inaczej test niczego nie sprawdza).
    expect(odrzucone).toBeGreaterThanOrEqual(100);
  });

  it('300 losowych mutacji operacji z historii: wynik i komunikaty identyczne', () => {
    const operacje = WZORCE.flatMap((w) => {
      const h = (w.dane as { history?: { op?: unknown }[] }).history;
      return Array.isArray(h) ? h.map((x) => x.op) : [];
    });
    expect(operacje.length).toBeGreaterThan(20);
    let zastosowane = 0;
    fc.assert(
      fc.property(
        fc.nat(operacje.length - 1),
        fc.nat(1_000_000),
        fc.constantFrom(...RODZAJE),
        (o, losowa, rodzaj) => {
          const dane = operacje[o];
          const lista = sciezki(dane);
          const zmutowane = zmutuj(dane, lista[losowa % lista.length] as Sciezka, rodzaj);
          if (zmutowane === null) return;
          zastosowane++;
          porownajOperacje(zmutowane);
        },
      ),
      { numRuns: 300, seed: 20_261_119 },
    );
    expect(zastosowane).toBeGreaterThanOrEqual(100);
  });

  it('operacja zbiorcza i atrybuty: te same wyniki', () => {
    for (const op of [
      { type: 'batch', ops: [] },
      { type: 'batch', ops: [{ type: 'batch', ops: [] }] },
      { type: 'setAttributes', id: 'a', attributes: {} },
      { type: 'setAttributes', id: 'a', attributes: { parking: true } },
      { type: 'setAttributes', id: 'a', attributes: { kind: 'x' } },
      { type: 'nieznana' },
      { type: 'move', id: 'a', to: [1.5, 2] },
      null,
      42,
    ]) {
      porownajOperacje(op);
    }
  });
});
