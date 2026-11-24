import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Punkt } from '@/geometria/odcinki';
import type { ObiektTypu } from '@/projekt/obiekty';
import { zastosuj } from '@/projekt/operacje';
import type { Mebel, Projekt } from '@/projekt/schemat';
import { eksportujGlb, zbudujSceneEksportu } from '@/scena3d/grafika/eksportGltf';
import { RODZAJE, indeksRodzaju } from '@/scena3d/grafika/powierzchnie';
import { POZIOMY_JAKOSCI } from '@/scena3d/jakosc';
import { kolorLiniowy } from '@/scena3d/materialy';
import {
  domBezZmianMebli,
  domMaMeble,
  idMeblaTrafienia,
  MEBLE_WLACZONE,
  obwiednieMebli,
  obiektyBezZmianMebli,
  siatkaMebli,
  type SiatkaMebli,
} from '@/scena3d/meble3d';
import { przeszkodySpaceru } from '@/scena3d/przeszkody';
import { wykonczeniaDomu } from '@/scena3d/wykonczenia3d';
import { wczytajKatalogMebli, trojkatyMebla, type KatalogMebli } from '@/wnetrza/katalogMebli';
import { wczytajTekst } from '@/zapis/plik';

/*
 * E15-01e (ADR-040): meble w 3D na wzorcu `meble-3d` — dom 10 × 8 m w (5000; 10000), parter 0 i piętro 2800,
 * 8 mebli (łóżko, lodówka obrócona o 90°, sofa narożna z odbiciem i kolorem, wyspa skalowana do 4500, nieznany
 * `catalogId`, fotel pod 30°, szafa i łóżko na piętrze). Obwiednie w pliku `.oczekiwane.json` policzone ręcznie.
 */

const KATALOG_WZORCOW = fileURLToPath(new URL('../../wzorcowe/', import.meta.url));
const wczytaj = (nazwa: string): Projekt => {
  const w = wczytajTekst(readFileSync(`${KATALOG_WZORCOW}${nazwa}.planer.json`, 'utf8'));
  if (!w.ok) throw new Error(w.blad.komunikat);
  return w.wartosc.projekt;
};
const oczekiwane = JSON.parse(
  readFileSync(`${KATALOG_WZORCOW}meble-3d.oczekiwane.json`, 'utf8'),
) as { obwiednie: Record<string, { min: number[]; max: number[] }> };

const projekt = wczytaj('meble-3d');
const dom = projekt.objects[0] as ObiektTypu<'house'>;
const SRODEK: Punkt = [10000, 15000];
const parter0 = dom.floors[0] as ObiektTypu<'house'>['floors'][number];
const PARTER = 'dom-1-parter';
const TOL_MM = 1;

