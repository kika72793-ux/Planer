import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { polozeniePunktu } from '@/geometria/wielokat';
import type { Dom, Projekt } from '@/projekt/schemat';
import { formatujM } from '@/wspolne/jednostki';
import {
  TABLICZKA_WYS,
  WERSJA_APLIKACJI,
  dobierzUklad,
  obwiedniaRzutu,
  opisRysunku,
  tekstDzialki,
} from '@/widok2d/eksportPdf';
import { zbudujPdf } from '@/widok2d/pdf';
import { stronaKondygnacji, stronyKondygnacji } from '@/widok2d/rzutKondygnacjiPdf';
import { poleTabliczki, prymitywyTabliczki, przytnijTekst } from '@/widok2d/tabliczka';
import { wczytajTekst } from '@/zapis/plik';
import { tekstStronPdf } from '../../e2e/tekstPdf';

// E23-09a: tabliczka na każdym arkuszu, łańcuchy wymiarów i oznaczenia stolarki na rzutach.

const FONT = 'node_modules/@fontsource/roboto/files/roboto-';
const czcionki = () => ({
  lacinska: new Uint8Array(readFileSync(`${FONT}latin-400-normal.woff`)),
  rozszerzona: new Uint8Array(readFileSync(`${FONT}latin-ext-400-normal.woff`)),
});
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(
    readFileSync(new URL(`../../wzorcowe/${nazwa}.planer.json`, import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error(nazwa);
  return w.wartosc.projekt;
};
const bazowy = wczytaj('dom-pietrowy-pokoje-schody');
const projekt: Projekt = { ...bazowy, site: { ...bazowy.site, parcelId: '146518_8.0001.123/4' } };
const dom = projekt.objects.find((o) => o.id === 'dom-1') as Dom;
const teksty = (p: { prymitywy: { rodzaj: string; tekst?: string }[] }) =>
  p.prymitywy.flatMap((x) => (x.rodzaj === 'tekst' && x.tekst ? [x.tekst] : []));

describe('tabliczka rysunkowa', () => {
  it('wersja w tabliczce = wersja z package.json', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
    expect(WERSJA_APLIKACJI).toBe(pkg.version);
  });
  it('pola: projekt (gdy jest nazwa), działka, arkusz n z m, skala, data, wersja', () => {
    const dane = {
      nazwaProjektu: 'Dom Kowalskich',
      dzialka: '12/3',
      data: '2026-11-18',
      wersja: '1.2.3',
    };
    expect(poleTabliczki(dane, { tytul: 'Rzut: Parter', skala: 100, numer: 2, liczba: 4 })).toEqual(
      [
        ['Projekt: Dom Kowalskich', 'Działka: 12/3', 'Arkusz 2 z 4'],
        ['Rzut: Parter', 'Skala 1:100 · 2026-11-18', 'Wersja 1.2.3'],
      ],
    );
    expect(
      poleTabliczki(
        { ...dane, nazwaProjektu: null },
        { tytul: 'Raport zgodności', skala: null, numer: 4, liczba: 4 },
      ),
    ).toEqual([
      ['Planer Działki', 'Działka: 12/3', 'Arkusz 4 z 4'],
      ['Raport zgodności', 'Bez skali · 2026-11-18', 'Wersja 1.2.3'],
    ]);
  });
  it('zamiast „—”: numer ewidencyjny albo opis, skąd jest obrys', () => {
    expect(tekstDzialki({ source: 'uldk', parcelId: '1/2' })).toBe('1/2');
    expect(tekstDzialki({ source: 'manual' })).toBe('bez numeru ewidencyjnego');
    expect(tekstDzialki({ source: 'demo' })).toContain('demonstracyjna');
  });
  it('pas mieści się w marginesach strony i ma wysokość TABLICZKA_WYS; długie pole jest skracane', () => {
    const p = prymitywyTabliczki(
      210,
      297,
      { nazwaProjektu: 'N'.repeat(200), dzialka: 'x', data: '2026-11-18', wersja: '0.1.0' },
      { tytul: 'Rzut działki', skala: 200, numer: 1, liczba: 1 },
    );
    const y = p.flatMap((x) => (x.rodzaj === 'linia' ? [x.od[1], x.do[1]] : []));
    expect(Math.min(...y)).toBe(297 - 10 - TABLICZKA_WYS);
    expect(Math.max(...y)).toBe(297 - 10);
    const nazwa = p.find((x) => x.rodzaj === 'tekst' && x.tekst.startsWith('Projekt:'));
    expect(nazwa && nazwa.rodzaj === 'tekst' && nazwa.tekst.endsWith('…')).toBe(true);
    expect(przytnijTekst('krótki', 50, 2.2)).toBe('krótki');
  });
});

describe('PDF: tabliczka na każdym arkuszu', () => {
  it('rzut działki, rzuty kondygnacji i strona raportu: „Arkusz n z m”, numer działki, wersja', async () => {
    const { strony } = stronyKondygnacji(projekt, 'wszystkie', null);
    expect(strony).toHaveLength(2);
    const uklad = dobierzUklad(obwiedniaRzutu(projekt));
    if (!uklad.ok) throw new Error(uklad.blad);
    const opis = opisRysunku(
      { projekt, zestaw: null, dataWydruku: '2026-11-18', nazwaProjektu: 'Dom pod lasem' },
      uklad.wartosc,
    );
    const raport = { szerokosc: 210, wysokosc: 297, prymitywy: [] };
    const bajty = await zbudujPdf(opis, czcionki(), [...strony, raport]);
    const stronyTekst = await tekstStronPdf(Buffer.from(bajty));
    expect(stronyTekst).toHaveLength(4);
    stronyTekst.forEach((t, i) => {
      expect(t, `strona ${i + 1}`).toContain(`Arkusz ${i + 1} z 4`);
      expect(t, `strona ${i + 1}`).toContain('Działka: 146518_8.0001.123/4');
      expect(t, `strona ${i + 1}`).toContain('Projekt: Dom pod lasem');
      expect(t, `strona ${i + 1}`).toContain(`Wersja ${WERSJA_APLIKACJI}`);
      expect(t, `strona ${i + 1}`).toContain('2026-11-18');
    });
    expect(stronyTekst[0]).toContain('Rzut działki');
    expect(stronyTekst[1]).toContain('Rzut: Parter');
    expect(stronyTekst[2]).toContain('Rzut: Piętro');
    expect(stronyTekst[3]).toContain('Raport zgodności');
    expect(stronyTekst[3]).toContain('Bez skali');
  });
  it('bez nazwy projektu: pole pominięte (nie „—”), bez numeru działki — opis zastępczy', async () => {
    const uklad = dobierzUklad(obwiedniaRzutu(bazowy));
    if (!uklad.ok) throw new Error(uklad.blad);
    const opis = opisRysunku(
      { projekt: bazowy, zestaw: null, dataWydruku: '2026-11-18' },
      uklad.wartosc,
    );
    const [t] = await tekstStronPdf(Buffer.from(await zbudujPdf(opis, czcionki())));
    expect(t).toContain('Arkusz 1 z 1');
    expect(t).toContain('Działka: bez numeru ewidencyjnego');
    expect(t).not.toContain('Działka: —');
    expect(t).not.toContain('Projekt:');
  });
});

describe('rzut kondygnacji: łańcuchy wymiarów i oznaczenia stolarki', () => {
  const parter = stronaKondygnacji(projekt, dom, 'dom-1-parter');
  const pietro = stronaKondygnacji(projekt, dom, 'dom-1-pietro');
  it('rzut parteru: wymiar całkowity każdej ściany zewnętrznej i odcinki łańcucha', () => {
    if (!parter) throw new Error('brak strony');
    const t = teksty(parter.strona);
    expect(t.filter((x) => x === formatujM(10_000))).toHaveLength(2 + 0); // boki S i N (całość)
    expect(t.filter((x) => x === formatujM(8000))).toHaveLength(2); // boki E i W (całość)
    // Łańcuch ściany południowej: 1,00 | 1,00 | 4,50 | 1,20 | 2,30 (ręcznie, plik oczekiwany).
    for (const x of ['1,00 m', '4,50 m', '1,20 m', '2,30 m']) expect(t, x).toContain(x);
  });
  it('rzut parteru: oznaczenia wszystkich otworów tej kondygnacji (i tylko jej)', () => {
    if (!parter || !pietro) throw new Error('brak strony');
    const t = teksty(parter.strona);
    for (const o of ['D1', 'O1', 'O2', 'O3', 'O4']) expect(t, o).toContain(o);
    for (const o of ['O5', 'O9']) expect(t, o).not.toContain(o);
    const p = teksty(pietro.strona);
    for (const o of ['O5', 'O6', 'O7', 'O8', 'O9']) expect(p, o).toContain(o);
    expect(p).not.toContain('D1');
  });
  it('tabela stolarki: oznaczenie, rodzaj, szerokość × wysokość, kondygnacja', () => {
    if (!parter) throw new Error('brak strony');
    const t = teksty(parter.strona);
    for (const x of [
      'Ozn.',
      'Rodzaj',
      'Szer. × wys.',
      'Kondygnacja',
      'Drzwi',
      'Okno',
      '1,00 × 2,10 m',
      '1,50 × 1,50 m',
      'Parter',
    ]) {
      expect(t, x).toContain(x);
    }
  });
  it('wszystkie teksty (z wymiarami) mieszczą się na stronie', () => {
    for (const s of [parter, pietro]) {
      if (!s) throw new Error('brak strony');
      for (const x of s.strona.prymitywy) {
        if (x.rodzaj !== 'tekst') continue;
        expect(x.pozycja[0]).toBeGreaterThan(0);
        expect(x.pozycja[0]).toBeLessThan(s.strona.szerokosc);
        expect(x.pozycja[1]).toBeGreaterThan(0);
        expect(x.pozycja[1]).toBeLessThan(s.strona.wysokosc - 10 - TABLICZKA_WYS + 0.01);
      }
    }
  });
  it('etykieta pomieszczenia nie leży na schodach (środek etykiety poza stopniami i otworem)', () => {
    if (!parter) throw new Error('brak strony');
    const prym = parter.strona.prymitywy;
    const schody = prym.flatMap((x) =>
      x.rodzaj === 'wielokat' && x.wypelnienie === null && x.grubosc <= 0.3 && x.punkty.length >= 4
        ? [x.punkty.map((p) => [p[0], p[1]] as [number, number])]
        : [],
    );
    expect(schody.length).toBeGreaterThan(10);
    const etykiety = prym.filter((x) => x.rodzaj === 'tekst' && x.rozmiar === 2 && x.kat === 0);
    expect(etykiety.length).toBeGreaterThan(0);
    for (const e of etykiety) {
      if (e.rodzaj !== 'tekst') continue;
      for (const s of schody) {
        // Tylko stopnie i otwór schodów (pozostałe wielokąty bez wypełnienia: strzałka ma 0).
        expect(polozeniePunktu([e.pozycja[0], e.pozycja[1]], s), e.tekst).toBe('na-zewnatrz');
      }
    }
  });
});
