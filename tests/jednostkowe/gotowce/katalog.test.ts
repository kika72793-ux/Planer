import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import { czyWielokatWWielokacie, polozeniePunktu } from '@/geometria/wielokat';
import {
  DOPISEK_PRZYKLADOWY,
  KatalogGotowcowSchemat,
  MAKS_ROZMIARU_KATALOGU,
  MAKS_ROZMIARU_UKLADU,
  obiektyUkladu,
  podsumowanieUkladu,
  rzutUkladu,
  wczytajKatalogGotowcow,
  wczytajUklad,
  type KatalogGotowcow,
  type ZrodlaUkladow,
} from '@/gotowce/katalog';
import { kondygnacjaSciany, zgodnoscWysokosci } from '@/projekt/kondygnacje';
import { obiektDomyslny } from '@/projekt/domyslne';
import { projektDemo } from '@/projekt/demo';
import { jestLiniowy, rzutObiektu } from '@/projekt/obiekty';
import type { Dom, Projekt } from '@/projekt/schemat';
import { WERSJA_SCHEMATU } from '@/projekt/schemat';
import { ocenaErgonomii } from '@/wnetrza/ergonomiaSchodow';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { ostrzezeniaSchodow } from '@/wnetrza/schody';
import { serializuj, wczytajTekst } from '@/zapis/plik';

/*
 * E14-01a — dane i katalog gotowych układów (ADR-043). Metraże pokoi: `tests/wzorcowe/gotowce.gotowce.json`
 * liczone niezależnym skryptem `tests/wzorcowe/gotowce-licz.py` (bez kodu aplikacji).
 */

const zrodla = import.meta.glob<string>('../../../dane/gotowce/uklady/*.planer.json', {
  query: '?raw',
  import: 'default',
}) as ZrodlaUkladow;
const KATALOG_DANYCH = '../../../dane/gotowce/katalog.json';
const surowy = (sciezka: string) =>
  readFileSync(fileURLToPath(new URL(sciezka, import.meta.url)), 'utf8');

const idZSciezki = (s: string) => /([^/]+)\.planer\.json$/.exec(s)?.[1] ?? '';
const IDY = Object.keys(zrodla).map(idZSciezki).sort();

interface Wzorzec {
  uklady: Record<
    string,
    {
      powierzchniaMm2: number;
      zabudowaMm2: number;
      kondygnacje: Record<string, { pokoje: Record<string, number>; sumaMm2: number }>;
    }
  >;
}
const wzorzec = JSON.parse(surowy('../../wzorcowe/gotowce.gotowce.json')) as Wzorzec;
const tekstUkladu = (id: string) => surowy(`../../../dane/gotowce/uklady/${id}.planer.json`);
const dom = (p: Projekt): Dom => p.objects.find((o): o is Dom => o.type === 'house') as Dom;
const domy = (p: Projekt): Dom[] => p.objects.filter((o): o is Dom => o.type === 'house');

/** Graf drzwi ścian działowych kondygnacji: klucz pokoju → funkcja i sąsiedzi przez drzwi (2-punktowe ściany osiowe). */
function grafDrzwi(projekt: Projekt, d: Dom, floorId: string) {
  const pokoje = pomieszczeniaKondygnacji(projekt, d.id, floorId).pomieszczenia;
  const rodzaje = new Map(pokoje.map((p) => [p.klucz, p.nadpisanie?.use]));
  const sasiedzi = new Map<string, Set<string>>();
  const gdzie = (x: number, y: number) =>
    pokoje.find((p) => polozeniePunktu([x - d.pos[0], y - d.pos[1]], p.wielokat) === 'wewnatrz')
      ?.klucz;
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    const [p, q] = o.points as unknown as [Punkt, Punkt];
    const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const [ux, uy] = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl];
    for (const dr of o.doors) {
      const t = dr.at + dr.width / 2;
      const odsuw = o.thickness / 2 + 50;
      const [cx, cy] = [p[0] + ux * t, p[1] + uy * t];
      const a = gdzie(cx - uy * odsuw, cy + ux * odsuw);
      const b = gdzie(cx + uy * odsuw, cy - ux * odsuw);
      expect(a, `drzwi ${dr.id}`).toBeDefined();
      expect(b, `drzwi ${dr.id}`).toBeDefined();
      expect(a).not.toBe(b);
      for (const [x, y] of [
        [a, b],
        [b, a],
      ] as [string, string][]) {
        sasiedzi.set(x, (sasiedzi.get(x) ?? new Set()).add(y));
      }
    }
  }
  return { rodzaje, sasiedzi };
}

