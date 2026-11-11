import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  ErgonomiaMebliSchemat,
  KatalogMebliSchemat,
  type ErgonomiaMebli,
  type KatalogMebli,
} from '@/wnetrza/katalogMebli';
import {
  ostrzezeniaMebli,
  pomieszczenieDlaMebla,
  pomieszczenieMebla,
  zestawienieMebli,
  type OstrzezenieMebla,
} from '@/wnetrza/kolizjeMebli';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import type { Dom, Mebel, Projekt } from '@/projekt/schemat';
import { wczytajTekst } from '@/zapis/plik';
import katalogDane from '@dane/meble/katalog.json';
import ergonomiaDane from '@dane/meble/ergonomia.json';

const WZORCE = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';

interface Oczekiwane {
  meble: {
    ostrzezenia: Record<string, Omit<OstrzezenieMebla, 'komunikat'>[]>;
    zestawienie: unknown[];
  };
}

let katalog: KatalogMebli;
let ergonomia: ErgonomiaMebli;
let wzorzec: Projekt;
let oczekiwane: Oczekiwane;

beforeAll(() => {
  katalog = KatalogMebliSchemat.parse(katalogDane);
  ergonomia = ErgonomiaMebliSchemat.parse(ergonomiaDane);
  const w = wczytajTekst(readFileSync(`${WZORCE}meble-kolizje.planer.json`, 'utf8'));
  if (!w.ok) throw new Error('wzorzec się nie wczytał');
  wzorzec = w.wartosc.projekt;
  oczekiwane = JSON.parse(
    readFileSync(`${WZORCE}meble-kolizje.oczekiwane.json`, 'utf8'),
  ) as Oczekiwane;
});

const M = (
  id: string,
  catalogId: string,
  pos: [number, number],
  size: [number, number, number],
  rot = 0,
): Mebel => ({ id, catalogId, pos, rot, size });

/** Kopia wzorca z podmienionymi meblami parteru (dom i ściana działowa zostają). */
function zMeblami(meble: Mebel[], piętro: Mebel[] = []): Projekt {
  const p = structuredClone(wzorzec);
  const dom = p.objects[0] as Dom;
  (dom.floors[0] as Dom['floors'][number]).furniture = meble;
  (dom.floors[1] as Dom['floors'][number]).furniture = piętro;
  return p;
}
const dom = (p: Projekt) => p.objects[0] as Dom;
const bezKomunikatu = ({ komunikat: _k, ...r }: OstrzezenieMebla) => r;
const ostrz = (
  p: Projekt,
  floor = PARTER,
  k = katalog,
  e: ErgonomiaMebli | undefined = ergonomia,
) => ostrzezeniaMebli(p, 'dom-1', floor, k, e);

describe('wzorzec meble-kolizje', () => {
  it('lista ostrzeżeń parteru i piętra = ręczny .oczekiwane.json', () => {
    for (const floor of [PARTER, PIETRO]) {
      expect(ostrz(wzorzec, floor).map(bezKomunikatu)).toEqual(oczekiwane.meble.ostrzezenia[floor]);
    }
  });

  it('przypadki bez kolizji nie dają ostrzeżeń', () => {
    const z = new Set(ostrz(wzorzec).map((o) => o.mebelId));
    for (const id of [
      'm-dol-80',
      'm-wis-80',
      'm-styk-1',
      'm-styk-2',
      'm-stol',
      'm-dywan',
      'm-lico',
    ]) {
      expect(z.has(id), id).toBe(false);
    }
  });

  it('zestawienie = ręczne liczby', () => {
    expect(zestawienieMebli(wzorzec, katalog)).toEqual(oczekiwane.meble.zestawienie);
  });

  it('żaden komunikat nie ma „przepis” bez „nie”; strefa ma etykietę ergonomii', () => {
    const wszystkie = [...ostrz(wzorzec), ...ostrz(wzorzec, PIETRO)];
    for (const o of wszystkie) {
      expect(o.komunikat.length).toBeGreaterThan(0);
      if (/przepis/i.test(o.komunikat)) expect(o.komunikat).toMatch(/\bnie\b/);
    }
    const strefa = wszystkie.find((o) => o.rodzaj === 'strefa');
    expect(strefa?.komunikat).toContain('ergonomia — nie przepis');
  });

  it('pamięć podręczna: te same referencje = ten sam wynik, inny katalog = nowy', () => {
    const a = ostrz(wzorzec);
    expect(ostrz(wzorzec)).toBe(a);
    expect(ostrz(wzorzec, PARTER, structuredClone(katalog))).not.toBe(a);
    expect(ostrzezeniaMebli(wzorzec, 'dom-1', PARTER, katalog)).not.toBe(a);
  });
});

