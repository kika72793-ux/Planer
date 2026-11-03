import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { projektDemo } from '@/projekt/demo';
import { obiektDomyslny } from '@/projekt/domyslne';
import { zastosuj } from '@/projekt/operacje';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { odlegloscObiektow, ocenProjekt, paraObiektow, type WynikOceny } from '@/reguly/ocena';
import { KIERUNEK_PROGU, OPIS_RODZAJU } from '@/reguly/rodzaje';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import wt2024 from '@reguly-dane/WT-2024.json';

// Zestaw FIKCYJNY (tests/fikstury/reguly/README.md): akt „TEST”, progi zmyślone — nie prawo.
const SUROWY = JSON.parse(
  readFileSync(new URL('../../fikstury/reguly/zestaw-fikcyjny.json', import.meta.url), 'utf8'),
) as { reguly: Record<string, unknown>[] } & Record<string, unknown>;

function zestaw(zmien: (r: Record<string, unknown>) => Record<string, unknown> = (r) => r): Zestaw {
  const w = wczytajZestaw({ ...SUROWY, reguly: SUROWY.reguly.map(zmien) });
  if (!w.ok) throw new Error(w.blad.join('\n'));
  return w.wartosc;
}
const FIKCYJNY = zestaw();
const DZIEN = '2026-10-30';

function op(projekt: Projekt, operacja: unknown): Projekt {
  const w = zastosuj(projekt, operacja);
  if (!w.ok) throw new Error(w.blad.komunikaty.join('\n'));
  return w.wartosc.projekt;
}

const zObiektami = (...obiekty: Obiekt[]): Projekt => ({ ...projektDemo(), objects: obiekty });

const wyniki = (p: Projekt, z: Zestaw = FIKCYJNY, dzien = DZIEN) => ocenProjekt(p, z, dzien).wyniki;
const dla = (w: WynikOceny[], regulaId: string) => w.filter((x) => x.regulaId === regulaId);
const sciana = (w: WynikOceny[], element: string) => {
  const s = w.find((x) => x.element === element);
  if (!s) throw new Error(`brak wyniku ${element}`);
  return s;
};

/** Dom demo przesunięty: ściana zachodnia (bok 3) 3,50 m od granicy. */
function domPrzyGranicy(zOknem: boolean): Projekt {
  let p = op(projektDemo(), { type: 'move', id: 'dom-1', to: [3500, 12000] });
  if (zOknem) {
    p = op(p, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 3,
      opening: {
        id: 'okno-1',
        kind: 'window',
        floor: 'dom-1-parter',
        at: 3000,
        width: 1200,
        height: 1200,
        sill: 900,
      },
    });
  }
  return p;
}

