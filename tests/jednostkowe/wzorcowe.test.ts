import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { dlugosciBokow, pole, odlegloscOdBrzegu, odlegloscWielokatow } from '@/geometria/wielokat';
import {
  czyOkragly,
  dlugoscOgrodzenia,
  KATEGORIA,
  maPolozenie,
  powierzchniaZabudowy,
  rzutObiektu,
  srodekObiektu,
} from '@/projekt/obiekty';
import { cofnij, nowaHistoria, ponow, wykonaj } from '@/projekt/historia';
import { odlegloscDoPokazania, odlegloscOdBoku } from '@/projekt/odleglosci';
import { scianyDomu } from '@/projekt/sciany';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { TOLERANCJA_OBLICZEN } from '@/wspolne/jednostki';
import { serializuj, wczytajTekst } from '@/zapis/plik';

// Każdy projekt wzorcowy musi się wczytać aktualną wersją aplikacji (z migracją), a zapis
// i ponowny odczyt nie mogą niczego zmienić. Jeśli obok leży <nazwa>.oczekiwane.json,
// wczytany projekt musi być mu równy (stare pliki), a gdy plik ma pole `wymiary` (E2-10) —
// wymiary policzone z projektu muszą zgadzać się z wartościami wyliczonymi ręcznie.
const KATALOG = fileURLToPath(new URL('../wzorcowe/', import.meta.url));
const pliki = readdirSync(KATALOG).filter((p) => p.endsWith('.planer.json'));

interface Wymiary {
  bokiDzialkiMm: number[];
  poleDzialkiMm2: number;
  poleDzialkiM2: number;
  powierzchniaZabudowyMm2: number;
  /** Najmniejsza odległość obiektu od któregokolwiek boku granicy (wartość pokazana, floor mm). */
  odlegloscOdGranicyMm: Record<string, number>;
  odlegloscMiedzyObiektamiMm?: { a: string; b: string; mm: number }[];
  dlugoscOgrodzeniaMm?: Record<string, number>;
  /**
   * E3-03: odległość korony zieleni (drzewo, krzew) od granicy. Osobne pole, bo `maOdleglosc`
   * obejmuje tylko budynki, zadaszenia i instalacje (zieleń i nawierzchnie nie mają progów,
   * ADR-023), więc starsze wzorce nie muszą jej podawać; gdy pole jest, klucze = cała zieleń.
   */
  odlegloscZielenOdGranicyMm?: Record<string, number>;
  wymiaryReczneMm?: Record<string, number>;
  /** E2-11: długości ścian budynku w kolejności boków obrysu (mm, liczone ręcznie). */
  dlugosciScianMm?: Record<string, number[]>;
  /** E2-11: identyfikatory otworów na kolejnych ścianach budynku. */
  otworyNaScianach?: Record<string, string[][]>;
}

/** Obiekty, dla których oczekiwane wymiary muszą podawać odległość od granicy. */
const maOdleglosc = (o: Obiekt) =>
  ['budynek', 'zadaszenie', 'instalacja'].includes(KATEGORIA[o.type]);

/** Odległość między dwoma obiektami (mm): koło liczone dokładnie (środek i promień). */
function odlegloscObiektow(a: Obiekt, b: Obiekt): number {
  if (!maPolozenie(a) || !maPolozenie(b)) throw new Error('Ogrodzenie nie ma rzutu');
  const r = (o: { size: [number, number] }) => o.size[0] / 2;
  if (czyOkragly(a) && czyOkragly(b)) {
    const [s, t] = [srodekObiektu(a), srodekObiektu(b)];
    return Math.hypot(s[0] - t[0], s[1] - t[1]) - r(a) - r(b);
  }
  if (czyOkragly(a)) return odlegloscOdBrzegu(srodekObiektu(a), rzutObiektu(b)) - r(a);
  if (czyOkragly(b)) return odlegloscOdBrzegu(srodekObiektu(b), rzutObiektu(a)) - r(b);
  return odlegloscWielokatow(rzutObiektu(a), rzutObiektu(b));
}

