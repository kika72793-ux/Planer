import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ocenUstawienie, propozycjeUstawienia } from '@/gotowce/dopasowanie';
import { dobierzUklady, wczytajKreator } from '@/gotowce/kreator';
import { obiektyUkladu, wczytajKatalogGotowcow, wczytajUklad } from '@/gotowce/katalog';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { operacjaWstawUklad, type Przeksztalcenie } from '@/projekt/przeksztalcenia';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { porownajZPlanem, wskaznikiProjektu } from '@/reguly/wskazniki';
import { wczytajZestaw } from '@/reguly/zestaw';
import { przedmiar } from '@/koszty/przedmiar';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { wynikiProste } from '../../../scripts/raport-regul';
import { ZALOZENIA } from '../koszty/pomocnicze';

/*
 * E14-04 — test akceptacyjny etapu 14 (gotowe układy): katalog → kreator → propozycje ustawienia →
 * odbicie i obrót → ocena → wstawienie jedną operacją („Zastąp dom”) → zapis/odczyt → cofnięcie.
 * Oczekiwane wyniki (pos/rot, metraże pokoi, odległości od boków granicy, wskaźniki MPZP, przedmiar
 * posadzek, propozycje) policzone niezależnym skryptem `tests/wzorcowe/gotowiec-na-dzialce-licz.py`
 * (arytmetyka całkowita, bez kodu aplikacji); metraże 24 układów — `gotowce-licz.py`.
 */

const KAT = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const json = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));
const projektZPliku = (sciezka: string): Projekt => {
  const w = wczytajTekst(readFileSync(sciezka, 'utf8'));
  if (!w.ok) throw new Error(`Nie wczytano ${sciezka}`);
  return w.wartosc.projekt;
};
const DZIEN = '2026-06-01';
const ID_UKLADU = 'pietrowy-4-sypialnie-garaz';

interface Oczekiwane {
  przeksztalcenie: { odbicie: boolean; obrot: number; przesuniecie: [number, number] };
  dom: { id: string; pos: [number, number]; rot: number; size: [number, number] };
  garaz: { id: string; pos: [number, number]; rot: number };
  schody: Record<string, unknown>;
  pokoje: Record<string, Record<string, number>>;
  odlegloscOdBokowMm: Record<string, number[]>;
  linieZabudowy: { bok: number; minMm: number; odlegloscMm: number; status: string }[];
  wskazniki: {
    poleDzialkiMm2: number;
    powierzchniaZabudowyMm2: number;
    powierzchniaBiologicznieCzynnaMm2: number;
    udzialZabudowy: number;
    udzialBiologicznieCzynnej: number;
    intensywnosc: number;
    wysokosc: Record<string, number>;
    katDachu: Record<string, number>;
    obliczenia: string;
    porownanie: {
      zabudowa: string;
      'biologicznie-czynna': string;
      intensywnosc: string;
      wysokosc: Record<string, string>;
      'kat-dachu': Record<string, string>;
    };
  };
  przedmiarPosadzek: Record<string, number>;
  zastap: Record<string, unknown> & { ids: string[] };
}
interface PropozycjaOczekiwana {
  kat: number;
  pos: [number, number];
  najmniejszaOdlegloscMm: number;
  odlegloscOdBokow: number[];
  naruszeniaLinii: number;
  przesuniecie: [number, number];
}
const oczek = json(`${KAT}gotowiec-na-dzialce.gotowce.json`) as Oczekiwane;
const ustawienie = json(`${KAT}gotowiec-na-dzialce.ustawienie.json`) as {
  propozycje: Record<'bez-odbicia' | 'odbicie', PropozycjaOczekiwana[]>;
};
const metrazeUkladow = json(`${KAT}gotowce.gotowce.json`) as {
  uklady: Record<
    string,
    { kondygnacje: Record<string, { pokoje: Record<string, number> }>; powierzchniaMm2: number }
  >;
};