describe('ściany od granicy — odpowiednik testu akceptacyjnego E4-05', () => {
  it('ściana z oknem bliżej niż próg → nie spełnia z podstawą; bez okna → spełnia', () => {
    const z = sciana(wyniki(domPrzyGranicy(true)), 'dom-1/3');
    expect(z).toMatchObject({
      regulaId: 't-sciana-z-otworami',
      status: 'nie-spelnia',
      waga: 'blad',
      wartosc: 3500,
      wymagane: 4100,
      bok: 3,
      zestaw: { id: 'TEST-FIKCYJNY', wersja: '9.9.9', stanPrawnyNa: '2026-01-01' },
    });
    expect(z.podstawa.opis).toBe('§ 1 ust. 1 (Dz.U. 2000 poz. 9999)');
    expect(z.podstawa.cytat).toContain('FIKCYJNY');

    const bez = sciana(wyniki(domPrzyGranicy(false)), 'dom-1/3');
    expect(bez).toMatchObject({
      regulaId: 't-sciana-bez-otworow',
      status: 'spelnia',
      wymagane: 3100,
    });
  });

  it('każda ściana ma jeden wynik — najgorszy z boków, do których jest zwrócona', () => {
    const w = dla(wyniki(projektDemo()), 't-sciana-bez-otworow');
    expect(w.map((x) => x.element).sort()).toEqual(['dom-1/0', 'dom-1/1', 'dom-1/3']);
    expect(sciana(w, 'dom-1/0')).toMatchObject({ bok: 0, wartosc: 12000 });
    expect(sciana(wyniki(projektDemo()), 'dom-1/2').regulaId).toBe('t-sciana-z-otworami');
  });

  it('ściana nierównoległa: wyjątek z kątem z reguły zastępuje regułę ogólną', () => {
    let p = op(projektDemo(), { type: 'move', id: 'dom-1', to: [6000, 12000] });
    p = op(p, { type: 'rotate', id: 'dom-1', rot: 2000 });
    p = op(p, {
      type: 'setOpening',
      objectId: 'dom-1',
      side: 3,
      opening: { id: 'okno-1', kind: 'window', floor: 'dom-1-parter', at: 3000, width: 1200 },
    });
    const s = sciana(wyniki(p), 'dom-1/3');
    // 6000 − 10 000 · sin 20° = 2579,8 mm: < 4100 (ogólna), ≥ 2100 (wyjątek od 10°).
    expect(s).toMatchObject({ regulaId: 't-sciana-nierownolegla', status: 'spelnia' });
    expect(s.wartosc).toBe(2579);
    // Ściana równoległa (bez obrotu) w tej samej odległości — reguła ogólna.
    const prosto = op(domPrzyGranicy(true), { type: 'move', id: 'dom-1', to: [2600, 12000] });
    expect(sciana(wyniki(prosto), 'dom-1/3').regulaId).toBe('t-sciana-z-otworami');
  });

  it('budynek przy granicy: limit długości i wysokości z reguły', () => {
    const garaz = obiektDomyslny('garage', 'garaz-1', [0, 20000]);
    const ok = sciana(wyniki(zObiektami(garaz)), 'garaz-1/3');
    expect(ok).toMatchObject({
      regulaId: 't-przy-granicy',
      status: 'spelnia',
      miara: 'dlugosc',
      porownanie: 'max',
      wartosc: 6000,
      wymagane: 6600,
    });
    const dlugi = { ...garaz, size: [3000, 7000] as [number, number] };
    expect(sciana(wyniki(zObiektami(dlugi)), 'garaz-1/3')).toMatchObject({
      status: 'nie-spelnia',
      miara: 'dlugosc',
      wartosc: 7000,
    });
    const wysoki = { ...garaz, height: 3000 };
    expect(sciana(wyniki(zObiektami(wysoki)), 'garaz-1/3')).toMatchObject({
      status: 'nie-spelnia',
      miara: 'wysokosc',
      wartosc: 3200,
      wymagane: 3100,
    });
    // Dom (typ spoza warunku) przy granicy — reguła ogólna.
    const dom = op(projektDemo(), { type: 'move', id: 'dom-1', to: [0, 12000] });
    expect(sciana(wyniki(dom), 'dom-1/3')).toMatchObject({
      regulaId: 't-sciana-bez-otworow',
      status: 'nie-spelnia',
      wartosc: 0,
    });
  });
});

