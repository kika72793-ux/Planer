import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import surowyProces from '@dane/budowa/proces.json';
import { harmonogram, proceduraDomu } from '@/budowa/harmonogram';
import { schematIndeksuList, schematListyEtapu, type ListaEtapu } from '@/budowa/listy';
import {
  coTeraz,
  filtruj,
  postepCalosci,
  postepEtapu,
  punktyEtapu,
  terminyPunktow,
} from '@/budowa/postepList';
import { schematProcesu } from '@/budowa/proces';
import { budzet } from '@/koszty/budzet';
import { schematCennika } from '@/koszty/cennik';
import { kosztorys, type GrupaWariantow } from '@/koszty/kosztorys';
import { cenyPunktow } from '@/koszty/listy';
import { przedmiar } from '@/koszty/przedmiar';
import { cofnij, nowaHistoria, wykonaj } from '@/projekt/historia';
import { ProjektSchemat, type Projekt } from '@/projekt/schemat';
import { serializuj, wczytajTekst } from '@/zapis/plik';
import { katalogMebli } from '../koszty/pomocnicze';

/*
 * E21-07 — test akceptacyjny etapu 21 (część jednostkowa): wzorzec `listy-dom-pietrowy`
 * (`ceny-dom-pietrowy` z E18-04 + `checks` z 17 etapów treści list + `checkItemId`) i ręcznie policzone
 * `listy-dom-pietrowy.oczekiwane.json` (skrypt `listy-dom-pietrowy-licz.py`, bez kodu aplikacji):
 * postęp, filtry, „co teraz”, terminy, ceny punktów, budżet. Na końcu własności (fast-check).
 */

const KATALOG = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const DANE = fileURLToPath(new URL('../../../dane/budowa/', import.meta.url));
const czytaj = (sciezka: string): unknown => JSON.parse(readFileSync(sciezka, 'utf8'));
const tekstWzorca = readFileSync(KATALOG + 'listy-dom-pietrowy.planer.json', 'utf8');

type Para = [string, string, string | null];
interface Oczekiwane {
  dzis: string;
  procedura: string;
  etapy: string[];
  licznosci: Record<string, number>;
  postepEtapow: Record<string, unknown>;
  postepCalosci: { zrobione: number; obowiazujace: number; pominiete: number; procent: number };
  ostrzezenia: unknown[];
  ukryteWPoziomieProstym: number;
  filtry: {
    'do-zrobienia': number;
    doZrobieniaPoziomProsty: number;
    krytyczne: string[];
    'przed-zakryciem': string[];
    moje: string[];
    usterkiOtwarte: string[];
  };
  daty: Record<string, string>;
  coTeraz: Record<string, Record<string, Para[]>>;
  terminy: Record<string, [string, string, string, number, string][]>;
  ceny: Record<string, unknown>;
  budzet: {
    etapy: {
      etap: string;
      planGr: number | null;
      wydatkiGr: number;
      wydatkow: number;
      zwrotow: number;
      odchylenieGr: number | null;
    }[];
    razem: { planGr: number; wydatkiGr: number; odchylenieGr: number };
  };
}
const oczekiwane = czytaj(KATALOG + 'listy-dom-pietrowy.oczekiwane.json') as Oczekiwane;

const katalog = await katalogMebli();
const proces = schematProcesu.parse(surowyProces);
const indeks = schematIndeksuList.parse(czytaj(DANE + 'listy/indeks.json'));
const listy: ListaEtapu[] = indeks.etapy.map((e) =>
  schematListyEtapu.parse(czytaj(DANE + `listy/${e.id}.json`)),
);
const wczytano = wczytajTekst(tekstWzorca);
if (!wczytano.ok) throw new Error(wczytano.blad.komunikat);
const projekt: Projekt = wczytano.wartosc.projekt;
const checks = projekt.checks ?? { state: {}, custom: [] };
const costs = projekt.costs;
if (costs === undefined) throw new Error('Wzorzec bez kosztów');
const widok = punktyEtapu(listy, projekt, proceduraDomu(projekt), proces);