let katalog: KatalogGotowcow;
beforeAll(async () => {
  katalog = await wczytajKatalogGotowcow(() => import('@dane/gotowce/katalog.json'));
});

describe('układy — dane (każdy plik)', () => {
  it('znajduje układy', () => {
    expect(IDY.length).toBeGreaterThanOrEqual(3);
  });

  describe.each(IDY)('%s', (id) => {
    const tekst = tekstUkladu(id);
    const wczytany = wczytajTekst(tekst);
    if (!wczytany.ok) throw new Error(`Układ ${id} nie przechodzi wczytajTekst`);
    const projekt = wczytany.wartosc.projekt;

    it('wczytuje się bez migracji, w bieżącym schemacie', () => {
      expect(wczytany.wartosc.migracje).toEqual([]);
      expect(projekt.schemaVersion).toBe(WERSJA_SCHEMATU);
    });

    it('zapis → odczyt daje ten sam projekt', () => {
      const ponownie = wczytajTekst(serializuj(projekt));
      expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(projekt);
    });

    it('plik ≤ 40 kB', () => {
      expect(Buffer.byteLength(tekst)).toBeLessThanOrEqual(MAKS_ROZMIARU_UKLADU);
    });

    it('nie ma historii, wymiarów, budowy, kosztorysu, procedur, planu miejscowego ani mebli', () => {
      expect(projekt.history).toEqual([]);
      expect(projekt.dimensions).toEqual([]);
      expect(projekt.construction).toBeUndefined();
      expect(projekt.costs).toBeUndefined();
      expect(projekt.procedures).toBeUndefined();
      expect(projekt.checklist).toBeUndefined();
      expect(projekt.site.rules.local).toBeUndefined();
      for (const d of projekt.objects.filter((o): o is Dom => o.type === 'house')) {
        expect(d.interiorStyle).toBeUndefined();
        for (const f of d.floors) expect(f.furniture).toEqual([]);
      }
    });

    it('domy leżą z rot = 0, a obiekty wewnątrz działki pliku', () => {
      for (const o of projekt.objects) {
        if (o.type === 'house') expect(o.rot).toBe(0);
        const granica = projekt.site.boundary;
        const punkty = jestLiniowy(o) ? o.points : rzutObiektu(o);
        for (const p of punkty) expect(polozeniePunktu(p, granica)).toBe('wewnatrz');
        if (!jestLiniowy(o)) expect(czyWielokatWWielokacie(rzutObiektu(o), granica)).toBe(true);
      }
    });

    it('pokoje: bez osieroconych nadpisań, każdy z funkcją, zgodne ze wzorcem ze skryptu', () => {
      const oczekiwane = wzorzec.uklady[id];
      expect(oczekiwane).toBeDefined();
      expect(Object.keys(oczekiwane?.kondygnacje ?? {}).sort()).toEqual(
        domy(projekt)
          .flatMap((d) => d.floors.map((f) => f.id))
          .sort(),
      );
      for (const d of domy(projekt)) {
        for (const f of d.floors) {
          const wynik = pomieszczeniaKondygnacji(projekt, d.id, f.id);
          expect(wynik.osierocone).toEqual([]);
          for (const p of wynik.pomieszczenia) expect(p.nadpisanie?.use).toBeDefined();
          const policzone = Object.fromEntries(
            wynik.pomieszczenia.map((p) => [p.klucz, p.poleMm2]),
          );
          expect(policzone).toEqual(oczekiwane?.kondygnacje[f.id]?.pokoje);
        }
      }
      const podsumowanie = podsumowanieUkladu(projekt);
      expect(podsumowanie.powierzchniaMm2).toBe(oczekiwane?.powierzchniaMm2);
      expect(podsumowanie.zabudowaMm2).toBe(oczekiwane?.zabudowaMm2);
    });

    it('wysokości kondygnacji zgodne z wysokością domu, schody bez ostrzeżeń (2h + s)', () => {
      for (const d of domy(projekt)) {
        expect(zgodnoscWysokosci(d).zgodna).toBe(true);
        for (const f of d.floors) {
          for (const s of f.stairs) {
            expect(ocenaErgonomii(f.height + f.slab, s.risers, s.going).zgodna).toBe(true);
            expect(ostrzezeniaSchodow(projekt, d.id, f.id, s.id)).toEqual([]);
          }
        }
      }
    });

    it('drzwi łączą dwa pomieszczenia; poza spiżarnią i garderobą każde pomieszczenie jest osiągalne z holu, korytarza lub salonu bez przejścia przez sypialnię', () => {
      for (const d of domy(projekt)) {
        for (const f of d.floors) {
          const { rodzaje, sasiedzi } = grafDrzwi(projekt, d, f.id);
          const wynik = [...rodzaje.keys()].filter((k) => rodzaje.get(k) !== 'storage');
          const osiagniete = new Set(
            [...rodzaje.keys()].filter((k) =>
              ['hall', 'corridor', 'living'].includes(rodzaje.get(k) ?? ''),
            ),
          );
          const kolejka = [...osiagniete];
          while (kolejka.length > 0) {
            const k = kolejka.pop() as string;
            if (rodzaje.get(k) === 'bedroom') continue; // sypialnia nie jest przejściem
            for (const n of sasiedzi.get(k) ?? []) {
              if (!osiagniete.has(n)) {
                osiagniete.add(n);
                kolejka.push(n);
              }
            }
          }
          expect(wynik.filter((k) => !osiagniete.has(k))).toEqual([]);
        }
      }
    });
  });
});