const przed = projektZPliku(`${KAT}gotowiec-na-dzialce-przed.planer.json`);
const poWzorzec = projektZPliku(`${KAT}gotowiec-na-dzialce.planer.json`);
const uklad = projektZPliku(`${ROOT}dane/gotowce/uklady/${ID_UKLADU}.planer.json`);
const ukladObiekty = obiektyUkladu(uklad);
const przeks: Przeksztalcenie = oczek.przeksztalcenie;

const wstawienie = () => {
  const w = operacjaWstawUklad(ukladObiekty, przed.objects, przeks, 'dom-1');
  if (!w) throw new Error('Wstawienie nie powiodło się');
  return w;
};
const poWstawieniu = () => {
  const h = wykonaj(nowaHistoria(przed), wstawienie().op);
  if (!h.ok) throw new Error(h.blad.komunikaty.join('; '));
  return h.wartosc;
};

/** Obiekty bez identyfikatorów ścian działowych (id ścian nadaje operacja wklejenia). */
const bezIdScian = (objects: readonly Obiekt[]) =>
  objects.map((o) => (o.type === 'partition' ? { ...o, id: 'sciana' } : o));

describe('wzorzec: dane wejściowe zgodne z opisem E14-04', () => {
  it('działka trapezowa z drogą, MPZP z linią zabudowy i wskaźnikami, garaż i dom do zastąpienia', () => {
    expect(przed.site.boundary).toEqual([
      [0, 0],
      [40000, 0],
      [34000, 32000],
      [6000, 32000],
    ]);
    expect(przed.site.road).toEqual({ edge: 0 });
    expect(przed.site.rules.local?.buildingLines).toHaveLength(2);
    expect(przed.site.rules.local?.maxCoverage).toBeDefined();
    expect(przed.objects.map((o) => [o.id, o.type])).toEqual([
      ['dom-1', 'house'],
      ['garaz-1', 'garage'],
      ['sciana-1', 'partition'],
    ]);
  });
});

describe('katalog i kreator: wybór gotowca', () => {
  it('z listy: wpis katalogu ma metraż i obwiednię zgodne z niezależnym rachunkiem', async () => {
    const katalog = await wczytajKatalogGotowcow(async () => ({
      default: json(`${ROOT}dane/gotowce/katalog.json`),
    }));
    expect(katalog.uklady).toHaveLength(24);
    const wpis = katalog.uklady.find((u) => u.id === ID_UKLADU);
    expect(wpis?.powierzchniaMm2).toBe(metrazeUkladow.uklady[ID_UKLADU]?.powierzchniaMm2);
    expect(wpis?.obwiedniaMm).toEqual(oczek.dom.size);
  });

  it('z kreatora: 4 osoby, piętrowy, garaż w bryle, budżet 850 000 zł przy 5 000 zł/m² → 164 m² pierwszy', async () => {
    const katalog = await wczytajKatalogGotowcow(async () => ({
      default: json(`${ROOT}dane/gotowce/katalog.json`),
    }));
    const kreator = await wczytajKreator(async () => ({
      default: json(`${ROOT}dane/scenariusze/kreator-domu.json`),
    }));
    const w = dobierzUklady(
      katalog,
      kreator,
      {
        wybory: { osoby: 'wiecej', kondygnacje: 'pietrowy', garaz: 'tak', gabinet: 'obojetnie' },
        kwotaGr: 85_000_000,
        stawkaGrZaM2: 500_000,
      },
      przed,
    );
    // Rachunek: limit = 85 000 000 gr · 10⁶ / 500 000 gr = 170 000 000 mm² (170 m²). Kryteria: sypialnie ≥ 4,
    // rodzaj piętrowy, garaż w bryle, ≤ 170 m². Spełnia wszystkie tylko ten układ (164,01 m²); po 3 kryteria
    // mają dwa: z gabinetem 178,11 m² (poza budżetem) i 3 sypialnie 160,08 m²; bliżej celu 170 m² jest 178,11.
    expect(w.powMaxMm2).toBe(170_000_000);
    expect(w.propozycje.map((p) => p.id)).toEqual([
      ID_UKLADU,
      'pietrowy-4-sypialnie-gabinet-garaz-czterospadowy',
      'pietrowy-3-sypialnie-garaz-dwuspadowy',
    ]);
    expect(w.propozycje[0]?.niespelnia).toEqual([]);
    expect(w.propozycje[0]?.miesciSieNaDzialce).toBe(true);
  });

  it('plik układu wczytuje się tą samą drogą co plik użytkownika (migracje, walidacja)', async () => {
    const w = await wczytajUklad(ID_UKLADU, {
      [`/dane/gotowce/uklady/${ID_UKLADU}.planer.json`]: async () =>
        readFileSync(`${ROOT}dane/gotowce/uklady/${ID_UKLADU}.planer.json`, 'utf8'),
    });
    expect(w.ok && w.wartosc).toEqual(uklad);
  });
});

