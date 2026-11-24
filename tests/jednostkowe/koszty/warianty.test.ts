import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { schematCennika, type Cennik } from '@/koszty/cennik';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { przedmiar, type PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import {
  bledyWariantow,
  kluczUzupelnieniaGrupy,
  porownajWarianty,
  schematTezy,
  schematWariantow,
  schematWariantu,
  wczytajWarianty,
  type DaneWariantow,
} from '@/koszty/warianty';
import { KATALOG_WZORCOW, wczytajWzorzec, ZALOZENIA } from './pomocnicze';

const czytajDane = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../${sciezka}`, import.meta.url), 'utf8'));
const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const cennikPl = () => schematCennika.parse(czytajDane('dane/ceny/cennik.json'));
const cennikFikcyjny = () => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const warianty = () => schematWariantow.parse(czytajDane('dane/ceny/warianty.json'));
const fikcyjne = () => schematWariantow.parse(czytaj('kosztorys-dom.warianty-fikcyjne.json'));
const DZIEN = '2035-01-01';

const zrodlo = { opis: 'Opracowanie testowe', url: 'https://example.org/a', dostep: '2026-11-01' };

describe('dane: dane/ceny/warianty.json', () => {
  it('przechodzi schemat i spójność z cennikiem', async () => {
    const w = await wczytajWarianty(
      async () => ({ default: czytajDane('dane/ceny/warianty.json') }),
      cennikPl(),
    );
    if (!w.ok) throw new Error(w.blad.join('\n'));
    expect(w.wartosc.zweryfikowane).toBe(false);
  });

  it('grupy: ściany, dach, posadzki, stolarka; ≥ 2 warianty, jeden domyślny, unikalne id', () => {
    const d = warianty();
    expect(d.grupy.map((g) => g.element)).toEqual([
      'sciany-zewnetrzne',
      'dach',
      'posadzka',
      'okna',
    ]);
    expect(new Set(d.grupy.map((g) => g.id)).size).toBe(d.grupy.length);
    for (const g of d.grupy) {
      expect(g.warianty.length).toBeGreaterThanOrEqual(2);
      expect(g.warianty.filter((w) => w.domyslny === true)).toHaveLength(1);
      expect(new Set(g.warianty.map((w) => w.id)).size).toBe(g.warianty.length);
    }
  });

  it('każda teza, czas i trwałość mają źródło https z datą; grupa bez tez ma doUzupelnienia', () => {
    const d = warianty();
    for (const g of d.grupy) {
      const wszystkie = g.warianty.flatMap((w) => [...w.plusy, ...w.minusy]);
      for (const t of wszystkie) expect(schematTezy.safeParse(t).success).toBe(true);
      const maTezy = g.warianty.some(
        (w) => wszystkie.length > 0 || w.czasDni !== undefined || w.trwalosc !== undefined,
      );
      if (!maTezy) {
        expect(d.doUzupelnienia.map((x) => x.klucz)).toContain(kluczUzupelnieniaGrupy(g.id));
      }
    }
  });

  it('liczby w nazwach i opisach tylko ze źródłem: brak cyfr poza tezami', () => {
    const d = warianty();
    const teksty = [
      d.nazwa,
      d.opis,
      ...d.doUzupelnienia.map((x) => x.opis),
      ...d.grupy.flatMap((g) => [g.nazwa, ...g.warianty.map((w) => w.nazwa)]),
    ];
    for (const t of teksty) expect(t).not.toMatch(/\d/);
    for (const t of teksty) expect(t).not.toMatch(/\b(\d+\s*(%|dni|lat|mm|cm|zł))/i);
  });

  it('brak nazw firm i marek', () => {
    const marki =
      /ytong|velux|fakro|roto|leroy|castorama|bricoman|allegro|knauf|baumit|rockwool|wienerberger|solbet|ikea|bosch|schuco|drutex|weber|braas|creaton|ruukki|budmat|tondach/i;
    const d = warianty();
    for (const g of d.grupy) {
      expect(g.nazwa).not.toMatch(marki);
      for (const w of g.warianty) expect(w.nazwa).not.toMatch(marki);
    }
    for (const p of cennikPl().pozycje) expect(p.nazwa).not.toMatch(marki);
  });

  it('pozycje wariantów: alternatywy mają flagę „wariant”, domyślny jej nie ma; flaga tylko przy wariancie', () => {
    const c = cennikPl();
    const d = warianty();
    const flagowane = new Set(c.pozycje.filter((p) => p.wariant === true).map((p) => p.id));
    const uzyte = new Set<string>();
    for (const g of d.grupy) {
      for (const w of g.warianty) {
        for (const pid of w.pozycje) {
          const p = c.pozycje.find((x) => x.id === pid);
          if (p?.rodzaj !== 'material') continue;
          if (w.domyslny === true) expect(p.wariant).toBeUndefined();
          else expect(p.wariant).toBe(true);
          uzyte.add(pid);
        }
      }
    }
    for (const id of flagowane) expect(uzyte.has(id)).toBe(true);
  });

  it('listy cen pozycji wariantów są puste (bez cen z pamięci)', () => {
    const c = cennikPl();
    for (const p of c.pozycje) expect(p.ceny).toEqual([]);
  });
});

describe('schemat tez i wariantów', () => {
  it('teza wymaga źródła z https i datą dostępu', () => {
    expect(schematTezy.safeParse({ tekst: 'x', zrodlo }).success).toBe(true);
    expect(schematTezy.safeParse({ tekst: 'x' }).success).toBe(false);
    expect(
      schematTezy.safeParse({ tekst: 'x', zrodlo: { ...zrodlo, url: 'http://example.org' } })
        .success,
    ).toBe(false);
    expect(
      schematTezy.safeParse({ tekst: 'x', zrodlo: { ...zrodlo, url: 'nie-adres' } }).success,
    ).toBe(false);
    expect(
      schematTezy.safeParse({ tekst: 'x', zrodlo: { opis: 'o', dostep: '2026-11-01' } }).success,
    ).toBe(false);
    expect(
      schematTezy.safeParse({ tekst: 'x', zrodlo: { ...zrodlo, dostep: '2027-02-29' } }).success,
    ).toBe(false);
    expect(schematTezy.safeParse({ tekst: ' ', zrodlo }).success).toBe(false);
  });
  const wariant = { id: 'a', nazwa: 'A', pozycje: ['p'], plusy: [], minusy: [] };
  it('czas i trwałość tylko ze źródłem; min ≤ max', () => {
    const ok = (x: object) => schematWariantu.safeParse({ ...wariant, ...x }).success;
    expect(ok({ czasDni: { min: 1, max: 2, zrodlo } })).toBe(true);
    expect(ok({ czasDni: { min: 1, max: 2 } })).toBe(false);
    expect(ok({ czasDni: { min: 3, max: 2, zrodlo } })).toBe(false);
    expect(ok({ trwalosc: { opis: 'o', zrodlo } })).toBe(true);
    expect(ok({ trwalosc: { opis: 'o' } })).toBe(false);
    expect(ok({ pozycje: [] })).toBe(false);
  });
  it('grupa ma co najmniej 2 warianty', () => {
    const d = structuredClone(warianty());
    const g = d.grupy[0];
    if (!g) throw new Error();
    g.warianty = g.warianty.slice(0, 1);
    expect(schematWariantow.safeParse(d).success).toBe(false);
  });
});

describe('bledyWariantow', () => {
  const baza = () => structuredClone(warianty());
  const cennik = cennikPl();
  it('dane poprawne → brak błędów', () => {
    expect(bledyWariantow(baza(), cennik)).toEqual([]);
  });
  it('nieznana pozycja, zły element i pozycja wycofana', () => {
    const d = baza();
    const w = d.grupy[0]?.warianty[0];
    if (!w) throw new Error();
    w.pozycje = ['nie-ma-takiej', 'dach-robocizna', 'sciany-zewnetrzne-material'];
    const b = bledyWariantow(d, cennik).join('\n');
    expect(b).toContain('nieznana pozycja cennika „nie-ma-takiej”');
    expect(b).toContain('dotyczy „dach”');
    expect(b).toContain('jest wycofana');
  });
  it('0 albo 2 warianty domyślne, powtórzone id', () => {
    const d = baza();
    const g = d.grupy[0];
    if (!g) throw new Error();
    g.warianty.forEach((w) => (w.domyslny = true));
    expect(bledyWariantow(d, cennik).join()).toContain('2 wariantów domyślnych');
    g.warianty.forEach((w) => delete w.domyslny);
    expect(bledyWariantow(d, cennik).join()).toContain('0 wariantów domyślnych');
    g.warianty.forEach((w) => (w.id = 'ten-sam'));
    d.grupy.push({ ...g });
    const b = bledyWariantow(d, cennik).join('\n');
    expect(b).toContain('powtórzony wariant');
    expect(b).toContain('Powtórzona grupa');
  });
  it('grupa bez tez i bez doUzupelnienia to błąd; teza go znosi', () => {
    const d = baza();
    d.doUzupelnienia = [];
    expect(bledyWariantow(d, cennik).length).toBe(d.grupy.length);
    for (const g of d.grupy) g.warianty[0]?.plusy.push({ tekst: 'Streszczenie', zrodlo });
    expect(bledyWariantow(d, cennik)).toEqual([]);
    const e = baza();
    e.doUzupelnienia = [];
    for (const g of e.grupy) {
      const w = g.warianty[0];
      if (w) w.trwalosc = { opis: 'Opis', zrodlo };
    }
    expect(bledyWariantow(e, cennik)).toEqual([]);
  });
});

describe('wczytajWarianty', () => {
  it('błąd źródła, schematu, spójności i brak default', async () => {
    expect(await wczytajWarianty(async () => Promise.reject(new Error('x')))).toEqual({
      ok: false,
      blad: ['Nie udało się wczytać: warianty.'],
    });
    const zly = await wczytajWarianty(async () => ({ id: 1 }));
    expect(zly.ok).toBe(false);
    const pusty = await wczytajWarianty(async () => 5);
    expect(pusty.ok === false && pusty.blad[0]).toContain('(warianty)');
    const d = structuredClone(warianty());
    const w = d.grupy[0]?.warianty[0];
    if (!w) throw new Error();
    w.pozycje = ['x-nie-ma'];
    expect((await wczytajWarianty(async () => d, cennikPl())).ok).toBe(false);
    expect((await wczytajWarianty(async () => d)).ok).toBe(true);
  });
});

describe('porównanie wariantów na wzorcu kosztorys-dom (warianty-licz.py)', () => {
  const projekt = wczytajWzorzec('kosztorys-dom');
  const p = przedmiar(projekt, null, ZALOZENIA);
  const oczek = czytaj('kosztorys-dom.warianty.json') as {
    grupaId: string;
    warianty: {
      wariantId: string;
      bruttoGr: number;
      wybrany: boolean;
      roznicaDoWybranegoGr: number;
    }[];
  };
  const grupa = fikcyjne().grupy[0];
  if (!grupa) throw new Error();
  const wynik = porownajWarianty(grupa, p, cennikFikcyjny(), projekt, null, DZIEN);

  it('koszt brutto dla tego domu per wariant i różnica do wybranego = ręczny plik', () => {
    expect(
      wynik.map((w) => ({
        wariantId: w.wariantId,
        bruttoGr: w.bruttoGr,
        wybrany: w.wybrany,
        roznicaDoWybranegoGr: w.roznicaDoWybranegoGr,
      })),
    ).toEqual(oczek.warianty);
  });
  it('wybór wariantu w kosztorysie zmienia sumę o różnicę z tabeli', () => {
    const grupyOpcja = [grupa] as GrupaWariantow[];
    const razem = (variants: Record<string, string>) =>
      kosztorys(
        p,
        cennikFikcyjny(),
        { costs: { ...(projekt.costs as NonNullable<typeof projekt.costs>), variants } },
        null,
        DZIEN,
        { warianty: grupyOpcja },
      ).razem.bruttoGr;
    const roznica = wynik.find((w) => !w.wybrany)?.roznicaDoWybranegoGr ?? 0;
    expect(
      razem({ [grupa.id]: 'w-material-i-robocizna' }) - razem({ [grupa.id]: 'w-robocizna' }),
    ).toBe(roznica);
  });
  it('bez costs wybrany jest wariant domyślny', () => {
    const w = porownajWarianty(grupa, p, cennikFikcyjny(), {}, null, DZIEN);
    expect(w.find((x) => x.wybrany)?.wariantId).toBe('w-material-i-robocizna');
  });
  it('nieznany wybrany wariant w projekcie → domyślny', () => {
    const proj = {
      costs: { ...(projekt.costs as object), variants: { [grupa.id]: 'nie-ma' } },
    } as typeof projekt;
    const w = porownajWarianty(grupa, p, cennikFikcyjny(), proj, null, DZIEN);
    expect(w.find((x) => x.wybrany)?.domyslny).toBe(true);
  });
  it('wariant bez cen ma koszt „brak ceny” (null), nie 0; różnica też null', () => {
    const bezCen: Cennik = {
      ...cennikFikcyjny(),
      pozycje: cennikFikcyjny().pozycje.map((x) =>
        x.id === 'sciany-zewnetrzne-material' ? { ...x, ceny: [] } : x,
      ),
    };
    const w = porownajWarianty(grupa, p, bezCen, projekt, null, DZIEN);
    const m = w.find((x) => x.wariantId === 'w-material-i-robocizna');
    expect(m).toMatchObject({ bruttoGr: null, nettoGr: null, brakPozycji: false });
    expect(m?.bezCeny).toBeGreaterThan(0);
    expect(m?.roznicaDoWybranegoGr).toBeNull();
    expect(w.find((x) => x.wybrany)?.bruttoGr).toBe(
      oczek.warianty.find((x) => x.wybrany)?.bruttoGr,
    );
  });
  it('element nieobecny w przedmiarze → brak pozycji, koszt null', () => {
    const puste: PozycjaPrzedmiaru[] = [];
    const w = porownajWarianty(grupa, puste, cennikFikcyjny(), projekt, null, DZIEN);
    expect(w.every((x) => x.bruttoGr === null && x.brakPozycji)).toBe(true);
  });
  it('pozycje bez stawki VAT są zliczone', () => {
    const proj = { costs: { ...(projekt.costs as object), vatRates: {} } } as typeof projekt;
    const w = porownajWarianty(grupa, p, cennikFikcyjny(), proj, null, DZIEN);
    expect(w.every((x) => x.bezStawki > 0)).toBe(true);
  });
  it('inne grupy zostają przy bieżącym wyborze', () => {
    const inna: GrupaWariantow = {
      id: 'g-inna',
      element: 'dach',
      warianty: [{ id: 'tylko-robocizna', pozycje: ['dach-robocizna'], domyslny: true }],
    };
    const z = porownajWarianty(grupa, p, cennikFikcyjny(), projekt, null, DZIEN, [inna]);
    expect(z.map((x) => x.bruttoGr)).toEqual(wynik.map((x) => x.bruttoGr));
  });
});

describe('pozycje wariantów w kosztorysie', () => {
  it('pozycja z flagą „wariant” jest pomijana bez grup, a z grupą liczona tylko przy wyborze', () => {
    const c = cennikFikcyjny();
    const baza = c.pozycje.find((x) => x.id === 'okna-material');
    if (!baza) throw new Error();
    const alt = { ...baza, id: 'okna-alt', wariant: true };
    const cn: Cennik = { ...c, pozycje: [baza, alt] };
    const pr: PozycjaPrzedmiaru = {
      klucz: 'o/okna',
      element: 'okna',
      obiektId: 'o',
      dopasowanie: {},
      miary: { sztuki: 1 },
      opis: '',
      ostrzezenia: [],
    };
    const id = (g?: GrupaWariantow[], wybor?: string) =>
      kosztorys(
        [pr],
        cn,
        {
          costs: {
            priceSetId: cn.id,
            region: 'PL',
            prices: {},
            vatRates: {},
            variants: wybor ? { g: wybor } : {},
            budget: {},
            items: [],
            expenses: [],
          },
        },
        null,
        DZIEN,
        g ? { warianty: g } : {},
      ).pozycje.map((p) => p.pozycjaCennikaId);
    const grupa: GrupaWariantow[] = [
      {
        id: 'g',
        element: 'okna',
        warianty: [
          { id: 'a', pozycje: ['okna-material'], domyslny: true },
          { id: 'b', pozycje: ['okna-alt'] },
        ],
      },
    ];
    expect(id()).toEqual(['okna-material']);
    expect(id(grupa)).toEqual(['okna-material']);
    expect(id(grupa, 'b')).toEqual(['okna-alt']);
  });
});

export type { DaneWariantow };