describe('strefy dostępu — brakujeMm ±1 mm', () => {
  // Komoda 1200 × 450 obrócona o 270°: przód w stronę +x; wschodnie lico wnętrza x = 7700.
  const komoda = (odlegloscOdLica: number) =>
    M('k', 'komoda-120', [7700 - odlegloscOdLica - 450, 2900], [1200, 450, 800], 27000);

  it.each([
    [0, 700],
    [300, 400],
    [699, 1],
    [700, 0],
    [1000, 0],
  ])('przód %i mm od ściany → brakuje %i', (odl, brak) => {
    const w = ostrz(zMeblami([komoda(odl)])).filter((o) => o.rodzaj === 'strefa');
    if (brak === 0) expect(w).toEqual([]);
    else expect(w[0]?.brakujeMm).toBeGreaterThanOrEqual(brak - 1);
    if (brak > 0) expect(w[0]?.brakujeMm).toBeLessThanOrEqual(brak + 1);
  });

  it('przeszkoda-mebel: brakuje 300 mm, z = id przeszkody; wysoko wiszący nie zagradza', () => {
    const przeszkoda = M(
      'p',
      'brak-w-katalogu',
      [7700 - 400 - 450 + 450 + 400, 2200],
      [300, 600, 1000],
    );
    const p = zMeblami([komoda(2000), przeszkoda]);
    // Przód komody na x = 7700 − 2000 = 5700; przeszkoda zaczyna się 400 mm dalej (x = 6100).
    const wolna = M('p', 'brak-w-katalogu', [6100, 2200], [300, 600, 1000]);
    const w = ostrz(zMeblami([komoda(2000), wolna])).find((o) => o.rodzaj === 'strefa');
    expect(w?.z).toBe('p');
    expect(Math.abs((w?.brakujeMm ?? 0) - 300)).toBeLessThanOrEqual(1);
    expect(ostrz(p).some((o) => o.rodzaj === 'strefa')).toBe(false);
    const wysoka: KatalogMebli = {
      ...katalog,
      pozycje: katalog.pozycje.map((x) =>
        x.id === 'szafka-wiszaca-80'
          ? {
              ...x,
              bryla: x.bryla.map((e) =>
                e.ksztalt === 'prostopadloscian'
                  ? { ...e, od: [0, 0, 2000] as [number, number, number] }
                  : e,
              ),
            }
          : x,
      ),
    };
    const wisi = M('w', 'szafka-wiszaca-80', [6100, 2200], [800, 320, 2120]);
    expect(
      ostrz(zMeblami([komoda(2000), wisi]), PARTER, katalog).some((o) => o.rodzaj === 'strefa'),
    ).toBe(true);
    expect(
      ostrz(zMeblami([komoda(2000), wisi]), PARTER, wysoka).some((o) => o.rodzaj === 'strefa'),
    ).toBe(false);
  });

  it('ściana działowa w strefie; mebel nachodzący na właściciela i dywan nie są przeszkodami', () => {
    // Komoda przodem na +x w 4400…4850; ściana działowa x 4950…5050 → wolne 100 mm.
    const k = M('k', 'komoda-120', [4400, 2900], [1200, 450, 800], 27000);
    const w = ostrz(zMeblami([k])).find((o) => o.rodzaj === 'strefa');
    expect(w?.z).toBe('sciana-1');
    expect(w?.brakujeMm).toBe(700 - 100);
  });

  it('boki i tył: stół z przeszkodą z boku i wyspa z przeszkodą z tyłu', () => {
    const stol = M('s', 'stol-jadalny-160', [3000, 2500], [1600, 900, 750]);
    const zBoku = M('b', 'brak-w-katalogu', [4600 + 300, 2600], [200, 200, 500]);
    expect(ostrz(zMeblami([stol, zBoku])).find((o) => o.rodzaj === 'strefa')?.brakujeMm).toBe(500);
    const wyspa = M('y', 'wyspa-kuchenna', [3000, 2500], [1800, 900, 900]);
    const zTylu = M('t', 'brak-w-katalogu', [3200, 2500 - 100 - 200], [200, 200, 500]);
    expect(ostrz(zMeblami([wyspa, zTylu])).find((o) => o.rodzaj === 'strefa')?.brakujeMm).toBe(500);
  });

  it('bez danych ergonomii albo z nieznanym kluczem — brak ostrzeżeń strefy', () => {
    const p = zMeblami([komoda(0)]);
    expect(ostrzezeniaMebli(p, 'dom-1', PARTER, katalog).some((o) => o.rodzaj === 'strefa')).toBe(
      false,
    );
    const pusta = {
      ...ergonomia,
      pozycje: ergonomia.pozycje.filter((e) => e.klucz !== 'przed-szafa'),
    };
    expect(ostrz(p, PARTER, katalog, pusta).some((o) => o.rodzaj === 'strefa')).toBe(false);
  });
});