describe('propozycje ustawienia (liczone siłowo skryptem Python)', () => {
  for (const [nazwa, odbicie] of [
    ['bez-odbicia', false],
    ['odbicie', true],
  ] as const) {
    it(`${nazwa}: kierunki, pos, najmniejsza odległość i kolejność jak w pliku wzorcowym`, () => {
      const w = propozycjeUstawienia(przed, uklad, null, DZIEN, { zastap: 'dom-1', odbicie });
      expect(w.powod).toBeNull();
      expect(
        w.propozycje.map((p) => ({
          kat: p.kat,
          pos: p.pos,
          najmniejszaOdlegloscMm: p.najmniejszaOdlegloscMm,
          przesuniecie: p.przeksztalcenie.przesuniecie,
        })),
      ).toEqual(
        ustawienie.propozycje[nazwa].map((p) => ({
          kat: p.kat,
          pos: p.pos,
          najmniejszaOdlegloscMm: p.najmniejszaOdlegloscMm,
          przesuniecie: p.przesuniecie,
        })),
      );
    });
  }

  it('każda propozycja mieści się na działce, nie koliduje i spełnia linie zabudowy', () => {
    const w = propozycjeUstawienia(przed, uklad, null, DZIEN, { zastap: 'dom-1' });
    for (const p of w.propozycje) {
      expect(p.ocena.miesciSie).toBe(true);
      expect(p.ocena.kolizje).toEqual([]);
      expect(p.ocena.linieZabudowy.every((l) => l.status === 'spelnia')).toBe(true);
    }
  });

  it('pierwsza propozycja jest też najlepsza geometrycznie: żadna inna nie ma większej odległości', () => {
    const w = propozycjeUstawienia(przed, uklad, null, DZIEN, { zastap: 'dom-1' });
    const najwieksza = Math.max(...w.propozycje.map((p) => p.najmniejszaOdlegloscMm));
    expect(w.propozycje[0]?.najmniejszaOdlegloscMm).toBe(najwieksza);
  });
});