const wymagany = <T>(x: T | undefined | null): T => {
  if (x === undefined || x === null) throw new Error('Brak wartości');
  return x;
};
const opisPara = (p: ReturnType<typeof coTeraz>[number]): Para => [p.punkt.id, p.powod, p.termin];

describe('wzorzec listy-dom-pietrowy: dane wejściowe (opis zadania E21-07)', () => {
  it('schemat 19, przechodzi walidację, plik bez ostrzeżeń list', () => {
    expect(projekt.schemaVersion).toBe(19);
    expect(ProjektSchemat.safeParse(projekt).success).toBe(true);
    expect(widok.ostrzezenia).toEqual(oczekiwane.ostrzezenia);
    expect(proceduraDomu(projekt)).toBe(oczekiwane.procedura);
  });

  it('indeks: 17 etapów, kolejność jak w oczekiwanych', () => {
    expect(indeks.etapy.map((e) => e.id)).toEqual(oczekiwane.etapy);
    expect(indeks.etapy).toHaveLength(17);
  });

  it('liczności z pliku (liczone w teście niezależnie od skryptu): 6 „nie dotyczy”, 8 własnych (3 usterki), 10 zdjęć…', () => {
    const stany = Object.entries(checks.state);
    const zdjecia = stany.flatMap(([, s]) => [...(s.photos ?? []), ...(s.coveredPhotos ?? [])]);
    expect(stany.filter(([, s]) => s.status === 'na')).toHaveLength(6);
    expect(checks.custom).toHaveLength(8);
    expect(checks.custom.filter((c) => c.kind === 'defect')).toHaveLength(3);
    expect(zdjecia).toHaveLength(10);
    expect(new Set(zdjecia).size).toBe(10);
    const odbiory = stany.filter(
      ([, s]) => s.status === 'done' && s.logbook === true && (s.coveredPhotos?.length ?? 0) === 1,
    );
    expect(odbiory).toHaveLength(3);
    for (const [id] of odbiory) {
      const punkt = widok.punkty.find((p) => p.id === id);
      expect(punkt?.przedZakryciem, id).toBe(true);
    }
    expect(stany.filter(([, s]) => s.due !== undefined)).toHaveLength(5);
    const decyzjeZNajpozniej = stany.filter(
      ([id, s]) =>
        s.due !== undefined && widok.punkty.find((p) => p.id === id)?.najpozniejPrzed !== null,
    );
    expect(decyzjeZNajpozniej).toHaveLength(2);
    for (const [id] of decyzjeZNajpozniej) {
      expect(widok.punkty.find((p) => p.id === id)?.rodzaj, id).toBe('decyzja');
    }
    expect(costs.expenses.filter((w) => w.checkItemId !== undefined)).toHaveLength(8);
    expect(costs.items.filter((i) => i.checkItemId !== undefined)).toHaveLength(3);
    expect(oczekiwane.licznosci).toMatchObject({
      nieDotyczy: 6,
      wlasnych: 8,
      usterek: 3,
      zdjec: 10,
      zdjecPrzedZakryciem: 3,
      terminowDue: 5,
      wydatkowZPunktem: 8,
      cenPlanowanychWlasnych: 3,
    });
  });

  it('punkty odhaczone w każdym z 17 etapów', () => {
    for (const e of indeks.etapy) {
      expect(postepEtapu(widok, e.id).zrobione, e.id).toBeGreaterThan(0);
    }
  });

  it('wydatki i pozycje własne wskazują istniejące punkty (dane albo `moj-…` z `custom`)', () => {
    const znane = new Set([
      ...listy.flatMap((l) => l.punkty.map((p) => p.id)),
      ...checks.custom.map((c) => c.id),
    ]);
    for (const w of costs.expenses) {
      if (w.checkItemId !== undefined) expect(znane.has(w.checkItemId), w.id).toBe(true);
    }
    for (const i of costs.items) {
      if (i.checkItemId !== undefined) expect(znane.has(i.checkItemId), i.id).toBe(true);
    }
  });
});

