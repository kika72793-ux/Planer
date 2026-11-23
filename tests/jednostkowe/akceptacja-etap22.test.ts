import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import surowePrzerwy from '@dane/budowa/przerwy.json';
import surowyModel from '@dane/budowa/model-3d.json';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { schematIndeksuList, schematListyEtapu } from '@/budowa/listy';
import { schematModelu3d } from '@/budowa/model3d';
import { widokBudowyNaDzien } from '@/budowa/model3dWCzasie';
import { operacjeZaplanuj } from '@/budowa/operacje';
import { punktyEtapu } from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import { schematDanychProtokolow } from '@/budowa/protokoly';
import { przerwyObowiazujace, schematDanychPrzerw } from '@/budowa/przerwy';
import { przypomnieniaOkresowe } from '@/budowa/przypomnienia';
import { csvWpisow, zestawienieWpisow } from '@/budowa/wpisyDziennika';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import {
  harmonogramRzeczowoFinansowy,
  kompletnoscTranszy,
  propozycjaTransz,
  rataInformacyjna,
  wplywZmian,
} from '@/koszty/finanse';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { przedmiar } from '@/koszty/przedmiar';
import { schematStanowBudowy } from '@/koszty/wskazniki';
import { zastosuj } from '@/projekt/operacje';
import type { Projekt } from '@/projekt/schemat';
import { ocenPrzegrody } from '@/reguly/energia';
import { wczytajZestaw } from '@/reguly/zestaw';
import { zbudujDxf } from '@/widok2d/dxf';
import { wczytajTekst } from '@/zapis/plik';
import { KATALOG_WZORCOW, ZALOZENIA } from './koszty/pomocnicze';

/*
 * E22-13 — test akceptacyjny etapu 22 (część jednostkowa): wzorzec `profesjonalista-dom`
 * (`listy-dom-pietrowy` + schemat 19: 4 transze z dowodami, kredyt, 6 zmian, 3 przerwy z karty i rezerwa,
 * 6 protokołów, 3 `repeat`, 2 `period`, 5 przegród). Oczekiwania policzył niezależnie od kodu aplikacji
 * `tests/wzorcowe/profesjonalista-dom-licz.py` (ułamki, daty, grosze). Zestawy reguł i okresów są FIKCYJNE
 * (akt TEST) — progi U i okres nie są prawem. Dane produkcyjne przerw/wskaźników/progów U są puste
 * (zadania właściciela poza bramką) — sprawdzamy uczciwy pusty stan.
 */

const tekst = (n: string): string => readFileSync(`${KATALOG_WZORCOW}${n}`, 'utf8');
const czytaj = (n: string): unknown => JSON.parse(tekst(n));
const dane = (s: string): unknown =>
  JSON.parse(readFileSync(new URL(`../../dane/${s}`, import.meta.url), 'utf8'));

const NAZWA = 'profesjonalista-dom';
const TEKST_WZORCA = tekst(`${NAZWA}.planer.json`);
const wczytano = wczytajTekst(TEKST_WZORCA);
if (!wczytano.ok) throw new Error(wczytano.blad.komunikat);
const projekt: Projekt = wczytano.wartosc.projekt;

type Kroki = Record<string, [string, string]>;
interface Oczekiwane {
  dzien: string;
  start: string;
  przerwy: { zKarty: Record<string, number>; czwarta: { id: string; dni: number } };
  plan: {
    bezPrzerw: Kroki;
    z3: Kroki;
    z4: Kroki;
    zmienioneZ3: string[];
    zmienioneZ4: string[];
    niezmienioneZ3: string[];
  };
  rezerwa: { dni: number; ostatniKrok: string; koniecPlanuZRezerwa: string };
  hrf: unknown[];
  kompletnosc: Record<string, { brakuje: Record<string, unknown>; usuniete: string[] }>;
  kompletnoscTr4PoFakturze: unknown;
  propozycja: unknown[];
  nowaTranszaZPropozycji: { nazwa: string; kwotaGr: number; hrf: unknown };
  rata: { dzien: string; odDnia: string; liczbaRat: number; sumaGr: number };
  wplyw: { przyjeteGr: number; proponowaneGr: number; odrzuconeGr: number };
  wplywPoPrzyjeciuZ04Gr: number;
  protokoly: { kind: string; on: string; punktId: string; ok: boolean }[];
  przypomnienia: { zRegulami: unknown[]; bezRegul: unknown[] };
  przegrody: Record<string, unknown>[];
  uScianyZPlytaMW: number;
  dxf: Record<string, [number, number][]>;
  wpisy: unknown[];
}
const OCZ = czytaj(`${NAZWA}.oczekiwane.json`) as Oczekiwane;
const REGULY = czytaj(`${NAZWA}.reguly-fikcyjne.json`) as {
  zestawU: unknown;
  zestawOkresow: unknown;
};