describe('okap i okno dachowe', () => {
  it('okap od granicy (obrys okapu)', () => {
    expect(dla(wyniki(projektDemo()), 't-okap')[0]).toMatchObject({
      element: 'dom-1/okap',
      status: 'spelnia',
      wartosc: 4900,
    });
    const blisko = op(projektDemo(), { type: 'move', id: 'dom-1', to: [1000, 12000] });
    expect(dla(wyniki(blisko), 't-okap')[0]).toMatchObject({ status: 'nie-spelnia', wartosc: 500 });
    // Dach bez wysięgu nie ma okapu do oceny.
    const garaz = obiektDomyslny('garage', 'garaz-1', [0, 20000]);
    expect(dla(wyniki(zObiektami(garaz)), 't-okap')).toEqual([]);
  });

  it('okno dachowe od granicy', () => {
    const roof = {
      type: 'gable',
      ridge: 'x',
      pitch: 3500,
      overhang: 500,
      windows: [{ id: 'o1', pos: [1000, 1000], size: [800, 1000] }],
    };
    const p = op(projektDemo(), { type: 'setRoof', id: 'dom-1', roof });
    expect(dla(wyniki(p), 't-okno-dachowe')[0]).toMatchObject({
      element: 'dom-1/okno-dachowe/o1',
      status: 'spelnia',
      wartosc: 6400,
    });
    const blisko = op(p, { type: 'move', id: 'dom-1', to: [3000, 12000] });
    expect(dla(wyniki(blisko), 't-okno-dachowe')[0]).toMatchObject({
      status: 'nie-spelnia',
      wartosc: 4000,
      wymagane: 4100,
    });
  });
});

describe('pozostałe odległości — odpowiednik testu akceptacyjnego E4-06', () => {
  it('wiata z samochodem bliżej granicy niż próg → ostrzeżenie; bez auta — nie dotyczy', () => {
    const wiata = obiektDomyslny('carport', 'wiata-1', [16800, 30000]);
    const w = dla(wyniki(zObiektami(wiata)), 't-postoj');
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({
      obiektId: 'wiata-1',
      status: 'nie-spelnia',
      waga: 'ostrzezenie',
      wartosc: 1000,
      wymagane: 3100,
      bok: 1,
    });
    const bezAuta = { ...wiata, parking: false };
    expect(dla(wyniki(zObiektami(bezAuta)), 't-postoj')).toEqual([]);
  });

  it('miejsce postojowe: bok przy drodze pominięty, gdy reguła tak mówi', () => {
    const miejsce = obiektDomyslny('parking', 'mp-1', [8000, 500]);
    expect(dla(wyniki(zObiektami(miejsce)), 't-postoj')[0]).toMatchObject({
      status: 'spelnia',
      wartosc: 8000,
      bok: 3,
    });
  });

  it('szambo bliżej studni niż próg → błąd; szambo i studnia od granicy', () => {
    const szambo = obiektDomyslny('septic', 'szambo-1', [3000, 3000]);
    const studnia = obiektDomyslny('well', 'studnia-1', [3000, 16000]);
    const w = wyniki(zObiektami(szambo, studnia));
    expect(dla(w, 't-szambo-studnia')).toEqual([
      expect.objectContaining({
        obiektId: 'szambo-1',
        obiektDrugiId: 'studnia-1',
        element: null,
        status: 'nie-spelnia',
        waga: 'blad',
        wartosc: 10000,
        wymagane: 15100,
      }),
    ]);
    expect(dla(w, 't-szambo-granica')[0]).toMatchObject({ status: 'spelnia', wartosc: 3000 });
    expect(dla(w, 't-studnia-granica')[0]).toMatchObject({ status: 'nie-spelnia', wartosc: 3000 });
  });

  it('studnia okrągła i szambo okrągłe — odległość koło–koło', () => {
    const szambo = {
      ...obiektDomyslny('septic', 'szambo-1', [3000, 3000]),
      size: [2000, 2000] as [number, number],
      shape: 'circle' as const,
    };
    const studnia = obiektDomyslny('well', 'studnia-1', [3500, 20000]);
    const w = dla(wyniki(zObiektami(szambo, studnia)), 't-szambo-studnia')[0];
    // Środki (4000, 4000) i (4000, 20 500), promienie 1000 i 500: 16 500 − 1500 = 15 000.
    expect(w).toMatchObject({ status: 'nie-spelnia', wartosc: 15000 });
  });

  it('dojazd: bez podjazdu brak danych; z podjazdem — wymaga sprawdzenia', () => {
    expect(dla(wyniki(projektDemo()), 't-dojazd')[0]).toMatchObject({
      status: 'brak-danych',
      wartosc: null,
      miara: 'szerokosc',
    });
    const podjazd = obiektDomyslny('driveway', 'podjazd-1', [16000, 0]);
    expect(dla(wyniki(zObiektami(podjazd)), 't-dojazd')[0]).toMatchObject({
      status: 'wymaga-sprawdzenia',
      wartosc: 3000,
      wymagane: 3100,
    });
  });

  it('las: model nie ma warstwy lasu — brak danych', () => {
    expect(dla(wyniki(projektDemo()), 't-las')).toEqual([
      expect.objectContaining({ status: 'brak-danych', obiektId: null, wymagane: 12100 }),
    ]);
  });
});