describe('postęp, filtry, „co teraz” i terminy = oczekiwane (listy-dom-pietrowy-licz.py)', () => {
  it('postęp każdego etapu i całości, co do punktu', () => {
    for (const e of indeks.etapy) {
      expect(postepEtapu(widok, e.id), e.id).toEqual(oczekiwane.postepEtapow[e.id]);
    }
    expect(postepCalosci(widok)).toEqual(oczekiwane.postepCalosci);
  });

  it('punkty danych w poziomie „prosty”: zaawansowane ukryte, ale w postępie', () => {
    const zaawansowane = widok.punkty.filter((p) => !p.wlasny && p.poziom === 'zaawansowany');
    expect(zaawansowane).toHaveLength(oczekiwane.ukryteWPoziomieProstym);
    const ids = (l: { id: string }[]) => l.map((p) => p.id);
    const prosty = ids(filtruj(widok.punkty, 'wszystkie', 'prosty'));
    expect(zaawansowane.some((p) => prosty.includes(p.id))).toBe(false);
    expect(postepCalosci(widok)).toEqual(oczekiwane.postepCalosci);
  });

  it('filtry: do zrobienia, krytyczne, przed zakryciem, moje, usterki', () => {
    const ids = (l: { id: string }[]) => l.map((p) => p.id);
    const f = oczekiwane.filtry;
    expect(filtruj(widok.punkty, 'do-zrobienia')).toHaveLength(f['do-zrobienia']);
    expect(filtruj(widok.punkty, 'do-zrobienia', 'prosty')).toHaveLength(f.doZrobieniaPoziomProsty);
    expect(ids(filtruj(widok.punkty, 'krytyczne'))).toEqual(f.krytyczne);
    expect(ids(filtruj(widok.punkty, 'przed-zakryciem'))).toEqual(f['przed-zakryciem']);
    expect(ids(filtruj(widok.punkty, 'moje'))).toEqual(f.moje);
    expect(
      ids(filtruj(widok.punkty, 'do-zrobienia').filter((p) => p.rodzaj === 'usterka')),
    ).toEqual(f.usterkiOtwarte);
  });

  for (const [nazwa, dzien] of Object.entries(oczekiwane.daty)) {
    describe(`dzień ${nazwa} (${dzien})`, () => {
      const h = harmonogram(proces, projekt, dzien);
      it('„co teraz”: poziom pełny i prosty (limit 3) oraz limit 10', () => {
        const opis = oczekiwane.coTeraz[dzien];
        expect(opis, dzien).toBeDefined();
        expect(coTeraz(listy, widok, proces, h, dzien).map(opisPara)).toEqual(opis?.pelny);
        expect(coTeraz(listy, widok, proces, h, dzien, { poziom: 'prosty' }).map(opisPara)).toEqual(
          opis?.prosty,
        );
        expect(coTeraz(listy, widok, proces, h, dzien, { limit: 10 }).map(opisPara)).toEqual(
          opis?.['pelny-limit-10'],
        );
      });
      it('terminy punktów (własny `due` i „najpóźniej przed” z planu), od najbliższego', () => {
        const t = terminyPunktow(widok, h, dzien).map((x) => [
          x.punktId,
          x.termin,
          x.zrodlo,
          x.dniDo,
          x.kategoria,
        ]);
        expect(t).toEqual(oczekiwane.terminy[dzien]);
      });
    });
  }

  it('decyzje z własnym terminem wcześniejszym niż start kroku: liczy się wcześniejszy termin', () => {
    const t = terminyPunktow(widok, harmonogram(proces, projekt, oczekiwane.dzis), oczekiwane.dzis);
    expect(t.find((x) => x.punktId === 'in-decyzja-gniazda-laczniki')).toMatchObject({
      zrodlo: 'wlasny',
      termin: '2027-09-30',
    });
    const bez = {
      ...projekt,
      checks: {
        ...checks,
        state: Object.fromEntries(
          Object.entries(checks.state).filter(([k]) => k !== 'in-decyzja-gniazda-laczniki'),
        ),
      },
    };
    const hBez = harmonogram(proces, bez, oczekiwane.dzis);
    const tBez = terminyPunktow(
      punktyEtapu(listy, bez, proceduraDomu(bez), proces),
      hBez,
      oczekiwane.dzis,
    );
    expect(tBez.find((x) => x.punktId === 'in-decyzja-gniazda-laczniki')?.zrodlo).toBe(
      'najpozniej-przed',
    );
  });
});