function sprawdzWymiary(projekt: Projekt, w: Wymiary) {
  const granica = projekt.site.boundary;
  const dlugosci = dlugosciBokow(granica);
  expect(dlugosci).toHaveLength(w.bokiDzialkiMm.length);
  dlugosci.forEach((d, i) => expect(d).toBeCloseTo(w.bokiDzialkiMm[i] as number, 3));
  expect(pole(granica)).toBeCloseTo(w.poleDzialkiMm2, 3);
  expect(w.poleDzialkiM2).toBe(w.poleDzialkiMm2 / 1_000_000);
  expect(powierzchniaZabudowy(projekt)).toBeCloseTo(w.powierzchniaZabudowyMm2, 3);

  const odpowiedzi = Object.keys(w.odlegloscOdGranicyMm).sort();
  expect(odpowiedzi).toEqual(
    projekt.objects
      .filter(maOdleglosc)
      .map((o) => o.id)
      .sort(),
  );
  for (const o of projekt.objects.filter(maOdleglosc)) {
    const odleglosci = granica.map(
      (_, bok) => odlegloscOdBoku(o, granica, bok)?.odleglosc ?? Infinity,
    );
    expect(odlegloscDoPokazania(Math.min(...odleglosci)), `odległość ${o.id}`).toBe(
      w.odlegloscOdGranicyMm[o.id],
    );
  }
  if (w.odlegloscZielenOdGranicyMm) {
    const zielen = projekt.objects.filter((o) => KATEGORIA[o.type] === 'zielen');
    expect(Object.keys(w.odlegloscZielenOdGranicyMm).sort()).toEqual(
      zielen.map((o) => o.id).sort(),
    );
    for (const o of zielen) {
      const odleglosci = granica.map(
        (_, bok) => odlegloscOdBoku(o, granica, bok)?.odleglosc ?? Infinity,
      );
      expect(odlegloscDoPokazania(Math.min(...odleglosci)), `odległość korony ${o.id}`).toBe(
        w.odlegloscZielenOdGranicyMm[o.id],
      );
    }
  }
  for (const { a, b, mm } of w.odlegloscMiedzyObiektamiMm ?? []) {
    const oa = projekt.objects.find((o) => o.id === a);
    const ob = projekt.objects.find((o) => o.id === b);
    if (!oa || !ob) throw new Error(`Brak obiektu ${a} lub ${b}`);
    expect(odlegloscDoPokazania(odlegloscObiektow(oa, ob)), `${a} – ${b}`).toBe(mm);
  }
  for (const [id, mm] of Object.entries(w.dlugoscOgrodzeniaMm ?? {})) {
    const o = projekt.objects.find((x) => x.id === id);
    if (o?.type !== 'fence') throw new Error(`Brak ogrodzenia ${id}`);
    expect(Math.floor(dlugoscOgrodzenia(o) + TOLERANCJA_OBLICZEN)).toBe(mm);
  }
  for (const [id, mm] of Object.entries(w.wymiaryReczneMm ?? {})) {
    const d = projekt.dimensions.find((x) => x.id === id);
    if (!d) throw new Error(`Brak wymiaru ${id}`);
    const dlugosc = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]);
    expect(Math.floor(dlugosc + TOLERANCJA_OBLICZEN), `wymiar ${id}`).toBe(mm);
  }
  for (const [id, dlugosci] of Object.entries(w.dlugosciScianMm ?? {})) {
    const b = projekt.objects.find((x) => x.id === id);
    if (b?.type !== 'house' && b?.type !== 'garage' && b?.type !== 'outbuilding') {
      throw new Error(`Brak budynku ${id}`);
    }
    const sciany = scianyDomu(b);
    expect(sciany.map((s) => s.id)).toEqual(dlugosci.map((_, k) => `${id}/${k}`));
    sciany.forEach((s, k) => expect(s.dlugosc).toBeCloseTo(dlugosci[k] as number, 3));
    const otwory = w.otworyNaScianach?.[id];
    if (otwory) expect(sciany.map((s) => s.otwory.map((o) => o.otwor.id))).toEqual(otwory);
  }
  expect(Object.keys(w.wymiaryReczneMm ?? {}).sort()).toEqual(
    projekt.dimensions.map((d) => d.id).sort(),
  );
}