describe('weryfikacja, daty, nadpisania, zestaw', () => {
  it('reguła niezweryfikowana → co najwyżej „wymaga sprawdzenia”', () => {
    const z = zestaw((r) =>
      r.id === 't-sciana-z-otworami' ? { ...r, weryfikacja: { status: 'niezweryfikowana' } } : r,
    );
    expect(sciana(wyniki(domPrzyGranicy(true), z), 'dom-1/3').status).toBe('wymaga-sprawdzenia');
    expect(sciana(wyniki(projektDemo(), z), 'dom-1/2').status).toBe('wymaga-sprawdzenia');
    expect(dla(wyniki(projektDemo(), z), 't-las')[0]?.status).toBe('brak-danych');
  });

  it('reguły spoza dnia oceny są pomijane; na dawny dzień — dawna wersja', () => {
    const p = domPrzyGranicy(true);
    expect(sciana(wyniki(p, FIKCYJNY, '2005-06-01'), 'dom-1/3')).toMatchObject({
      regulaId: 't-sciana-z-otworami-stara',
      wymagane: 9100,
    });
    expect(dla(wyniki(p), 't-sciana-z-otworami-stara')).toEqual([]);
    const przed = ocenProjekt(p, FIKCYJNY, '2000-01-01');
    expect(przed).toMatchObject({ liczbaRegul: 0, wyniki: [] });
  });

  it('nadpisanie progu działa tylko w danym projekcie; złagodzenie → wymaga sprawdzenia', () => {
    const p = domPrzyGranicy(true);
    const zNadpisaniem: Projekt = {
      ...p,
      site: {
        ...p.site,
        rules: {
          ...p.site.rules,
          overrides: {
            't-sciana-z-otworami/odleglosc': 3000,
            't-sciana-bez-otworow/odleglosc': 13_000,
          },
        },
      },
    };
    const w = wyniki(zNadpisaniem);
    expect(sciana(w, 'dom-1/3')).toMatchObject({
      status: 'wymaga-sprawdzenia',
      wymagane: 3000,
      nadpisanie: { zrodlo: 'nadpisanie w projekcie', pierwotna: 4100 },
    });
    expect(sciana(w, 'dom-1/0')).toMatchObject({ status: 'nie-spelnia', wymagane: 13_000 });
    // Drugi projekt i zestaw bez zmian.
    expect(sciana(wyniki(p), 'dom-1/3')).toMatchObject({ status: 'nie-spelnia', wymagane: 4100 });
    expect(sciana(wyniki(p), 'dom-1/3')).not.toHaveProperty('nadpisanie');
    expect(FIKCYJNY.reguly.find((r) => r.id === 't-sciana-z-otworami')?.progi[0]?.wartosc).toBe(
      4100,
    );
  });

  it('nadpisanie limitu „-maks” większym — złagodzenie; źródło z planu miejscowego', () => {
    const garaz = {
      ...obiektDomyslny('garage', 'garaz-1', [0, 20000]),
      size: [3000, 7000] as [number, number],
    };
    const p = zObiektami(garaz);
    const zPlanem: Projekt = {
      ...p,
      site: {
        ...p.site,
        rules: {
          preset: 'WT-2024',
          overrides: { 't-przy-granicy/dlugosc-maks': 8000 },
          local: { kind: 'MPZP', reference: 'TEST/1', buildingLines: [] },
        },
      },
    };
    expect(sciana(wyniki(zPlanem), 'garaz-1/3')).toMatchObject({
      status: 'wymaga-sprawdzenia',
      nadpisanie: { zrodlo: 'MPZP TEST/1', pierwotna: 6600 },
    });
  });

  it('błędne nadpisania są zgłaszane, nie przerywają oceny', () => {
    const p = projektDemo();
    const o = ocenProjekt(
      {
        ...p,
        site: {
          ...p.site,
          rules: {
            ...p.site.rules,
            overrides: { 'nie-ma/odleglosc': 1, 't-sciana-nierownolegla/kat-min': 5 },
          },
        },
      },
      FIKCYJNY,
      DZIEN,
    );
    expect(o.bledyNadpisan).toHaveLength(2);
    expect(o.bledyNadpisan[1]).toContain('setne-stopnia');
    expect(o.wyniki.length).toBeGreaterThan(0);
  });

  it('pusty zestaw WT-2024: brak reguł, zestaw niekompletny', () => {
    const w = wczytajZestaw(wt2024);
    if (!w.ok) throw new Error(w.blad.join());
    const o = ocenProjekt(projektDemo(), w.wartosc, DZIEN);
    expect(o).toMatchObject({ liczbaRegul: 0, wyniki: [], bledyNadpisan: [], dzien: DZIEN });
    expect(o.zestaw).toMatchObject({ id: 'WT-2024', kompletny: false, stanPrawnyNa: null });
  });

  it('wydajność: najlepsza z 15 serii po 20 ocen — z dużym zapasem pod przeciąganie (E4-07)', () => {
    const p = domPrzyGranicy(true);
    let najlepsza = Infinity;
    for (let seria = 0; seria < 15; seria++) {
      const start = performance.now();
      for (let i = 0; i < 20; i++) ocenProjekt(p, FIKCYJNY, DZIEN);
      najlepsza = Math.min(najlepsza, (performance.now() - start) / 20);
    }
    expect(najlepsza).toBeLessThan(25);
  });
});

