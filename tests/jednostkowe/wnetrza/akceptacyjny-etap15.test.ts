import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import fc from 'fast-check';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import type { Dom, Projekt } from '@/projekt/schemat';
import { obwiednieMebli, siatkaMebli, type SiatkaMebli } from '@/scena3d/meble3d';
import { przeszkodySpaceru } from '@/scena3d/przeszkody';
import {
  ErgonomiaMebliSchemat,
  KatalogMebliSchemat,
  pozycjaMebla,
  trojkatyMebla,
  type ErgonomiaMebli,
  type KatalogMebli,
} from '@/wnetrza/katalogMebli';
import {
  ostrzezeniaMebli,
  pomieszczenieMebla,
  zestawienieMebli,
  type OstrzezenieMebla,
} from '@/wnetrza/kolizjeMebli';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { przedmiarKondygnacji } from '@/wnetrza/powierzchnie';
import { kolorMebla } from '@/wnetrza/style';
import { wczytajTekst } from '@/zapis/plik';
import ergonomiaDane from '@dane/meble/ergonomia.json';
import katalogDane from '@dane/meble/katalog.json';

/*
 * E15-04 — test akceptacyjny etapu 15 (wzorzec `wnetrze-kuchnia-lazienka`, ADR-040). Oczekiwania w pliku
 * `.oczekiwane.json` policzone RĘCZNIE (rachunek w polu `opis`) i porównane z funkcjami kodu: ostrzeżenia mebli,
 * przynależność do pokoi, zestawienie, obwiednie i trójkąty siatki 3D, przeszkody spaceru, styl. Oczekiwań
 * nie dopasowujemy do kodu — rozbieżność = ustalenie, kto ma rację.
 */

const KATALOG_WZORCOW = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const NAZWA = 'wnetrze-kuchnia-lazienka';
const PARTER = 'dom-1-parter';
const PIETRO = 'dom-1-pietro';
const SRODEK: Punkt = [10000, 15000];

interface Oczekiwane {
  pomieszczenia: Record<string, Record<string, number>>;
  przynaleznosc: Record<string, string>;
  ostrzezenia: Record<string, Omit<OstrzezenieMebla, 'komunikat'>[]>;
  zestawienie: unknown[];
  liczbaMebli: Record<string, number>;
  obwiednie: Record<string, { min: number[]; max: number[] }>;
  trojkaty: { naPozycje: Record<string, number>; razem: number; limit: number };
  przeszkodySpaceru: Record<string, number>;
  styl: {
    id: string;
    podlogi: Record<string, string>;
    sciany: Record<string, string>;
    kolory: Record<string, string>;
  };
}

const o = JSON.parse(
  readFileSync(`${KATALOG_WZORCOW}${NAZWA}.oczekiwane.json`, 'utf8'),
) as Oczekiwane;
const wczytane = wczytajTekst(readFileSync(`${KATALOG_WZORCOW}${NAZWA}.planer.json`, 'utf8'));
if (!wczytane.ok) throw new Error(wczytane.blad.komunikat);
const projekt: Projekt = wczytane.wartosc.projekt;
const dom = projekt.objects.find((x): x is Dom => x.id === 'dom-1' && x.type === 'house') as Dom;

let katalog: KatalogMebli;
let ergonomia: ErgonomiaMebli;
beforeAll(() => {
  katalog = KatalogMebliSchemat.parse(katalogDane);
  ergonomia = ErgonomiaMebliSchemat.parse(ergonomiaDane);
});

const bezKomunikatu = ({ komunikat: _k, ...r }: OstrzezenieMebla) => r;
const ostrz = (p: Projekt, floor: string) =>
  ostrzezeniaMebli(p, 'dom-1', floor, katalog, ergonomia);
const bezMebli = (): Projekt => {
  const p = structuredClone(projekt);
  for (const f of (p.objects[0] as Dom).floors) f.furniture = [];
  return p;
};

