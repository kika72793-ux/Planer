import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { KatalogGotowcowSchemat, type KatalogGotowcow } from '@/gotowce/katalog';
import {
  KreatorSchemat,
  MAKS_PROPOZYCJI_KREATORA,
  UWAGA_BEZ_STAWKI,
  dobierzUklady,
  powierzchniaMaksymalnaMm2,
  wczytajKreator,
  type Kreator,
  type OdpowiedziKreatora,
} from '@/gotowce/kreator';

/*
 * E14-03a — logika doboru w kreatorze. Oczekiwane wyniki: `tests/wzorcowe/kreator.gotowce.json`
 * liczone niezależnym skryptem `tests/wzorcowe/kreator-licz.py` (bez kodu aplikacji).
 */

const plik = (s: string) => fileURLToPath(new URL(s, import.meta.url));
interface Przypadek {
  nazwa: string;
  odpowiedzi: OdpowiedziKreatora;
  dzialka: { boundary: [number, number][]; road: { edge: number } } | null;
  oczekiwane: { id: string[]; uwagi: string[]; powMaxMm2: number | null };
}
const wzorzec = JSON.parse(readFileSync(plik('../../wzorcowe/kreator.gotowce.json'), 'utf8')) as {
  katalog: unknown[];
  kreator: unknown;
  przypadki: Przypadek[];
};
const kreator: Kreator = KreatorSchemat.parse(wzorzec.kreator);
const katalogTestowy = { uklady: wzorzec.katalog } as unknown as Pick<KatalogGotowcow, 'uklady'>;
const projektZ = (d: Przypadek['dzialka']) =>
  d === null ? null : ({ site: { source: 'manual', ...d } } as never);

describe('tabela odpowiedzi → 3 układy (rachunek niezależny)', () => {
  it('jest 8 przypadków', () => expect(wzorzec.przypadki).toHaveLength(8));
  for (const p of wzorzec.przypadki) {
    it(p.nazwa, () => {
      const w = dobierzUklady(katalogTestowy, kreator, p.odpowiedzi, projektZ(p.dzialka));
      expect(w.propozycje.map((x) => x.id)).toEqual(p.oczekiwane.id);
      expect(w.uwagi).toEqual(p.oczekiwane.uwagi);
      expect(w.powMaxMm2).toBe(p.oczekiwane.powMaxMm2);
      expect(w.propozycje.length).toBeLessThanOrEqual(MAKS_PROPOZYCJI_KREATORA);
      expect(new Set(w.propozycje.map((x) => x.id)).size).toBe(w.propozycje.length);
      for (const x of w.propozycje) expect(x.dlaczego).toMatch(/\S/);
    });
  }
  it('„nic nie pasuje” pokazuje, czego brakuje; „wszystko pasuje” — nic', () => {
    const [pasuje, nic] = wzorzec.przypadki as [Przypadek, Przypadek];
    const a = dobierzUklady(katalogTestowy, kreator, pasuje.odpowiedzi, null);
    expect(a.propozycje[0]?.niespelnia).toEqual([]);
    expect(a.propozycje[0]?.dlaczego).toContain('Spełnia wszystkie');
    const b = dobierzUklady(katalogTestowy, kreator, nic.odpowiedzi, null);
    expect(b.propozycje.every((x) => x.niespelnia.length > 0)).toBe(true);
    expect(b.propozycje[0]?.dlaczego).toContain('Nie spełnia:');
  });
  it('działka za wąska: układy, które się nie mieszczą, nie trafiają do wyniku', () => {
    const p = wzorzec.przypadki[4] as Przypadek;
    const w = dobierzUklady(katalogTestowy, kreator, p.odpowiedzi, projektZ(p.dzialka));
    expect(w.propozycje.every((x) => x.miesciSieNaDzialce === true)).toBe(true);
    expect(w.propozycje.some((x) => x.id.startsWith('e'))).toBe(false);
  });
});

