import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import indeksSurowy from '@dane/poradniki/indeks.json';
import {
  ROLE_AGENTOW,
  przeczytajPoradnik,
  schematIndeksuPoradnikow,
  schematPoradnika,
  sprawdzPoradnik,
  type Poradnik,
} from '@/wiedza/poradnik';

const KAT = 'tests/wzorcowe/poradniki-fikcyjne/';
const wczytaj = (n: string): Poradnik => JSON.parse(readFileSync(`${KAT}${n}.json`, 'utf8'));
function el<T>(t: readonly T[] | undefined, i: number): T {
  const w = t?.[i];
  if (w === undefined) throw new Error('brak elementu');
  return w;
}
const kopia = (): Poradnik => structuredClone(wczytaj('poprawny'));

describe('poradnik — wzorce fikcyjne (E19-01a)', () => {
  it('poprawne przechodzą', () => {
    for (const n of ['poprawny', 'z-do-uzupelnienia']) {
      const w = przeczytajPoradnik(wczytaj(n));
      expect(w, n).toEqual({ ok: true, wartosc: expect.anything() });
    }
  });

  const oczekiwane: Record<string, RegExp> = {
    'url-http': /https/,
    'url-utm': /parametr śledzący/,
    'dostep-po-dacie': /późniejsza niż data poradnika/,
    'teza-bez-zrodla': /Too small|Array must contain|>=1|at least 1/i,
    'teza-tylko-forum': /tylko na źródle uzupełniającym/,
    'zrodlo-nieuzyte': /nie jest użyte/,
    'mniej-niz-3-zrodla': /co najmniej 3 źródeł/,
    'cytat-201-znakow': /Too big|<=200|at most 200/i,
    'cztery-cytaty': /Too big|<=3|at most 3/i,
    'gotowy-bez-recenzji': /recenzji człowieka/,
    'gotowy-rola-agenta': /recenzji człowieka/,
    'sekcja-pusta-bez-uzupelnienia': /jest pusta/,
  };
  it.each(Object.entries(oczekiwane))('błędny %s odrzucony', (n, wzorzec) => {
    expect(existsSync(`${KAT}blad-${n}.json`)).toBe(true);
    const w = przeczytajPoradnik(JSON.parse(readFileSync(`${KAT}blad-${n}.json`, 'utf8')));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad).toMatch(wzorzec);
  });

  it('jest dokładnie 12 błędnych', () => {
    expect(readdirSync(KAT).filter((f) => f.startsWith('blad-'))).toHaveLength(12);
  });
});

