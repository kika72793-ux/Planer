import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { operacjaAkcji } from '@/asystent/akcje';
import { coDalej, odczytajWskazowki } from '@/asystent/coDalej';
import { przygotujPropozycje } from '@/asystent/propozycja';
import { krokStartowy, nastepnyKrok, numerPytania, zostaloNajwyzej } from '@/asystent/silnik';
import { BEZ_KONTEKSTU } from '@/asystent/warunki';
import { propozycjeUstawienia } from '@/gotowce/dopasowanie';
import { dobierzUklady, wczytajKreator } from '@/gotowce/kreator';
import { obiektyUkladu, wczytajKatalogGotowcow } from '@/gotowce/katalog';
import { importujGraniceUldk } from '@/projekt/importUldk';
import { cofnij, nowaHistoria, ponow, wykonaj, type StanHistorii } from '@/projekt/historia';
import { operacjaWstawUklad } from '@/projekt/przeksztalcenia';
import type { Operacja, Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import { prawdziwyScenariusz } from './wspolne';

/*
 * E12-04 — test akceptacyjny etapu 12 (asystent prowadzący), przebieg silnika „od zera” na wzorcu
 * `tests/wzorcowe/asystent-od-zera.*`: przykład po starcie → działka z fikstury ULDK → droga → plan →
 * pytania kreatora → układ → ustawienie → koniec. Oczekiwane (ekrany, operacje, granica, bok drogi, rodzaj
 * planu, układy spełniające kryteria i mieszczące się, „co dalej?”) liczy `asystent-od-zera-licz.py`
 * bez kodu aplikacji. Budżet startu (JS ≤ 487 271 B) mierzy e2e `akceptacja-etap12.spec.ts` na buildzie.
 */

const W = 'tests/wzorcowe/';
const json = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));
const projektZPliku = (sciezka: string): Projekt => {
  const w = wczytajTekst(readFileSync(sciezka, 'utf8'));
  if (!w.ok) throw new Error(`Nie wczytano ${sciezka}`);
  return w.wartosc.projekt;
};

interface Wejscie {
  przyklad: string;
  fikstura: { plik: string; nazwa: string };
  identyfikator: string;
  odpowiedzi: { droga: number; plan: string; kreator: Record<string, string> };
}
interface Oczekiwane {
  liczbaEkranowZPytaniem: number;
  ekrany: {
    ekran: string;
    krok: string;
    numer: number | null;
    pozostalo: number;
    zostaloNajwyzej: number;
  }[];
  operacje: ({ rodzaj: string; ops?: string[]; edge?: number; kind?: string } & object)[];
  granica: number[][];
  origin2180: number[];
  bokDrogi: number;
  rodzajPlanu: string;
  usuwaneObiektyPrzykladu: string[];
  ukladySpelniajaceKryteria: string[];
  uklady: Record<
    string,
    {
      spelniaKryteria: boolean;
      miesciSieWDzialce: boolean;
      dodawaneObiekty: string[];
      coDalej: Record<'ostrzezenia-0' | 'ostrzezenia-3', string[]>;
    }
  >;
}
const wejscie = json(`${W}asystent-od-zera.wejscie.json`) as Wejscie;
const oczek = json(`${W}asystent-od-zera.oczekiwane.json`) as Oczekiwane;
const wkt =
  (json(wejscie.fikstura.plik) as { nazwa: string; wkt: string }[]).find(
    (f) => f.nazwa === wejscie.fikstura.nazwa,
  )?.wkt ?? '';
const DZIEN = '2026-11-16';

const { s: scenariusz, opcje } = prawdziwyScenariusz();
const przyklad = projektZPliku(wejscie.przyklad);

/** Opis operacji do porównania z wzorcem: rodzaj i kolejność podoperacji. */
const opis = (o: Operacja) => {
  if (o.type !== 'batch') return { rodzaj: o.type, ops: undefined };
  return {
    rodzaj: 'batch',
    ops: o.ops.map((x) =>
      x.type === 'removeObject'
        ? `removeObject:${x.id}`
        : x.type === 'setLocalPlan' && x.plan === null
          ? 'setLocalPlan:null'
          : x.type,
    ),
  };
};