describe('ceny punktów i budżet z etapami list = oczekiwane', () => {
  const cennik = schematCennika.parse(
    czytaj(KATALOG + 'kosztorys-dom-pietrowy.ceny-fikcyjne.json'),
  );
  const warianty = (
    czytaj(KATALOG + 'kosztorys-dom-pietrowy.warianty-fikcyjne.json') as { grupy: GrupaWariantow[] }
  ).grupy;
  const zalozenia = (
    czytaj(KATALOG + 'ceny-dom-pietrowy.oczekiwane.json') as {
      przedmiar: { zalozenia: Parameters<typeof przedmiar>[2] };
    }
  ).przedmiar.zalozenia;
  const koszt = kosztorys(
    przedmiar(projekt, katalog, zalozenia),
    cennik,
    projekt,
    null,
    oczekiwane.dzis,
    {
      warianty,
    },
  );

  it('ceny planowane (model + własne), wydatki, podwójne liczenie — co do grosza', () => {
    const wynik = cenyPunktow(koszt, projekt, listy);
    expect(Object.fromEntries([...wynik].sort(([a], [b]) => a.localeCompare(b)))).toEqual(
      oczekiwane.ceny,
    );
  });

  it('trzy ceny planowane własne są policzone w punktach, zwrot odejmuje się od wydatków', () => {
    const wynik = cenyPunktow(koszt, projekt, listy);
    const wlasne = costs.items.map((i) => wymagany(i.checkItemId));
    for (const id of wlasne) expect(wymagany(wynik.get(id)).wlasneGr, id).toBeGreaterThan(0);
    // `w-01` (1 200 zł) + `w-03` (zwrot 100 zł) w jednym punkcie: 1 100 zł.
    const punktZwrotu = wymagany(costs.expenses.find((w) => w.id === 'w-03')?.checkItemId);
    expect(wymagany(wynik.get(punktZwrotu)).wydatkiGr).toBe(110000);
  });

  it('budżet z etapami list: wiersz `finanse` z wydatkiem, bez ostrzeżenia „nieznany etap”', () => {
    const b = budzet(koszt, projekt, proces, null, oczekiwane.etapy);
    expect(
      b.etapy.map((e) => ({
        etap: e.etap,
        planGr: e.plan?.kwotaGr ?? null,
        wydatkiGr: e.wydatkiGr,
        wydatkow: e.wydatkow,
        zwrotow: e.zwrotow,
        odchylenieGr: e.odchylenieGr,
      })),
    ).toEqual(oczekiwane.budzet.etapy);
    expect(b.razem).toMatchObject(oczekiwane.budzet.razem);
    expect(b.ostrzezenia.some((o) => o.etap === 'finanse')).toBe(false);
    // bez parametru etapów list ten sam wydatek jest „nieznanym etapem”
    expect(
      budzet(koszt, projekt, proces).ostrzezenia.some(
        (o) => o.etap === 'finanse' && o.rodzaj === 'nieznany-etap',
      ),
    ).toBe(true);
  });
});