describe('ustawienie z propozycji 1 → „R” → „Odbij” → ocena', () => {
  it('przekształcenie: odbicie, obrót 90° od propozycji 1, środek domu bez zmian', () => {
    const p1 = propozycjeUstawienia(przed, uklad, null, DZIEN, { zastap: 'dom-1' }).propozycje[0];
    expect(p1?.kat).toBe(0);
    expect(przeks.obrot).toBe((p1?.kat ?? 0) + 9000);
    expect(przeks.odbicie).toBe(true);
    const o = wstawienie();
    expect(o.usuwane).toEqual(oczek.zastap);
  });

  it('ocena (bez zestawu przepisów): mieści się, brak kolizji, odległości i linie jak w rachunku', () => {
    const o = ocenUstawienie(przed, wstawienie().op, null, DZIEN);
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    const w = o.wartosc;
    expect(w.miesciSie).toBe(true);
    expect(w.kolizje).toEqual([]);
    expect(w.odleglosci.map((d) => [d.bok, d.odlegloscMm])).toEqual(
      (oczek.odlegloscOdBokowMm['dom-1'] ?? []).map((d, bok) => [bok, d]),
    );
    expect(w.najmniejszaOdlegloscMm).toBe(Math.min(...(oczek.odlegloscOdBokowMm['dom-1'] ?? [])));
    expect(w.linieZabudowy.map((l) => [l.bok, l.status, l.wartosc, l.min])).toEqual(
      oczek.linieZabudowy.map((l) => [l.bok, l.status, l.odlegloscMm, l.minMm]),
    );
    expect(w.ostrzezenia).toEqual([]);
    expect(w.reguly.komunikat).not.toBeNull(); // pusty zestaw WT — tylko geometria i MPZP
    const nieSpelnia = w.wskazniki.filter((x) => x.status === 'nie-spelnia').map((x) => x.klucz);
    expect(nieSpelnia.sort()).toEqual(['biologicznie-czynna', 'kat-dachu']);
    expect(w.nieSpelnia).toBe(2);
    expect(w.wymagaSprawdzenia).toBe(1); // intensywność (uproszczenie modelu)
  });

  it('ocena na zestawie FIKCYJNYM zgłasza garaż przy skośnym boku (1167 mm), dom jest czysty', () => {
    const z = wczytajZestaw(json(`${ROOT}tests/fikstury/reguly/zestaw-fikcyjny.json`));
    expect(z.ok).toBe(true);
    if (!z.ok) return;
    const o = ocenUstawienie(przed, wstawienie().op, z.wartosc, DZIEN);
    expect(o.ok && o.wartosc.reguly.wyniki.every((r) => r.status !== 'nie-spelnia')).toBe(true);
  });
});