describe('schemat reguły a rodzaj (ADR-031)', () => {
  const blad = (zmien: (r: Record<string, unknown>) => Record<string, unknown>) => {
    const w = wczytajZestaw({
      ...SUROWY,
      reguly: [zmien(SUROWY.reguly[1] as Record<string, unknown>)],
    });
    return w.ok ? '' : w.blad.join('\n');
  };

  it('odrzuca brak wymaganego progu, próg obcy i złą jednostkę', () => {
    expect(blad((r) => ({ ...r, progi: [] }))).toContain('Brak progu „odleglosc”');
    expect(
      blad((r) => ({
        ...r,
        progi: [...(r.progi as unknown[]), { nazwa: 'inny', wartosc: 1, jednostka: 'mm' }],
      })),
    ).toContain('nie ma progu „inny”');
  });

  it('odrzuca brak wymaganego warunku i złe wartości warunków', () => {
    expect(blad((r) => ({ ...r, warunki: {} }))).toContain('Brak warunku „otwory”');
    expect(blad((r) => ({ ...r, warunki: { otwory: 'tak' } }))).toContain('„otwory”');
    expect(blad((r) => ({ ...r, warunki: { otwory: 'z-otworami', typy: ['zamek'] } }))).toContain(
      '„typy”',
    );
    expect(blad((r) => ({ ...r, warunki: { otwory: 'z-otworami', nieznany: true } }))).toContain(
      '„nieznany”',
    );
    expect(
      blad((r) => ({
        ...r,
        rodzaj: 'obiekt-od-granicy',
        warunki: { typy: ['well'], rodzaje: [], 'z-samochodem': 'tak' },
      })),
    ).toMatch(/„rodzaje”[\s\S]*„z-samochodem”/);
    expect(blad((r) => ({ ...r, rodzaj: 'nieznany' }))).toContain('rodzaj');
  });
});