/** GLTFExporter w trybie binarnym używa `FileReader` (w Node go nie ma) — minimalny polyfill na `Blob`. */
class FileReaderNode {
  result: ArrayBuffer | string | null = null;
  onloadend: (() => void) | null = null;
  readAsArrayBuffer(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = b;
      this.onloadend?.();
    });
  }
  readAsDataURL(blob: Blob) {
    void blob.arrayBuffer().then((b) => {
      this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`;
      this.onloadend?.();
    });
  }
}

let katalog: KatalogMebli;
beforeAll(async () => {
  (globalThis as unknown as { FileReader: unknown }).FileReader = FileReaderNode;
  katalog = await wczytajKatalogMebli(async () => ({
    default: JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../dane/meble/katalog.json', import.meta.url)),
        'utf8',
      ),
    ) as unknown,
  }));
});

/** Metry sceny → mm działki (x, y, h): scena (x, h, −y) względem środka. */
const wMm = (v: readonly number[]): number[] => [
  (v[0] as number) * 1000 + SRODEK[0],
  -(v[2] as number) * 1000 + SRODEK[1],
  (v[1] as number) * 1000,
];

const zakres = (m: SiatkaMebli, id: string) => {
  const z = m.zakresy.find((x) => x.id === id);
  if (!z) throw new Error(`brak mebla ${id}`);
  return z;
};

/** Objętość ze znakiem (twierdzenie o dywergencji) trójkątów zakresu — dodatnia dla brył zamkniętych, obiegu na zewnątrz. */
function objetosc(m: SiatkaMebli, id: string): number {
  const z = zakres(m, id);
  const p = m.siatka.pozycje;
  let v = 0;
  for (let t = z.od; t < z.od + z.liczba; t++) {
    const w = Array.from(p.subarray(9 * t, 9 * t + 9));
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = w as [
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return v;
}

describe('obwiednie mebli wzorca meble-3d', () => {
  it('zgodne ±1 mm z size/pos/rot (także 4500, odbicie, 30°, 90°, 180°, nieznany catalogId)', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const obw = obwiednieMebli(m.siatka.pozycje, m.zakresy);
    expect(Object.keys(obw).sort()).toEqual(Object.keys(oczekiwane.obwiednie).sort());
    for (const [id, o] of Object.entries(oczekiwane.obwiednie)) {
      const min = wMm((obw[id] as { min: number[] }).min);
      const max = wMm((obw[id] as { max: number[] }).max);
      // Przejście sceny → działka odwraca znak y, więc min/max osi y zamieniają się miejscami.
      const [x0, y0, h0] = [min[0], Math.min(min[1] as number, max[1] as number), min[2]] as [
        number,
        number,
        number,
      ];
      const [x1, y1, h1] = [max[0], Math.max(min[1] as number, max[1] as number), max[2]] as [
        number,
        number,
        number,
      ];
      [x1, y1, h1].forEach((v, k) =>
        expect(Math.abs(v - (o.max[k] as number)), `${id} max[${k}]`).toBeLessThanOrEqual(TOL_MM),
      );
      [x0, y0, h0].forEach((v, k) =>
        expect(Math.abs(v - (o.min[k] as number)), `${id} min[${k}]`).toBeLessThanOrEqual(TOL_MM),
      );
    }
  });

  it('„Pokaż do: Parter” ukrywa meble piętra, „Pokaż do: Piętro” i brak wyboru pokazują wszystkie', () => {
    const ids = (d: string | null | undefined) =>
      siatkaMebli(dom, SRODEK, katalog, { doKondygnacji: d })?.zakresy.map((z) => z.id);
    expect(ids(PARTER)).toEqual(['mebel-1', 'mebel-2', 'mebel-3', 'mebel-4', 'mebel-5', 'mebel-6']);
    expect(ids('dom-1-pietro')).toHaveLength(8);
    expect(ids(null)).toHaveLength(8);
    expect(ids('nieznane')).toHaveLength(8);
  });

  it('dom bez mebli → null', () => {
    const pusty = {
      ...dom,
      floors: dom.floors.map((f) => ({ ...f, furniture: [] })),
    } as ObiektTypu<'house'>;
    expect(siatkaMebli(pusty, SRODEK, katalog)).toBeNull();
    expect(siatkaMebli(dom, SRODEK, katalog, { doKondygnacji: 'x' })).not.toBeNull();
  });
});

describe('siatka mebli', () => {
  it('jedna część `meble`; zakresy rozłączne, bez przerw, liczby z katalogu (box = 12)', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    expect(m.siatka.czesci).toEqual([
      { nazwa: 'meble', od: 0, liczba: m.siatka.pozycje.length / 9 },
    ]);
    let nastepny = 0;
    for (const z of m.zakresy) {
      expect(z.od).toBe(nastepny);
      nastepny += z.liczba;
      const poz = katalog.pozycje.find((p) => p.id === z.catalogId);
      expect(z.liczba).toBe(poz ? trojkatyMebla(poz) : 12);
    }
    expect(nastepny).toBe(m.siatka.pozycje.length / 9);
    expect(m.siatka.kolory.length).toBe(m.siatka.pozycje.length);
    expect(m.siatka.powierzchnie.length).toBe(m.siatka.pozycje.length / 3);
  });

  it('obieg trójkątów na zewnątrz: objętość każdego mebla dodatnia (także z odbiciem, obrotem i skalą)', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    for (const z of m.zakresy) expect(objetosc(m, z.id), z.id).toBeGreaterThan(0);
    // Łóżko 1700 × 2100 × 1100: bryła w środku jest rozbita na elementy, objętość mniejsza od pudełka.
    expect(objetosc(m, 'mebel-5')).toBeCloseTo(1 * 0.5 * 0.7, 6); // nieznany: pełny prostopadłościan, m³
  });

  it('wszystkie pozycje katalogu: trójkąty = dane, obwiednia w size, bryła zamknięta (objętość > 0)', () => {
    for (const p of katalog.pozycje) {
      const mebel: Mebel = {
        id: 'mebel-1',
        catalogId: p.id,
        pos: [0, 0],
        rot: 0,
        size: [...p.wymiary],
      };
      for (const mirror of [false, true]) {
        const d = {
          ...dom,
          pos: [0, 0],
          floors: [{ ...parter0, furniture: [{ ...mebel, mirror }] }],
        } as ObiektTypu<'house'>;
        const m = siatkaMebli(d, [0, 0], katalog) as SiatkaMebli;
        expect(m.siatka.pozycje.length / 9, p.id).toBe(trojkatyMebla(p));
        const o = obwiednieMebli(m.siatka.pozycje, m.zakresy)['mebel-1'] as {
          min: number[];
          max: number[];
        };
        const [mm0, mm1] = [wMmZ(o.min, [0, 0]), wMmZ(o.max, [0, 0])] as [number[], number[]];
        // Bryła leży w wymiarach pozycji (nie musi ich wypełniać), także po odbiciu.
        expect(Math.min(mm0[0] as number, mm1[0] as number), p.id).toBeGreaterThanOrEqual(-1);
        expect(Math.max(mm0[0] as number, mm1[0] as number), p.id).toBeLessThanOrEqual(
          p.wymiary[0] + 1,
        );
        expect(mm0[2], p.id).toBeGreaterThanOrEqual(-1);
        expect(mm1[2], p.id).toBeLessThanOrEqual(p.wymiary[2] + 1);
        expect(objetosc(m, 'mebel-1'), `${p.id} mirror=${mirror}`).toBeGreaterThan(0);
      }
    }
  });

  it('odbicie: wierzchołki szablonu odbite względem x = szerokość / 2 (sofa narożna)', () => {
    const sofa = (mirror: boolean) => {
      const d = {
        ...dom,
        pos: [0, 0],
        floors: [
          {
            ...parter0,
            furniture: [
              {
                id: 'mebel-1',
                catalogId: 'sofa-naroznik',
                pos: [0, 0],
                rot: 0,
                size: [2500, 1700, 800],
                mirror,
              },
            ],
          },
        ],
      } as ObiektTypu<'house'>;
      const p = (siatkaMebli(d, [0, 0], katalog) as SiatkaMebli).siatka.pozycje;
      const w = new Set<string>();
      for (let i = 0; i < p.length; i += 3) {
        w.add(
          [p[i] as number, p[i + 1] as number, p[i + 2] as number]
            .map((x) => x * 1000)
            .map((x) => Math.round(x))
            .join(','),
        );
      }
      return w;
    };
    const zwykla = sofa(false);
    const odbita = sofa(true);
    expect(odbita).not.toEqual(zwykla);
    const odbicie = new Set(
      [...zwykla].map((s) => {
        const [x, y, z] = s.split(',').map(Number) as [number, number, number];
        return [2500 - x, y, z].join(',');
      }),
    );
    expect(odbita).toEqual(odbicie);
  });

  it('kolor: `color` mebla dla elementów kolorowanych, katalog dla pozostałych; rodzaj PBR z bryły', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const sofa = zakres(m, 'mebel-3');
    const tkanina = indeksRodzaju('tkanina');
    const oczekiwany = kolorLiniowy('#aa3322');
    let kolorowane = 0;
    let inne = 0;
    for (let t = sofa.od; t < sofa.od + sofa.liczba; t++) {
      const rodzaj = m.siatka.powierzchnie[3 * t];
      const k = [0, 1, 2].map((c) => m.siatka.kolory[9 * t + c] as number);
      if (rodzaj === tkanina) {
        kolorowane++;
        k.forEach((v, c) => expect(v).toBeCloseTo(oczekiwany[c] as number, 5));
      } else inne++;
    }
    expect(kolorowane).toBeGreaterThan(0);
    expect(inne).toBeGreaterThan(0);
    // Mebel bez `color` (fotel): tkanina w kolorze domyślnym pozycji.
    const d = {
      ...dom,
      floors: [
        {
          ...parter0,
          furniture: [
            { id: 'mebel-1', catalogId: 'fotel', pos: [0, 0], rot: 0, size: [850, 850, 850] },
          ],
        },
      ],
    } as ObiektTypu<'house'>;
    const f = siatkaMebli(d, SRODEK, katalog) as SiatkaMebli;
    const domyslny = kolorLiniowy(
      (katalog.pozycje.find((p) => p.id === 'fotel') as { kolorDomyslny: string }).kolorDomyslny,
    );
    const t = [...Array((f.zakresy[0] as { liczba: number }).liczba).keys()].find(
      (i) => f.siatka.powierzchnie[3 * i] === tkanina,
    ) as number;
    [0, 1, 2].forEach((c) =>
      expect(f.siatka.kolory[9 * t + c]).toBeCloseTo(domyslny[c] as number, 5),
    );
  });

  it('nieznany catalogId albo brak katalogu → prostopadłościan `size` w rodzaju neutralnym', () => {
    for (const k of [katalog, null]) {
      const m = siatkaMebli(dom, SRODEK, k) as SiatkaMebli;
      const z = zakres(m, 'mebel-5');
      expect(z.liczba).toBe(12);
      for (let t = z.od; t < z.od + z.liczba; t++) {
        for (let w = 0; w < 3; w++) expect(m.siatka.powierzchnie[3 * t + w]).toBe(0);
      }
    }
    // Bez katalogu każdy mebel to pudełko.
    const bez = siatkaMebli(dom, SRODEK, null) as SiatkaMebli;
    expect(bez.zakresy.every((z) => z.liczba === 12)).toBe(true);
    expect(RODZAJE[0]?.nazwa).toBe('neutralna');
  });

  it('150 mebli scala się w < 20 ms (po rozgrzaniu szablonów, najlepszy z 30 przebiegów)', () => {
    const wzor = katalog.pozycje;
    const furniture: Mebel[] = Array.from({ length: 150 }, (_, i) => {
      const p = wzor[i % wzor.length] as (typeof wzor)[number];
      return {
        id: `mebel-${i + 1}`,
        catalogId: p.id,
        pos: [(i % 15) * 600, Math.floor(i / 15) * 600] as [number, number],
        rot: (i % 4) * 9000,
        size: [...p.wymiary] as [number, number, number],
        ...(i % 3 === 0 ? { mirror: true } : {}),
      };
    });
    const d = {
      ...dom,
      floors: [{ ...parter0, furniture }],
    } as ObiektTypu<'house'>;
    siatkaMebli(d, SRODEK, katalog);
    let najlepszy = Infinity;
    for (let i = 0; i < 30; i++) {
      const t0 = performance.now();
      siatkaMebli(d, SRODEK, katalog);
      najlepszy = Math.min(najlepszy, performance.now() - t0);
    }
    // Bez instrumentacji ~1,5 ms; pod pokryciem v8 na obciążonej maszynie do ~7 ms. Próg 20 ms łapie
    // regresję złożoności (np. O(n²) przy 150 meblach), a nie zależy od narzutu pomiaru pokrycia.
    expect(najlepszy).toBeLessThan(20);
  });
});

describe('rodzaje i dom z meblami', () => {
  it('nieznana nazwa rodzaju PBR w katalogu → rodzaj neutralny (0), nie błąd', () => {
    const pozycja = katalog.pozycje.find(
      (p) => p.id === 'szafka-wiszaca-60',
    ) as (typeof katalog.pozycje)[number];
    const inny: KatalogMebli = {
      ...katalog,
      pozycje: [
        {
          ...pozycja,
          id: 'dziwna',
          bryla: pozycja.bryla.map((e) => ({ ...e, rodzaj: 'nie-ma-takiego' })),
        },
      ],
    };
    const d = {
      ...dom,
      floors: [
        {
          ...parter0,
          furniture: [
            { id: 'mebel-1', catalogId: 'dziwna', pos: [0, 0], rot: 0, size: pozycja.wymiary },
          ],
        },
      ],
    } as ObiektTypu<'house'>;
    const m = siatkaMebli(d, SRODEK, inny) as SiatkaMebli;
    expect(new Set(m.siatka.powierzchnie)).toEqual(new Set([0]));
  });

  it('domMaMeble: tak, gdy którakolwiek kondygnacja ma meble', () => {
    expect(domMaMeble(dom)).toBe(true);
    expect(domMaMeble({ ...dom, floors: dom.floors.map((f) => ({ ...f, furniture: [] })) })).toBe(
      false,
    );
  });
});

describe('trafienia i stabilność domu', () => {
  it('idMeblaTrafienia: zakresy trójkątów → id; poza zakresem, bez zakresów, zły indeks → null', () => {
    const m = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const userData = { zakresyMebli: m.zakresy };
    for (const z of m.zakresy) {
      expect(idMeblaTrafienia(userData, z.od)).toBe(z.id);
      expect(idMeblaTrafienia(userData, z.od + z.liczba - 1)).toBe(z.id);
    }
    const razem = m.siatka.pozycje.length / 9;
    expect(idMeblaTrafienia(userData, razem)).toBeNull();
    expect(idMeblaTrafienia(userData, -1)).toBeNull();
    expect(idMeblaTrafienia(userData, 1.5)).toBeNull();
    expect(idMeblaTrafienia(userData, undefined)).toBeNull();
    expect(idMeblaTrafienia({}, 0)).toBeNull();
    expect(idMeblaTrafienia({ zakresyMebli: [] }, 0)).toBeNull();
  });

  it('przesunięcie mebla (setFurniture) zachowuje referencję domu i wykończeń — siatka domu bez przebudowy', () => {
    const mebel = parter0.furniture[0] as Mebel;
    const w = zastosuj(projekt, {
      type: 'setFurniture',
      objectId: dom.id,
      floorId: PARTER,
      furniture: { ...mebel, pos: [1500, 1200] },
    });
    if (!w.ok) throw new Error(w.blad.komunikaty.join('; '));
    const nowyDom = w.wartosc.projekt.objects[0] as ObiektTypu<'house'>;
    expect(nowyDom).not.toBe(dom);
    expect(domBezZmianMebli(dom, nowyDom)).toBe(dom);
    const stabilne = obiektyBezZmianMebli(projekt.objects, w.wartosc.projekt.objects);
    expect(stabilne[0]).toBe(dom);
    expect(wykonczeniaDomu(stabilne[0] as typeof dom, stabilne)).toBe(
      wykonczeniaDomu(dom, projekt.objects),
    );
    // Siatka mebli widzi zmianę.
    const przed = siatkaMebli(dom, SRODEK, katalog) as SiatkaMebli;
    const po = siatkaMebli(nowyDom, SRODEK, katalog) as SiatkaMebli;
    expect(Array.from(po.siatka.pozycje)).not.toEqual(Array.from(przed.siatka.pozycje));
  });

  it('zmiana poza meblami (obrys, wysokość, ściany, inne pole kondygnacji) → nowy dom', () => {
    expect(domBezZmianMebli(dom, { ...dom, height: dom.height + 1 })).not.toBe(dom);
    const inna = {
      ...dom,
      floors: dom.floors.map((f, i) => (i === 0 ? { ...f, slab: f.slab + 1 } : f)),
    };
    expect(domBezZmianMebli(dom, inna)).toBe(inna);
    expect(domBezZmianMebli(dom, { ...dom, floors: dom.floors.slice(1) })).not.toBe(dom);
    expect(domBezZmianMebli(undefined, dom)).toBe(dom);
  });
});

describe('przeszkody spaceru z mebli (E15-01f)', () => {
  const PIETRO = 'dom-1-pietro';
  const meb = (
    id: string,
    catalogId: string,
    size: [number, number, number],
    pos: Punkt,
  ): Mebel => ({
    id,
    catalogId,
    pos: [pos[0], pos[1]],
    rot: 0,
    size,
  });
  /** Projekt z samymi podanymi meblami na parterze. */
  const z = (furniture: Mebel[]): Projekt => ({
    ...projekt,
    objects: [
      {
        ...dom,
        floors: dom.floors.map((f, i) => ({ ...f, furniture: i === 0 ? furniture : [] })),
      } as ObiektTypu<'house'>,
    ],
  });
  const wielokaty = (p: Projekt, floor: string | null = null, k: KatalogMebli | null = katalog) =>
    przeszkodySpaceru(p, floor, k).filter((x) => x.rodzaj === 'wielokat');
  const bez = wielokaty(z([])).length;

  it('stół i łóżko blokują obrysem (4 narożniki w układzie działki); dywan i szafka wisząca nie', () => {
    const stol = z([meb('mebel-1', 'stol-jadalny-160', [1600, 900, 750], [1000, 1000])]);
    const w = wielokaty(stol);
    expect(w).toHaveLength(bez + 1);
    expect(JSON.stringify(w.at(-1))).toBe(
      JSON.stringify({
        rodzaj: 'wielokat',
        punkty: [
          [6000, 11000],
          [7600, 11000],
          [7600, 11900],
          [6000, 11900],
        ],
      }),
    );
    expect(
      wielokaty(z([meb('mebel-1', 'lozko-160', [1700, 2100, 1100], [1000, 1000])])),
    ).toHaveLength(bez + 1);
    expect(
      wielokaty(z([meb('mebel-1', 'dywan-200x140', [2000, 1400, 10], [1000, 1000])])),
    ).toHaveLength(bez);
    expect(
      wielokaty(z([meb('mebel-1', 'szafka-wiszaca-60', [600, 320, 2120], [1000, 1000])])),
    ).toHaveLength(bez);
    expect(wielokaty(z([meb('mebel-1', 'okap-60', [600, 500, 2300], [1000, 1000])]))).toHaveLength(
      bez,
    );
  });

  it('nieznany catalogId i brak katalogu blokują; tylko kondygnacja pieszego', () => {
    const nieznany = z([meb('mebel-1', 'nie-ma', [500, 500, 500], [1000, 1000])]);
    expect(wielokaty(nieznany)).toHaveLength(bez + 1);
    const lozko = z([meb('mebel-1', 'lozko-160', [1700, 2100, 1100], [1000, 1000])]);
    expect(wielokaty(lozko, null, null)).toHaveLength(bez + 1);
    // Meble parteru nie blokują na piętrze; meble piętra (wzorzec) blokują tylko na piętrze.
    expect(wielokaty(lozko, PIETRO)).toHaveLength(wielokaty(z([]), PIETRO).length);
    const wzorzecPrzeszkod = (floor: string | null) => wielokaty(projekt, floor).length;
    expect(wzorzecPrzeszkod(PIETRO) - wielokaty(z([]), PIETRO).length).toBe(2);
    expect(wzorzecPrzeszkod(null) - bez).toBe(6);
  });
});

describe('wyłączniki', () => {
  it('MEBLE_WLACZONE i `PoziomJakosci.meble`: poziomy 0–3 włączone, 4 (Oszczędna) wyłączony', () => {
    expect(MEBLE_WLACZONE).toBe(true);
    expect(POZIOMY_JAKOSCI.map((p) => p.meble)).toEqual([true, true, true, true, false]);
  });
});

describe('eksport glTF', () => {
  it('węzły `dom-1/meble/<id>` z extras.catalogId, po jednym na mebel (wszystkie kondygnacje)', () => {
    const { korzen, zwolnij } = zbudujSceneEksportu(projekt, katalog);
    const wezly: Record<string, { catalogId?: string }> = {};
    korzen.traverse((o) => {
      if (o.name.startsWith('dom-1/meble/')) wezly[o.name] = o.userData as { catalogId?: string };
    });
    zwolnij();
    const oczekiwaneWezly = dom.floors
      .flatMap((f) => f.furniture)
      .map((m) => [`dom-1/meble/${m.id}`, m.catalogId]);
    expect(Object.entries(wezly).map(([n, u]) => [n, u.catalogId])).toEqual(oczekiwaneWezly);
    expect(oczekiwaneWezly).toHaveLength(8);
  });

  it('plik GLB zawiera te węzły i extras', async () => {
    const glb = await eksportujGlb(projekt);
    const widok = new DataView(glb);
    const dlugoscJson = widok.getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, dlugoscJson))) as {
      nodes: { name?: string; extras?: { catalogId?: string } }[];
    };
    const meble = json.nodes.filter((n) => n.name?.startsWith('dom-1/meble/'));
    expect(meble).toHaveLength(8);
    expect(meble.find((n) => n.name === 'dom-1/meble/mebel-3')?.extras?.catalogId).toBe(
      'sofa-naroznik',
    );
  });
});

/** Metry sceny → mm działki względem środka `srodek` (do porównań w teście katalogu). */
function wMmZ(v: readonly number[], srodek: Punkt): number[] {
  return [
    (v[0] as number) * 1000 + srodek[0],
    -(v[2] as number) * 1000 + srodek[1],
    (v[1] as number) * 1000,
  ];
}