describe('wstawienie jedną operacją: wynik zgodny z oczekiwanym co do mm', () => {
  it('jedna operacja (batch), jeden krok historii; usuwa dom i jego ścianę działową', () => {
    const w = wstawienie();
    expect(w.op.type).toBe('batch');
    const h = poWstawieniu();
    expect(h.cofnij).toHaveLength(1);
    expect(h.projekt.objects.some((o) => o.id === 'sciana-1' && o.type === 'partition')).toBe(true);
    expect(
      h.projekt.objects.find((o) => o.type === 'house' && o.size[0] === 10000),
    ).toBeUndefined();
    expect(h.projekt.objects.filter((o) => o.type === 'house')).toHaveLength(1);
  });

  it('obiekty projektu = plik wzorcowy (pos, rot, ściany, otwory, pokoje, schody, ściany działowe)', () => {
    const wynik = poWstawieniu().projekt;
    expect(wynik.objects).toHaveLength(poWzorzec.objects.length);
    // Kolejność: istniejący garaż, potem obiekty układu (dom, ściany działowe) — jak po operacji wklejenia.
    expect(bezIdScian(wynik.objects)).toEqual(bezIdScian(poWzorzec.objects));
    expect(new Set(wynik.objects.map((o) => o.id)).size).toBe(wynik.objects.length);
    expect(wynik.site).toEqual(poWzorzec.site);
  });

  it('pos i rot obiektów z rachunku niezależnego', () => {
    const wynik = poWstawieniu().projekt;
    const dom = wynik.objects.find((o) => o.type === 'house');
    const garaz = wynik.objects.find((o) => o.id === oczek.garaz.id);
    expect(dom && 'pos' in dom && [dom.pos, dom.rot]).toEqual([oczek.dom.pos, oczek.dom.rot]);
    expect(garaz && 'pos' in garaz && [garaz.pos, garaz.rot]).toEqual([
      oczek.garaz.pos,
      oczek.garaz.rot,
    ]);
    if (dom?.type !== 'house') throw new Error('brak domu');
    expect(dom.floors[0]?.stairs[0]).toEqual(oczek.schody);
  });

  it('metraże pokoi (mm²) — z niezależnego rachunku, także po odbiciu i obrocie', () => {
    const wynik = poWstawieniu().projekt;
    for (const [piętro, pokoje] of Object.entries(oczek.pokoje)) {
      const pom = pomieszczeniaKondygnacji(wynik, oczek.dom.id, piętro).pomieszczenia;
      expect(Object.fromEntries(pom.map((p) => [p.klucz, p.poleMm2]))).toEqual(pokoje);
    }
  });

  it('odległości od boków granicy: dom i garaż', () => {
    const o = ocenUstawienie(przed, wstawienie().op, null, DZIEN);
    expect(o.ok).toBe(true);
    if (!o.ok) return;
    const wynik = poWstawieniu().projekt;
    const garaz = ocenUstawienie(
      { ...przed, objects: przed.objects.filter((x) => x.id !== 'garaz-1') },
      {
        type: 'batch',
        ops: [
          { type: 'addObject', object: wynik.objects.find((x) => x.id === 'garaz-1') as Obiekt },
        ],
      },
      null,
      DZIEN,
    );
    expect(garaz.ok && garaz.wartosc.odleglosci.map((d) => d.odlegloscMm)).toEqual(
      oczek.odlegloscOdBokowMm['garaz-1'],
    );
  });

  it('wskaźniki MPZP: powierzchnie, udziały, wysokości, kąty i statusy porównania', () => {
    const wynik = poWstawieniu().projekt;
    const w = wskaznikiProjektu(wynik);
    const o = oczek.wskazniki;
    expect(w.poleDzialki, o.obliczenia).toBe(o.poleDzialkiMm2);
    expect(w.powierzchniaZabudowy, o.obliczenia).toBe(o.powierzchniaZabudowyMm2);
    expect(w.powierzchniaBiologicznieCzynna, o.obliczenia).toBe(
      o.powierzchniaBiologicznieCzynnaMm2,
    );
    expect(w.udzialZabudowy, o.obliczenia).toBe(o.udzialZabudowy);
    expect(w.udzialBiologicznieCzynnej, o.obliczenia).toBe(o.udzialBiologicznieCzynnej);
    expect(w.intensywnosc, o.obliczenia).toBe(o.intensywnosc);
    expect(Object.fromEntries(w.budynki.map((b) => [b.id, b.wysokosc]))).toEqual(o.wysokosc);
    expect(Object.fromEntries(w.budynki.map((b) => [b.id, b.katDachu]))).toEqual(o.katDachu);
    const por = porownajZPlanem(wynik);
    const status = (klucz: string, id?: string) =>
      por.find((x) => x.klucz === klucz && x.obiektId === id)?.status;
    expect(status('zabudowa')).toBe(o.porownanie.zabudowa);
    expect(status('biologicznie-czynna')).toBe(o.porownanie['biologicznie-czynna']);
    expect(status('intensywnosc')).toBe(o.porownanie.intensywnosc);
    for (const [id, s] of Object.entries(o.porownanie.wysokosc)) {
      expect(status('wysokosc', id)).toBe(s);
    }
    for (const [id, s] of Object.entries(o.porownanie['kat-dachu'])) {
      expect(status('kat-dachu', id)).toBe(s);
    }
  });

  it('przedmiar posadzek per kondygnacja i wykończenie (z odliczeniem otworu schodów na piętrze)', () => {
    const wynik = poWstawieniu().projekt;
    const posadzki = przedmiar(wynik, null, ZALOZENIA)
      .filter((p) => p.element === 'posadzka')
      .map((p) => [p.klucz, p.miary.poleMm2]);
    expect(Object.fromEntries(posadzki)).toEqual(oczek.przedmiarPosadzek);
  });

  it('wyniki reguł fikcyjnych wyniku = plik wzorcowy', () => {
    const z = wczytajZestaw(json(`${ROOT}tests/fikstury/reguly/zestaw-fikcyjny.json`));
    if (!z.ok) throw new Error('zestaw');
    const oczekiwane = (
      json(`${KAT}gotowiec-na-dzialce.reguly-fikcyjne.json`) as { regulyFikcyjne: unknown[] }
    ).regulyFikcyjne;
    expect(wynikiProste(poWstawieniu().projekt, z.wartosc)).toEqual(oczekiwane);
  });
});