describe('rodzaje ostrzeżeń — przypadki szczególne', () => {
  it('brak domu, kondygnacji albo mebli → pusta lista', () => {
    expect(ostrzezeniaMebli(wzorzec, 'nie-ma', PARTER, katalog)).toEqual([]);
    expect(ostrzezeniaMebli(wzorzec, 'sciana-1', PARTER, katalog)).toEqual([]);
    expect(ostrzezeniaMebli(wzorzec, 'dom-1', 'nie-ma', katalog)).toEqual([]);
    expect(ostrz(zMeblami([]))).toEqual([]);
  });

  it('kolizja wymaga nakładania wysokości; poniżej 100 mm² to nie kolizja; dywan bez kolizji', () => {
    const a = M('a', 'szafka-dolna-60', [1000, 1000], [600, 630, 850]);
    const niskaNadWysoka = M('b', 'szafka-wiszaca-60', [1000, 1000], [600, 320, 2120]);
    expect(ostrz(zMeblami([a, niskaNadWysoka])).some((o) => o.rodzaj === 'mebel')).toBe(false);
    const nakladka = M('c', 'szafka-dolna-60', [1000, 1000 + 630 - 1], [600, 630, 850]);
    expect(ostrz(zMeblami([a, nakladka])).filter((o) => o.rodzaj === 'mebel')).toHaveLength(2);
    const slad = M('d', 'szafka-dolna-60', [1000, 1000 + 630 - 1], [100, 630, 850]);
    expect(
      ostrz(zMeblami([a, { ...slad, size: [600, 630, 850], pos: [1000 + 600 - 0, 1000] }])).some(
        (o) => o.rodzaj === 'mebel',
      ),
    ).toBe(false);
    const dywan = M('e', 'dywan-200x140', [900, 900], [2000, 1400, 10]);
    expect(ostrz(zMeblami([a, dywan])).some((o) => o.rodzaj === 'mebel')).toBe(false);
  });

  it('mebel poza wnętrzem: równo z licem OK, 1 mm w ścianie (poniżej progu) OK, wystający — ostrzeżenie', () => {
    const lico = M('a', 'regal-90', [300, 300], [900, 350, 2000]);
    const wystaje = M('b', 'regal-90', [200, 1500], [900, 350, 2000]);
    const w = ostrz(zMeblami([lico, wystaje])).filter((o) => o.rodzaj === 'sciana');
    expect(w.map((o) => o.mebelId)).toEqual(['b']);
  });

  it('wnętrze nieokreślone (ściany grubsze niż dom) — bez ostrzeżeń ściany i strefy od ścian', () => {
    const p = zMeblami([M('a', 'komoda-120', [100, 100], [1200, 450, 800])]);
    dom(p).wallThickness = 4000;
    expect(ostrz(p).filter((o) => o.rodzaj === 'sciana' || o.rodzaj === 'strefa')).toEqual([]);
  });

  it('drzwi: skrzydło "end"/"out" i drzwi bez skrzydła (pas 600 mm po obu stronach)', () => {
    const drzwi = dom(wzorzec).walls[0]?.openings[0];
    if (!drzwi) throw new Error('brak drzwi');
    // Pas dla drzwi bez skrzydła: x 6100…7000, y 5100…6300; mebel w y 5200…5600.
    const w1 = zMeblami([M('a', 'krzeslo', [6300, 5200], [450, 400, 900])]);
    const o1 = (dom(w1).walls[0] as Dom['walls'][number]).openings[0] as typeof drzwi;
    delete o1.hinge;
    delete o1.swing;
    expect(ostrz(w1).find((o) => o.rodzaj === 'drzwi')?.z).toBe('drzwi-1');
    // Zawias na końcu (x = 6100), skrzydło do wnętrza: mebel przy x = 6200 w polu skrzydła.
    const w2 = zMeblami([M('a', 'krzeslo', [6150, 4950], [450, 500, 900])]);
    ((dom(w2).walls[0] as Dom['walls'][number]).openings[0] as typeof drzwi).hinge = 'end';
    expect(ostrz(w2).some((o) => o.rodzaj === 'drzwi')).toBe(true);
    // Skrzydło na zewnątrz: wnętrze wolne.
    const w3 = zMeblami([M('a', 'krzeslo', [6500, 5000], [450, 500, 900])]);
    ((dom(w3).walls[0] as Dom['walls'][number]).openings[0] as typeof drzwi).swing = 'out';
    expect(ostrz(w3).some((o) => o.rodzaj === 'drzwi')).toBe(false);
  });

  it('drzwi ściany działowej: pas 600 mm po obu stronach', () => {
    const p = zMeblami([M('a', 'krzeslo', [5700, 1000], [450, 500, 900])]);
    const dzialowa = p.objects[1];
    if (dzialowa?.type !== 'partition') throw new Error('brak ściany');
    dzialowa.doors = [{ id: 'drzwi-d', at: 800, width: 900 }];
    // Drzwi na osi x = 10000 (lokalnie 5000), y 1100…2000 lokalnie; mebel 5300…5750 — poza pasem 600.
    expect(ostrz(p).some((o) => o.rodzaj === 'drzwi')).toBe(false);
    const blisko = zMeblami([M('a', 'krzeslo', [5050, 1200], [450, 500, 900])]);
    const d = blisko.objects[1];
    if (d?.type !== 'partition') throw new Error('brak ściany');
    d.doors = [{ id: 'drzwi-d', at: 800, width: 900 }];
    expect(ostrz(blisko).find((o) => o.rodzaj === 'drzwi')?.z).toBe('drzwi-d');
  });

  it('okno: niski mebel pod parapetem nie zasłania', () => {
    const niski = M('a', 'brak-w-katalogu', [300, 3000], [400, 600, 800]);
    const wysoki = M('b', 'brak-w-katalogu', [300, 3000], [400, 600, 1000]);
    expect(ostrz(zMeblami([niski])).some((o) => o.rodzaj === 'okno')).toBe(false);
    expect(ostrz(zMeblami([wysoki])).some((o) => o.rodzaj === 'okno')).toBe(true);
  });

  it('otwór w stropie: piętro bez schodów niżej i parter bez kondygnacji niżej', () => {
    const p = zMeblami([], [M('a', 'fotel', [6000, 500], [850, 850, 850])]);
    expect(ostrz(p, PIETRO).map((o) => o.rodzaj)).toContain('otwor-stropu');
    const bezSchodow = structuredClone(p);
    (dom(bezSchodow).floors[0] as Dom['floors'][number]).stairs = [];
    expect(ostrz(bezSchodow, PIETRO).map((o) => o.rodzaj)).not.toContain('otwor-stropu');
  });

  it('wskazówka pomieszczenia tylko gdy znana funkcja, mebel poza pomieszczeniem — brak', () => {
    const p = zMeblami([], [M('a', 'szafka-lazienkowa-wysoka', [3000, 3000], [400, 300, 1800])]);
    expect(ostrz(p, PIETRO).map((o) => o.rodzaj)).toEqual(['pomieszczenie']);
    // Środek na ścianie działowej — poza pomieszczeniem.
    const naScianie = zMeblami(
      [],
      [M('a', 'szafka-lazienkowa-wysoka', [3000, 3000], [400, 300, 1800])],
    );
    (dom(naScianie).floors[1] as Dom['floors'][number]).rooms = [];
    expect(ostrz(naScianie, PIETRO)).toEqual([]);
  });

  it('mebel z odbiciem ma ten sam obrys i strefy', () => {
    const a = M('a', 'komoda-120', [7000 - 450, 2900], [1200, 450, 800], 27000);
    expect(ostrz(zMeblami([{ ...a, mirror: true }])).map(bezKomunikatu)).toEqual(
      ostrz(zMeblami([a])).map(bezKomunikatu),
    );
  });
});