describe('katalog gotowców', () => {
  const ZAKAZANE =
    /\b(archon|murator|dom w|domy w|projekt gotowy|gotowy projekt|extradom|z500|pracownia|biuro|jan|anna|ola|kasia|tomek)\b/i;

  it('mieści się w 24 kB i przechodzi schemat', () => {
    expect(Buffer.byteLength(surowy(KATALOG_DANYCH))).toBeLessThanOrEqual(MAKS_ROZMIARU_KATALOGU);
    expect(KatalogGotowcowSchemat.safeParse(katalog).success).toBe(true);
  });

  it('id unikalne i równe nazwom plików (w obie strony)', () => {
    const idKatalogu = katalog.uklady.map((u) => u.id);
    expect(new Set(idKatalogu).size).toBe(idKatalogu.length);
    expect([...idKatalogu].sort()).toEqual(IDY);
  });

  it('pola pochodne = podsumowanieUkladu', () => {
    for (const u of katalog.uklady) {
      const w = wczytajTekst(tekstUkladu(u.id));
      if (!w.ok) throw new Error(u.id);
      const p = podsumowanieUkladu(w.wartosc.projekt);
      expect({
        kondygnacje: u.kondygnacje,
        sypialnie: u.sypialnie,
        lazienki: u.lazienki,
        gabinet: u.gabinet,
        garaz: u.garaz,
        dach: u.dach,
        powierzchniaMm2: u.powierzchniaMm2,
        zabudowaMm2: u.zabudowaMm2,
        obwiedniaMm: u.obwiedniaMm,
      }).toEqual(p);
    }
  });

  it('rodzaj zgodny z kondygnacjami', () => {
    for (const u of katalog.uklady) {
      const w = wczytajTekst(tekstUkladu(u.id));
      if (!w.ok) throw new Error(u.id);
      const rodzaje = dom(w.wartosc.projekt).floors.map((f) => f.kind);
      if (u.rodzaj === 'parterowy') expect(rodzaje).toEqual(['ground']);
      if (u.rodzaj === 'poddasze') expect(rodzaje).toEqual(['ground', 'attic']);
      if (u.rodzaj === 'pietrowy') expect(rodzaje).toContain('upper');
    }
  });

  it('skład 24 układów: 8 parterowych (w tym 2 z garażem, 70–140 m²), 6 z poddaszem, 6 piętrowych, 4 bliźniacze', () => {
    const wg = (r: string) => katalog.uklady.filter((u) => u.rodzaj === r);
    expect(katalog.uklady).toHaveLength(24);
    expect(
      [wg('parterowy'), wg('poddasze'), wg('pietrowy'), wg('blizniak')].map((l) => l.length),
    ).toEqual([8, 6, 6, 4]);
    expect(wg('parterowy').filter((u) => u.garaz === 'w-bryle')).toHaveLength(2);
    for (const u of wg('parterowy')) {
      expect(u.powierzchniaMm2).toBeGreaterThanOrEqual(70_000_000);
      expect(u.powierzchniaMm2).toBeLessThanOrEqual(140_000_000);
    }
    expect(new Set(katalog.uklady.map((u) => u.nazwa)).size).toBe(katalog.uklady.length);
  });

  it('bliźniaki: 2 segmenty (1 dom) i 2 pary (2 domy stykające się bez nachodzenia, ściana wspólna bez otworów)', () => {
    const blizniaki = katalog.uklady.filter((u) => u.rodzaj === 'blizniak');
    const liczbaDomow = blizniaki.map((u) => {
      const w = wczytajTekst(tekstUkladu(u.id));
      if (!w.ok) throw new Error(u.id);
      const d = domy(w.wartosc.projekt);
      const otwory = (x: Dom, bok: number) =>
        x.walls.find((s) => s.side === bok)?.openings.length ?? 0;
      expect(u.opis.toLowerCase()).toContain('wymaga sprawdzenia przepisów');
      if (d.length === 1) {
        const x = d[0] as Dom;
        expect(u.opis).toContain('do ustawienia przy granicy działki');
        expect(otwory(x, 1) === 0 || otwory(x, 3) === 0).toBe(true);
      } else {
        const [a, b] = d as [Dom, Dom];
        const nachodzenie =
          Math.max(
            0,
            Math.min(a.pos[0] + a.size[0], b.pos[0] + b.size[0]) - Math.max(a.pos[0], b.pos[0]),
          ) *
          Math.max(
            0,
            Math.min(a.pos[1] + a.size[1], b.pos[1] + b.size[1]) - Math.max(a.pos[1], b.pos[1]),
          );
        expect(nachodzenie).toBe(0);
        expect(a.pos[0] + a.size[0]).toBe(b.pos[0]); // styk wzdłuż całej ściany
        expect(a.pos[1]).toBe(b.pos[1]);
        expect(a.size[1]).toBe(b.size[1]);
        expect(otwory(a, 1)).toBe(0);
        expect(otwory(b, 3)).toBe(0);
        expect(u.obwiedniaMm).toEqual([a.size[0] + b.size[0], a.size[1]]);
      }
      return d.length;
    });
    expect(liczbaDomow.sort()).toEqual([1, 1, 2, 2]);
  });

  it('liczebnik przy „sypialnie” w opisie = liczba pokoi bedroom w całym domu (w parze: na dom)', () => {
    // Reguła: liczymy pokoje `use: bedroom` na wszystkich kondygnacjach, dzielone przez liczbę domów;
    // opis może mieć najwyżej jeden liczebnik (jedna/dwie/trzy/cztery) przed słowem „sypialni*”.
    const liczby: Record<string, number> = { jedna: 1, dwie: 2, trzy: 3, cztery: 4 };
    for (const u of katalog.uklady) {
      const w = wczytajTekst(tekstUkladu(u.id));
      if (!w.ok) throw new Error(u.id);
      const d = domy(w.wartosc.projekt);
      const sypialnie = d.reduce(
        (s, x) =>
          s + x.floors.reduce((f, k) => f + k.rooms.filter((r) => r.use === 'bedroom').length, 0),
        0,
      );
      const trafienia = [...u.opis.matchAll(/\b(jedna|dwie|trzy|cztery) sypialni/g)].map(
        (m) => liczby[m[1] as string],
      );
      expect(trafienia.length, u.id).toBeLessThanOrEqual(1);
      for (const n of trafienia) expect(n, u.id).toBe(sypialnie / d.length);
    }
  });

  it('łączny rozmiar układów ≤ 400 kB', () => {
    const suma = IDY.reduce((s, id) => s + Buffer.byteLength(tekstUkladu(id)), 0);
    expect(suma).toBeLessThanOrEqual(400 * 1024);
  });

  it('opis dla laika bez żargonu „na siatce 100 mm”', () => {
    for (const u of katalog.uklady) expect(u.opis, u.id).not.toMatch(/siatc/i);
  });

  it('nazwy opisowe, bez zakazanych wzorców, z dopiskiem „układ przykładowy”', () => {
    for (const u of katalog.uklady) {
      expect(`${u.nazwa} ${u.opis}`).not.toMatch(ZAKAZANE);
      expect(u.opis).toContain(DOPISEK_PRZYKLADOWY);
      expect(u.opis).toMatch(/układ przykładowy — nie jest projektem budowlanym/i);
      expect(u.zweryfikowane).toBe(false);
      expect(u.zrodlo).toEqual({ rodzaj: 'wlasny', autor: 'Planer Działki', data: '2026-11-11' });
    }
  });

  it('odrzuca zdublowane id i złe dane', async () => {
    const u = katalog.uklady[0];
    const zdublowany = { ...katalog, uklady: [u, u] };
    await expect(wczytajKatalogGotowcow(async () => ({ default: zdublowany }))).rejects.toThrow(
      /Powtórzony identyfikator układu/,
    );
    await expect(wczytajKatalogGotowcow(async () => ({ default: { id: 'x' } }))).rejects.toThrow();
  });
});