const proces = schematProcesu.parse(surowyProces);
const model = schematModelu3d.parse(surowyModel);
const przerwyDane = schematDanychPrzerw.parse(surowePrzerwy);
const indeks = schematIndeksuList.parse(dane('budowa/listy/indeks.json'));
const listy = indeks.etapy.map((e) => schematListyEtapu.parse(dane(`budowa/listy/${e.id}.json`)));
const punktyListy = listy.flatMap((l) => l.punkty);
const protokolyDane = schematDanychProtokolow.parse(dane('budowa/protokoly.json'));
const widokList = punktyEtapu(listy, projekt, proceduraDomu(projekt), proces);
const cennik = () => schematCennika.parse(czytaj('kosztorys-dom.ceny-fikcyjne.json'));
const warianty = (czytaj('kosztorys-dom.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] })
  .grupy;

const zestaw = (surowe: unknown, id: string) => {
  const z = wczytajZestaw(surowe);
  if (!z.ok) throw new Error(z.blad.join('\n'));
  return new Map([[id, z.wartosc]]);
};

/** Daty planu kroków „do zrobienia/w toku” po „Zaplanuj od daty” — z zapisanej operacji. */
function planPoZaplanowaniu(p: Projekt, przerwy: boolean): Kroki {
  const op = operacjeZaplanuj(
    proces,
    p,
    OCZ.start,
    przerwy ? { przerwy: przerwyObowiazujace(przerwyDane, p) } : {},
  );
  if (!op.ok) throw new Error(op.blad);
  const z = zastosuj(p, op.wartosc);
  if (!z.ok) throw new Error('zastosuj');
  const wynik: Kroki = {};
  for (const [id, k] of Object.entries(z.wartosc.projekt.construction?.steps ?? {})) {
    const przed = p.construction?.steps[id];
    if (k.planStart !== undefined && k.planEnd !== undefined && k !== przed)
      wynik[id] = [k.planStart, k.planEnd];
  }
  return wynik;
}
const zOczekiwanymi = (o: Kroki): Kroki => o;
const zCzwartaPrzerwa = (p: Projekt, dni = OCZ.przerwy.czwarta.dni): Projekt => ({
  ...p,
  construction: {
    ...(p.construction as NonNullable<Projekt['construction']>),
    gaps: {
      ...p.construction?.gaps,
      [OCZ.przerwy.czwarta.id]: { days: dni },
    },
  },
});

describe('wzorzec profesjonalista-dom — zawartość schematu 19', () => {
  it('plik jest schematu 19, wczytuje się bez migracji i bez zmian', () => {
    expect(projekt.schemaVersion).toBe(19);
    expect(JSON.parse(TEKST_WZORCA)).toEqual(wczytano.wartosc.projekt);
    expect(wczytano.wartosc.projekt.history).toEqual([]);
  });

  it('4 transze z dowodami, kredyt, 6 zmian, 3 przerwy z karty, rezerwa, 6 protokołów, 3 repeat, 2 period, 5 przegród', () => {
    const c = projekt.costs;
    expect(c?.tranches).toHaveLength(4);
    expect(c?.tranches?.filter((t) => t.evidence !== undefined)).toHaveLength(2);
    expect(c?.loan?.installment).toBeGreaterThan(0);
    expect(c?.changes).toHaveLength(6);
    expect(Object.keys(projekt.construction?.gaps ?? {})).toHaveLength(3);
    expect(projekt.construction?.weatherReserve).toBe(OCZ.rezerwa.dni);
    const stany = Object.values(projekt.checks?.state ?? {});
    expect(stany.flatMap((s) => s.protocols ?? [])).toHaveLength(6);
    expect(stany.filter((s) => s.repeat)).toHaveLength(3);
    expect(stany.filter((s) => s.period)).toHaveLength(2);
    const przegrody = projekt.energy?.partitions ?? [];
    expect(przegrody).toHaveLength(5);
    expect(przegrody.filter((q) => q.rs !== undefined)).toHaveLength(4);
  });

  it('wszystkie kwoty i wartości protokołów są liczbami całkowitymi', () => {
    for (const t of projekt.costs?.tranches ?? []) expect(Number.isInteger(t.amount)).toBe(true);
    for (const z of projekt.costs?.changes ?? []) expect(Number.isInteger(z.delta)).toBe(true);
    for (const s of Object.values(projekt.checks?.state ?? {}))
      for (const q of s.protocols ?? [])
        for (const v of Object.values(q.values)) expect(Number.isInteger(v)).toBe(true);
    expect(OCZ.protokoly.every((q) => q.ok)).toBe(true);
  });
});

describe('przerwy z karty: „Zaplanuj od daty” = niezależny plan', () => {
  it('bez przerw, z 3 przerwami z karty i z czwartą wpisaną w interfejsie', () => {
    expect(planPoZaplanowaniu(projekt, false)).toEqual(zOczekiwanymi(OCZ.plan.bezPrzerw));
    expect(planPoZaplanowaniu(projekt, true)).toEqual(zOczekiwanymi(OCZ.plan.z3));
    expect(planPoZaplanowaniu(zCzwartaPrzerwa(projekt), true)).toEqual(zOczekiwanymi(OCZ.plan.z4));
  });

  it('przerwa przesuwa krok `przed`, nie rusza kroków bez związku z przerwami', () => {
    const bez = OCZ.plan.bezPrzerw;
    const z3 = OCZ.plan.z3;
    expect(z3['sciany-fundamentowe']?.[0]).not.toBe(bez['sciany-fundamentowe']?.[0]);
    expect(OCZ.plan.zmienioneZ3).toContain('sciany-fundamentowe');
    expect(OCZ.plan.zmienioneZ4).toContain('plyta-posadzkowa');
    // kroki poza następnikami przerw mają ten sam plan (np. pierwsze kroki działki i formalności)
    expect(OCZ.plan.niezmienioneZ3.length).toBeGreaterThan(10);
    for (const id of OCZ.plan.niezmienioneZ3) expect(z3[id]).toEqual(bez[id]);
  });

  it('rezerwa pogodowa wydłuża koniec ostatniego kroku, nie jego start', () => {
    const h = harmonogram(proces, projekt, OCZ.dzien, {
      przerwy: przerwyObowiazujace(przerwyDane, projekt),
    });
    const ostatni = h.kroki.find((k) => k.id === OCZ.rezerwa.ostatniKrok);
    expect(ostatni?.plan?.koniec).toBe(OCZ.rezerwa.koniecPlanuZRezerwa);
    const bez = harmonogram(proces, projekt, OCZ.dzien, { rezerwaDni: 0 });
    expect(bez.kroki.find((k) => k.id === OCZ.rezerwa.ostatniKrok)?.plan?.start).toBe(
      ostatni?.plan?.start,
    );
  });

  it('dane produkcyjne bez wartości dni: przerwy wynikają wyłącznie z karty (uczciwy pusty stan)', () => {
    expect(przerwyDane.przerwy.every((r) => r.dni === undefined)).toBe(true);
    const bezKarty: Projekt = {
      ...projekt,
      construction: {
        ...(projekt.construction as NonNullable<Projekt['construction']>),
        gaps: undefined,
      },
    };
    expect(przerwyObowiazujace(przerwyDane, bezKarty).size).toBe(0);
    expect(przerwyObowiazujace(przerwyDane, projekt).size).toBe(3);
  });

  it('własność: przerwa z karty nigdy nie przyspiesza żadnego kroku (dni 0…60)', () => {
    const baza = planPoZaplanowaniu(projekt, true);
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), (dni) => {
        const z = planPoZaplanowaniu(zCzwartaPrzerwa(projekt, dni), true);
        for (const [id, [start, koniec]] of Object.entries(z)) {
          const [s0, k0] = baza[id] as [string, string];
          expect(start >= s0, `${id} start`).toBe(true);
          expect(koniec >= k0, `${id} koniec`).toBe(true);
        }
      }),
      { numRuns: 12 },
    );
  });

  it('własność: kolejność wpisania przerw nie wpływa na plan', () => {
    const wpisy = Object.entries(projekt.construction?.gaps ?? {});
    const wzor = planPoZaplanowaniu(projekt, true);
    fc.assert(
      fc.property(fc.shuffledSubarray(wpisy, { minLength: 3, maxLength: 3 }), (kolejnosc) => {
        const p: Projekt = {
          ...projekt,
          construction: {
            ...(projekt.construction as NonNullable<Projekt['construction']>),
            gaps: Object.fromEntries(kolejnosc),
          },
        };
        expect(planPoZaplanowaniu(p, true)).toEqual(wzor);
      }),
      { numRuns: 10 },
    );
  });
});