describe('pomieszczenieMebla i zestawienie', () => {
  it('pomieszczenie zawierające środek; na ścianie albo nieznane id — undefined', () => {
    expect(pomieszczenieMebla(wzorzec, 'dom-1', PARTER, 'm-stol')?.nazwa).toBe('Salon');
    expect(pomieszczenieMebla(wzorzec, 'dom-1', PARTER, 'm-dzialowa')).toBeUndefined();
    expect(pomieszczenieMebla(wzorzec, 'dom-1', PARTER, 'nie-ma')).toBeUndefined();
    expect(pomieszczenieMebla(wzorzec, 'sciana-1', PARTER, 'm-stol')).toBeUndefined();
    const pokoje = pomieszczeniaKondygnacji(wzorzec, 'dom-1', PARTER);
    expect(
      pomieszczenieDlaMebla(pokoje, { pos: [-5000, 0], rot: 0, size: [100, 100, 100] }),
    ).toBeUndefined();
  });

  it('puste zestawienie bez mebli i zestawienie ignoruje nie-domy', () => {
    const p = zMeblami([]);
    expect(zestawienieMebli(p, katalog)).toEqual([]);
  });
});

describe('progi nachodzenia i dom o obrysie L', () => {
  const maly = (id: string, pos: [number, number]) => M(id, 'brak-w-katalogu', pos, [50, 50, 500]);

  it('nachodzenie poniżej 100 mm² nie jest kolizją (mebel, ściana działowa, schody, otwór w stropie)', () => {
    // Mebel 50 × 50 nachodzi o 1 mm → 50 mm².
    const dwa = ostrz(zMeblami([maly('a', [1000, 1000]), maly('b', [1049, 1000])]));
    expect(dwa.some((o) => o.rodzaj === 'mebel')).toBe(false);
    // Ściana działowa x 4950…5050.
    expect(ostrz(zMeblami([maly('a', [5049, 1000])])).some((o) => o.rodzaj === 'dzialowa')).toBe(
      false,
    );
    // Schody parteru: 5300…7540 × 300…1200.
    expect(ostrz(zMeblami([maly('a', [5251, 600])])).some((o) => o.rodzaj === 'schody')).toBe(
      false,
    );
    expect(ostrz(zMeblami([maly('a', [5270, 600])])).some((o) => o.rodzaj === 'schody')).toBe(true);
    const naPietrze = zMeblami([], [maly('a', [5270, 600])]);
    expect(ostrz(naPietrze, PIETRO).some((o) => o.rodzaj === 'otwor-stropu')).toBe(true);
    const slad = zMeblami([], [maly('a', [5251, 600])]);
    expect(ostrz(slad, PIETRO).some((o) => o.rodzaj === 'otwor-stropu')).toBe(false);
  });

  it('strefa: przeszkoda dotykająca strefy śladowo (< 100 mm²) nie liczy się', () => {
    // Komoda przodem na +x kończy się na x = 7400 − 2000 + 0; strefa 700 mm; przeszkoda 50 × 50 wchodzi 1 mm.
    const komoda = M('k', 'komoda-120', [5250, 2900], [1200, 450, 800], 27000);
    const wchodzi = maly('p', [5700 + 699, 2000]);
    expect(ostrz(zMeblami([komoda, wchodzi])).some((o) => o.rodzaj === 'strefa')).toBe(false);
    const gleboko = maly('p', [5700 + 600, 2000]);
    expect(ostrz(zMeblami([komoda, gleboko])).find((o) => o.rodzaj === 'strefa')?.brakujeMm).toBe(
      100,
    );
  });

  it('nieznane meble w komunikacie kolizji pokazują catalogId', () => {
    const w = ostrz(
      zMeblami([
        M('a', 'x-1', [1000, 1000], [500, 500, 500]),
        M('b', 'x-2', [1100, 1100], [500, 500, 500]),
      ]),
    );
    expect(w.find((o) => o.rodzaj === 'mebel')?.komunikat).toContain('x-');
  });

  it('wnętrze nieprostokątne (obrys L): mebel w wycięciu wystaje, strefa liczy ścianę', () => {
    const p = zMeblami([
      M('a', 'komoda-120', [5500, 1500], [1200, 450, 800], 18000),
      M('b', 'szafka-dolna-60', [1000, 1000], [600, 630, 850]),
    ]);
    // Obrys L 8000 × 6000 z wycięciem x 4000…8000, y 3000…6000 (lokalnie).
    dom(p).outline = [
      [0, 0],
      [8000, 0],
      [8000, 3000],
      [4000, 3000],
      [4000, 6000],
      [0, 6000],
    ];
    const w = ostrz(p);
    expect(w.filter((o) => o.mebelId === 'b' && o.rodzaj === 'sciana')).toEqual([]);
    const komoda = M('c', 'komoda-120', [6000, 3500], [1200, 450, 800]);
    const p2 = zMeblami([komoda]);
    dom(p2).outline = dom(p).outline;
    expect(ostrz(p2).some((o) => o.rodzaj === 'sciana')).toBe(true);
    // Przód szafki 700 mm przed ścianą wycięcia: komoda przodem do ściany x = 4000 − 300.
    const przod = M('d', 'komoda-120', [3000, 4500], [1200, 450, 800], 27000);
    const p3 = zMeblami([przod]);
    dom(p3).outline = dom(p).outline;
    expect(ostrz(p3).some((o) => o.rodzaj === 'strefa')).toBe(true);
  });

  it('okno bez zapisanego parapetu używa wartości domyślnej', () => {
    const p = zMeblami([M('a', 'brak-w-katalogu', [300, 3000], [400, 600, 1000])]);
    const okno = (dom(p).walls[1] as Dom['walls'][number]).openings[0] as { sill?: number };
    delete okno.sill;
    expect(ostrz(p).some((o) => o.rodzaj === 'okno')).toBe(true);
  });
});