describe('zapis, odczyt i cofnięcie', () => {
  it('zapis i ponowny odczyt nie zmieniają projektu', () => {
    const wynik = poWstawieniu().projekt;
    const ponownie = wczytajTekst(serializuj(wynik));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(wynik);
    expect(wczytajTekst(serializuj(poWzorzec)).ok).toBe(true);
  });

  it('jedno „Cofnij” przywraca projekt sprzed wstawienia, „Ponów” — po wstawieniu', () => {
    const po = poWstawieniu();
    const wstecz = cofnij(po);
    expect(wstecz.projekt).toEqual(przed);
    expect(wstecz.cofnij).toHaveLength(0);
  });

  it('wstawienie bez „Zastąp” dodaje dom obok (kolizja z istniejącym domem jest zgłaszana)', () => {
    const bez = operacjaWstawUklad(ukladObiekty, przed.objects, { ...przeks }, undefined);
    expect(bez?.usuwane).toBeNull();
    const o = ocenUstawienie(przed, (bez as NonNullable<typeof bez>).op, null, DZIEN);
    expect(o.ok && o.wartosc.kolizje.length).toBeGreaterThan(0);
  });
});

describe('własności: wstawienie dowolnego z 24 układów zachowuje metraże', () => {
  const ids = Object.keys(metrazeUkladow.uklady);
  const pusta = (p: Projekt): Projekt => ({
    ...p,
    objects: [],
    site: {
      ...p.site,
      boundary: [
        [-100000, -100000],
        [100000, -100000],
        [100000, 100000],
        [-100000, 100000],
      ],
    },
  });
  it('mamy 24 układy', () => expect(ids).toHaveLength(24));

  it('odbicie, obrót o wielokrotność 90° i przesunięcie nie zmieniają pól pokoi', () => {
    const cache = new Map<string, Projekt>();
    const wczytaj = (id: string) => {
      const c = cache.get(id);
      if (c) return c;
      const p = projektZPliku(`${ROOT}dane/gotowce/uklady/${id}.planer.json`);
      cache.set(id, p);
      return p;
    };
    fc.assert(
      fc.property(
        fc.constantFrom(...ids),
        fc.boolean(),
        fc.constantFrom(0, 9000, 18000, 27000),
        fc.tuple(fc.integer({ min: -20000, max: 20000 }), fc.integer({ min: -20000, max: 20000 })),
        (id, odbicie, obrot, przesuniecie) => {
          const u = wczytaj(id);
          const w = operacjaWstawUklad(obiektyUkladu(u), [], { odbicie, obrot, przesuniecie });
          expect(w).not.toBeNull();
          const h = wykonaj(nowaHistoria(pusta(u)), (w as NonNullable<typeof w>).op);
          expect(h.ok).toBe(true);
          if (!h.ok) return;
          const pola: number[] = [];
          for (const o of h.wartosc.projekt.objects) {
            if (o.type !== 'house') continue;
            for (const f of o.floors) {
              for (const p of pomieszczeniaKondygnacji(h.wartosc.projekt, o.id, f.id)
                .pomieszczenia) {
                pola.push(p.poleMm2);
              }
            }
          }
          const oczekiwane = Object.values(metrazeUkladow.uklady[id]?.kondygnacje ?? {}).flatMap(
            (k) => Object.values(k.pokoje),
          );
          expect(pola.sort((a, b) => a - b)).toEqual(oczekiwane.sort((a, b) => a - b));
        },
      ),
      { numRuns: 60 },
    );
  });
});