interface Przebieg {
  ekrany: { ekran: string; krok: string; numer: number | null; zostaloNajwyzej: number }[];
  operacje: Operacja[];
  historia: StanHistorii;
  wybrany: string;
  propozycjeKreatora: string[];
  miesciSie: boolean;
}

async function przejdz(): Promise<Przebieg> {
  const katalog = await wczytajKatalogGotowcow(async () => ({
    default: json('dane/gotowce/katalog.json'),
  }));
  const kreator = await wczytajKreator(async () => ({
    default: json('dane/scenariusze/kreator-domu.json'),
  }));
  let historia = nowaHistoria(przyklad);
  const operacje: Operacja[] = [];
  const zastosuj = (op: Operacja | null) => {
    if (op === null) return;
    const p = przygotujPropozycje(historia.projekt, op);
    if (!p.ok) throw new Error(p.blad);
    const h = wykonaj(historia, p.wartosc.operacja);
    if (!h.ok) throw new Error(h.blad.komunikaty.join('; '));
    historia = h.wartosc;
    operacje.push(p.wartosc.operacja);
  };
  const akcja = (
    a: Parameters<typeof operacjaAkcji>[0],
    par?: Parameters<typeof operacjaAkcji>[2],
  ) => {
    const w = operacjaAkcji(a, historia.projekt, par);
    if (!w.ok) throw new Error(w.blad);
    zastosuj(w.wartosc);
  };

  const ekrany: Przebieg['ekrany'] = [];
  const sciezka: string[] = [];
  let wybrany = '';
  let propozycjeKreatora: string[] = [];
  let miesciSie = false;
  let krok = krokStartowy(scenariusz, historia.projekt);
  for (let i = 0; krok !== null && i < 30; i++) {
    const k = scenariusz.kroki.find((x) => x.id === krok);
    if (k === undefined) throw new Error(`brak kroku ${krok}`);
    sciezka.push(k.id);
    const numer = numerPytania(scenariusz, sciezka, opcje);
    const zostalo = zostaloNajwyzej(scenariusz, k.id, opcje) ?? -1;
    if (k.rodzaj === 'kreator-domu') {
      kreator.pytania.forEach((p, j) =>
        ekrany.push({
          ekran: `${k.id}:${p.id}`,
          krok: k.id,
          numer: (numer ?? 0) + j,
          zostaloNajwyzej: zostalo,
        }),
      );
    } else {
      ekrany.push({ ekran: k.id, krok: k.id, numer, zostaloNajwyzej: zostalo });
    }
    let opcjaId: string | undefined;
    switch (k.rodzaj) {
      case 'dzialka': {
        const im = importujGraniceUldk(wkt, wejscie.identyfikator);
        if (!im.ok) throw new Error(im.blad);
        akcja('dzialka-z-ewidencji', { dzialka: im.wartosc.operacja });
        break;
      }
      case 'droga':
        akcja('droga', { bok: wejscie.odpowiedzi.droga });
        break;
      case 'wybor': {
        opcjaId = wejscie.odpowiedzi.plan;
        const o = k.opcje?.find((x) => x.id === opcjaId);
        if (o?.akcja === undefined) throw new Error('brak opcji');
        akcja(o.akcja);
        break;
      }
      case 'kreator-domu':
        break;
      case 'uklad': {
        const w = dobierzUklady(
          katalog,
          kreator,
          { wybory: wejscie.odpowiedzi.kreator },
          historia.projekt,
        );
        propozycjeKreatora = w.propozycje.map((p) => p.id);
        wybrany = propozycjeKreatora[0] ?? '';
        break;
      }
      case 'ustawienie': {
        const uklad = projektZPliku(`dane/gotowce/uklady/${wybrany}.planer.json`);
        const u = propozycjeUstawienia(historia.projekt, uklad, null, DZIEN);
        const prz = u.propozycje[0];
        if (prz === undefined) throw new Error(u.powod ?? 'brak propozycji');
        miesciSie = prz.ocena.miesciSie;
        const w = operacjaWstawUklad(
          obiektyUkladu(uklad),
          historia.projekt.objects,
          prz.przeksztalcenie,
        );
        if (w === null) throw new Error('wstawienie nie powiodło się');
        zastosuj(w.op);
        break;
      }
      case 'koniec':
        break;
    }
    if (k.rodzaj === 'koniec') break;
    krok = nastepnyKrok(scenariusz, k.id, opcjaId, historia.projekt);
  }
  return { ekrany, operacje, historia, wybrany, propozycjeKreatora, miesciSie };
}