describe('wczytajUklad', () => {
  it('wczytuje układ z katalogu', async () => {
    const wynik = await wczytajUklad(IDY[0] as string, zrodla);
    expect(wynik.ok).toBe(true);
  });

  it('nieznany id, błędny id i klucze z prototypu — komunikat, nie wyjątek ani cudze dane', async () => {
    for (const id of ['nie-ma-takiego', 'constructor']) {
      const w = await wczytajUklad(id, zrodla);
      expect(w).toEqual({ ok: false, blad: `Nie ma układu „${id}”` });
    }
    for (const id of ['__proto__', 'toString', 'hasOwnProperty', '', '../x']) {
      const w = await wczytajUklad(id, zrodla);
      expect(w.ok).toBe(false);
      expect(!w.ok && w.blad).toMatch(/Niepoprawny identyfikator/);
    }
  });

  it('zwraca własny klucz o nazwie z prototypu', async () => {
    const tekst = tekstUkladu(IDY[0] as string);
    const w = await wczytajUklad('constructor', {
      '/x/constructor.planer.json': async () => tekst,
    });
    expect(w.ok).toBe(true);
  });

  it('błąd pobrania i uszkodzony plik dają komunikat', async () => {
    const pobranie = await wczytajUklad('a', {
      '/x/a.planer.json': () => Promise.reject(new Error('sieć')),
    });
    expect(pobranie).toEqual({
      ok: false,
      blad: 'Nie udało się pobrać układu „a” — sprawdź połączenie i spróbuj ponownie',
    });
    const uszkodzony = await wczytajUklad('a', { '/x/a.planer.json': async () => '{nie json' });
    expect(uszkodzony.ok).toBe(false);
    expect(!uszkodzony.ok && uszkodzony.blad).toMatch(/JSON/);
  });
});