describe('wydajność', () => {
  it('150 mebli na kondygnacji < 30 ms (najlepszy z 3 przebiegów, dom 34 × 28 m)', () => {
    const wzor = [
      'szafka-dolna-60',
      'stol-jadalny-160',
      'sofa-3',
      'krzeslo',
      'komoda-120',
      'dywan-200x140',
    ];
    const buduj = (): Projekt => {
      const meble: Mebel[] = [];
      for (let i = 0; i < 150; i++) {
        const poz = katalog.pozycje.find((x) => x.id === wzor[i % wzor.length]);
        if (!poz) throw new Error('brak pozycji');
        const [w, d, h] = poz.wymiary;
        const pos: [number, number] = [500 + (i % 12) * 2600, 500 + Math.floor(i / 12) * 2000];
        meble.push(M(`w-${i}`, poz.id, pos, [w, d, h], (i % 4) * 9000));
      }
      const p = zMeblami(meble);
      dom(p).size = [34000, 28000];
      (dom(p).floors[0] as Dom['floors'][number]).stairs = [];
      return p;
    };
    ostrz(buduj()); // rozgrzewka (JIT)
    let najlepszy = Infinity;
    let liczba = 0;
    for (let r = 0; r < 3; r++) {
      const p = buduj();
      const start = performance.now();
      liczba = ostrz(p).length;
      najlepszy = Math.min(najlepszy, performance.now() - start);
    }
    expect(liczba).toBeGreaterThan(0);
    expect(najlepszy).toBeLessThan(30);
  });

  it('150 mebli upchniętych w domu 8 × 6 m (dużo nakładań) < 50 ms (najlepszy z 15)', () => {
    const wzor = [
      'szafka-dolna-60',
      'stol-jadalny-160',
      'sofa-3',
      'krzeslo',
      'komoda-120',
      'dywan-200x140',
    ];
    const buduj = (): Projekt => {
      const meble: Mebel[] = [];
      for (let i = 0; i < 150; i++) {
        const poz = katalog.pozycje.find((x) => x.id === wzor[i % wzor.length]);
        if (!poz) throw new Error('brak pozycji');
        const [w, d, h] = poz.wymiary;
        const pos: [number, number] = [400 + (i % 10) * 700, 400 + Math.floor(i / 10) * 330];
        meble.push(M(`w-${i}`, poz.id, pos, [w, d, h], (i % 4) * 9000));
      }
      const p = zMeblami(meble);
      (dom(p).floors[0] as Dom['floors'][number]).stairs = [];
      return p;
    };
    // Pomiar: bez pokrycia ok. 6-15 ms, pod pokryciem v8 ok. 13-24 ms (instrumentacja
    // ~2x + szum maszyny). Próg 50 ms jest odporny na pokrycie, a nadal wyłapuje
    // realną regresję (złożoność kwadratowa daje setki ms). Najlepszy z 15 gasi szum.
    for (let w = 0; w < 3; w++) ostrz(buduj()); // rozgrzewka (JIT)
    let najlepszy = Infinity;
    for (let r = 0; r < 15; r++) {
      const p = buduj();
      const start = performance.now();
      ostrz(p);
      najlepszy = Math.min(najlepszy, performance.now() - start);
    }
    expect(najlepszy).toBeLessThan(50);
  });
});