describe('wzorzec asystent-od-zera: dane wejściowe', () => {
  it('przykład po starcie: jeden dom „dom-1”, własne źródło „demo”, bez planu miejscowego', () => {
    expect(przyklad.site.source).toBe('demo');
    expect(przyklad.objects.map((o) => o.id)).toEqual(oczek.usuwaneObiektyPrzykladu);
    expect(przyklad.site.rules.local).toBeUndefined();
  });

  it('działka z fikstury ULDK: import = granica i punkt zerowy ze skryptu (mm całkowite)', () => {
    const im = importujGraniceUldk(wkt, wejscie.identyfikator);
    expect(im.ok).toBe(true);
    if (!im.ok) return;
    expect(im.wartosc.operacja.boundary).toEqual(oczek.granica);
    expect(im.wartosc.operacja.origin2180).toEqual(oczek.origin2180);
  });
});

describe('przebieg silnika asystenta na wzorcu = oczekiwane ze skryptu', () => {
  it('lista ekranów, ich liczba (≤ 10 pytań) i numeracja „Pytanie N — zostało najwyżej K”', async () => {
    const p = await przejdz();
    expect(p.ekrany.map((e) => e.ekran)).toEqual(oczek.ekrany.map((e) => e.ekran));
    expect(p.ekrany.filter((e) => e.numer !== null)).toHaveLength(oczek.liczbaEkranowZPytaniem);
    expect(oczek.liczbaEkranowZPytaniem).toBeLessThanOrEqual(10);
    expect(p.ekrany.map((e) => e.numer)).toEqual(oczek.ekrany.map((e) => e.numer));
    // „zostało najwyżej K” nigdy nie jest mniejsze od liczby pytań, które faktycznie czekają na tej ścieżce
    for (const [i, e] of p.ekrany.entries()) {
      const wzor = oczek.ekrany[i];
      expect(e.zostaloNajwyzej).toBeGreaterThanOrEqual(wzor?.pozostalo ?? 0);
    }
    // krok „koniec” kończy rozmowę
    expect(p.ekrany[p.ekrany.length - 1]?.krok).toBe('koniec');
  });

  it('operacje: rodzaj i kolejność = wzorzec (4 operacje; przykład usunięty w operacji działki)', async () => {
    const p = await przejdz();
    expect(p.operacje).toHaveLength(oczek.operacje.length);
    expect(p.operacje).toHaveLength(4);
    const [dz, droga, plan, dom] = p.operacje;
    expect(opis(dz as Operacja)).toEqual({
      rodzaj: oczek.operacje[0]?.rodzaj,
      ops: oczek.operacje[0]?.ops,
    });
    expect(droga).toEqual({ type: 'setRoad', edge: oczek.bokDrogi });
    expect(oczek.operacje[1]).toMatchObject({ rodzaj: 'setRoad', edge: oczek.bokDrogi });
    expect(plan).toMatchObject({ type: 'setLocalPlan', plan: { kind: oczek.rodzajPlanu } });
    expect(oczek.operacje[2]).toMatchObject({ rodzaj: 'setLocalPlan', kind: oczek.rodzajPlanu });
    // operacja domu: wyłącznie dodania obiektów układu, w kolejności i rodzajach z pliku układu
    expect(oczek.operacje[3]?.rodzaj).toBe('batch');
    expect(dom?.type).toBe('batch');
    if (dom?.type !== 'batch') return;
    expect(dom.ops.every((o) => o.type === 'addObject')).toBe(true);
    expect(dom.ops.map((o) => (o.type === 'addObject' ? o.object.type : ''))).toEqual(
      oczek.uklady[p.wybrany]?.dodawaneObiekty,
    );
  });

  it('granica, punkt zerowy, bok drogi i rodzaj planu w projekcie końcowym', async () => {
    const { historia } = await przejdz();
    const site = historia.projekt.site;
    expect(site.source).toBe('uldk');
    expect(site.parcelId).toBe(wejscie.identyfikator);
    expect(site.boundary).toEqual(oczek.granica);
    expect(site.origin2180).toEqual(oczek.origin2180);
    expect(site.road).toEqual({ edge: oczek.bokDrogi });
    expect(site.rules.local?.kind).toBe(oczek.rodzajPlanu);
    expect(historia.projekt.objects.filter((o) => o.type === 'house')).toHaveLength(1);
    // obiekty przykładu usunięte, zostały tylko obiekty układu
    expect(historia.projekt.objects.map((o) => o.type)).toHaveLength(
      Object.values(oczek.uklady).find(
        (u) => u.dodawaneObiekty.length === historia.projekt.objects.length,
      )?.dodawaneObiekty.length ?? -1,
    );
  });

  it('wybrany układ jest wśród spełniających kryteria z katalogu i mieści się w działce', async () => {
    const p = await przejdz();
    expect(oczek.ukladySpelniajaceKryteria.length).toBeGreaterThan(0);
    expect(oczek.ukladySpelniajaceKryteria).toContain(p.wybrany);
    expect(oczek.uklady[p.wybrany]?.spelniaKryteria).toBe(true);
    expect(oczek.uklady[p.wybrany]?.miesciSieWDzialce).toBe(true);
    expect(p.miesciSie).toBe(true);
    // propozycje kreatora (≤ 3): wszystkie spełniające kryteria i mieszczące się, w liczbie min(3, |zbiór|)
    expect(p.propozycjeKreatora).toHaveLength(Math.min(3, oczek.ukladySpelniajaceKryteria.length));
    for (const id of p.propozycjeKreatora) expect(oczek.ukladySpelniajaceKryteria).toContain(id);
  });

  it('wskazówki „co dalej?” po zakończeniu = wzorzec (z uwagami reguł 0 i > 0)', async () => {
    const p = await przejdz();
    const pliki = odczytajWskazowki(json('dane/scenariusze/co-dalej.json'));
    expect(pliki.ok).toBe(true);
    if (!pliki.ok) return;
    const wzor = oczek.uklady[p.wybrany]?.coDalej;
    expect(wzor).toBeDefined();
    for (const [klucz, uwagi] of [
      ['ostrzezenia-0', 0],
      ['ostrzezenia-3', 3],
    ] as const) {
      const ids = coDalej(
        p.historia.projekt,
        pliki.wartosc.wskazowki,
        { ...BEZ_KONTEKSTU, ostrzezeniaRegul: uwagi },
        3,
      ).map((w) => w.id);
      expect(ids, klucz).toEqual(wzor?.[klucz]);
      expect(ids.length).toBeGreaterThanOrEqual(1);
      expect(ids.length).toBeLessThanOrEqual(3);
    }
  });

  it('4 × Cofnij = przykład, 4 × Ponów = projekt końcowy; jedna operacja na krok historii', async () => {
    const p = await przejdz();
    expect(p.historia.cofnij).toHaveLength(4);
    let h = p.historia;
    for (let i = 0; i < 4; i++) h = cofnij(h);
    expect(h.projekt).toEqual(przyklad);
    expect(h.cofnij).toHaveLength(0);
    for (let i = 0; i < 4; i++) h = ponow(h);
    expect(h.projekt).toEqual(p.historia.projekt);
  });
});