describe('budżet z kosztu 1 m² użytkownika (BigInt)', () => {
  it('500 000,00 zł przy 5 000,00 zł/m² → 100 000 000 mm²', () => {
    expect(powierzchniaMaksymalnaMm2(50_000_000, 500_000)).toBe(100_000_000);
  });
  it('granica ±1 gr: kwota i stawka', () => {
    expect(powierzchniaMaksymalnaMm2(49_999_999, 500_000)).toBe(99_999_998);
    expect(powierzchniaMaksymalnaMm2(50_000_001, 500_000)).toBe(100_000_002);
    // 5·10¹³ / 500 001 = 99 999 800,0004… → w dół; / 499 999 = 100 000 200,0004… → w dół
    expect(powierzchniaMaksymalnaMm2(50_000_000, 500_001)).toBe(99_999_800);
    expect(powierzchniaMaksymalnaMm2(50_000_000, 499_999)).toBe(100_000_200);
  });
  it('brak kwoty, stawki, stawka 0, liczby niecałkowite i ujemne → null', () => {
    for (const [k, s] of [
      [undefined, 500_000],
      [50_000_000, undefined],
      [50_000_000, 0],
      [50_000_000, -1],
      [-1, 500_000],
      [50_000_000.5, 500_000],
      [Number.NaN, 500_000],
    ] as [number | undefined, number | undefined][])
      expect(powierzchniaMaksymalnaMm2(k, s)).toBeNull();
  });
  it('duże liczby nie tracą dokładności ani nie przekraczają zakresu bezpiecznego', () => {
    // 9 007 199 254 740 991 gr · 10⁶ / 3 gr — wynik dokładny dałby > 2⁵³, więc przycięcie
    expect(powierzchniaMaksymalnaMm2(Number.MAX_SAFE_INTEGER, 3)).toBe(Number.MAX_SAFE_INTEGER);
    expect(powierzchniaMaksymalnaMm2(0, 3)).toBe(0);
  });
  it('kwota bez stawki: uwaga i brak filtrowania; sama stawka — bez uwagi', () => {
    const a = dobierzUklady(katalogTestowy, kreator, { kwotaGr: 1 }, null);
    expect(a.uwagi).toEqual([UWAGA_BEZ_STAWKI]);
    expect(a.propozycje[0]?.kryteria).toBe(0);
    const b = dobierzUklady(katalogTestowy, kreator, { stawkaGrZaM2: 500_000 }, null);
    expect(b.uwagi).toEqual([]);
  });
});

describe('odpowiedzi jako rekord (wartoscRekordu)', () => {
  const zKluczami = (id: string): Kreator =>
    KreatorSchemat.parse({
      ...kreator,
      pytania: [
        {
          id,
          tresc: 'Pytanie',
          rodzaj: 'wybor',
          opcje: [
            { id: 'a', etykieta: 'A', kryteria: { rodzaje: ['poddasze'] } },
            { id: 'b', etykieta: 'B', kryteria: {} },
          ],
        },
      ],
    });
  for (const klucz of ['constructor', 'tostring']) {
    it(`pytanie o id „${klucz}” bez odpowiedzi nie bierze wartości z prototypu`, () => {
      const w = dobierzUklady(katalogTestowy, zKluczami(klucz), { wybory: {} }, null);
      expect(w.propozycje[0]?.kryteria).toBe(0);
    });
  }
  it('własny klucz „constructor” działa, „__proto__” z JSON-a nie psuje wyniku', () => {
    const k = zKluczami('constructor');
    const w = dobierzUklady(katalogTestowy, k, { wybory: { constructor: 'a' } }, null);
    expect(w.propozycje[0]?.kryteria).toBe(1);
    const obcy = JSON.parse('{"__proto__":"a"}') as Record<string, string>;
    expect(dobierzUklady(katalogTestowy, k, { wybory: obcy }, null).propozycje[0]?.kryteria).toBe(
      0,
    );
  });
  it('nieznana opcja jest pomijana; odpowiedzi nie są zmieniane', () => {
    const wybory = Object.freeze({ osoby: 'nie-ma', kondygnacje: 'parter' });
    const odp = Object.freeze({ wybory });
    const w = dobierzUklady(katalogTestowy, kreator, odp, null);
    expect(w.propozycje[0]?.kryteria).toBe(1);
    expect(odp).toEqual({ wybory: { osoby: 'nie-ma', kondygnacje: 'parter' } });
  });
});

