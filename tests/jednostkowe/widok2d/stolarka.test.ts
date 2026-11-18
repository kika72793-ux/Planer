import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { scianyDomu } from '@/projekt/sciany';
import type { Dom, Projekt } from '@/projekt/schemat';
import { lancuchWymiarow } from '@/widok2d/lancuchWymiarow';
import { tabelaStolarki, wymiarStolarki } from '@/widok2d/stolarka';
import { wczytajTekst } from '@/zapis/plik';

// E23-09a: tabela stolarki i łańcuchy = ręczny plik `.stolarka-oczekiwane.json`.

const sciezka = (nazwa: string) => new URL(`../../wzorcowe/${nazwa}`, import.meta.url);
const w = wczytajTekst(readFileSync(sciezka('dom-pietrowy-pokoje-schody.planer.json'), 'utf8'));
if (!w.ok) throw new Error('wzorzec');
const projekt: Projekt = w.wartosc.projekt;
const dom = projekt.objects.find((o) => o.id === 'dom-1') as Dom;
const oczekiwane = JSON.parse(
  readFileSync(sciezka('dom-pietrowy-pokoje-schody.stolarka-oczekiwane.json'), 'utf8'),
) as {
  pozycje: {
    oznaczenie: string;
    rodzaj: string;
    szerokosc: number;
    wysokosc: number;
    kondygnacja: string;
  }[];
  lancuchy: Record<string, Record<string, number[]>>;
};

describe('tabela stolarki', () => {
  it('= ręczny plik oczekiwany (oznaczenia, rodzaj, wymiary, kondygnacja)', () => {
    const t = tabelaStolarki(dom).map((p) => ({
      oznaczenie: p.oznaczenie,
      rodzaj: p.rodzaj,
      szerokosc: p.szerokosc,
      wysokosc: p.wysokosc,
      kondygnacja: p.kondygnacja,
    }));
    expect(t).toEqual(oczekiwane.pozycje);
  });
  it('oznaczenia są unikalne, a wymiar to „szer × wys m” w formacie pl-PL', () => {
    const t = tabelaStolarki(dom);
    expect(new Set(t.map((p) => p.oznaczenie)).size).toBe(t.length);
    expect(wymiarStolarki(t[0] as never)).toBe('1,00 × 2,10 m');
    expect(wymiarStolarki(t[3] as never)).toBe('1,50 × 1,50 m');
  });
  it('otwór bez `floor` (garaż, stary format) trafia na parter', () => {
    const bezFloor = {
      ...dom,
      walls: dom.walls.map((s) => ({
        ...s,
        openings: s.openings.map(({ floor: _f, ...o }) => o),
      })),
    } as Dom;
    const t = tabelaStolarki(bezFloor);
    expect(t.every((p) => p.floorId === 'dom-1-parter')).toBe(true);
    expect(t).toHaveLength(10);
  });
});

describe('łańcuchy wymiarów ścian domu', () => {
  it('= ręczny plik oczekiwany; suma = długość ściany', () => {
    for (const [floorId, sciany] of Object.entries(oczekiwane.lancuchy)) {
      for (const s of scianyDomu(dom)) {
        const otw = s.otwory
          .filter((x) => x.otwor.floor === floorId)
          .map((x) => ({ at: x.otwor.at, width: x.otwor.width }));
        const l = lancuchWymiarow(s, otw);
        expect(l, `${floorId} bok ${s.bok}`).toEqual(sciany[String(s.bok)]);
        expect(l.reduce((a, b) => a + b, 0)).toBe(Math.round(s.dlugosc));
      }
    }
  });
});