describe('finanse budowy: HRF, braki, rata, wpływ zmian = niezależne oczekiwane', () => {
  const k = kosztorys(przedmiar(projekt, null, ZALOZENIA), cennik(), projekt, null, OCZ.dzien, {
    warianty,
  });
  const h = harmonogram(proces, projekt, OCZ.dzien, {
    przerwy: przerwyObowiazujace(przerwyDane, projekt),
  });
  const b = budzet(k, projekt, proces, h);
  const transze = projekt.costs?.tranches ?? [];

  it('harmonogram rzeczowo-finansowy (data planu z rezerwą pogodową)', () => {
    expect(harmonogramRzeczowoFinansowy(k, b, h, projekt, OCZ.dzien)).toEqual(OCZ.hrf);
  });

  it('braki w dowodach; usunięty dowód pokazany, nie znika po cichu', () => {
    for (const t of transze) {
      expect(kompletnoscTranszy(t, projekt, listy), t.id).toEqual(OCZ.kompletnosc[t.id]);
    }
    expect(OCZ.kompletnosc['tr-1']?.usuniete).toEqual(['e-skasowany']);
  });

  it('faktura jako dowód zmniejsza brak o 1 (transza 4)', () => {
    const t4 = transze.find((t) => t.id === 'tr-4');
    if (!t4) throw new Error('tr-4');
    const faktura = (projekt.costs?.expenses ?? []).find((w) => w.document?.number === '7/2027');
    if (!faktura) throw new Error('faktura 7/2027');
    const po = {
      ...t4,
      evidence: { ...t4.evidence, expenses: [...(t4.evidence?.expenses ?? []), faktura.id] },
    };
    expect(kompletnoscTranszy(t4, projekt, listy).brakuje.faktury).toBe(1);
    expect(kompletnoscTranszy(po, projekt, listy)).toEqual(OCZ.kompletnoscTr4PoFakturze);
  });

  it('propozycja transz z danych stanów i transza z propozycji w HRF', () => {
    const stany = schematStanowBudowy.parse(dane('ceny/stany-budowy.json'));
    expect(propozycjaTransz(stany, proces)).toEqual(OCZ.propozycja);
    const ssz = propozycjaTransz(stany, proces).find(
      (p) => p.nazwa === OCZ.nowaTranszaZPropozycji.nazwa,
    );
    if (!ssz) throw new Error('ssz');
    const dodana = zastosuj(projekt, {
      type: 'setTranche',
      tranche: {
        id: 'tr-nowa',
        name: ssz.nazwa,
        stages: ssz.etapy,
        amount: OCZ.nowaTranszaZPropozycji.kwotaGr,
      },
    });
    if (!dodana.ok) throw new Error('setTranche');
    const wiersze = harmonogramRzeczowoFinansowy(k, b, h, dodana.wartosc.projekt, OCZ.dzien);
    expect(wiersze).toHaveLength(5);
    expect(wiersze.find((w) => w.id === 'tr-nowa')).toEqual(OCZ.nowaTranszaZPropozycji.hrf);
    expect(wiersze.slice(0, 4)).toEqual(OCZ.hrf);
  });

  it('rata informacyjna i wpływ zmian; przyjęcie zmiany z-04 zwiększa wpływ przyjęty', () => {
    expect(rataInformacyjna(projekt.costs?.loan, transze, OCZ.dzien)).toEqual({
      odDnia: OCZ.rata.odDnia,
      liczbaRat: OCZ.rata.liczbaRat,
      sumaGr: OCZ.rata.sumaGr,
      ograniczona: false,
    });
    const w = wplywZmian(projekt.costs?.changes);
    expect(w).toMatchObject(OCZ.wplyw);
    const zmiana = (projekt.costs?.changes ?? []).find((z) => z.id === 'z-04');
    if (!zmiana) throw new Error('z-04');
    const po = zastosuj(projekt, {
      type: 'setScopeChange',
      change: { ...zmiana, status: 'accepted' },
    });
    if (!po.ok) throw new Error('setScopeChange');
    expect(wplywZmian(po.wartosc.projekt.costs?.changes).przyjeteGr).toBe(
      OCZ.wplywPoPrzyjeciuZ04Gr,
    );
  });

  it('odwołania bez kaskady: usunięcie wydatku-dowodu nie zmienia transz, a braki to pokazują', () => {
    const wydatki = (projekt.costs?.tranches ?? []).flatMap((t) => t.evidence?.expenses ?? []);
    const istniejace = wydatki.filter((id) =>
      (projekt.costs?.expenses ?? []).some((w) => w.id === id),
    );
    expect(istniejace.length).toBeGreaterThan(0);
    fc.assert(
      fc.property(fc.subarray(istniejace, { minLength: 1 }), (usuwane) => {
        let p = projekt;
        for (const id of usuwane) {
          const z = zastosuj(p, { type: 'removeExpense', expenseId: id });
          if (!z.ok) throw new Error('removeExpense');
          p = z.wartosc.projekt;
        }
        expect(p.costs?.tranches).toEqual(projekt.costs?.tranches);
        const usuniete = (p.costs?.tranches ?? []).flatMap(
          (t) => kompletnoscTranszy(t, p, listy).usuniete,
        );
        for (const id of usuwane) expect(usuniete).toContain(id);
      }),
      { numRuns: 12 },
    );
  });
});

