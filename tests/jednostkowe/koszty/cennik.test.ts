import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAKS_KWOTA_GR,
  PLAKIETKA_POGLADOWA,
  REGIONY,
  bledyCennika,
  elementyBezPozycji,
  plakietkaCeny,
  schematCeny,
  wczytajCennik,
  wczytajZalozenia,
  zalozeniaPrzedmiaru,
  type Cennik,
} from '@/koszty/cennik';
import { RODZAJE_ELEMENTOW } from '@/koszty/jednostki';
import { wczytajProces } from '@/budowa/proces';
import { KATALOG_WZORCOW } from './pomocnicze';

const czytaj = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../${sciezka}`, import.meta.url), 'utf8'));
const cennikDane = () => czytaj('dane/ceny/cennik.json');
const zalozeniaDane = () => czytaj('dane/ceny/zalozenia.json');
const fikcyjny = () =>
  JSON.parse(readFileSync(`${KATALOG_WZORCOW}kosztorys-dom.ceny-fikcyjne.json`, 'utf8')) as unknown;

async function etapyProcesu(): Promise<string[]> {
  const p = await wczytajProces(async () => czytaj('dane/budowa/proces.json'));
  if (!p.ok) throw new Error(p.blad.join('; '));
  return p.wartosc.etapy.filter((e) => e.wycofany !== true).map((e) => e.id);
}

const dobraCena = {
  kwotaGr: 100,
  zawieraVat: true,
  region: 'PL',
  data: '2026-01-31',
  zrodlo: { rodzaj: 'cennik', opis: 'Cennik wpisany ręcznie' },
};

describe('dane: dane/ceny/cennik.json', () => {
  it('przechodzi schemat i spójność (etapy procesu, jednostki, unikalne id)', async () => {
    const w = await wczytajCennik(async () => ({ default: cennikDane() }), await etapyProcesu());
    expect(w.ok).toBe(true);
  });

  it('każdy rodzaj elementu przedmiaru ma pozycję materiału lub kompletu', async () => {
    const w = await wczytajCennik(async () => cennikDane());
    if (!w.ok) throw new Error();
    expect(elementyBezPozycji(w.wartosc)).toEqual([]);
    for (const e of RODZAJE_ELEMENTOW) {
      expect(w.wartosc.pozycje.some((p) => p.element === e)).toBe(true);
    }
  });

  it('listy cen są puste (decyzja tymczasowa ADR-042: bez cen z pamięci)', async () => {
    const w = await wczytajCennik(async () => cennikDane());
    if (!w.ok) throw new Error();
    expect(w.wartosc.pozycje.every((p) => p.ceny.length === 0)).toBe(true);
    expect(w.wartosc.waluta).toBe('PLN');
    expect(w.wartosc.doUzupelnienia.length).toBeGreaterThan(0);
  });

  it('brak nazw firm i marek w nazwach pozycji', async () => {
    const w = await wczytajCennik(async () => cennikDane());
    if (!w.ok) throw new Error();
    const marki =
      /ytong|velux|fakro|roto|leroy|castorama|bricoman|\bobi\b|allegro|knauf|baumit|rockwool|wienerberger|solbet|ikea|bosch|schuco|drutex|weber|bruk-bet|polbruk/i;
    for (const p of w.wartosc.pozycje) expect(p.nazwa).not.toMatch(marki);
  });

  it('id pozycji to kontrakt (migawka listy)', async () => {
    const w = await wczytajCennik(async () => cennikDane());
    if (!w.ok) throw new Error();
    expect(w.wartosc.pozycje.map((p) => p.id)).toEqual([
      'fundament-komplet',
      'sciany-zewnetrzne-material',
      'sciany-zewnetrzne-robocizna',
      'sciany-szczytowe-material',
      'sciany-szczytowe-robocizna',
      'sciany-dzialowe-material',
      'sciany-dzialowe-robocizna',
      'strop-komplet',
      'dach-material',
      'dach-robocizna',
      'okna-dachowe-material',
      'okna-dachowe-robocizna',
      'okna-material',
      'okna-robocizna',
      'drzwi-zewnetrzne-material',
      'drzwi-zewnetrzne-robocizna',
      'drzwi-wewnetrzne-material',
      'drzwi-wewnetrzne-robocizna',
      'schody-komplet',
      'posadzka-material',
      'posadzka-robocizna',
      'sufit-komplet',
      'sciany-wewnetrzne-komplet',
      'mebel-material',
      'ogrodzenie-material',
      'ogrodzenie-robocizna',
      'brama-furtka-komplet',
      'nawierzchnia-komplet',
      'obiekt-komplet',
      'sciany-zewnetrzne-bloczek-material',
      'sciany-zewnetrzne-cegla-material',
      'dach-dachowka-material',
      'dach-blacha-material',
      'posadzka-plytki-material',
      'posadzka-panele-material',
      'okna-pcv-material',
      'okna-drewniane-material',
    ]);
  });
});

describe('dane: założenia przedmiaru', () => {
  it('przechodzą schemat, są niezweryfikowane i mają grubość ścian budynków', async () => {
    const w = await wczytajZalozenia(async () => ({ default: zalozeniaDane() }));
    if (!w.ok) throw new Error(w.blad.join());
    expect(w.wartosc.zweryfikowane).toBe(false);
    expect(w.wartosc.uwaga).toContain('do ustalenia z projektantem');
    const z = zalozeniaPrzedmiaru(w.wartosc);
    expect(Object.keys(z).sort()).toEqual([
      'gruboscScianBudynkowMm',
      'lawaSzerokoscMm',
      'lawaWysokoscMm',
      'scianaFundamentowaGruboscMm',
      'scianaFundamentowaWysokoscMm',
    ]);
    expect(z.gruboscScianBudynkowMm).toBeGreaterThan(0);
  });

  it('ułamek i zero odrzucone', async () => {
    const baza = zalozeniaDane() as Record<string, unknown>;
    for (const zle of [{ lawaSzerokoscMm: 0.5 }, { lawaWysokoscMm: 0 }, { x: 1 }]) {
      expect((await wczytajZalozenia(async () => ({ ...baza, ...zle }))).ok).toBe(false);
    }
  });

  it('błąd źródła → porażka z komunikatem, bez wyjątku', async () => {
    const w = await wczytajZalozenia(async () => Promise.reject(new Error('x')));
    expect(w).toEqual({ ok: false, blad: ['Nie udało się wczytać: założenia.'] });
  });
});

describe('cennik fikcyjny do testów', () => {
  it('przechodzi schemat i spójność, ceny mają źródło „poglądowa” z plakietką', async () => {
    const w = await wczytajCennik(async () => fikcyjny(), await etapyProcesu());
    if (!w.ok) throw new Error(w.blad.join());
    expect(w.wartosc.opis).toContain('FIKCYJNE');
    const ceny = w.wartosc.pozycje.flatMap((p) => p.ceny);
    expect(ceny.length).toBeGreaterThan(20);
    expect(ceny.every((c) => plakietkaCeny(c) === PLAKIETKA_POGLADOWA)).toBe(true);
    expect(ceny.some((c) => c.region === '14')).toBe(true);
  });
});

describe('schemat ceny — wartości graniczne', () => {
  const ok = (c: unknown) => schematCeny.safeParse(c).success;
  it('kwota 10¹¹ przyjęta, 10¹¹ + 1 i 0,5 odrzucone, ujemna odrzucona', () => {
    expect(ok({ ...dobraCena, kwotaGr: MAKS_KWOTA_GR })).toBe(true);
    expect(ok({ ...dobraCena, kwotaGr: 0 })).toBe(true);
    expect(ok({ ...dobraCena, kwotaGr: MAKS_KWOTA_GR + 1 })).toBe(false);
    expect(ok({ ...dobraCena, kwotaGr: 0.5 })).toBe(false);
    expect(ok({ ...dobraCena, kwotaGr: -1 })).toBe(false);
  });
  it('cena poglądowa bez opisu odrzucona, z opisem przyjęta; bez daty odrzucona', () => {
    expect(ok({ ...dobraCena, zrodlo: { rodzaj: 'poglądowa' } })).toBe(false);
    expect(ok({ ...dobraCena, zrodlo: { rodzaj: 'poglądowa', opis: 'Wartość przykładowa' } })).toBe(
      true,
    );
    expect(ok({ ...dobraCena, zrodlo: { rodzaj: 'cennik' } })).toBe(true);
    const { data: _d, ...bezDaty } = dobraCena;
    expect(ok(bezDaty)).toBe(false);
  });
  it('data kalendarzowa, region z listy, źródło ze znanego rodzaju', () => {
    expect(ok({ ...dobraCena, data: '2027-02-29' })).toBe(false);
    expect(ok({ ...dobraCena, region: '03' })).toBe(false);
    expect(ok({ ...dobraCena, region: '34' })).toBe(false);
    expect(ok({ ...dobraCena, region: '32' })).toBe(true);
    expect(ok({ ...dobraCena, zrodlo: { rodzaj: 'sklep', opis: 'x' } })).toBe(false);
    expect(REGIONY).toHaveLength(17);
  });
  it('plakietka tylko dla poglądowej', () => {
    expect(plakietkaCeny(schematCeny.parse(dobraCena))).toBeNull();
  });
});

describe('bledyCennika i wczytajCennik', () => {
  const baza = (): Cennik => cennikDane() as Cennik;

  it('powtórzone id, zła jednostka i nieznany etap są błędami', () => {
    const c = baza();
    c.pozycje.push({ ...(c.pozycje[0] as Cennik['pozycje'][0]) });
    const p1 = c.pozycje[1];
    if (!p1) throw new Error();
    p1.jednostka = 'szt';
    const p2 = c.pozycje[2];
    if (!p2) throw new Error();
    p2.etap = 'nie-ma-etapu';
    const bledy = bledyCennika(c, ['stan-zero', 'stan-surowy-otwarty']);
    expect(bledy.some((b) => b.includes('Powtórzone id'))).toBe(true);
    expect(bledy.some((b) => b.includes('nie pasuje'))).toBe(true);
    expect(bledy.some((b) => b.includes('nieznany etap'))).toBe(true);
  });

  it('bez listy etapów etap nie jest sprawdzany', () => {
    expect(bledyCennika(baza())).toEqual([]);
  });

  it('elementyBezPozycji pomija robociznę i pozycje wycofane', () => {
    const c = baza();
    c.pozycje = c.pozycje.filter((p) => p.element !== 'okna' || p.rodzaj === 'robocizna');
    for (const p of c.pozycje) {
      if (p.element === 'dach' && p.rodzaj === 'material') p.wycofana = true;
    }
    expect(elementyBezPozycji(c)).toEqual(['dach', 'okna']);
  });

  it('wczytajCennik: błąd źródła, schematu i spójności → porażka z komunikatami', async () => {
    expect(await wczytajCennik(async () => Promise.reject(new Error('x')))).toEqual({
      ok: false,
      blad: ['Nie udało się wczytać: cennik.'],
    });
    const zly = await wczytajCennik(async () => ({ ...baza(), waluta: 'EUR' }));
    expect(zly.ok === false && zly.blad[0]).toContain('waluta');
    const rozjechany = baza();
    rozjechany.pozycje = [...rozjechany.pozycje, ...rozjechany.pozycje.slice(0, 1)];
    const w = await wczytajCennik(async () => rozjechany);
    expect(w.ok).toBe(false);
    const pusty = await wczytajCennik(async () => 5);
    expect(pusty.ok === false && pusty.blad[0]).toContain('(cennik)');
  });
});