describe('odległość między obiektami', () => {
  const kolo = {
    ...obiektDomyslny('septic', 's', [0, 0]),
    size: [2000, 2000] as [number, number],
    shape: 'circle' as const,
  };
  const prost = obiektDomyslny('septic', 'p', [5000, 0]);

  it('koło – prostokąt w obie strony; koło nachodzące na prostokąt → 0', () => {
    expect(odlegloscObiektow(kolo, prost)).toBeCloseTo(3000, 6);
    expect(odlegloscObiektow(prost, kolo)).toBeCloseTo(3000, 6);
    expect(odlegloscObiektow({ ...kolo, pos: [4500, 500] }, prost)).toBe(0);
    expect(odlegloscObiektow(prost, { ...prost, id: 'q', pos: [9000, 0] })).toBe(2000);
  });
});

describe('ściana zwrócona do dwóch boków', () => {
  it('wynik ściany to gorszy z boków (pierwszy bok gorszy)', () => {
    let p = op(projektDemo(), { type: 'move', id: 'dom-1', to: [6000, 1000] });
    p = op(p, { type: 'rotate', id: 'dom-1', rot: 2000 });
    expect(sciana(wyniki(p), 'dom-1/0')).toMatchObject({
      regulaId: 't-sciana-bez-otworow',
      status: 'nie-spelnia',
      bok: 0,
      wartosc: 1000,
    });
  });
});