describe('protokoły, przypomnienia okresowe i wpisy dla kierownika budowy', () => {
  it('przypomnienia okresowe: zestaw fikcyjny i produkcyjny (puste okresy) = oczekiwane', () => {
    expect(
      przypomnieniaOkresowe(
        projekt,
        punktyListy,
        zestaw(REGULY.zestawOkresow, 'PB-PROCEDURY'),
        OCZ.dzien,
      ),
    ).toEqual(OCZ.przypomnienia.zRegulami);
    const produkcyjne = zestaw(dane('../reguly/PB-procedury.json'), 'PB-PROCEDURY');
    expect(przypomnieniaOkresowe(projekt, punktyListy, produkcyjne, OCZ.dzien)).toEqual(
      OCZ.przypomnienia.bezRegul,
    );
  });

  it('zestawienie wpisów (6 protokołów) i CSV bajt w bajt', () => {
    const z = zestawienieWpisow(projekt, proces, listy, protokolyDane);
    expect(z).toEqual(OCZ.wpisy);
    expect(z.filter((w) => w.rodzaj === 'protokol')).toHaveLength(6);
    const csv = Buffer.from(csvWpisow(z), 'utf8');
    expect(csv.equals(readFileSync(`${KATALOG_WZORCOW}${NAZWA}.wpisy.oczekiwane.csv`))).toBe(true);
  });
});

