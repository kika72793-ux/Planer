import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import surowyModel from '@dane/budowa/model-3d.json';
import surowyProces from '@dane/budowa/proces.json';
import { proceduraDomu } from '@/budowa/harmonogram';
import { schematIndeksuList, schematListyEtapu, type ListaEtapu } from '@/budowa/listy';
import { schematModelu3d } from '@/budowa/model3d';
import {
  galeriaEtapu,
  widokBudowyNaDzien,
  type GaleriaEtapu,
  type WidokBudowy,
} from '@/budowa/model3dWCzasie';
import { punktyEtapu } from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import type { Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E22-08a — model 3D „wg list” i galeria „przed/po”. Oczekiwania z `model-wg-list.oczekiwane.json`
 * (skrypt `model-wg-list-licz.py`, bez kodu aplikacji) na wzorcu `listy-dom-pietrowy`.
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const DANE = fileURLToPath(new URL('../../../dane/budowa/', import.meta.url));
const czytaj = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));

interface Scenariusz {
  nazwa: string;
  odhaczone: string[];
  widok: Omit<WidokBudowy, never>;
}
interface Oczekiwane {
  dzien: string;
  scenariusze: Scenariusz[];
  bezPlanu: WidokBudowy;
  zPlanem: WidokBudowy;
  etapyGalerii: string[];
  galeriaBezPlanu: Record<string, GaleriaEtapu>;
  galeriaZPlanem: Record<string, GaleriaEtapu>;
}
const oczekiwane = czytaj(KATALOG + 'model-wg-list.oczekiwane.json') as Oczekiwane;

const proces = schematProcesu.parse(surowyProces);
const model = schematModelu3d.parse(surowyModel);
const indeks = schematIndeksuList.parse(czytaj(DANE + 'listy/indeks.json'));
const listy: ListaEtapu[] = indeks.etapy.map((e) =>
  schematListyEtapu.parse(czytaj(DANE + `listy/${e.id}.json`)),
);
const wczytano = wczytajTekst(readFileSync(KATALOG + 'listy-dom-pietrowy.planer.json', 'utf8'));
if (!wczytano.ok) throw new Error(wczytano.blad.komunikat);
const zPlanem: Projekt = wczytano.wartosc.projekt;
const { construction: _pomin, ...bezPlanuBezTypu } = zPlanem;
const bezPlanu: Projekt = bezPlanuBezTypu;
const DZIEN = oczekiwane.dzien;

const widokList = (p: Projekt) => punktyEtapu(listy, p, proceduraDomu(p), proces);
const wgList = (p: Projekt) => widokBudowyNaDzien(proces, model, p, DZIEN, 'wg-list', widokList(p));
const odhacz = (p: Projekt, ids: readonly string[]): Projekt => ({
  ...p,
  checks: {
    custom: p.checks?.custom ?? [],
    state: {
      ...p.checks?.state,
      ...Object.fromEntries(ids.map((id) => [id, { status: 'done' as const, on: DZIEN }])),
    },
  },
});

describe('widokBudowyNaDzien — tryb wg-list (E22-08a)', () => {
  it('wzorzec nie ma planu budowy, a widok powstaje (plan/faktyczny — null)', () => {
    expect(bezPlanu.construction).toBeUndefined();
    expect(widokBudowyNaDzien(proces, model, bezPlanu, DZIEN, 'plan')).toBeNull();
    expect(widokBudowyNaDzien(proces, model, bezPlanu, DZIEN, 'faktyczny')).toBeNull();
    expect(wgList(bezPlanu)).toEqual(oczekiwane.bezPlanu);
  });

  it('z planem budowy: krok `done` albo punkty — oczekiwane', () => {
    expect(wgList(zPlanem)).toEqual(oczekiwane.zPlanem);
  });

  for (const [i, sc] of oczekiwane.scenariusze.entries()) {
    it(`scenariusz ${i + 1} „${sc.nazwa}”: ${sc.odhaczone.length} odhaczonych punktów`, () => {
      expect(wgList(odhacz(bezPlanu, sc.odhaczone))).toEqual(sc.widok);
    });
  }

  it('zła data → null; bez widoku list — tylko kroki planu', () => {
    expect(widokBudowyNaDzien(proces, model, bezPlanu, 'wczoraj', 'wg-list')).toBeNull();
    expect(widokBudowyNaDzien(proces, model, bezPlanu, DZIEN, 'wg-list')?.czesci).toEqual([]);
    const plan: Projekt = {
      ...bezPlanu,
      construction: {
        processId: proces.id,
        steps: { 'lawy-fundamentowe': { status: 'done' } },
        contractors: [],
        journal: [],
      },
    };
    expect(widokBudowyNaDzien(proces, model, plan, DZIEN, 'wg-list')?.czesci).toEqual([
      'fundamenty',
    ]);
  });

  it('punkt „nie dotyczy” i własny: własny punkt kroku liczy się, „na” wypada z mianownika', () => {
    const pierwszy = listy
      .flatMap((l) => l.punkty)
      .filter((p) => p.krok === 'lawy-fundamentowe' && p.wycofany !== true);
    const stan = Object.fromEntries(
      pierwszy.map((p, i) => [
        p.id,
        i === 0 ? { status: 'na' as const } : { status: 'done' as const },
      ]),
    );
    const projekt: Projekt = {
      ...bezPlanu,
      checks: {
        custom: [
          {
            id: 'moj-fundament1',
            stageId: 'stan-zero',
            stepId: 'lawy-fundamentowe',
            title: 'Zdjęcia',
          },
        ],
        state: stan,
      },
    };
    expect(wgList(projekt)?.czesci).toEqual([]);
    const gotowy = odhacz(projekt, ['moj-fundament1']);
    expect(wgList(gotowy)?.czesci).toEqual(['fundamenty']);
  });

  it('własność: odhaczenie punktu nigdy nie odbiera części, kondygnacji ani wyglądu', () => {
    const wszystkie = widokList(bezPlanu).punkty.map((p) => p.id);
    fc.assert(
      fc.property(fc.subarray(wszystkie), fc.subarray(wszystkie), (a, b) => {
        const przed = wgList(odhacz(bezPlanu, a));
        const po = wgList(odhacz(bezPlanu, [...a, ...b]));
        if (!przed || !po) return false;
        return (
          przed.czesci.every((c) => po.czesci.includes(c)) &&
          po.kondygnacjeMurow >= przed.kondygnacjeMurow &&
          po.kondygnacjeStropow >= przed.kondygnacjeStropow &&
          przed.obiekty.every((o) => po.obiekty.includes(o))
        );
      }),
      { numRuns: 60 },
    );
  });
});