describe('poradnik — reguły', () => {
  it('gotowy z recenzją człowieka przechodzi, a recenzja sprzed zmiany treści nie', () => {
    const p = kopia();
    p.status = 'gotowy';
    p.recenzja = [
      { rola: 'kierownik budowy z uprawnieniami', data: '2026-11-10', zakres: 'Całość.' },
    ];
    expect(schematPoradnika.safeParse(p).success).toBe(true);
    el(p.recenzja, 0).data = '2026-11-09';
    expect(schematPoradnika.safeParse(p).success).toBe(false);
  });

  it('role agentów zgadzają się z .claude/agents', () => {
    const z = readdirSync('.claude/agents')
      .filter((f) => f.endsWith('.md'))
      .map((f) => f.replace(/\.md$/, ''))
      .sort();
    expect([...ROLE_AGENTOW].sort()).toEqual(z);
  });

  it('brak źródła urzędowego, nieznane źródło, cytat z forum, adresy', () => {
    const p = kopia();
    el(p.zrodla, 0).rodzaj = 'branza';
    expect(JSON.stringify(schematPoradnika.safeParse(p))).toMatch(/urzędowego/);
    const q = kopia();
    el(q.sekcje.co, 0).zrodla = ['nie-ma'];
    el(q.sekcje.pytaniaDoWykonawcy, 0).zrodla = ['nie-ma'];
    el(q.cytaty, 0).zrodlo = 'nie-ma';
    const m = JSON.stringify(schematPoradnika.safeParse(q));
    expect(m).toMatch(/Teza wskazuje nieznane/);
    expect(m).toMatch(/Pytanie wskazuje nieznane/);
    expect(m).toMatch(/Cytat wskazuje nieznane/);
    const f = kopia();
    el(f.cytaty, 0).zrodlo = 'forum-c';
    expect(JSON.stringify(schematPoradnika.safeParse(f))).toMatch(/forów/);
    const d = kopia();
    d.zrodla.push(structuredClone(el(d.zrodla, 0)));
    expect(JSON.stringify(schematPoradnika.safeParse(d))).toMatch(/Powtórzony identyfikator/);
    for (const url of [
      'nie url',
      'https://u:h@przyklad.example/a',
      'https://10.0.0.1/a',
      'https://[::1]/a',
      'https://przyklad.example/a?fbclid=1',
    ]) {
      const e = kopia();
      el(e.zrodla, 0).url = url;
      expect(schematPoradnika.safeParse(e).success, url).toBe(false);
    }
    const t = kopia();
    el(t.sekcje.co, 0).zrodla = ['urzad-a', 'urzad-a'];
    expect(schematPoradnika.safeParse(t).success).toBe(false);
  });

  it('granice: teza 400/401, krotko 200/201, slowa 20/21, data 2027-02-29', () => {
    const t = (n: number) => {
      const p = kopia();
      el(p.sekcje.co, 0).tekst = 'a'.repeat(n);
      return schematPoradnika.safeParse(p).success;
    };
    expect([t(400), t(401)]).toEqual([true, false]);
    const wpis = (o: object) =>
      schematIndeksuPoradnikow.safeParse({
        wersja: '1',
        zastrzezenie: 'Z.',
        poradniki: [{ slug: 'a', tytul: 'A', etap: 'e', status: 'planowany', ...o }],
      }).success;
    expect([wpis({ krotko: 'a'.repeat(200) }), wpis({ krotko: 'a'.repeat(201) })]).toEqual([
      true,
      false,
    ]);
    const slowa = (n: number) => Array.from({ length: n }, () => 'slowo');
    expect([wpis({ slowa: slowa(20) }), wpis({ slowa: slowa(21) })]).toEqual([true, false]);
    expect(wpis({ slowa: ['a'.repeat(41)] })).toBe(false);
    const p = kopia();
    p.data = '2027-02-29';
    expect(schematPoradnika.safeParse(p).success).toBe(false);
    p.data = '2028-02-29';
    expect(schematPoradnika.safeParse(p).success).toBe(true);
  });

  const zTekstem = (tekst: string) => {
    const p = kopia();
    el(p.sekcje.co, 0).tekst = tekst;
    return sprawdzPoradnik(p);
  };
  it.each([
    ['Kosztuje 5 zł za sztukę.'],
    ['Koszt to 100 PLN.'],
    ['Cena w €.'],
    ['Zob. § 5 przepisu.'],
    ['Zgodnie z art. 5 trzeba.'],
    ['Opisano w Dz. U. z 2020.'],
    ['Tekst z <b>pogrubieniem</b>.'],
    ['Zobacz [tu](https://x.example).'],
    ['Trwa 5 dni.'],
    ['Trwa 2-3 tygodnie.'],
    ['Trwa 3 miesiące.'],
    ['Ustawa wymaga 30 cm.'],
    ['Producent Knauf poleca.'],
  ])('tekst odrzucony: %s', (tekst) => {
    expect(zTekstem(tekst).length).toBeGreaterThan(0);
  });

  it('zwykły tekst z liczbą bez znaczenia prawnego i czasu przechodzi', () => {
    expect(zTekstem('Do wyboru są 3 rodzaje rozwiązań. Warto zapytać.')).toEqual([]);
    expect(zTekstem('Mówi o zł.')).not.toEqual([]);
  });

  it('niedozwolona treść w cytacie, limit 10 % cytatów, puste sekcje', () => {
    const p = kopia();
    el(p.cytaty, 0).tekst = 'Kwota 5 zł.';
    expect(sprawdzPoradnik(p).join()).toMatch(/cytat\[0\]/);
    const q = kopia();
    q.cytaty = [{ tekst: 'a'.repeat(200), zrodlo: 'urzad-a' }];
    expect(sprawdzPoradnik(q).join()).toMatch(/10 %/);
    const r = kopia();
    r.sekcje.co = [];
    r.sekcje.plusyMinusy.plusy = [];
    r.sekcje.plusyMinusy.minusy = [];
    r.sekcje.pytaniaDoWykonawcy = [];
    r.sekcje.poCo = [];
    r.sekcje.czesteBledy = [];
    expect(sprawdzPoradnik(r).filter((b) => /jest pusta/.test(b))).toHaveLength(6);
    expect(przeczytajPoradnik({}).ok).toBe(false);
  });

  it('poradnik bez cytatów i bez kroków przechodzi', () => {
    const p = kopia();
    delete p.cytaty;
    delete p.kroki;
    expect(przeczytajPoradnik(p).ok).toBe(true);
  });
});