describe('podsumowanieUkladu, obiektyUkladu, rzutUkladu', () => {
  const wczytaj = (id: string): Projekt => {
    const w = wczytajTekst(tekstUkladu(id));
    if (!w.ok) throw new Error(id);
    return w.wartosc.projekt;
  };
  const A = 'parterowy-3-sypialnie-dwuspadowy';
  const B = 'poddasze-2-sypialnie-gabinet';
  const C = 'pietrowy-4-sypialnie-garaz';

  it('liczy pochodne pola wprost z pliku (garaż nie wchodzi do metrażu)', () => {
    expect(podsumowanieUkladu(wczytaj(A))).toEqual({
      kondygnacje: 1,
      sypialnie: 3,
      lazienki: 1,
      gabinet: false,
      garaz: 'brak',
      dach: 'gable',
      powierzchniaMm2: 111_680_000,
      zabudowaMm2: 130_000_000,
      obwiedniaMm: [13000, 10000],
    });
    expect(podsumowanieUkladu(wczytaj(B)).gabinet).toBe(true);
    const c = podsumowanieUkladu(wczytaj(C));
    expect(c.garaz).toBe('w-bryle');
    expect(c.dach).toBe('hip');
    expect(c.sypialnie).toBe(4);
  });

  it('rozpoznaje garaż osobny, projekt bez domu i bez budynków', () => {
    const demo = projektDemo();
    const zGarazem: Projekt = {
      ...demo,
      objects: [...demo.objects, obiektDomyslny('garage', 'garaz-1', [1000, 1000])],
    };
    expect(podsumowanieUkladu(zGarazem).garaz).toBe('osobny');
    const bezDomu: Projekt = { ...demo, objects: [obiektDomyslny('garage', 'garaz-1')] };
    const p = podsumowanieUkladu(bezDomu);
    expect(p.dach).toBe('flat');
    expect(p.kondygnacje).toBe(0);
    const pusty = podsumowanieUkladu({ ...demo, objects: [] });
    expect(pusty).toMatchObject({ dach: 'flat', kondygnacje: 0, obwiedniaMm: [0, 0] });
    expect(rzutUkladu({ ...demo, objects: [] }, 'x')).toMatchObject({
      szerokoscMm: 0,
      budynki: [],
      pokoje: [],
    });
  });

  it('obiektyUkladu zwraca wszystkie obiekty jako nową tablicę', () => {
    const p = wczytaj(A);
    const o = obiektyUkladu(p);
    expect(o).toEqual(p.objects);
    expect(o).not.toBe(p.objects);
  });

  it('rzut parteru: obrys od (0, 0), pokoje, ściany i schody', () => {
    const p = wczytaj(B);
    const rzut = rzutUkladu(p, 'dom-1-parter');
    expect(rzut.szerokoscMm).toBe(9000);
    expect(rzut.glebokoscMm).toBe(8000);
    expect(rzut.budynki).toEqual([
      [
        [0, 0],
        [9000, 0],
        [9000, 8000],
        [0, 8000],
      ],
    ]);
    expect(rzut.pokoje.map((x) => x.nazwa).sort()).toEqual(
      ['Salon', 'Kuchnia', 'Przedpokój', 'WC', 'Gabinet'].sort(),
    );
    expect(rzut.sciany).toHaveLength(4);
    expect(rzut.schody).toHaveLength(1);
    for (const w of rzut.pokoje.flatMap((x) => x.wielokat)) {
      expect(w[0]).toBeGreaterThanOrEqual(0);
      expect(w[0]).toBeLessThanOrEqual(9000);
    }
    // Pierwszy punkt ściany działowej: pozycja domu (6000, 8000) + (5550, 200) − obwiednia (6000, 8000).
    expect(rzut.sciany[0]?.[0]).toEqual([5550, 200]);
    const poddasze = rzutUkladu(p, 'dom-1-poddasze');
    expect(poddasze.pokoje).toHaveLength(4);
    expect(poddasze.schody).toEqual([]);
  });

  it('nieznana kondygnacja — pusty rzut pokoi, ścian i schodów', () => {
    const rzut = rzutUkladu(wczytaj(A), 'nie-ma');
    expect(rzut.pokoje).toEqual([]);
    expect(rzut.sciany).toEqual([]);
    expect(rzut.schody).toEqual([]);
    expect(rzut.budynki).toHaveLength(1);
  });
});

describe('czas (rozgrzewka 3, najlepszy z 15; parsowanie poza pomiarem)', () => {
  // Zmierzone pod pokryciem v8: najgorszy układ ok. 0,74 ms (najlepszy z 15); próg 3 ms (≥ 2× pomiaru, zapas na obciążoną maszynę).
  const PROG_MS = 3;

  it('podsumowanie i rzuty wszystkich kondygnacji najgorszego układu mieszczą się w budżecie', () => {
    const najgorszy = Math.max(
      ...IDY.map((id) => {
        const tekst = tekstUkladu(id);
        let min = Infinity;
        for (let i = 0; i < 18; i++) {
          const w = wczytajTekst(tekst);
          if (!w.ok) throw new Error(id);
          const p = w.wartosc.projekt;
          const t0 = performance.now();
          podsumowanieUkladu(p);
          for (const f of dom(p).floors) rzutUkladu(p, f.id);
          if (i >= 3) min = Math.min(min, performance.now() - t0);
        }
        return min;
      }),
    );
    expect(najgorszy).toBeLessThan(PROG_MS);
  });
});
