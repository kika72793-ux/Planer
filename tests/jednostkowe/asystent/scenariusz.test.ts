import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { najdluzszaSciezka, sprawdzScenariusz } from '@/asystent/graf';
import {
  KrokSchemat,
  ScenariuszSchemat,
  mapaKrokow,
  odczytajScenariusz,
  wczytajScenariusz,
} from '@/asystent/scenariusz';

const KAT = 'tests/wzorcowe/scenariusze-fikcyjne/';
const OPC = { pytaniaKreatora: 6 };
const wczytaj = (n: string): unknown => JSON.parse(readFileSync(`${KAT}${n}.json`, 'utf8'));
const bledy = (n: string): string => {
  const w = odczytajScenariusz(wczytaj(n), OPC);
  return w.ok ? '' : w.blad.join('\n');
};
const poprawny = ScenariuszSchemat.parse(wczytaj('poprawny'));

describe('scenariusze fikcyjne', () => {
  it('poprawny przechodzi, a graniczne ścieżki 10 pytań też', () => {
    for (const n of ['poprawny', 'lancuch-10', 'kreator-4-plus-6']) {
      expect(odczytajScenariusz(wczytaj(n), OPC).ok, n).toBe(true);
    }
  });
  const oczekiwane: [string, string][] = [
    ['blad-cykl', 'cykl'],
    ['blad-nieosiagalny', 'nieosiągalny ze startu: sierota'],
    ['blad-brak-konca', 'brak kroku „koniec”'],
    ['blad-nastepny-nieistniejacy', 'nie istnieje: nie-ma'],
    ['blad-martwy-koniec', 'martwy koniec'],
    ['lancuch-11-za-dlugi', 'ma 11 pytań'],
    ['kreator-5-plus-6', 'ma 11 pytań'],
    ['blad-wybor-1-opcja', 'opcje'],
    ['blad-duplikat-id', 'duplikat id kroku: a'],
    ['blad-nieznana-akcja', 'akcja'],
    ['blad-nieznany-warunek', 'pomin'],
    ['blad-nieznany-rodzaj', 'rodzaj'],
    ['blad-tresc-201', 'tresc'],
    ['blad-id-wielka-litera', 'id'],
    ['blad-koniec-z-opcjami', 'krok „koniec” nie ma opcji'],
    ['blad-start-nieistniejacy', 'start wskazuje nieistniejący krok: gdzie'],
  ];
  it.each(oczekiwane)('%s odrzucony z komunikatem', (n, tekst) => {
    expect(bledy(n)).toContain(tekst);
  });
  it('każdy błędny plik jest objęty tabelą oczekiwań', () => {
    const wszystkie = readdirSync(KAT)
      .map((p) => p.replace('.json', ''))
      .filter((p) => p.startsWith('blad-') || p.includes('za-dlugi') || p === 'kreator-5-plus-6');
    expect(wszystkie.sort()).toEqual(oczekiwane.map(([n]) => n).sort());
  });
});

describe('najdłuższa ścieżka = niezależny skrypt Python', () => {
  const wzorzec = (
    JSON.parse(readFileSync('tests/wzorcowe/asystent.sciezki.json', 'utf8')) as {
      dlugosci: Record<string, number | null>;
    }
  ).dlugosci;
  it('zgodność dla scenariuszy zgodnych ze schematem', () => {
    let sprawdzone = 0;
    for (const [n, oczekiwana] of Object.entries(wzorzec)) {
      const p = ScenariuszSchemat.safeParse(wczytaj(n));
      if (!p.success) continue;
      expect(najdluzszaSciezka(p.data, OPC), n).toBe(oczekiwana);
      sprawdzone++;
    }
    expect(sprawdzone).toBeGreaterThanOrEqual(10);
    expect(wzorzec['poprawny']).toBe(10);
  });
});

describe('granice schematu', () => {
  const krok = (nad: Record<string, unknown>) => ({
    id: 'a',
    rodzaj: 'dzialka',
    tresc: 'x',
    nastepny: 'b',
    ...nad,
  });
  const opcje = (n: number, nad: Record<string, unknown> = {}) =>
    Array.from({ length: n }, (_, i) => ({ id: `o${String(i)}`, etykieta: 'E', ...nad }));
  it('tresc 200 / 201, etykieta 80 / 81, opcje 6 / 7, pojęcia 5 / 6', () => {
    expect(KrokSchemat.safeParse(krok({ tresc: 'x'.repeat(200) })).success).toBe(true);
    expect(KrokSchemat.safeParse(krok({ tresc: 'x'.repeat(201) })).success).toBe(false);
    expect(KrokSchemat.safeParse(krok({ tresc: '' })).success).toBe(false);
    const e = (d: number) => ({ rodzaj: 'wybor', opcje: opcje(2, { etykieta: 'e'.repeat(d) }) });
    expect(KrokSchemat.safeParse(krok(e(80))).success).toBe(true);
    expect(KrokSchemat.safeParse(krok(e(81))).success).toBe(false);
    expect(KrokSchemat.safeParse(krok({ opcje: opcje(6) })).success).toBe(true);
    expect(KrokSchemat.safeParse(krok({ opcje: opcje(7) })).success).toBe(false);
    expect(KrokSchemat.safeParse(krok({ opcje: opcje(1) })).success).toBe(false);
    expect(KrokSchemat.safeParse(krok({ pojecia: ['a', 'b', 'c', 'd', 'e'] })).success).toBe(true);
    expect(KrokSchemat.safeParse(krok({ pojecia: ['a', 'b', 'c', 'd', 'e', 'f'] })).success).toBe(
      false,
    );
    expect(
      KrokSchemat.safeParse(krok({ opcje: opcje(2, { opis: 'o'.repeat(201) }) })).success,
    ).toBe(false);
    expect(KrokSchemat.safeParse(krok({ pomoc: 'p'.repeat(401) })).success).toBe(false);
  });
  it('zweryfikowane musi być false, nieznane pole odrzucone', () => {
    expect(ScenariuszSchemat.safeParse({ ...poprawny, zweryfikowane: true }).success).toBe(false);
    expect(ScenariuszSchemat.safeParse({ ...poprawny, dodatkowe: 1 }).success).toBe(false);
    expect(ScenariuszSchemat.safeParse({ ...poprawny, wersja: '1.0' }).success).toBe(false);
    expect(ScenariuszSchemat.safeParse(null).success).toBe(false);
  });
});