describe('poprawki po recenzji silnika', () => {
  /** Działka „L”: dolne ramię 20 × 10 m, górne 8 × 20 m (wcięcie w (8000, 10 000)). */
  const dzialkaL = (obiekty: Obiekt[]): Projekt => ({
    ...projektDemo(),
    site: {
      ...projektDemo().site,
      boundary: [
        [0, 0],
        [20000, 0],
        [20000, 10000],
        [8000, 10000],
        [8000, 30000],
        [0, 30000],
      ],
    },
    objects: obiekty,
  });

  it('ściana liczona tylko od boku, który leży przed nią (działka L, dom obrócony o 90°)', () => {
    // Rzut x 9000…13 000, y 6000…9500; ściana 0 (po obrocie wschodnia) x = 13 000.
    const dom = {
      ...(projektDemo().objects[0] as Obiekt & { type: 'house' }),
      pos: [13000, 6000] as [number, number],
      size: [3500, 4000] as [number, number],
      rot: 9000,
      walls: [],
    };
    const w = sciana(wyniki(dzialkaL([dom])), 'dom-1/0');
    // Bok 3 (x = 8000) ma normalną przeciwną, ale leży za ścianą (5025 mm „po skosie”).
    expect(w).toMatchObject({ bok: 1, status: 'spelnia', wartosc: 7000 });
  });

  it('ściana zwrócona do dwóch boków: oba niespełnione — wynik z mniejszym zapasem', () => {
    let p = op(projektDemo(), { type: 'move', id: 'dom-1', to: [8000, 1000] });
    p = op(p, { type: 'rotate', id: 'dom-1', rot: 4500 });
    // Ściana zachodnia od (8000, 1000) do (928,9; 8071,1): 1000 mm od boku 0, 928,9 od boku 3.
    expect(sciana(wyniki(p), 'dom-1/3')).toMatchObject({
      status: 'nie-spelnia',
      bok: 3,
      wartosc: 928,
    });
  });

  it('budynek blisko, ale nie bezpośrednio przy granicy → wymaga sprawdzenia', () => {
    const garaz = obiektDomyslny('garage', 'garaz-1', [50, 20000]);
    expect(sciana(wyniki(zObiektami(garaz)), 'garaz-1/3')).toMatchObject({
      regulaId: 't-przy-granicy',
      status: 'wymaga-sprawdzenia',
      wartosc: 6000,
    });
    const dlugi = { ...garaz, size: [3000, 7000] as [number, number] };
    expect(sciana(wyniki(zObiektami(dlugi)), 'garaz-1/3').status).toBe('nie-spelnia');
  });

  it('złagodzenie wysokości nie ogranicza wyniku długości', () => {
    const garaz = {
      ...obiektDomyslny('garage', 'garaz-1', [0, 20000]),
      size: [3000, 7000] as [number, number],
    };
    const p = zObiektami(garaz);
    const zNadpisaniem: Projekt = {
      ...p,
      site: {
        ...p.site,
        rules: { ...p.site.rules, overrides: { 't-przy-granicy/wysokosc-maks': 9000 } },
      },
    };
    const w = sciana(wyniki(zNadpisaniem), 'garaz-1/3');
    expect(w).toMatchObject({ status: 'nie-spelnia', miara: 'dlugosc', wymagane: 6600 });
    expect(w).not.toHaveProperty('nadpisanie');
  });

  it('każdy próg rodzajów ma kierunek łagodzenia', () => {
    for (const opis of Object.values(OPIS_RODZAJU)) {
      for (const nazwa of Object.keys({ ...opis.progi, ...opis.progiOpcjonalne })) {
        expect(KIERUNEK_PROGU[nazwa], nazwa).toBeDefined();
      }
    }
  });

  it('punkty najbliższej pary do narysowania wymiaru', () => {
    const z = sciana(wyniki(domPrzyGranicy(true)), 'dom-1/3');
    expect(z.punkty?.od[0]).toBe(3500);
    expect(z.punkty?.do[0]).toBe(0);
    const szambo = obiektDomyslny('septic', 'szambo-1', [3000, 3000]);
    const studnia = obiektDomyslny('well', 'studnia-1', [3000, 16000]);
    const w = wyniki(zObiektami(szambo, studnia));
    const para = dla(w, 't-szambo-studnia')[0]?.punkty;
    expect(para?.od[1]).toBeCloseTo(6000, 6);
    expect(para?.do[1]).toBeCloseTo(16000, 6);
    const g = dla(w, 't-szambo-granica')[0];
    const [od, do_] = [g?.punkty?.od ?? [0, 0], g?.punkty?.do ?? [0, 0]];
    expect(Math.hypot(do_[0] - od[0], do_[1] - od[1])).toBeCloseTo(g?.wartosc ?? -1, 6);
    expect(dla(w, 't-okap')).toEqual([]);
  });

  it('para obiektów liczona raz przy pokrywających się typach A i B', () => {
    const z = zestaw((r) =>
      r.id === 't-szambo-studnia'
        ? { ...r, warunki: { 'typy-a': ['septic', 'well'], 'typy-b': ['septic', 'well'] } }
        : r,
    );
    const a = obiektDomyslny('septic', 'szambo-1', [3000, 3000]);
    const b = obiektDomyslny('septic', 'szambo-2', [9000, 3000]);
    const c = obiektDomyslny('well', 'studnia-1', [3000, 20000]);
    expect(dla(wyniki(zObiektami(a, b, c), z), 't-szambo-studnia')).toHaveLength(3);
  });

  it('obiekty nachodzące na siebie: odległość 0 bez punktów', () => {
    const prost = obiektDomyslny('septic', 'p', [5000, 0]);
    expect(paraObiektow(prost, { ...prost, id: 'q', pos: [6000, 1000] })).toEqual({ d: 0 });
    const kolo = { ...obiektDomyslny('well', 'k', [5000, 0]) };
    expect(paraObiektow(kolo, { ...kolo, id: 'l', pos: [5500, 0] })).toEqual({ d: 0 });
    expect(paraObiektow({ ...kolo, pos: [6000, 1000] }, prost)).toEqual({ d: 0 });
    const k = { ...kolo, pos: [7500, 1000] as [number, number] };
    expect(paraObiektow(k, prost)).toEqual({
      d: 500,
      punkty: { od: [7500, 1500], do: [7000, 1500] },
    });
    expect(paraObiektow(prost, k)).toEqual({
      d: 500,
      punkty: { od: [7000, 1500], do: [7500, 1500] },
    });
  });
});