describe('przegrody: U (liczby całkowite) i ocena wobec zestawu fikcyjnego', () => {
  it('ocenPrzegrody = oczekiwane; zestaw produkcyjny nie ma wartości granicznych', () => {
    const w = wczytajZestaw(REGULY.zestawU);
    if (!w.ok) throw new Error(w.blad.join('\n'));
    const wyniki = ocenPrzegrody(projekt, [w.wartosc], OCZ.dzien).map((r) => ({
      przegrodaId: r.przegrodaId,
      uMW: r.uMW,
      uMaxMW: r.uMaxMW,
      status: r.status,
      odlegloscMW: r.odlegloscMW,
      ...(r.powod !== undefined && { powod: r.powod }),
    }));
    expect(wyniki).toEqual(OCZ.przegrody);
    for (const r of wyniki) expect(Number.isInteger(r.uMW)).toBe(true);
  });

  it('dodanie warstwy to jedna operacja i zmienia U wg niezależnego rachunku', () => {
    const sciana = projekt.energy?.partitions?.find((q) => q.id === 'sciana-zew');
    if (!sciana) throw new Error('sciana-zew');
    const z = zastosuj(projekt, {
      type: 'setPartition',
      partition: {
        ...sciana,
        layers: [...(sciana.layers ?? []), { name: 'Płyta', thickness: 13, lambda: 230 }],
      },
    });
    if (!z.ok) throw new Error('setPartition');
    const w = wczytajZestaw(REGULY.zestawU);
    if (!w.ok) throw new Error('zestaw');
    const u = ocenPrzegrody(z.wartosc.projekt, [w.wartosc], OCZ.dzien).find(
      (r) => r.przegrodaId === 'sciana-zew',
    );
    expect(u?.uMW).toBe(OCZ.uScianyZPlytaMW);
  });
});