describe('rola recenzenta i opisy doUzupelnienia (E19-04)', () => {
  const zRola = (rola: string) => {
    const p = kopia();
    p.status = 'gotowy';
    p.recenzja = [{ rola, data: '2026-11-11', zakres: 'x' }];
    return schematPoradnika.safeParse(p).success;
  };
  it('rola agenta po normalizacji odrzucona, rola człowieka przyjęta', () => {
    for (const r of [
      'Recenzent',
      ' recenzent ',
      'tester',
      'Inżynier-Interfejsu',
      'KIEROWNIK-BUDOWY',
    ])
      expect(zRola(r), r).toBe(false);
    expect(zRola('kierownik budowy z uprawnieniami')).toBe(true);
  });
  const zOpisem = (opis: string) => {
    const p = kopia();
    p.doUzupelnienia = [{ klucz: 'x', opis }];
    return sprawdzPoradnik(p);
  };
  it.each([
    ['Zob. dane/ceny/warianty.json.'],
    ['Patrz plik poradnik.json'],
    ['Katalog src/wiedza'],
    ['Jak w reguly/PB.'],
    ['Tak samo j.w.'],
    ['Ustalone z sesji pracy.'],
    ['Tekst <b>pogrubiony</b>'],
    ['Zobacz [tu](https://x.example)'],
    ['Koszt 5 zł'],
    ['Producent Knauf'],
    ['Trwa 5 dni'],
    ['Ustawa wymaga 30 cm.'],
  ])('opis doUzupelnienia odrzucony: %s', (opis) => {
    expect(zOpisem(opis).length).toBeGreaterThan(0);
  });
  it('zwykły opis przechodzi', () => {
    expect(zOpisem('Brak sprawdzonego źródła dla tej sekcji.')).toEqual([]);
  });
});

describe('indeks — format', () => {
  it('zastrzeżenie jest wymagane i niepuste', () => {
    const baza = { wersja: '1', poradniki: [] };
    expect(schematIndeksuPoradnikow.safeParse(baza).success).toBe(false);
    expect(schematIndeksuPoradnikow.safeParse({ ...baza, zastrzezenie: '  ' }).success).toBe(false);
  });
  it('obecny indeks.json przechodzi bez zmian', () => {
    expect(schematIndeksuPoradnikow.safeParse(indeksSurowy).success).toBe(true);
  });
  it('zastrzeżenie i powtórzony slug', () => {
    const baza = { slug: 'a', tytul: 'A', etap: 'e', status: 'do-recenzji' };
    expect(
      schematIndeksuPoradnikow.safeParse({ wersja: '1', zastrzezenie: 'Tekst.', poradniki: [baza] })
        .success,
    ).toBe(true);
    expect(
      schematIndeksuPoradnikow.safeParse({
        wersja: '1',
        zastrzezenie: 'a'.repeat(401),
        poradniki: [],
      }).success,
    ).toBe(false);
    expect(
      schematIndeksuPoradnikow.safeParse({
        wersja: '1',
        zastrzezenie: 'Z.',
        poradniki: [baza, baza],
      }).success,
    ).toBe(false);
    expect(
      schematIndeksuPoradnikow.safeParse({
        wersja: '1',
        zastrzezenie: 'Z.',
        poradniki: [{ ...baza, status: 'zly' }],
      }).success,
    ).toBe(false);
  });
});