describe('schemat kreatora', () => {
  const pytanie = (id: string, extra: object = {}) => ({
    id,
    tresc: 'Treść',
    rodzaj: 'wybor',
    opcje: [
      { id: 'a', etykieta: 'A', kryteria: {} },
      { id: 'b', etykieta: 'B', kryteria: {} },
    ],
    ...extra,
  });
  const baza = { id: 'kreator-domu', wersja: '1.0.0', zweryfikowane: false };
  const ok = (pytania: unknown[]) => KreatorSchemat.safeParse({ ...baza, pytania }).success;
  it('przyjmuje poprawne dane', () => expect(ok([pytanie('p1'), pytanie('p2')])).toBe(true));
  it('odrzuca: 7 pytań, powtórzone id, wybór bez opcji, kwota z opcjami, dwie kwoty', () => {
    expect(ok(Array.from({ length: 7 }, (_, i) => pytanie(`p${i}`)))).toBe(false);
    expect(ok([pytanie('p1'), pytanie('p1')])).toBe(false);
    expect(ok([pytanie('p1', { opcje: undefined })])).toBe(false);
    expect(ok([pytanie('p1', { rodzaj: 'kwota' })])).toBe(false);
    const kwota = (id: string) => ({ id, tresc: 'Kwota', rodzaj: 'kwota' });
    expect(ok([kwota('k1')])).toBe(true);
    expect(ok([kwota('k1'), kwota('k2')])).toBe(false);
  });
  it('odrzuca zdublowane opcje, pomyłkę min > max i nieznane pola', () => {
    const dubel = pytanie('p1', {
      opcje: [
        { id: 'a', etykieta: 'A', kryteria: {} },
        { id: 'a', etykieta: 'B', kryteria: {} },
      ],
    });
    expect(ok([dubel])).toBe(false);
    const odwrotnie = pytanie('p1', {
      opcje: [
        { id: 'a', etykieta: 'A', kryteria: { powMinMm2: 10, powMaxMm2: 5 } },
        { id: 'b', etykieta: 'B', kryteria: {} },
      ],
    });
    expect(ok([odwrotnie])).toBe(false);
    expect(KreatorSchemat.safeParse({ ...baza, pytania: [pytanie('p1')], x: 1 }).success).toBe(
      false,
    );
    expect(
      KreatorSchemat.safeParse({ ...baza, zweryfikowane: true, pytania: [pytanie('p1')] }).success,
    ).toBe(false);
  });
  it('wczytajKreator czyta źródło i waliduje', async () => {
    expect((await wczytajKreator(async () => ({ default: wzorzec.kreator }))).id).toBe(
      'kreator-domu',
    );
    await expect(wczytajKreator(async () => ({ default: {} }))).rejects.toThrow();
  });
});

describe('katalog 24 układów', () => {
  const katalog = KatalogGotowcowSchemat.parse(
    JSON.parse(readFileSync(plik('../../../dane/gotowce/katalog.json'), 'utf8')),
  );
  const dzialka = projektZ({
    boundary: [
      [0, 0],
      [40000, 0],
      [25000, 20000],
      [0, 20000],
    ],
    road: { edge: 0 },
  });
  const wybory = kreator.pytania
    .filter((p) => p.rodzaj === 'wybor')
    .map((p) => [p.id, ['', ...(p.opcje ?? []).map((o) => o.id)]] as const);
  const kombinacje = wybory.reduce<Record<string, string>[]>(
    (acc, [id, opcje]) => acc.flatMap((a) => opcje.map((o) => (o === '' ? a : { ...a, [id]: o }))),
    [{}],
  );

  it('katalog ma 24 układy; każda kombinacja odpowiedzi daje 3 różne układy z „dlaczego”', () => {
    expect(katalog.uklady.length).toBeGreaterThanOrEqual(24);
    const ids = new Set(katalog.uklady.map((u) => u.id));
    expect(kombinacje.length).toBeGreaterThan(500);
    for (const plan of [null, dzialka]) {
      for (const k of kombinacje) {
        const w = dobierzUklady(
          katalog,
          kreator,
          { wybory: k, kwotaGr: 50_000_000, stawkaGrZaM2: 500_000 },
          plan,
        );
        expect(w.propozycje).toHaveLength(3);
        expect(new Set(w.propozycje.map((x) => x.id)).size).toBe(3);
        for (const x of w.propozycje) {
          expect(ids.has(x.id)).toBe(true);
          expect(x.dlaczego).toMatch(/\S/);
        }
      }
    }
  });

  it('dobór 24 układów z działką < 50 ms (rozgrzewka 3, najlepszy z 15)', () => {
    const odp = { wybory: { osoby: 'trzy', kondygnacje: 'parter' } };
    const przebieg = () => dobierzUklady(katalog, kreator, odp, dzialka);
    for (let i = 0; i < 3; i++) przebieg();
    let min = Infinity;
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      przebieg();
      min = Math.min(min, performance.now() - t);
    }
    expect(min).toBeLessThan(50);
  });
});

describe('bez cen i przepisów w kodzie kreatora', () => {
  it('kreator.ts nie zawiera kwot w złotych, paragrafów ani aktów', () => {
    const tekst = readFileSync(plik('../../../src/gotowce/kreator.ts'), 'utf8');
    expect(tekst).not.toMatch(/§|Dz\.\s?U\.|PLN|\d\s?zł/);
  });
});