/* --- DXF: parser grup kod/wartość (CP1250), punkty z niezależnego skryptu --- */
function encjeDxf(b: Uint8Array): { rodzaj: string; warstwa: string; g: [number, string][] }[] {
  const w = new TextDecoder('windows-1250').decode(b).split('\n');
  const grupy: [number, string][] = [];
  for (let i = 0; i + 1 < w.length; i += 2) grupy.push([Number(w[i]), w[i + 1] as string]);
  const od = grupy.findIndex((x, i) => x[0] === 2 && x[1] === 'ENTITIES' && i > 0);
  const wynik: { rodzaj: string; warstwa: string; g: [number, string][] }[] = [];
  for (const [kod, wart] of grupy.slice(od + 1)) {
    if (kod === 0) {
      if (wart === 'ENDSEC') break;
      wynik.push({ rodzaj: wart, warstwa: '', g: [] });
    } else {
      const e = wynik[wynik.length - 1];
      if (e === undefined) continue;
      if (kod === 8) e.warstwa = wart;
      else e.g.push([kod, wart]);
    }
  }
  return wynik;
}

describe('DXF projektu: współrzędne = współrzędne z projektu (niezależny skrypt)', () => {
  const bajty = zbudujDxf(projekt);
  const encje = encjeDxf(bajty);
  const wart = (e: (typeof encje)[number], kod: number) => e.g.find((x) => x[0] === kod)?.[1];

  it('warstwy i punkty = oczekiwane, współrzędne całkowite, plik kończy się `0\\nEOF`', () => {
    const tekstDxf = new TextDecoder('windows-1250').decode(bajty);
    expect(tekstDxf.startsWith('  0\nSECTION\n')).toBe(true);
    expect(tekstDxf.endsWith('0\nEOF')).toBe(true);
    expect(tekstDxf).toContain('Jednostki: mm');
    for (const [warstwa, punkty] of Object.entries(OCZ.dxf)) {
      const maja = new Set<string>();
      for (const e of encje.filter((x) => x.warstwa === warstwa)) {
        if (e.rodzaj === 'LINE')
          for (const [x, y] of [
            [10, 20],
            [11, 21],
          ] as const)
            maja.add(`${wart(e, x)},${wart(e, y)}`);
        else if (e.rodzaj === 'VERTEX') maja.add(`${wart(e, 10)},${wart(e, 20)}`);
      }
      expect(maja.size, `warstwa ${warstwa} niepusta`).toBeGreaterThan(0);
      for (const p of punkty) expect(maja.has(p.join(',')), `${warstwa} ${p}`).toBe(true);
    }
    for (const e of encje)
      for (const [kod, w] of e.g)
        if (kod >= 10 && kod <= 39 && e.rodzaj !== 'LTYPE') expect(w).toMatch(/^-?\d+$/);
  });
});

describe('model „wg list” na wzorcu z planem budowy', () => {
  it('widok wg-list = oczekiwany z niezależnego skryptu (model-wg-list.oczekiwane.json)', () => {
    const o = czytaj('model-wg-list.oczekiwane.json') as { zPlanem: unknown };
    expect(widokBudowyNaDzien(proces, model, projekt, '2027-09-15', 'wg-list', widokList)).toEqual(
      o.zPlanem,
    );
  });
});

describe('wyłączenie funkcji nie zmienia projektu (warstwa danych)', () => {
  it('projekt po wczytaniu, ocenach i eksportach jest identyczny z plikiem', () => {
    const przed = JSON.stringify(projekt);
    zbudujDxf(projekt);
    zestawienieWpisow(projekt, proces, listy, protokolyDane);
    harmonogram(proces, projekt, OCZ.dzien, { przerwy: przerwyObowiazujace(przerwyDane, projekt) });
    expect(JSON.stringify(projekt)).toBe(przed);
    expect(JSON.parse(przed)).toEqual(JSON.parse(TEKST_WZORCA));
  });
});
