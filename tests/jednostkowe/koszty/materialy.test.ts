import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { wczytajCennik } from '@/koszty/cennik';
import { RODZAJE_ELEMENTOW } from '@/koszty/jednostki';
import { linkSprawdz } from '@/koszty/linkiSklepow';
import {
  bledyMaterialow,
  bledySklepow,
  kluczBrakuNormy,
  wczytajMaterialy,
  wczytajSklepy,
  type ZestawMaterialow,
} from '@/koszty/materialy';

const czytaj = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../../${sciezka}`, import.meta.url), 'utf8'));
const materialyDane = () => czytaj('dane/ceny/materialy.json');

async function zestaw(): Promise<ZestawMaterialow> {
  const c = await wczytajCennik(async () => czytaj('dane/ceny/cennik.json'));
  if (!c.ok) throw new Error(c.blad.join('; '));
  const w = await wczytajMaterialy(
    async () => materialyDane(),
    c.wartosc.pozycje.map((p) => p.id),
  );
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
}

/** Elementy bez materiału budowlanego (wyposażenie, obiekty własne). */
const BEZ_MATERIALU = ['mebel', 'obiekt'];

describe('dane materiałów (E18-02a)', () => {
  it('wczytuje się ze schematem i spójnością (pozycje cennika istnieją)', async () => {
    expect((await zestaw()).materialy.length).toBeGreaterThan(0);
  });

  it('id unikalne, a lista id to kontrakt (migawka)', async () => {
    const ids = (await zestaw()).materialy.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([
      'beton-fundamentowy',
      'stal-zbrojeniowa',
      'bloczki-scienne',
      'cegla-scienna',
      'zaprawa-murarska',
      'bloczki-dzialowe',
      'beton-stropowy',
      'plyta-stropowa',
      'dachowka-ceramiczna',
      'blacha-dachowa',
      'membrana-dachowa',
      'okno-dachowe',
      'okno-pcv',
      'okno-drewniane',
      'drzwi-zewnetrzne',
      'drzwi-wewnetrzne',
      'schody-gotowe',
      'plytki-podlogowe',
      'klej-do-plytek',
      'panele-podlogowe',
      'plyta-gipsowo-kartonowa',
      'farba-wewnetrzna',
      'tynk-gipsowy',
      'siatka-ogrodzeniowa',
      'slupki-ogrodzeniowe',
      'brama-furtka',
      'kostka-brukowa',
      'kruszywo-podbudowa',
    ]);
  });

  it('każdy element przedmiaru z materiałem budowlanym ma co najmniej jeden materiał', async () => {
    const z = await zestaw();
    for (const e of RODZAJE_ELEMENTOW.filter((x) => !BEZ_MATERIALU.includes(x))) {
      expect(
        z.materialy.some((m) => m.zrodla.some((s) => s.element === e)),
        e,
      ).toBe(true);
    }
  });

  it('brak nazw firm i marek w nazwie i frazie', async () => {
    const marki =
      /ytong|velux|fakro|roto|leroy|castorama|bricoman|\bobi\b|allegro|knauf|baumit|rockwool|wienerberger|solbet|ikea|bosch|schuco|drutex|weber|bruk-bet|polbruk|braas|creaton|ruukki|budmat|tondach|termalica|silka|h\+h|cemex|atlas|ceresit|dulux|tikkurila|śnieżka|gamet|wisniowski|pruszynski/i;
    for (const m of (await zestaw()).materialy) {
      expect(m.nazwa).not.toMatch(marki);
      expect(m.fraza).not.toMatch(marki);
    }
  });

  it('normy tylko ze źródłem: bez źródła brak zużycia i wpis doUzupelnienia', async () => {
    const z = await zestaw();
    const braki = new Set<string>();
    for (const m of z.materialy) {
      for (const s of m.zrodla) {
        if (s.zuzycie === undefined) braki.add(kluczBrakuNormy(m.id, s.element));
        else expect(s.zuzycie.zrodlo.url.startsWith('https://')).toBe(true);
      }
    }
    expect(new Set(z.doUzupelnienia.map((d) => d.klucz))).toEqual(braki);
  });

  it('wykrywa błędy spójności', async () => {
    const z = await zestaw();
    const pierwszy = z.materialy[0];
    if (!pierwszy) throw new Error('brak materiałów');
    const zly: ZestawMaterialow = {
      ...z,
      materialy: [
        { ...pierwszy, pozycjaCennika: 'nie-ma' },
        { ...pierwszy, zrodla: [{ element: 'okna', miara: 'dlugoscMm' }] },
      ],
      doUzupelnienia: [{ klucz: 'zbedny', opis: 'x' }],
    };
    const bledy = bledyMaterialow(zly, ['fundament-komplet']).join('\n');
    expect(bledy).toMatch(/Powtórzone id materiału/);
    expect(bledy).toMatch(/nieznana pozycja cennika/);
    expect(bledy).toMatch(/nie pasuje do „okna”/);
    expect(bledy).toMatch(/bez brakującej normy/);
    expect(bledy).toMatch(/Brak wpisu doUzupelnienia/);
  });

  it('norma ze źródłem: https i data dostępu wymagane, wpis doUzupelnienia zbędny', async () => {
    const dane = JSON.parse(JSON.stringify(materialyDane())) as ZestawMaterialow;
    const m = dane.materialy[0];
    if (!m) throw new Error('brak materiałów');
    const zrodlo = {
      opis: 'Karta techniczna',
      url: 'https://example.org/karta',
      dostep: '2026-11-16',
    };
    const z0 = m.zrodla[0];
    if (!z0) throw new Error('brak źródła');
    z0.zuzycie = { ilosc: 3, na: 2, zrodlo };
    dane.doUzupelnienia = dane.doUzupelnienia.filter(
      (d) => d.klucz !== kluczBrakuNormy(m.id, z0.element),
    );
    expect((await wczytajMaterialy(async () => dane)).ok).toBe(true);
    for (const zle of [
      { ...zrodlo, url: 'http://example.org/karta' },
      { ...zrodlo, dostep: '2026-13-40' },
      { ...zrodlo, dostep: undefined },
    ]) {
      z0.zuzycie = { ilosc: 3, na: 2, zrodlo: zle as typeof zrodlo };
      expect((await wczytajMaterialy(async () => dane)).ok).toBe(false);
    }
    z0.zuzycie = { ilosc: 1.5, na: 2, zrodlo };
    expect((await wczytajMaterialy(async () => dane)).ok).toBe(false);
  });

  it('błąd źródła danych to porażka, nie wyjątek', async () => {
    const w = await wczytajMaterialy(async () => {
      throw new Error('x');
    });
    expect(w.ok).toBe(false);
  });
});

describe('sklepy (E18-02a)', () => {
  it('lista szablonów jest pusta do decyzji właściciela (ADR-047), schemat poprawny', async () => {
    const w = await wczytajSklepy(async () => czytaj('dane/ceny/sklepy.json'));
    if (!w.ok) throw new Error(w.blad.join('; '));
    expect(w.wartosc.sklepy).toEqual([]);
  });

  it('szablony sklepów są sprawdzane przez linkSprawdz i mają unikalne id', () => {
    const baza = { id: 'x', wersja: '0.1.0', opis: 'o' };
    const ok = { id: 'a', nazwa: 'A', szablon: 'https://a.example/s?q={q}' };
    expect(bledySklepow({ ...baza, sklepy: [ok] })).toEqual([]);
    expect(bledySklepow({ ...baza, sklepy: [ok, ok] }).join()).toMatch(/Powtórzone id/);
    expect(
      bledySklepow({ ...baza, sklepy: [{ ...ok, szablon: 'http://a.example/s?q={q}' }] }),
    ).toHaveLength(1);
  });
});

describe('linkSprawdz (E18-02a)', () => {
  it('wzorzec z niezależnego skryptu Python (linki-licz.py)', () => {
    const wzorzec = czytaj('tests/wzorcowe/linki.oczekiwane.json') as {
      szablon: string;
      fraza: string;
      link: string;
    }[];
    expect(wzorzec.length).toBeGreaterThan(0);
    for (const w of wzorzec)
      expect(linkSprawdz(w.szablon, w.fraza)).toEqual({ ok: true, wartosc: w.link });
  });

  it('fraza „bloczek 24 & cement/?#” jest zakodowana', () => {
    const w = linkSprawdz('https://sklep.example/szukaj?q={q}', 'bloczek 24 & cement/?#');
    expect(w).toEqual({
      ok: true,
      wartosc: 'https://sklep.example/szukaj?q=bloczek%2024%20%26%20cement%2F%3F%23',
    });
  });

  it('znacznik w ścieżce działa, port w hoście dozwolony', () => {
    expect(linkSprawdz('https://sklep.example:8443/s/{q}', 'cegła')).toEqual({
      ok: true,
      wartosc: 'https://sklep.example:8443/s/ceg%C5%82a',
    });
  });

  it.each([
    ['http:', 'http://a.pl/s?q={q}'],
    ['javascript:', 'javascript:alert({q})'],
    ['data:', 'data:text/html,{q}'],
    ['bez {q}', 'https://a.pl/szukaj'],
    ['{q} w hoście', 'https://{q}.a.pl/s'],
    ['{q} w hoście (subdomena)', 'https://a{q}.pl/'],
    ['dane logowania', 'https://a.pl@b.pl/{q}'],
    ['dane logowania w hoście', 'https://{q}@b.pl/'],
    ['odwrotny ukośnik', 'https://a.pl\\@b.pl/{q}'],
    ['dwa {q}', 'https://a.pl/{q}/{q}'],
    ['fragment', 'https://a.pl/s#{q}'],
    ['białe znaki', 'https://a.pl/s ?q={q}'],
    ['pusty', ''],
    ['host w nawiasach', 'https://[x]/{q}'],
    ['bez ścieżki', 'https://a.pl'],
  ])('odrzuca szablon: %s', (_nazwa, szablon) => {
    expect(linkSprawdz(szablon, 'cement').ok).toBe(false);
  });

  it('odrzuca pustą frazę i link dłuższy niż 2000 znaków', () => {
    expect(linkSprawdz('https://a.pl/s?q={q}', '   ').ok).toBe(false);
    expect(linkSprawdz('https://a.pl/s?q={q}', 'x'.repeat(2000)).ok).toBe(false);
    expect(linkSprawdz('https://a.pl/s?q={q}', 'x'.repeat(100)).ok).toBe(true);
  });
});

describe('wczytywanie danych — ścieżki błędów (E18-02a)', () => {
  it('materiały: niezgodny schemat, spójność i moduł z default', async () => {
    expect((await wczytajMaterialy(async () => ({ id: 'x' }))).ok).toBe(false);
    expect((await wczytajMaterialy(async () => 5)).ok).toBe(false);
    const ok = await wczytajMaterialy(async () => ({ default: materialyDane() }));
    expect(ok.ok).toBe(true);
    const dane = JSON.parse(JSON.stringify(materialyDane())) as ZestawMaterialow;
    dane.materialy.push(dane.materialy[0] as never);
    const zly = await wczytajMaterialy(async () => dane);
    expect(zly.ok).toBe(false);
  });

  it('sklepy: błąd źródła, schematu i szablonu', async () => {
    const baza = { id: 'x', wersja: '0.1.0', opis: 'o' };
    const wczytaj = async (d: unknown) => (await wczytajSklepy(async () => d)).ok;
    expect(
      await wczytajSklepy(async () => {
        throw new Error('x');
      }).then((w) => w.ok),
    ).toBe(false);
    expect(await wczytaj({ id: 'x' })).toBe(false);
    expect(
      await wczytaj({ ...baza, sklepy: [{ id: 'a', nazwa: 'A', szablon: 'https://a.pl/' }] }),
    ).toBe(false);
    expect(
      await wczytaj({
        default: { ...baza, sklepy: [{ id: 'a', nazwa: 'A', szablon: 'https://a.pl/?q={q}' }] },
      }),
    ).toBe(true);
  });

  it('doUzupelnienia: powtórzony klucz', async () => {
    const dane = JSON.parse(JSON.stringify(materialyDane())) as ZestawMaterialow;
    const d = dane.doUzupelnienia[0];
    if (!d) throw new Error('brak');
    dane.doUzupelnienia.push(d);
    expect(bledyMaterialow(dane).join()).toMatch(/Powtórzony wpis/);
  });
});
