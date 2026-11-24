import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import wt from '@reguly-dane/WT-2024.json';
import pb from '@reguly-dane/PB-procedury.json';
import vat from '@reguly-dane/VAT.json';
import { schematProcesu } from '@/budowa/proces';
import {
  bledyTekstu,
  przeczytajPoradnik,
  schematIndeksuPoradnikow,
  type Poradnik,
} from '@/wiedza/poradnik';
import {
  ostrzezeniaPowiazan,
  poradnikEtapu,
  poradnikKroku,
  type ZestawyKluczy,
} from '@/wiedza/powiazania';
import { hasloPojecia, przeczytajSlownik, type Slownik } from '@/wiedza/slownik';
import { szukaj, zbudujIndeksSzukania } from '@/wiedza/szukaj';
import { wczytajPoradnik } from '@/wiedza/wczytaj';

/*
 * E19-04 — test akceptacyjny etapu 19 (poradniki i słownik) na PRAWDZIWYCH danych `dane/poradniki`.
 * Wyniki wyszukiwania: niezależny skrypt `tests/wzorcowe/wiedza-prawdziwe-licz.py` (bez kodu aplikacji),
 * zapisane w `wiedza-prawdziwe.szukaj.json`.
 */

const KAT = 'dane/poradniki/';
/** Poradniki świadomie cofnięte do „planowany” po recenzji etapu 19 (DZIENNIK): `stan-surowy-zamkniety`
 * (po usunięciu tez z ofert ITB zostały 2 źródła < 3). Kolejne ciche cofnięcie ma psuć test. */
const COFNIETE: readonly string[] = ['stan-surowy-zamkniety'];
const DZIS = new Date().toISOString().slice(0, 10);
const json = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));

const proces = schematProcesu.parse(surowyProces);
const indeks = schematIndeksuPoradnikow.parse(json(`${KAT}indeks.json`));
const slugi = readdirSync(KAT)
  .filter((f) => f.endsWith('.json') && !['indeks.json', 'slownik.json'].includes(f))
  .map((f) => f.replace(/\.json$/, ''))
  .sort();
const zrodlaPlikow = Object.fromEntries(
  slugi.map((s) => [`/${KAT}${s}.json`, () => Promise.resolve(json(`${KAT}${s}.json`))]),
);
const zestawy: ZestawyKluczy = Object.fromEntries(
  [wt, pb, vat].map((z) => [z.id, z as unknown as ZestawyKluczy[string]]),
);

const wczytanySlownik = przeczytajSlownik(json(`${KAT}slownik.json`));
if (!wczytanySlownik.ok) throw new Error(wczytanySlownik.blad);
const slownik: Slownik = wczytanySlownik.wartosc;

const poradniki = new Map<string, Poradnik>();
for (const s of slugi) {
  const w = przeczytajPoradnik(json(`${KAT}${s}.json`));
  if (!w.ok) throw new Error(`${s}: ${w.blad}`);
  poradniki.set(s, w.wartosc);
}

/** Wszystkie teksty poradnika (do niezależnych kontroli treści). */
function teksty(p: Poradnik): string[] {
  const s = p.sekcje;
  return [
    p.tytul,
    ...[...s.co, ...s.poCo, ...s.czesteBledy, ...s.plusyMinusy.plusy, ...s.plusyMinusy.minusy].map(
      (t) => t.tekst,
    ),
    ...s.pytaniaDoWykonawcy.map((q) => q.tekst),
    ...(p.cytaty ?? []).map((c) => c.tekst),
  ];
}