describe('galeriaEtapu (E22-08a)', () => {
  it('wzorzec bez dziennika: podział i kolejność = oczekiwane', () => {
    const w = widokList(bezPlanu);
    for (const e of oczekiwane.etapyGalerii) {
      expect(galeriaEtapu(bezPlanu, w, e), e).toEqual(oczekiwane.galeriaBezPlanu[e]);
    }
  });

  it('wzorzec z dziennikiem (acceptance → przed, reszta → po) = oczekiwane', () => {
    const w = widokList(zPlanem);
    for (const e of oczekiwane.etapyGalerii) {
      expect(galeriaEtapu(zPlanem, w, e), e).toEqual(oczekiwane.galeriaZPlanem[e]);
    }
    const jednoZdjecie = oczekiwane.galeriaZPlanem['dzialka-formalnosci'];
    expect(jednoZdjecie?.po.some((z) => z.zrodlo === 'wpis')).toBe(true);
  });

  it('nieznany etap → pusto; zdjęcie powtórzone w punkcie i wpisie występuje raz (z wcześniejszą datą)', () => {
    const w = widokList(zPlanem);
    expect(galeriaEtapu(zPlanem, w, 'nie-ma')).toEqual({ przed: [], po: [] });
    const id = 'zdj-aaaaaaaaaaaa';
    const projekt: Projekt = {
      ...zPlanem,
      checks: {
        custom: [],
        state: {
          ...zPlanem.checks?.state,
          'pr-uzgodnienia': { photos: [id] },
        },
      },
    };
    const wpis = projekt.construction?.journal[0];
    if (!projekt.construction || !wpis) throw new Error('Brak dziennika');
    const z2: Projekt = {
      ...projekt,
      construction: {
        ...projekt.construction,
        journal: [{ ...wpis, stageId: 'projekt', kind: 'note', date: '2027-01-01', photos: [id] }],
      },
    };
    const g = galeriaEtapu(z2, widokList(z2), 'projekt');
    expect(g.po.filter((z) => z.id === id)).toHaveLength(1);
    expect(g.po.find((z) => z.id === id)).toMatchObject({ zrodlo: 'wpis', data: '2027-01-01' });
  });

  it('punkt bez daty po punktach z datą; wpis tego samego dnia po punkcie', () => {
    const projekt: Projekt = {
      ...bezPlanu,
      construction: {
        processId: proces.id,
        steps: {},
        contractors: [],
        journal: [
          {
            id: 'w-1',
            date: '2027-03-19',
            stageId: 'projekt',
            kind: 'note',
            text: 'x',
            photos: ['zdj-bbbbbbbbbbbb'],
          },
        ],
      },
      checks: {
        custom: [],
        state: {
          'pr-uzgodnienia': { status: 'done', on: '2027-03-19', photos: ['zdj-cccccccccccc'] },
        },
      },
    };
    const g = galeriaEtapu(projekt, widokList(projekt), 'projekt');
    expect(g.po.map((z) => z.id)).toEqual(['zdj-cccccccccccc', 'zdj-bbbbbbbbbbbb']);
  });
});