describe('zapis i odczyt pliku schematu 19 oraz własności', () => {
  it('wczytanie i zapis dają ten sam projekt (schemat 19 bez zmian, nic nie znika)', () => {
    const ponownie = wczytajTekst(serializuj(projekt));
    expect(ponownie.ok).toBe(true);
    if (!ponownie.ok) return;
    expect(ponownie.wartosc.projekt).toEqual(projekt);
    expect(JSON.parse(serializuj(projekt))).toEqual(JSON.parse(tekstWzorca));
    expect(serializuj(ponownie.wartosc.projekt)).toBe(serializuj(projekt));
  });

  const punktyObowiazujace = widok.punkty.filter((p) => p.obowiazuje);
  const wylosuj = fc.constantFrom(...punktyObowiazujace.map((p) => p.id));

  it('własność: odhacz + odznacz („nie dotyczy” + cofnięcie) daje projekt jak przed, a „Cofnij” przywraca dokładnie', () => {
    fc.assert(
      fc.property(fc.array(wylosuj, { minLength: 1, maxLength: 6 }), (idy) => {
        let stan = nowaHistoria(projekt);
        for (const id of idy) {
          const w = wykonaj(stan, {
            type: 'setCheckState',
            itemId: id,
            state: { status: 'done', on: '2027-09-15' },
          });
          if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
          stan = w.wartosc;
        }
        for (let i = 0; i < idy.length; i++) stan = cofnij(stan);
        expect(stan.projekt).toEqual(projekt);
      }),
      { numRuns: 60 },
    );
  });

  it('własność: odhaczenie nowego punktu zwiększa „zrobione” o 1 i nie zmniejsza procentu', () => {
    const doZrobienia = widok.punkty.filter(
      (p) => p.obowiazuje && p.status === 'todo' && p.listaKontrolna === null && !p.wlasny,
    );
    fc.assert(
      fc.property(fc.constantFrom(...doZrobienia.map((p) => p.id)), (id) => {
        const w = wykonaj(nowaHistoria(projekt), {
          type: 'setCheckState',
          itemId: id,
          state: { status: 'done', on: '2027-09-15' },
        });
        if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
        const po = punktyEtapu(listy, w.wartosc.projekt, proceduraDomu(w.wartosc.projekt), proces);
        const przed = oczekiwane.postepCalosci;
        const teraz = postepCalosci(po);
        expect(teraz.zrobione).toBe(przed.zrobione + 1);
        expect(teraz.obowiazujace).toBe(przed.obowiazujace);
        expect(wymagany(teraz.procent)).toBeGreaterThanOrEqual(przed.procent);
        expect(wymagany(teraz.procent)).toBeLessThanOrEqual(100);
      }),
      { numRuns: 40 },
    );
  });

  it('własność: „nie dotyczy” zdejmuje punkt z mianownika, nie z postępu innych etapów', () => {
    const doZrobienia = widok.punkty.filter(
      (p) => p.obowiazuje && p.status === 'todo' && p.listaKontrolna === null && !p.wlasny,
    );
    fc.assert(
      fc.property(fc.constantFrom(...doZrobienia.map((p) => p.id)), (id) => {
        const w = wykonaj(nowaHistoria(projekt), {
          type: 'setCheckState',
          itemId: id,
          state: { status: 'na' },
        });
        if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
        const po = punktyEtapu(listy, w.wartosc.projekt, proceduraDomu(w.wartosc.projekt), proces);
        expect(postepCalosci(po)).toMatchObject({
          zrobione: oczekiwane.postepCalosci.zrobione,
          obowiazujace: oczekiwane.postepCalosci.obowiazujace - 1,
          pominiete: oczekiwane.postepCalosci.pominiete + 1,
        });
      }),
      { numRuns: 40 },
    );
  });

  it('wyłączenie funkcji nie jest częścią projektu: wzorzec nie zawiera preferencji', () => {
    expect(tekstWzorca).not.toContain('planer-dzialki:funkcje');
    expect(Object.keys(JSON.parse(tekstWzorca) as object)).not.toContain('features');
  });
});
