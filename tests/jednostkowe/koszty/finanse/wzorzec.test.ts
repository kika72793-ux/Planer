import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { harmonogram } from '@/budowa/harmonogram';
import { schematListyEtapu } from '@/budowa/listy';
import { schematProcesu } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { kosztorysCsv } from '@/koszty/csv';
import {
  csvFinansow,
  harmonogramRzeczowoFinansowy,
  kompletnoscTranszy,
  propozycjaTransz,
  rataInformacyjna,
  wplywZmian,
} from '@/koszty/finanse';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { przedmiar } from '@/koszty/przedmiar';
import { schematStanowBudowy } from '@/koszty/wskazniki';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { KATALOG_WZORCOW, ZALOZENIA } from '../pomocnicze';

/*
 * E22-03a — wzorzec `finanse-dom` (listy-dom-pietrowy + 4 transze, kredyt, 6 zmian). Oczekiwania
 * policzył niezależnie `tests/wzorcowe/finanse-dom-licz.py` (bez kodu aplikacji).
 */

const czytaj = (n: string): unknown => JSON.parse(readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8'));
const proces = schematProcesu.parse(surowyProces);
const cennik = () => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const warianty = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] })
  .grupy;
interface Oczekiwane {
  dzien: string;
  hrf: unknown[];
  kompletnosc: Record<string, unknown>;
  rata: {
    dzien: string;
    odDnia: string;
    liczbaRat: number;
    sumaGr: number;
    ograniczona: boolean;
  }[];
  wplyw: unknown;
  propozycja: unknown[];
}
const oczek = czytaj('finanse-dom.oczekiwane.json') as Oczekiwane;
const projekt = ProjektSchemat.parse(czytaj('finanse-dom.projekt.json')) as Projekt;
const listy = readdirSync(new URL('../../../../dane/budowa/listy/', import.meta.url))
  .filter((n) => n.endsWith('.json') && n !== 'indeks.json')
  .map((n) =>
    schematListyEtapu.parse(
      JSON.parse(
        readFileSync(new URL(`../../../../dane/budowa/listy/${n}`, import.meta.url), 'utf8'),
      ),
    ),
  );
const koszt = (p: Projekt) =>
  kosztorys(przedmiar(p, null, ZALOZENIA), cennik(), p, null, oczek.dzien, { warianty });
const k = koszt(projekt);
const h = harmonogram(proces, projekt, oczek.dzien);
const b = budzet(k, projekt, proces, h);
const transze = projekt.costs?.tranches ?? [];

describe('wzorzec finanse-dom', () => {
  it('projekt ma 4 transze, kredyt i 6 zmian (3 przyjęte, 2 proponowane, 1 odrzucona)', () => {
    expect(transze).toHaveLength(4);
    expect(projekt.costs?.loan?.installment).toBe(650000);
    const st = (projekt.costs?.changes ?? []).map((z) => z.status);
    expect(st.filter((s) => s === 'accepted')).toHaveLength(3);
    expect(st.filter((s) => s === 'proposed')).toHaveLength(2);
    expect(st.filter((s) => s === 'rejected')).toHaveLength(1);
  });

  it('harmonogram rzeczowo-finansowy = wynik skryptu', () => {
    expect(harmonogramRzeczowoFinansowy(k, b, h, projekt, oczek.dzien)).toEqual(oczek.hrf);
  });

  it('bez harmonogramu data planu = planOn transzy albo brak', () => {
    const w = harmonogramRzeczowoFinansowy(k, b, null, projekt, oczek.dzien);
    expect(w.map((x) => [x.dataPlanu, x.zrodloDaty])).toEqual([
      ['2028-08-29', 'plan-transzy'],
      ['2029-03-30', 'plan-transzy'],
      [null, null],
      ['2029-11-15', 'plan-transzy'],
    ]);
  });

  it.each([null, listy] as const)('kompletność transz = wynik skryptu (listy: %#)', (l) => {
    for (const t of transze) {
      expect(kompletnoscTranszy(t, projekt, l), t.id).toEqual(oczek.kompletnosc[t.id]);
    }
  });

  it.each(oczek.rata.map((r) => [r.dzien, r] as const))('rata na dzień %s', (dzien, r) => {
    const { dzien: _, ...oczekiwana } = r;
    expect(rataInformacyjna(projekt.costs?.loan, transze, dzien)).toEqual(oczekiwana);
  });

  it('wpływ zmian = wynik skryptu', () => {
    expect(wplywZmian(projekt.costs?.changes)).toEqual(oczek.wplyw);
  });

  it('propozycja transz z danych stanów budowy = wynik skryptu', () => {
    const stany = schematStanowBudowy.parse(
      JSON.parse(
        readFileSync(new URL('../../../../dane/ceny/stany-budowy.json', import.meta.url), 'utf8'),
      ),
    );
    expect(propozycjaTransz(stany, proces)).toEqual(oczek.propozycja);
  });

  it('CSV = finanse-dom.oczekiwane.csv bajt w bajt', () => {
    const wiersze = harmonogramRzeczowoFinansowy(k, b, h, projekt, oczek.dzien);
    const csv = csvFinansow(
      {
        wiersze,
        kompletnosc: new Map(transze.map((t) => [t.id, kompletnoscTranszy(t, projekt, null)])),
        rata: rataInformacyjna(projekt.costs?.loan, transze, '2029-02-28'),
        zmiany: projekt.costs?.changes ?? [],
      },
      {
        nazwyEtapow: Object.fromEntries(proces.etapy.map((e) => [e.id, e.nazwa])),
        nazwyWykonawcow: Object.fromEntries(
          (projekt.construction?.contractors ?? []).map((w) => [w.id, w.name]),
        ),
      },
    );
    const plik = readFileSync(`${KATALOG_WZORCOW}finanse-dom.oczekiwane.csv`);
    expect(Buffer.from(csv, 'utf8').equals(plik)).toBe(true);
  });

  it('transze, kredyt i zmiany nie zmieniają kosztorysu, budżetu ani CSV kosztorysu', () => {
    const {
      tranches: _t,
      loan: _l,
      changes: _c,
      ...bez
    } = projekt.costs as NonNullable<Projekt['costs']>;
    const goly: Projekt = { ...projekt, costs: bez };
    const k2 = koszt(goly);
    expect(k2).toEqual(k);
    expect(budzet(k2, goly, proces, harmonogram(proces, goly, oczek.dzien))).toEqual(b);
    const opcje = { nazwyEtapow: Object.fromEntries(proces.etapy.map((e) => [e.id, e.nazwa])) };
    expect(kosztorysCsv(k2, opcje)).toBe(kosztorysCsv(k, opcje));
  });
});