describe('projekty wzorcowe', () => {
  it('katalog nie jest pusty', () => {
    expect(pliki.length).toBeGreaterThan(0);
  });

  it.each(pliki)('%s', (plik) => {
    const w = wczytajTekst(readFileSync(KATALOG + plik, 'utf8'));
    if (!w.ok) throw new Error(`${w.blad.komunikat}\n${w.blad.szczegoly.join('\n')}`);
    const ponownie = wczytajTekst(serializuj(w.wartosc.projekt));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(w.wartosc.projekt);
    const oczekiwane = KATALOG + plik.replace('.planer.json', '.oczekiwane.json');
    if (existsSync(oczekiwane)) {
      const tresc = JSON.parse(readFileSync(oczekiwane, 'utf8')) as Record<string, unknown>;
      if ('schemaVersion' in tresc) {
        expect(w.wartosc.projekt).toEqual(tresc);
      } else if ('wymiary' in tresc) {
        // Wzorce bez `wymiary` (np. `spacer-*`, E3-04) mają własne testy oczekiwań.
        sprawdzWymiary(w.wartosc.projekt, tresc.wymiary as Wymiary);
      }
    }
  });

  it('pierwsza partia (E2-10): co najmniej 20 projektów ma oczekiwane wymiary', () => {
    const zWymiarami = pliki.filter((p) => {
      const o = KATALOG + p.replace('.planer.json', '.oczekiwane.json');
      return existsSync(o) && 'wymiary' in JSON.parse(readFileSync(o, 'utf8'));
    });
    expect(zWymiarami.length).toBeGreaterThanOrEqual(20);
  });

  it('stary-format-v7-wszystkie-typy: 11 typów sprzed schematu 8, historia odtwarza projekt', () => {
    const w = wczytajTekst(
      readFileSync(KATALOG + 'stary-format-v7-wszystkie-typy.planer.json', 'utf8'),
    );
    if (!w.ok) throw new Error(w.blad.komunikat);
    expect(w.wartosc.migracje).toEqual([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
    const docelowy = w.wartosc.projekt;
    expect(new Set(docelowy.objects.map((o) => o.type)).size).toBe(11);
    expect(docelowy.objects.some((o) => KATEGORIA[o.type] === 'zielen')).toBe(false);
    expect(new Set(docelowy.history.map((h) => h.op.type))).toEqual(
      new Set(['addObject', 'setAttributes', 'batch']),
    );
    let stan = nowaHistoria({ ...docelowy, objects: [], history: [] });
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt).toEqual(docelowy);
  });

  it('stary-format-v6-batch: historia z operacjami batch odtwarza projekt, cofanie i ponawianie działają', () => {
    const w = wczytajTekst(readFileSync(KATALOG + 'stary-format-v6-batch.planer.json', 'utf8'));
    if (!w.ok) throw new Error(w.blad.komunikat);
    const docelowy = w.wartosc.projekt;
    expect(docelowy.history.filter((h) => h.op.type === 'batch')).toHaveLength(2);
    const pusty: Projekt = { ...docelowy, objects: [], history: [] };
    let stan = nowaHistoria(pusty);
    for (const wpis of docelowy.history) {
      const nastepny = wykonaj(stan, wpis.op, new Date(wpis.time));
      if (!nastepny.ok) throw new Error(nastepny.blad.komunikaty.join('\n'));
      stan = nastepny.wartosc;
    }
    expect(stan.projekt).toEqual(docelowy);
    expect(stan.cofnij).toHaveLength(5);
    // Jedno cofnięcie na jedną operację zbiorczą: usunięcie dwóch obiektów wraca razem.
    stan = cofnij(stan); // taras
    stan = cofnij(stan); // batch usunięcia
    expect(stan.projekt.objects.map((o) => o.id)).toEqual([
      'dom-1',
      'garaz-1',
      'ogrodzenie-1',
      'studnia-1',
    ]);
    stan = cofnij(cofnij(stan)); // przesunięcie, batch wklejenia
    expect(stan.projekt.objects.map((o) => o.id)).toEqual(['dom-1']);
    expect(stan.projekt.objects[0]).toMatchObject({ pos: [4000, 5000] });
    stan = cofnij(stan);
    expect(stan.projekt.objects).toEqual([]);
    for (let i = 0; i < 5; i++) stan = ponow(stan);
    expect(stan.projekt.objects).toEqual(docelowy.objects);
    expect(stan.ponow).toHaveLength(0);
  });
});