describe('E19-04: komplet poradników i słownik', () => {
  it('indeks ma 16 wpisów; poradniki „planowany” to dokładnie cofnięte po recenzji, reszta ma plik', () => {
    expect(indeks.poradniki).toHaveLength(16);
    const planowane = indeks.poradniki.filter((p) => p.status === 'planowany').map((p) => p.slug);
    expect(planowane.sort()).toEqual([...COFNIETE]);
    const widoczne = indeks.poradniki.filter((p) => p.status !== 'planowany');
    expect(widoczne).toHaveLength(16 - COFNIETE.length);
    expect(slugi).toHaveLength(widoczne.length);
    for (const w of widoczne) expect(existsSync(`${KAT}${w.slug}.json`), w.slug).toBe(true);
    for (const s of COFNIETE) expect(existsSync(`${KAT}${s}.json`), s).toBe(false);
  });

  it.each(slugi)(
    'poradnik %s: wczytanie przez warstwę wiedza, indeks zgodny, powiązania',
    async (slug) => {
      const w = await wczytajPoradnik(slug, zrodlaPlikow);
      expect(w.ok, JSON.stringify(w)).toBe(true);
      if (!w.ok) return;
      const wpis = indeks.poradniki.find((p) => p.slug === slug);
      expect(wpis?.status).toBe(w.wartosc.status);
      expect(wpis?.etap).toBe(w.wartosc.etap);
      expect(wpis?.tytul).toBe(w.wartosc.tytul);
      expect(ostrzezeniaPowiazan(w.wartosc, proces, zestawy)).toEqual([]);
    },
  );

  it('słownik: ≥ 40 haseł, przechodzi schemat i reguły treści', () => {
    expect(slownik.hasla.length).toBeGreaterThanOrEqual(40);
  });

  it('każdy etap procesu ma poradnik: ≥ 3 źródła, plusy/minusy albo wpis „do uzupełnienia”', () => {
    for (const e of proces.etapy) {
      if (e.poradnik !== undefined && COFNIETE.includes(e.poradnik)) {
        expect(poradnikEtapu(proces, indeks, e.id), `etap ${e.id}`).toBeNull();
        continue;
      }
      const slug = poradnikEtapu(proces, indeks, e.id);
      expect(slug, `etap ${e.id}`).not.toBeNull();
      const p = poradniki.get(slug ?? '');
      expect(p, `etap ${e.id}`).toBeDefined();
      if (!p) continue;
      expect(p.zrodla.length, p.slug).toBeGreaterThanOrEqual(3);
      const pm = p.sekcje.plusyMinusy;
      const klucze = p.doUzupelnienia.map((d) => d.klucz);
      if (pm.plusy.length === 0) expect(klucze, `${p.slug} plusy`).toContain('sekcja-plusy');
      if (pm.minusy.length === 0) expect(klucze, `${p.slug} minusy`).toContain('sekcja-minusy');
    }
  });

  it('każdy poradnik z procesu (etap i krok) istnieje; każdy krok ma odnośnik (własny albo etapu)', () => {
    for (const e of proces.etapy) {
      const cofniety = (s: string | undefined) => s !== undefined && COFNIETE.includes(s);
      if (e.poradnik !== undefined && !cofniety(e.poradnik))
        expect(poradniki.has(e.poradnik), e.id).toBe(true);
      for (const k of e.kroki) {
        if (k.poradnik !== undefined && !cofniety(k.poradnik))
          expect(poradniki.has(k.poradnik), k.id).toBe(true);
        if (cofniety(k.poradnik ?? e.poradnik)) {
          expect(poradnikKroku(proces, indeks, k.id), `krok ${k.id}`).toBeNull();
          continue;
        }
        const slug = poradnikKroku(proces, indeks, k.id);
        expect(slug, `krok ${k.id}`).not.toBeNull();
        expect(poradniki.has(slug ?? ''), `krok ${k.id}`).toBe(true);
      }
    }
  });
});