describe('graf — przypadki szczególne', () => {
  it('mapaKrokow przy duplikacie zachowuje pierwszy krok', () => {
    const pierwszy = poprawny.kroki[0];
    if (pierwszy === undefined) throw new Error('brak kroku');
    const s = { ...poprawny, kroki: [...poprawny.kroki, { ...pierwszy, tresc: 'inny' }] };
    expect(mapaKrokow(s).get(pierwszy.id)?.tresc).toBe(pierwszy.tresc);
  });
  it('id kroku constructor / __proto__ / toString: brak kroku, nie wyjątek', () => {
    const m = mapaKrokow(poprawny);
    for (const id of ['constructor', '__proto__', 'toString']) expect(m.get(id)).toBeUndefined();
    const s = {
      ...poprawny,
      kroki: poprawny.kroki.map((k) => (k.id === 'droga' ? { ...k, nastepny: 'constructor' } : k)),
    };
    expect(sprawdzScenariusz(s, OPC).join()).toContain('nie istnieje: constructor');
    expect(najdluzszaSciezka(s, OPC)).toBeNull();
  });
  it('krok o id constructor działa jak zwykły', () => {
    const s = {
      ...poprawny,
      kroki: poprawny.kroki
        .map((k) => (k.id === 'droga' ? { ...k, id: 'constructor' } : k))
        .map((k) => (k.nastepny === 'droga' ? { ...k, nastepny: 'constructor' } : k)),
    };
    const s2 = {
      ...s,
      kroki: s.kroki.map((k) => ({
        ...k,
        opcje: k.opcje?.map((o) =>
          o.nastepny === 'droga' ? { ...o, nastepny: 'constructor' } : o,
        ),
      })),
    };
    expect(sprawdzScenariusz(s2, OPC)).toEqual([]);
  });
  it('duplikat id opcji i opcja bez następnego kroku', () => {
    const s = {
      ...poprawny,
      kroki: poprawny.kroki.map((k) =>
        k.id === 'start'
          ? {
              ...k,
              opcje: [
                { id: 'x', etykieta: 'A', nastepny: 'dzialka' },
                { id: 'x', etykieta: 'B' },
              ],
            }
          : k,
      ),
    };
    const t = sprawdzScenariusz(s, OPC).join('\n');
    expect(t).toContain('duplikat id opcji x');
    expect(t).toContain('opcja x nie ma następnego kroku');
  });
  it('opcja bez następnego bierze następny kroku; wybór bez opcji; brak drogi do końca', () => {
    const baza = { ...poprawny, kroki: [...poprawny.kroki] };
    const bezOpcji = {
      ...baza,
      kroki: baza.kroki.map((k) => (k.id === 'start' ? { ...k, opcje: undefined } : k)),
    };
    expect(sprawdzScenariusz(bezOpcji, OPC).join()).toContain('wybór bez opcji');
    const pulapka = {
      ...baza,
      kroki: [
        ...baza.kroki.map((k) => (k.id === 'uklad' ? { ...k, nastepny: 'wir' } : k)),
        {
          id: 'wir',
          rodzaj: 'wybor' as const,
          tresc: 'x',
          nastepny: 'wir2',
          opcje: [
            { id: 'a', etykieta: 'A' },
            { id: 'b', etykieta: 'B' },
          ],
        },
        { id: 'wir2', rodzaj: 'droga' as const, tresc: 'x', nastepny: 'wir' },
      ],
    };
    const t = sprawdzScenariusz(pulapka, OPC).join('\n');
    expect(t).toContain('z kroku wir nie da się dojść do końca');
    expect(t).toContain('cykl');
  });
  it('najdluzszaSciezka: null przy nieistniejącym starcie', () => {
    expect(najdluzszaSciezka({ ...poprawny, start: 'gdzie' }, OPC)).toBeNull();
  });
});

describe('wczytajScenariusz (źródło wstrzyknięte)', () => {
  it('zwykłe źródło i opakowanie default', async () => {
    expect((await wczytajScenariusz(() => Promise.resolve(poprawny), OPC)).ok).toBe(true);
    expect((await wczytajScenariusz(() => Promise.resolve({ default: poprawny }), OPC)).ok).toBe(
      true,
    );
  });
  it('błąd źródła, śmieci i błędny graf → Wynik, nie wyjątek', async () => {
    const a = await wczytajScenariusz(() => Promise.reject(new Error('x')), OPC);
    expect(a.ok).toBe(false);
    expect((await wczytajScenariusz(() => Promise.resolve(42), OPC)).ok).toBe(false);
    expect((await wczytajScenariusz(() => Promise.resolve(null), OPC)).ok).toBe(false);
    expect((await wczytajScenariusz(() => Promise.resolve({ kroki: [] }), OPC)).ok).toBe(false);
    expect((await wczytajScenariusz(() => Promise.resolve({ default: 1 }), OPC)).ok).toBe(false);
    const b = await wczytajScenariusz(() => Promise.resolve(wczytaj('blad-cykl')), OPC);
    expect(b.ok).toBe(false);
  });
});