describe('wzorzec wnetrze-kuchnia-lazienka — dane', () => {
  it('schemat 15, styl skandynawski, 20 mebli na parterze i 3 na piętrze; pozycje z katalogu, size = migawka', () => {
    expect(projekt.schemaVersion).toBe(16);
    expect(dom.interiorStyle).toBe('skandynawski');
    expect(dom.floors.map((f) => f.furniture.length)).toEqual([
      o.liczbaMebli['dom-1-parter'],
      o.liczbaMebli['dom-1-pietro'],
    ]);
    for (const f of dom.floors) {
      for (const m of f.furniture) {
        const poz = pozycjaMebla(katalog, m.catalogId);
        expect(poz, m.id).toBeDefined();
        expect(m.size, m.id).toEqual(poz?.wymiary);
      }
    }
  });

  it('kuchnia: ciąg 5 szafek dolnych + 3 górne, zlew, płyta, lodówka, stół z 4 krzesłami; łazienka: wanna, umywalka, WC, pralka', () => {
    const ile = (id: string) =>
      dom.floors[0]?.furniture.filter((m) => m.catalogId.startsWith(id)).length;
    expect(ile('szafka-dolna-')).toBe(5);
    expect(ile('szafka-wiszaca-')).toBe(3);
    expect(ile('szafka-zlewozmywak')).toBe(1);
    expect(ile('kuchenka')).toBe(1);
    expect(ile('lodowka')).toBe(1);
    expect(ile('stol-jadalny')).toBe(1);
    expect(ile('krzeslo')).toBe(4);
    for (const id of ['wanna-170', 'umywalka-szafka-60', 'wc-kompakt', 'pralka'])
      expect(ile(id)).toBe(1);
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — pomieszczenia i przynależność mebli', () => {
  for (const [floorId, pola] of Object.entries(o.pomieszczenia)) {
    it(`${floorId}: pola pokoi co do mm² zgodne z ręcznym rachunkiem`, () => {
      const w = pomieszczeniaKondygnacji(projekt, 'dom-1', floorId);
      expect(w.osierocone).toEqual([]);
      expect(w.pomieszczenia).toHaveLength(Object.keys(pola).length);
      for (const [nazwa, poleMm2] of Object.entries(pola)) {
        expect(w.pomieszczenia.find((p) => p.nazwa === nazwa)?.poleMm2, nazwa).toBe(poleMm2);
      }
    });
  }

  it('każdy mebel należy do pokoju wskazanego w rachunku (środek rzutu)', () => {
    for (const f of dom.floors) {
      for (const m of f.furniture) {
        expect(pomieszczenieMebla(projekt, 'dom-1', f.id, m.id)?.nazwa, m.id).toBe(
          o.przynaleznosc[m.id],
        );
      }
    }
    expect(Object.keys(o.przynaleznosc)).toHaveLength(23);
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — ostrzeżenia', () => {
  for (const floorId of [PARTER, PIETRO]) {
    it(`${floorId}: lista ostrzeżeń = ręczny rachunek (jedna kolizja, jedna za mała strefa)`, () => {
      expect(ostrz(projekt, floorId).map(bezKomunikatu)).toEqual(o.ostrzezenia[floorId]);
    });
  }

  it('komunikat strefy mówi „ergonomia — nie przepis”, kolizji — o stole', () => {
    const lista = ostrz(projekt, PARTER);
    expect(lista.find((x) => x.rodzaj === 'strefa')?.komunikat).toContain(
      'brakuje 100 mm do 200 mm (ergonomia — nie przepis)',
    );
    expect(lista.find((x) => x.mebelId === 'm-krzeslo-4')?.komunikat).toContain(
      'Stół jadalny 160 cm',
    );
  });

  it('bez ergonomii nie ma ostrzeżenia strefy, kolizja zostaje', () => {
    const lista = ostrzezeniaMebli(projekt, 'dom-1', PARTER, katalog);
    expect(lista.map((x) => x.rodzaj)).toEqual(['mebel', 'mebel']);
  });

  it('własność: krzesło 4 koliduje ze stołem dokładnie wtedy, gdy rzuty nachodzą na ≥ 1 mm (450 mm² > 100)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 4500, max: 5800 }), (y) => {
        const p = structuredClone(projekt);
        const k = (p.objects[0] as Dom).floors[0]?.furniture.find((m) => m.id === 'm-krzeslo-4');
        if (!k) throw new Error('brak krzesła');
        k.pos = [4800, y];
        // Krzesło obrócone o 180°: y od (y − 500) do y; stół y 4000…4900.
        const nachodzenieY = Math.min(y, 4900) - Math.max(y - 500, 4000);
        const lista = ostrz(p, PARTER).filter((x) => x.rodzaj === 'mebel');
        expect(lista.length > 0).toBe(nachodzenieY >= 1);
        // Zawsze para: stół i krzesło albo nic.
        expect(lista).toHaveLength(nachodzenieY >= 1 ? 2 : 0);
      }),
      { numRuns: 120 },
    );
  });

  it('własność: przesunięcie krzesła 4 nie zmienia ostrzeżenia strefy WC (krzesła nie są przeszkodami)', () => {
    fc.assert(
      fc.property(fc.integer({ min: 4500, max: 5800 }), (y) => {
        const p = structuredClone(projekt);
        const k = (p.objects[0] as Dom).floors[0]?.furniture.find((m) => m.id === 'm-krzeslo-4');
        if (!k) throw new Error('brak krzesła');
        k.pos = [4800, y];
        expect(
          ostrz(p, PARTER)
            .filter((x) => x.rodzaj === 'strefa')
            .map(bezKomunikatu),
        ).toEqual([{ mebelId: 'm-wc', rodzaj: 'strefa', z: 'm-wanna', brakujeMm: 100 }]);
      }),
      { numRuns: 40 },
    );
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — zestawienie', () => {
  it('zestawienie mebli = ręczne (23 sztuki, 16 pozycji, pokoje z przynależności)', () => {
    const z = zestawienieMebli(projekt, katalog);
    expect(z).toEqual(o.zestawienie);
    expect(z.reduce((s, x) => s + x.liczba, 0)).toBe(o.liczbaMebli['razem']);
    expect(z).toHaveLength(16);
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — 3D (część czysta)', () => {
  it('obwiednie mebli zgodne ±1 mm z ręcznymi (układ działki)', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const obw = obwiednieMebli(m.siatka.pozycje, m.zakresy);
    expect(Object.keys(obw).sort()).toEqual(Object.keys(o.obwiednie).sort());
    for (const [id, oczek] of Object.entries(o.obwiednie)) {
      const a = obw[id] as { min: number[]; max: number[] };
      // Scena (x, h, −y) względem środka → działka (x, y, h) w mm.
      const w = (v: number[]): [number, number, number] => [
        (v[0] as number) * 1000 + SRODEK[0],
        -(v[2] as number) * 1000 + SRODEK[1],
        (v[1] as number) * 1000,
      ];
      const [p, q] = [w(a.min), w(a.max)];
      const min = [p[0], Math.min(p[1], q[1]), p[2]];
      const max = [q[0], Math.max(p[1], q[1]), q[2]];
      for (let k = 0; k < 3; k++) {
        const [mn, mx] = [oczek.min[k] as number, oczek.max[k] as number];
        expect(Math.abs((min[k] as number) - mn), `${id} min[${k}]`).toBeLessThanOrEqual(1);
        expect(Math.abs((max[k] as number) - mx), `${id} max[${k}]`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('trójkąty siatki mebli = suma z danych katalogu (1020) i ≤ 60 000', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const trojkaty = m.siatka.pozycje.length / 9;
    const zDanych = dom.floors
      .flatMap((f) => f.furniture)
      .reduce((s, x) => s + trojkatyMebla(pozycjaMebla(katalog, x.catalogId) as never), 0);
    expect(zDanych).toBe(o.trojkaty.razem);
    expect(trojkaty).toBe(o.trojkaty.razem);
    expect(trojkaty).toBeLessThanOrEqual(o.trojkaty.limit);
    for (const [id, n] of Object.entries(o.trojkaty.naPozycje)) {
      expect(trojkatyMebla(pozycjaMebla(katalog, id) as never), id).toBe(n);
    }
  });

  it('„Pokaż do: Parter” = 20 mebli, bez piętra', () => {
    const ids = siatkaMebli(dom, SRODEK, katalog, { doKondygnacji: PARTER })?.zakresy.map(
      (z) => z.id,
    );
    expect(ids).toHaveLength(20);
    expect(ids).not.toContain('m-lozko');
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — spacer (przeszkody)', () => {
  it('meble parteru: 13 przeszkód (bez krzeseł i szafek wiszących), piętra: 3', () => {
    const bez = bezMebli();
    const ile = (p: Projekt, k: string | null) => przeszkodySpaceru(p, k, katalog).length;
    expect(ile(projekt, null) - ile(bez, null)).toBe(o.przeszkodySpaceru[PARTER]);
    expect(ile(projekt, PIETRO) - ile(bez, PIETRO)).toBe(o.przeszkodySpaceru[PIETRO]);
  });
});

describe('wzorzec wnetrze-kuchnia-lazienka — styl skandynawski', () => {
  it('wykończenia pokoi wg stylu (podłoga, ściany) — bez nadpisań w pokojach', () => {
    for (const floorId of [PARTER, PIETRO]) {
      for (const p of przedmiarKondygnacji(projekt, 'dom-1', floorId).pomieszczenia) {
        expect(p.wykonczenia.floor.pozycja?.id, `${p.nazwa}: podłoga`).toBe(
          o.styl.podlogi[p.nazwa],
        );
        expect(p.wykonczenia.wall.pozycja?.id, `${p.nazwa}: ściany`).toBe(o.styl.sciany[p.nazwa]);
        expect(p.ostrzezenia, p.nazwa).toEqual([]);
      }
    }
  });

  it('kolory mebli ze stylu: front szafki, tapicerka krzesła, rama stołu', () => {
    const m = (id: string) => dom.floors.flatMap((f) => f.furniture).find((x) => x.id === id);
    for (const [id, kolor] of Object.entries(o.styl.kolory)) {
      const mebel = m(id);
      if (!mebel) throw new Error(id);
      const wynik = kolorMebla(mebel, pozycjaMebla(katalog, mebel.catalogId), dom.interiorStyle);
      expect(wynik, id).toEqual({ kolor, zrodlo: 'styl' });
    }
  });
});