describe('E19-04: pojęcia, źródła, treść, odwołania', () => {
  it('każde pojęcie w poradnikach i każdy poradnik wskazany w haśle istnieje', () => {
    for (const p of poradniki.values())
      for (const id of p.pojecia ?? [])
        expect(hasloPojecia(slownik, id), `${p.slug}/${id}`).not.toBeNull();
    for (const h of slownik.hasla)
      for (const s of h.poradniki ?? []) expect(poradniki.has(s), `${h.id}/${s}`).toBe(true);
  });

  it('każde źródło: https, data dostępu RRRR-MM-DD ≤ dziś, id unikalne, użyte', () => {
    const zbiory: [string, { id: string; url: string; dostep: string }[]][] = [
      ...[...poradniki.values()].map(
        (p) => [p.slug, p.zrodla] as [string, { id: string; url: string; dostep: string }[]],
      ),
      ['slownik', slownik.zrodla],
    ];
    expect(zbiory.reduce((n, [, z]) => n + z.length, 0)).toBeGreaterThan(40);
    for (const [gdzie, zrodla] of zbiory) {
      expect(new Set(zrodla.map((z) => z.id)).size, gdzie).toBe(zrodla.length);
      for (const z of zrodla) {
        expect(new URL(z.url).protocol, `${gdzie}/${z.id}`).toBe('https:');
        expect(z.dostep, `${gdzie}/${z.id}`).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(z.dostep <= DZIS, `${gdzie}/${z.id}: dostęp ${z.dostep} > ${DZIS}`).toBe(true);
      }
    }
  });

  it('brak kwot, czasów, §, art., Dz.U. i nazw firm w poradnikach i słowniku', () => {
    const kwota = /\d\s?(zł|PLN|EUR|€|\$|tys\.|mln)/i;
    const czas = /\d+\s*(dni|dzień|tygodni|tygodnie|miesięcy|miesiące|godzin)/i;
    const prawo = /§|\bart\.|Dz\.\s?U\./i;
    const wszystkie: [string, string][] = [
      ...[...poradniki.values()].flatMap((p) =>
        teksty(p).map((t) => [p.slug, t] as [string, string]),
      ),
      ...slownik.hasla.flatMap((h) =>
        [h.termin, ...(h.synonimy ?? []), h.definicja?.tekst ?? ''].map(
          (t) => [h.id, t] as [string, string],
        ),
      ),
    ];
    // Opisy luk (`doUzupelnienia`) nie podlegają regułom modułu (notatka dla redaktora, nie treść
    // poradnika) — sprawdzamy je tylko niezależnymi wzorcami kwot, czasów i przepisów.
    const luki = [...poradniki.values()].flatMap((p) =>
      p.doUzupelnienia.map((d) => [p.slug, d.opis] as [string, string]),
    );
    for (const [gdzie, t] of luki)
      for (const w of [kwota, czas, prawo]) expect(w.test(t), `${gdzie}: ${t}`).toBe(false);
    for (const [gdzie, t] of wszystkie) {
      expect(bledyTekstu(gdzie, t), `${gdzie}: ${t}`).toEqual([]);
      for (const w of [kwota, czas, prawo]) expect(w.test(t), `${gdzie}: ${t}`).toBe(false);
    }
  });

  it('każde odwołanie do reguł wskazuje istniejący klucz (regula albo doUzupelnienia)', () => {
    let ile = 0;
    for (const p of poradniki.values())
      for (const o of p.odwolania ?? []) {
        ile++;
        const z = zestawy[o.zestaw];
        expect(z, `${p.slug}/${o.zestaw}`).toBeDefined();
        const jest =
          z?.reguly.some((r) => r.klucz === o.klucz) === true ||
          z?.doUzupelnienia.some((d) => d.klucz === o.klucz) === true;
        expect(jest, `${p.slug}: ${o.zestaw}/${o.klucz}`).toBe(true);
      }
    expect(ile).toBeGreaterThan(10);
  });
});

interface Wzorzec {
  zapytanie: string;
  limit: number;
  wyniki: { rodzaj: string; id: string; tytul: string; punkty: number }[];
}

describe('E19-04: wyszukiwanie na prawdziwych danych = skrypt Python', () => {
  const wzorce = json('tests/wzorcowe/wiedza-prawdziwe.szukaj.json') as Wzorzec[];
  const idx = zbudujIndeksSzukania(indeks, slownik);

  it('co najmniej 20 zapytań, w tym z polskimi znakami i bez nich', () => {
    expect(wzorce.length).toBeGreaterThanOrEqual(20);
    const q = wzorce.map((w) => w.zapytanie);
    for (const para of [
      ['płyta fundamentowa', 'plyta fundamentowa'],
      ['więźba dachowa', 'wiezba dachowa'],
      ['przyłącze', 'przylacze'],
      ['zgłoszenie', 'zgloszenie'],
    ])
      for (const z of para) expect(q).toContain(z);
  });

  it.each(wzorce.map((w) => [w.zapytanie, w] as const))('zapytanie %j', (_, w) => {
    expect(szukaj(idx, w.zapytanie, w.limit)).toEqual(w.wyniki);
  });

  it('wariant z polskimi znakami i bez daje te same wyniki', () => {
    const wyn = (q: string) => szukaj(idx, q, 8).map((t) => `${t.rodzaj}/${t.id}/${t.punkty}`);
    expect(wyn('Płyta Fundamentowa')).toEqual(wyn('plyta fundamentowa'));
    expect(wyn('ŁAWA')).toEqual(wyn('lawa'));
    expect(wyn('Działka')).toEqual(wyn('dzialka'));
  });
});
