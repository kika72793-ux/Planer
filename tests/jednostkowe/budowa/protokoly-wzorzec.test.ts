import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { schematIndeksuList, schematListyEtapu } from '@/budowa/listy';
import { schematDanychProtokolow, walidujProtokol } from '@/budowa/protokoly';
import { przypomnieniaOkresowe } from '@/budowa/przypomnienia';
import { wczytajZestaw } from '@/reguly/zestaw';
import { wczytajTekst } from '@/zapis/plik';

/**
 * E22-04a — wzorzec `protokoly-dom` (listy-dom-pietrowy + 4 protokoły, 3 `repeat`, 2 `period`).
 * Oczekiwania z `tests/wzorcowe/protokoly-dom-licz.py` (bez kodu aplikacji); reguły FIKCYJNE.
 */
const czytaj = (sciezka: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../${sciezka}`, import.meta.url), 'utf8'));
const tekst = (sciezka: string): string =>
  readFileSync(new URL(`../../${sciezka}`, import.meta.url), 'utf8');

const w = wczytajTekst(tekst('wzorcowe/protokoly-dom.planer.json'));
if (!w.ok) throw new Error('protokoly-dom');
const projekt = w.wartosc.projekt;
const oczekiwane = czytaj('wzorcowe/protokoly-dom.oczekiwane.json') as {
  dni: string[];
  zRegulami: Record<string, unknown[]>;
  bezRegul: Record<string, unknown[]>;
  walidacjaPoprawnych: { rodzaj: string; ok: boolean; bledow: number }[];
  walidacjaBledow: {
    rodzaj: string;
    kind?: string;
    values: Record<string, number>;
    ok: boolean;
    bledow: number;
  }[];
};
const fikcyjne = czytaj('wzorcowe/protokoly-dom.reguly-fikcyjne.json') as {
  zestawOkresow: unknown;
};
const indeks = schematIndeksuList.parse(czytaj('../dane/budowa/listy/indeks.json'));
const punkty = indeks.etapy.flatMap(
  (e) => schematListyEtapu.parse(czytaj(`../dane/budowa/listy/${e.id}.json`)).punkty,
);
const dane = schematDanychProtokolow.parse(czytaj('../dane/budowa/protokoly.json'));

const zestaw = (surowe: unknown) => {
  const z = wczytajZestaw(surowe);
  if (!z.ok) throw new Error(z.blad.join());
  return new Map([['PB-PROCEDURY', z.wartosc]]);
};
const zFikcyjnymi = zestaw(fikcyjne.zestawOkresow);
const produkcyjne = zestaw(czytaj('../reguly/PB-procedury.json'));

describe('wzorzec protokoly-dom', () => {
  it('projekt: 4 protokoły, 3 repeat, 2 period (jeden z months)', () => {
    const stany = Object.values(projekt.checks?.state ?? {});
    expect(stany.flatMap((s) => s.protocols ?? [])).toHaveLength(4);
    expect(stany.filter((s) => s.repeat)).toHaveLength(3);
    const okresy = stany.filter((s) => s.period);
    expect(okresy).toHaveLength(2);
    expect(okresy.filter((s) => s.period?.months !== undefined)).toHaveLength(1);
  });

  it.each([0, 1, 2, 3])(
    'przypomnienia dnia %i: reguły fikcyjne i produkcyjne = oczekiwane',
    (i) => {
      const dzien = oczekiwane.dni[i] as string;
      expect(przypomnieniaOkresowe(projekt, punkty, zFikcyjnymi, dzien)).toEqual(
        oczekiwane.zRegulami[dzien],
      );
      expect(przypomnieniaOkresowe(projekt, punkty, produkcyjne, dzien)).toEqual(
        oczekiwane.bezRegul[dzien],
      );
    },
  );

  it('walidacja wpisów = oczekiwane (4 poprawne protokoły i 5 błędnych wpisów)', () => {
    const rodzaj = (id: string) =>
      dane.rodzaje.find((r) => r.id === id) as (typeof dane.rodzaje)[0];
    const protokoly = Object.values(projekt.checks?.state ?? {}).flatMap((s) => s.protocols ?? []);
    expect(protokoly.map((p) => p.kind)).toEqual(
      oczekiwane.walidacjaPoprawnych.map((o) => o.rodzaj),
    );
    protokoly.forEach((p, k) => {
      const wynik = walidujProtokol(rodzaj(p.kind), p);
      expect(wynik.ok).toBe(oczekiwane.walidacjaPoprawnych[k]?.ok);
    });
    for (const o of oczekiwane.walidacjaBledow) {
      const wynik = walidujProtokol(rodzaj(o.rodzaj), {
        kind: o.kind ?? o.rodzaj,
        values: o.values,
      });
      expect(wynik.ok, JSON.stringify(o)).toBe(o.ok);
      expect(wynik.ok ? 0 : wynik.blad.length, JSON.stringify(o)).toBe(o.bledow);
    }
  });
});
