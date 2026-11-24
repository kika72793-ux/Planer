import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bledyWskaznikow,
  BRAK_WSKAZNIKA,
  kosztStanu,
  oczekiwanyKoszt,
  porownajZeWskaznikiem,
  przyczynaBrakuPorownania,
  schematStanowBudowy,
  schematWskaznika,
  schematWskaznikow,
  wczytajWskazniki,
  type Wskaznik,
} from '@/koszty/wskazniki';
import { KATALOG_WZORCOW } from './pomocnicze';

const czytajDane = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../${sciezka}`, import.meta.url), 'utf8'));
const proces = () =>
  (czytajDane('dane/budowa/proces.json') as { etapy: { id: string }[] }).etapy.map((e) => e.id);
const stany = () => schematStanowBudowy.parse(czytajDane('dane/ceny/stany-budowy.json'));
const fikcyjne = () =>
  schematWskaznikow.parse(
    JSON.parse(readFileSync(`${KATALOG_WZORCOW}wskazniki-fikcyjne.json`, 'utf8')),
  );
const DZIEN = '2026-11-23';
const zrodlo = { opis: 'Test', url: 'https://example.org/a', dostep: '2026-11-01' };
const wsk = (nad: Partial<Wskaznik> = {}): Wskaznik => ({
  id: 'w',
  stan: 'sso',
  grNaM2: 500_000,
  podstawa: 'uzytkowa',
  data: '2026-06-01',
  zrodlo,
  ...nad,
});

describe('dane produkcyjne wskaźników', () => {
  it('są puste, ze wpisem doUzupelnienia, i spójne', () => {
    const w = schematWskaznikow.parse(czytajDane('dane/ceny/wskazniki.json'));
    expect(w.wskazniki).toEqual([]);
    expect(w.doUzupelnienia.length).toBeGreaterThan(0);
    expect(bledyWskaznikow(w, stany(), proces())).toEqual([]);
  });

  it('stany: status do-recenzji, rozłączne etapy istniejące w procesie, opis o podziale umownym', () => {
    const s = stany();
    expect(s.status).toBe('do-recenzji');
    expect(s.opis).toContain('Podział umowny, banki i wykonawcy mogą liczyć inaczej');
    expect(s.stany.map((x) => x.id)).toEqual(['sso', 'ssz', 'deweloperski']);
    const wszystkie = s.stany.flatMap((x) => x.etapy);
    expect(new Set(wszystkie).size).toBe(wszystkie.length);
    for (const e of wszystkie) expect(proces()).toContain(e);
  });

  it('wczytajWskazniki: produkcyjne i fikcyjne przechodzą, zepsute źródło zwraca porażkę', async () => {
    const ok = await wczytajWskazniki(
      async () => czytajDane('dane/ceny/wskazniki.json'),
      async () => ({ default: czytajDane('dane/ceny/stany-budowy.json') }),
      proces(),
    );
    expect(ok.ok).toBe(true);
    const zle = await wczytajWskazniki(
      () => Promise.reject(new Error('x')),
      async () => ({}),
    );
    expect(zle).toEqual({ ok: false, blad: ['Nie udało się wczytać: wskaźniki.'] });
    const zle2 = await wczytajWskazniki(
      async () => czytajDane('dane/ceny/wskazniki.json'),
      () => Promise.reject(new Error('x')),
    );
    expect(zle2.ok).toBe(false);
    const zleDane = await wczytajWskazniki(
      async () => ({ wersja: 1 }),
      async () => czytajDane('dane/ceny/stany-budowy.json'),
    );
    expect(zleDane.ok).toBe(false);
    const zleStany = await wczytajWskazniki(
      async () => czytajDane('dane/ceny/wskazniki.json'),
      async () => ({ wersja: 1 }),
    );
    expect(zleStany.ok).toBe(false);
  });
});

describe('schemat wskaźnika', () => {
  it('fikcyjne dane przechodzą', () => {
    expect(fikcyjne().wskazniki).toHaveLength(3);
  });
  it.each([
    ['bez źródła', { zrodlo: undefined }],
    ['url http', { zrodlo: { ...zrodlo, url: 'http://example.org' } }],
    ['bez daty', { data: undefined }],
    ['zła data', { data: '2026-13-01' }],
    ['grNaM2 0', { grNaM2: 0 }],
    ['grNaM2 ułamek', { grNaM2: 1.5 }],
    ['zła podstawa', { podstawa: 'brutto' }],
    ['nieznane pole', { x: 1 }],
  ])('odrzuca: %s', (_n, zmiana) => {
    expect(schematWskaznika.safeParse({ ...wsk(), ...zmiana }).success).toBe(false);
  });
});

describe('spójność', () => {
  const dane = (ws: Wskaznik[]) => ({ wersja: '0.0.1', wskazniki: ws, doUzupelnienia: [] });
  it('wykrywa powtórzenia, nieznany stan, wspólne i nieznane etapy', () => {
    const s = schematStanowBudowy.parse({
      wersja: '0.0.1',
      status: 'do-recenzji',
      opis: 'x',
      stany: [
        { id: 'a', nazwa: 'A', etapy: ['e1', 'e2'] },
        { id: 'a', nazwa: 'A', etapy: ['e2', 'e9'] },
      ],
    });
    const b = bledyWskaznikow(dane([wsk(), wsk({ stan: 'b' })]), s, ['e1', 'e2']);
    expect(b).toEqual([
      'Powtórzony stan „a”.',
      'Etap „e2” jest w stanach „a” i „a” (mają być rozłączne).',
      'Stan „a”: nieznany etap procesu „e9”.',
      'Wskaźnik „w”: nieznany stan „sso”.',
      'Powtórzony wskaźnik „w”.',
      'Wskaźnik „w”: nieznany stan „b”.',
    ]);
  });
  it('wczytajWskazniki zwraca błędy spójności', async () => {
    const r = await wczytajWskazniki(
      async () => dane([wsk({ stan: 'nieznany' })]),
      async () => czytajDane('dane/ceny/stany-budowy.json'),
    );
    expect(r).toEqual({ ok: false, blad: ['Wskaźnik „w”: nieznany stan „nieznany”.'] });
  });
});

describe('kosztStanu', () => {
  const budzet = {
    etapy: [
      { etap: 'stan-zero', plan: { kwotaGr: 100, zrodlo: 'reczny' as const }, wydatkiGr: 90 },
      { etap: 'dach', plan: { kwotaGr: 250, zrodlo: 'kosztorys' as const }, wydatkiGr: 300 },
      { etap: 'instalacje', plan: null, wydatkiGr: 7 },
      { etap: 'elewacja', plan: { kwotaGr: 999, zrodlo: 'reczny' as const }, wydatkiGr: 1 },
    ],
  } as never;
  it('sumuje plan lub wydatki etapów stanu', () => {
    expect(kosztStanu(budzet, stany(), 'sso')).toBe(350);
    expect(kosztStanu(budzet, stany(), 'sso', 'wydatki')).toBe(390);
    expect(kosztStanu(budzet, stany(), 'deweloperski', 'wydatki')).toBe(7);
  });
  it('null: nieznany stan, brak danych etapów, przekroczenie zakresu', () => {
    expect(kosztStanu(budzet, stany(), 'nie-ma')).toBeNull();
    expect(kosztStanu(budzet, stany(), 'deweloperski')).toBeNull();
    expect(kosztStanu(budzet, stany(), 'ssz')).toBeNull();
    const duzy = {
      etapy: [
        { etap: 'stan-zero', plan: { kwotaGr: Number.MAX_SAFE_INTEGER }, wydatkiGr: 0 },
        { etap: 'dach', plan: { kwotaGr: 1 }, wydatkiGr: 0 },
      ],
    } as never;
    expect(kosztStanu(duzy, stany(), 'sso')).toBeNull();
  });
});

describe('porównanie ze wskaźnikiem (dane fikcyjne)', () => {
  const [sso, ssz] = fikcyjne().wskazniki as [Wskaznik, Wskaznik];
  const M2_100 = 100_000_000; // 100 m²
  it('oczekiwany 100 m² × 5000 zł = 500 000 zł; +10 % = 1000 bp', () => {
    const p = porownajZeWskaznikiem(55_000_000, M2_100, sso, DZIEN);
    expect(p).toEqual({
      odchylenieBp: 1000,
      oczekiwanyGr: 50_000_000,
      opis: 'orientacyjnie, wg wskaźnika z 2026-06-01 (Dane wymyślone na potrzeby testów)',
    });
  });
  it('poniżej wskaźnika ujemnie, równo 0', () => {
    expect(porownajZeWskaznikiem(45_000_000, M2_100, sso, DZIEN)?.odchylenieBp).toBe(-1000);
    expect(porownajZeWskaznikiem(50_000_000, M2_100, sso, DZIEN)?.odchylenieBp).toBe(0);
  });
  it('arytmetyka całkowita: połowa w górę, bez ułamków', () => {
    expect(oczekiwanyKoszt(1, 500_000)).toBe(1); // 0,5 → 1
    expect(oczekiwanyKoszt(3, 1_500_000)).toBe(5); // 4,5 → 5
    expect(oczekiwanyKoszt(3, 1_499_999)).toBe(4);
    expect(oczekiwanyKoszt(Number.MAX_SAFE_INTEGER, 2_000_000_000_000)).toBeNull();
    const p = porownajZeWskaznikiem(1, 333_333, wsk({ grNaM2: 7 }), DZIEN);
    expect(Number.isInteger(p?.odchylenieBp)).toBe(true);
    expect(Number.isInteger(p?.oczekiwanyGr)).toBe(true);
  });
  it('null: brak wskaźnika, brak powierzchni, wskaźnik starszy niż 24 miesiące', () => {
    expect(porownajZeWskaznikiem(1, M2_100, null, DZIEN)).toBeNull();
    expect(porownajZeWskaznikiem(1, M2_100, undefined, DZIEN)).toBeNull();
    expect(porownajZeWskaznikiem(1, null, sso, DZIEN)).toBeNull();
    expect(porownajZeWskaznikiem(1, 0, sso, DZIEN)).toBeNull();
    expect(porownajZeWskaznikiem(1, 1.5, sso, DZIEN)).toBeNull();
    expect(porownajZeWskaznikiem(1, M2_100, ssz, DZIEN)).toBeNull();
  });
  it('granica 24 miesięcy: dokładnie 2 lata jeszcze można, dzień wcześniej nie', () => {
    expect(porownajZeWskaznikiem(1, M2_100, wsk({ data: '2024-11-23' }), DZIEN)).not.toBeNull();
    expect(porownajZeWskaznikiem(1, M2_100, wsk({ data: '2024-11-22' }), DZIEN)).toBeNull();
  });
  it('przyczyny braku', () => {
    expect(przyczynaBrakuPorownania(M2_100, null, DZIEN)).toEqual({
      przyczyna: 'brak-wskaznika',
      opis: BRAK_WSKAZNIKA,
    });
    expect(przyczynaBrakuPorownania(null, sso, DZIEN)?.przyczyna).toBe('brak-powierzchni');
    expect(przyczynaBrakuPorownania(M2_100, ssz, DZIEN)?.przyczyna).toBe('wskaznik-stary');
    expect(przyczynaBrakuPorownania(M2_100, sso, DZIEN)).toBeNull();
  });
  it('puste dane produkcyjne = brak porównania „brak wskaźnika ze źródłem”', () => {
    const prod = schematWskaznikow.parse(czytajDane('dane/ceny/wskazniki.json'));
    const w = prod.wskazniki.find((x) => x.stan === 'sso');
    expect(porownajZeWskaznikiem(1, M2_100, w, DZIEN)).toBeNull();
    expect(przyczynaBrakuPorownania(M2_100, w, DZIEN)?.opis).toBe('brak wskaźnika ze źródłem');
  });
});
