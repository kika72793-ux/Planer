import type { Punkt } from '@/geometria/odcinki';
import { roznicaWielokatow } from '@/geometria/obszary';
import { poleObszaru } from '@/geometria/strefy';
import { naUkladLokalny } from '@/geometria/ukladLokalny';
import { czescWspolnaWypuklych, kolizjaWypuklych } from '@/geometria/wypukle';
import {
  cosSin,
  czyWielokatWWielokacie,
  liniaWewnetrzna,
  pole,
  polozeniePunktu,
  type Wielokat,
} from '@/geometria/wielokat';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { obrysMebla, punktMebla, srodekMebla } from '@/projekt/meble';
import { obrysLokalny } from '@/projekt/obrys';
import type { Dom, Mebel, Obiekt, Projekt } from '@/projekt/schemat';
import { DOMYSLNY_OTWOR } from '@/projekt/otwory';
import type { ErgonomiaMebli, KatalogMebli, PozycjaMebla } from './katalogMebli';
import { obwiedniaElementu, odstepErgonomii } from './katalogMebli';
import { drzwiDzialowe } from './otwory';
import {
  pasyLamanej,
  pomieszczeniaKondygnacji,
  type PomieszczenieKondygnacji,
  type PomieszczeniaKondygnacji,
} from './pomieszczenia';
import { geometriaSchodow } from './schody';

/**
 * Kolizje, strefy dostępu i zestawienie mebli (E15-02a, ADR-040). Wszystko to OSTRZEŻENIA —
 * nigdy nie odrzucają operacji. Odstępy stref to ergonomia, nie przepis. Katalog i ergonomię
 * przekazuje wywołujący (warstwa nie ładuje danych); brak ergonomii = brak ostrzeżeń `strefa`.
 */

export type RodzajOstrzezeniaMebla =
  | 'mebel'
  | 'sciana'
  | 'dzialowa'
  | 'drzwi'
  | 'okno'
  | 'schody'
  | 'otwor-stropu'
  | 'strefa'
  | 'nieznany'
  | 'pomieszczenie';

/** Kolejność ostrzeżeń jednego mebla. */
const KOLEJNOSC: readonly RodzajOstrzezeniaMebla[] = [
  'mebel',
  'sciana',
  'dzialowa',
  'drzwi',
  'okno',
  'schody',
  'otwor-stropu',
  'strefa',
  'nieznany',
  'pomieszczenie',
];

export interface OstrzezenieMebla {
  rodzaj: RodzajOstrzezeniaMebla;
  mebelId: string;
  /** Drugi element: id mebla, ściany działowej, drzwi, okna albo schodów. */
  z?: string;
  /** Strefa dostępu: ile mm brakuje do zalecanego odstępu (całkowite). */
  brakujeMm?: number;
  komunikat: string;
}

/** Najmniejsze nachodzenie rzutów uznawane za kolizję (mm²) — stała techniczna (ADR-040). */
export const MIN_NACHODZENIE_MM2 = 100;
/** Głębokość pasa przy licu ściany, w którym mebel „zasłania” okno (mm) — stała techniczna. */
export const PAS_OKNA_MM = 100;
/** Pas wolny po obu stronach drzwi bez skrzydła w danych (mm) — stała techniczna. */
export const PAS_DRZWI_MM = 600;
/** Elementy, których dolna krawędź jest wyżej, nie zagradzają strefy dostępu (mm) — stała techniczna. */
export const WYSOKOSC_STREFY_MM = 2000;
const SEGMENTY_SKRZYDLA = 6;
const NAZWY_STRON = { przod: 'z przodu', boki: 'z boku', tyl: 'z tyłu' } as const;

const dodajZ = (a: Punkt, b: Punkt): Punkt => [a[0] + b[0], a[1] + b[1]];
const razy = (a: Punkt, k: number): Punkt => [a[0] * k, a[1] * k];

/** Zakres wysokości mebla [od, do] (mm od posadzki) z bryły katalogu skalowanej do `size`. */
function zakresZ(m: Mebel, poz: PozycjaMebla | undefined): [number, number] {
  if (!poz) return [0, m.size[2]];
  const k = m.size[2] / poz.wymiary[2];
  let od = Infinity;
  let doZ = -Infinity;
  for (const e of poz.bryla) {
    const { min, max } = obwiedniaElementu(e);
    od = Math.min(od, min[2]);
    doZ = Math.max(doZ, max[2]);
  }
  return [od * k, doZ * k];
}

interface Wpis {
  m: Mebel;
  poz: PozycjaMebla | undefined;
  obrys: Wielokat;
  box: Box;
  z: [number, number];
  /** Czy pozycja bierze udział w kolizjach (dywan: nie). */
  kolizje: boolean;
  /** Czy zagradza strefy dostępu innych mebli. */
  przeszkoda: boolean;
}

type Box = [number, number, number, number];

const boxyNachodza = (a: Box, b: Box): boolean =>
  a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

const nachodzaSie = (a: Wpis, b: Wpis): boolean => boxyNachodza(a.box, b.box);

function boxWielokata(w: Wielokat): Box {
  const xs = w.map((p) => p[0]);
  const ys = w.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}

function wpis(m: Mebel, katalog: KatalogMebli): Wpis {
  const poz = katalog.pozycje.find((p) => p.id === m.catalogId);
  const obrys = obrysMebla(m);
  return {
    m,
    poz,
    obrys,
    box: boxWielokata(obrys),
    z: zakresZ(m, poz),
    kolizje: poz?.kolizje ?? true,
    przeszkoda: poz?.przeszkoda ?? true,
  };
}

/** Przycięcie wielokąta wypukłego do prostokąta osiowego [u0,u1] × [v0,v1] (Sutherland–Hodgman). */
function przytnijDoProstokata(
  w: readonly Punkt[],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
): Punkt[] {
  let poly: Punkt[] = [...w];
  // Cztery półpłaszczyzny: oś (0 = u, 1 = v), granica, znak (+1: zostaje ≥ granicy, −1: ≤).
  const ciecia: [0 | 1, number, 1 | -1][] = [
    [0, u0, 1],
    [0, u1, -1],
    [1, v0, 1],
    [1, v1, -1],
  ];
  for (const [os, gr, znak] of ciecia) {
    const wejscie = poly;
    poly = [];
    for (let k = 0; k < wejscie.length; k++) {
      const a = wejscie[k] as Punkt;
      const b = wejscie[(k + 1) % wejscie.length] as Punkt;
      const da = (a[os] - gr) * znak;
      const db = (b[os] - gr) * znak;
      if (da >= 0) poly.push(a);
      if (da >= 0 !== db >= 0) {
        const s = da / (da - db);
        poly.push([a[0] + s * (b[0] - a[0]), a[1] + s * (b[1] - a[1])]);
      }
    }
  }
  return poly.length >= 3 ? poly : [];
}

/** Pole wielokąta (wzór Gaussa), mm². */
function poleLok(w: readonly Punkt[]): number {
  let s = 0;
  for (let k = 0; k < w.length; k++) {
    const a = w[k] as Punkt;
    const b = w[(k + 1) % w.length] as Punkt;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

/** Nachodzenie wielokąta wypukłego `a` na dowolny wielokąt `b` (mm²), przez różnicę. */
function nachodzenie(a: Wielokat, b: Wielokat): number {
  return pole(a) - poleObszaru(roznicaWielokatow(a, [b]));
}

/** Prostokąt w układzie mebla [u0,u1] × [v0,v1] jako wielokąt układu lokalnego domu. */
function prostokatMebla(m: Mebel, u0: number, v0: number, u1: number, v1: number): Wielokat {
  const bez = { ...m, mirror: false };
  return [
    punktMebla(bez, [u0, v0]),
    punktMebla(bez, [u1, v0]),
    punktMebla(bez, [u1, v1]),
    punktMebla(bez, [u0, v1]),
  ];
}

/** Punkt układu lokalnego domu → (u, v) układu mebla (bez odbicia). */
function doUkladuMebla(m: Mebel, p: Punkt): Punkt {
  const [cos, sin] = cosSin(m.rot);
  const dx = p[0] - m.pos[0];
  const dy = p[1] - m.pos[1];
  return [dx * cos + dy * sin, -dx * sin + dy * cos];
}

interface OtworKondygnacji {
  id: string;
  rodzaj: 'okno' | 'drzwi';
  /** Krawędzie otworu na licu wewnętrznym ściany. */
  od: Punkt;
  do: Punkt;
  /** Jednostkowa normalna skierowana do wnętrza domu. */
  doWnetrza: Punkt;
  sill: number;
  hinge: 'start' | 'end' | undefined;
  swing: 'in' | 'out' | undefined;
}

/** Okna i drzwi ścian zewnętrznych kondygnacji (lico wewnętrzne, jak `otworyZewnetrzne`). */
function otworyKondygnacji(dom: Dom, floorId: string): OtworKondygnacji[] {
  const obrys = obrysLokalny(dom);
  const wynik: OtworKondygnacji[] = [];
  for (const s of dom.walls) {
    const a = obrys[s.side] as Punkt;
    const b = obrys[(s.side + 1) % obrys.length] as Punkt;
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: Punkt = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
    const n: Punkt = [-u[1], u[0]];
    const na = (t: number): Punkt => dodajZ(dodajZ(a, razy(u, t)), razy(n, dom.wallThickness));
    for (const o of s.openings) {
      if (o.floor !== floorId) continue;
      wynik.push({
        id: o.id,
        rodzaj: o.kind === 'door' ? 'drzwi' : 'okno',
        od: na(o.at),
        do: na(o.at + o.width),
        doWnetrza: n,
        sill: o.sill ?? (DOMYSLNY_OTWOR[o.kind].sill as number),
        hinge: o.hinge,
        swing: o.swing,
      });
    }
  }
  return wynik;
}

/** Pas o szerokości otworu i głębokości `glebokosc` po stronie `kierunek` od odcinka p–q. */
function pas(p: Punkt, q: Punkt, kierunek: Punkt, glebokosc: number): Wielokat {
  const d = razy(kierunek, glebokosc);
  return [p, q, dodajZ(q, d), dodajZ(p, d)];
}

/** Pole skrzydła drzwi otwartego o 90° (wypukły wachlarz) albo pas po obu stronach, gdy brak skrzydła. */
function poleDrzwi(o: OtworKondygnacji): Wielokat {
  if (!o.hinge || !o.swing) {
    const w = razy(o.doWnetrza, -PAS_DRZWI_MM);
    return [
      dodajZ(o.od, w),
      dodajZ(o.do, w),
      dodajZ(o.do, razy(o.doWnetrza, PAS_DRZWI_MM)),
      dodajZ(o.od, razy(o.doWnetrza, PAS_DRZWI_MM)),
    ];
  }
  const [zawias, drugi] = o.hinge === 'start' ? [o.od, o.do] : [o.do, o.od];
  const r = Math.hypot(drugi[0] - zawias[0], drugi[1] - zawias[1]);
  const d: Punkt = [(drugi[0] - zawias[0]) / r, (drugi[1] - zawias[1]) / r];
  const s = razy(o.doWnetrza, o.swing === 'in' ? 1 : -1);
  const wynik: Punkt[] = [zawias];
  for (let i = 0; i <= SEGMENTY_SKRZYDLA; i++) {
    const t = (Math.PI / 2) * (i / SEGMENTY_SKRZYDLA);
    wynik.push(dodajZ(zawias, dodajZ(razy(d, r * Math.cos(t)), razy(s, r * Math.sin(t)))));
  }
  return wynik;
}

type Sciana = Extract<Obiekt, { type: 'partition' }>;

function scianyKondygnacji(obiekty: readonly Obiekt[], floorId: string): Sciana[] {
  return obiekty.filter(
    (o): o is Sciana => o.type === 'partition' && kondygnacjaSciany(o, obiekty) === floorId,
  );
}

/** Element kondygnacji z obwiednią — przyspiesza odrzucanie odległych par. */
interface Zrodlo {
  id: string;
  wielokat: Wielokat;
  box: Box;
}

const zrodlo = (id: string, wielokat: Wielokat): Zrodlo => ({
  id,
  wielokat,
  box: boxWielokata(wielokat),
});

function obliczOstrzezenia(
  projekt: Projekt,
  dom: Dom,
  floorId: string,
  sciany: readonly Sciana[],
  katalog: KatalogMebli,
  ergonomia: ErgonomiaMebli | undefined,
): OstrzezenieMebla[] {
  const i = dom.floors.findIndex((f) => f.id === floorId);
  const kondygnacja = dom.floors[i];
  if (!kondygnacja || kondygnacja.furniture.length === 0) return [];
  const wpisy = kondygnacja.furniture.map((m) => wpis(m, katalog));
  const wnetrze = liniaWewnetrzna(obrysLokalny(dom), dom.wallThickness);
  // Wnętrze będące prostokątem osiowym (typowy dom): wystarczy porównać obwiednie.
  const boxWnetrza: Box = wnetrze ? boxWielokata(wnetrze) : [0, 0, 0, 0];
  const wnetrzeProstokatne =
    wnetrze !== null &&
    pole(wnetrze) === (boxWnetrza[2] - boxWnetrza[0]) * (boxWnetrza[3] - boxWnetrza[1]);
  const wWnetrzu = (w: Wielokat): boolean => {
    if (!wnetrze) return true;
    if (!wnetrzeProstokatne) return czyWielokatWWielokacie(w, wnetrze);
    const b = boxWielokata(w);
    return (
      b[0] >= boxWnetrza[0] &&
      b[1] >= boxWnetrza[1] &&
      b[2] <= boxWnetrza[2] &&
      b[3] <= boxWnetrza[3]
    );
  };
  const pomieszczenia = pomieszczeniaKondygnacji(projekt, dom.id, floorId);
  /** Część wielokąta wypukłego poza wnętrzem: pola obszarów (wnętrze prostokątne — przycinanie, inaczej Clipper). */
  const poZaWnetrzem = (w: Wielokat): Wielokat[] => {
    if (!wnetrze) return [];
    if (!wnetrzeProstokatne)
      return roznicaWielokatow(w, [wnetrze]).map(([zewn]) => zewn as Wielokat);
    const [x0, y0, x1, y1] = boxWnetrza;
    const D = 1e7;
    const polplaszczyzny: Wielokat[] = [
      [
        [x0 - D, y0 - D],
        [x0, y0 - D],
        [x0, y1 + D],
        [x0 - D, y1 + D],
      ],
      [
        [x1, y0 - D],
        [x1 + D, y0 - D],
        [x1 + D, y1 + D],
        [x1, y1 + D],
      ],
      [
        [x0, y0 - D],
        [x1, y0 - D],
        [x1, y0],
        [x0, y0],
      ],
      [
        [x0, y1],
        [x1, y1],
        [x1, y1 + D],
        [x0, y1 + D],
      ],
    ];
    return polplaszczyzny.map((p) => czescWspolnaWypuklych(w, p)).filter((c) => c.length > 0);
  };
  const wynik = new Map<string, OstrzezenieMebla[]>(wpisy.map((w) => [w.m.id, []]));
  const dodaj = (w: Wpis, o: Omit<OstrzezenieMebla, 'mebelId'>) =>
    (wynik.get(w.m.id) as OstrzezenieMebla[]).push({ mebelId: w.m.id, ...o });

  // Elementy kondygnacji.
  const dzialowe: Zrodlo[] = sciany.flatMap((s) =>
    pasyLamanej(
      s.points.map((q) => naUkladLokalny(q, dom.pos, dom.rot)),
      s.thickness,
    ).map((wielokat) => zrodlo(s.id, wielokat)),
  );
  const otwory = otworyKondygnacji(dom, floorId);
  const idDrzwiDzialowych = sciany.flatMap((s) => s.doors.map((d) => d.id));
  const polaDrzwi: Zrodlo[] = [
    ...otwory.filter((o) => o.rodzaj === 'drzwi').map((o) => zrodlo(o.id, poleDrzwi(o))),
    ...drzwiDzialowe(projekt.objects, dom, floorId).flatMap((d, k) => {
      const dl = Math.hypot(d.do[0] - d.od[0], d.do[1] - d.od[1]);
      const id = idDrzwiDzialowych[k] as string;
      const u: Punkt = [(d.do[0] - d.od[0]) / dl, (d.do[1] - d.od[1]) / dl];
      const n: Punkt = [-u[1], u[0]];
      return [
        zrodlo(id, [
          dodajZ(d.od, razy(n, -PAS_DRZWI_MM)),
          dodajZ(d.do, razy(n, -PAS_DRZWI_MM)),
          dodajZ(d.do, razy(n, PAS_DRZWI_MM)),
          dodajZ(d.od, razy(n, PAS_DRZWI_MM)),
        ]),
      ];
    }),
  ];
  const polaOkien: (Zrodlo & { sill: number })[] = otwory
    .filter((o) => o.rodzaj === 'okno')
    .map((o) => ({ ...zrodlo(o.id, pas(o.od, o.do, o.doWnetrza, PAS_OKNA_MM)), sill: o.sill }));
  const rzutySchodow = (k: (typeof dom.floors)[number] | undefined): Zrodlo[] =>
    k ? k.stairs.map((s) => zrodlo(s.id, geometriaSchodow(s, k.height + k.slab).otwor)) : [];
  const schodyTu = rzutySchodow(kondygnacja);
  const schodyPod = rzutySchodow(dom.floors[i - 1]);

  /** Strefy dostępu: najbliższa przeszkoda w strefie → ile mm brakuje do odstępu (ergonomia — nie przepis). */
  const strefy = (w: Wpis): void => {
    const klucze = w.poz?.strefy;
    if (!klucze || !ergonomia) return;
    const [sx, sy] = w.m.size;
    const strefy: {
      strona: keyof typeof NAZWY_STRON;
      mm: number;
      prostokat: Wielokat;
      /** Ten sam prostokąt w układzie mebla: [u0, v0, u1, v1]. */
      lok: [number, number, number, number];
      odleglosc: (uv: Punkt) => number;
    }[] = [];
    const przod = odstepErgonomii(ergonomia, klucze.przod);
    const tyl = odstepErgonomii(ergonomia, klucze.tyl);
    const boki = odstepErgonomii(ergonomia, klucze.boki);
    if (przod)
      strefy.push({
        strona: 'przod',
        mm: przod,
        prostokat: prostokatMebla(w.m, 0, sy, sx, sy + przod),
        lok: [0, sy, sx, sy + przod],
        odleglosc: ([, v]) => v - sy,
      });
    if (tyl)
      strefy.push({
        strona: 'tyl',
        mm: tyl,
        prostokat: prostokatMebla(w.m, 0, -tyl, sx, 0),
        lok: [0, -tyl, sx, 0],
        odleglosc: ([, v]) => -v,
      });
    if (boki) {
      strefy.push({
        strona: 'boki',
        mm: boki,
        prostokat: prostokatMebla(w.m, -boki, 0, 0, sy),
        lok: [-boki, 0, 0, sy],
        odleglosc: ([u]) => -u,
      });
      strefy.push({
        strona: 'boki',
        mm: boki,
        prostokat: prostokatMebla(w.m, sx, 0, sx + boki, sy),
        lok: [sx, 0, sx + boki, sy],
        odleglosc: ([u]) => u - sx,
      });
    }
    let najgorsza:
      { brakuje: number; mm: number; strona: keyof typeof NAZWY_STRON; z?: string } | undefined;
    const lokalne = new Map<object, Punkt[]>();
    for (const z of strefy) {
      const s = { ...z, box: boxWielokata(z.prostokat) };
      let wolne = s.mm;
      let kto: string | undefined;
      const sprawdz = (czesc: Wielokat, id: string | undefined) => {
        for (const p of czesc) {
          const odl = Math.max(0, s.odleglosc(doUkladuMebla(w.m, p)));
          if (odl < wolne) {
            wolne = odl;
            kto = id;
          }
        }
      };
      const zasieg = (cz: Wielokat[], id: string | undefined) => {
        for (const c of cz) if (pole(c) > MIN_NACHODZENIE_MM2) sprawdz(c, id);
      };
      const przytnij = (zrodlo: object, obrys: Wielokat) => {
        let lok = lokalne.get(zrodlo);
        if (!lok) {
          lok = obrys.map((p) => doUkladuMebla(w.m, p));
          lokalne.set(zrodlo, lok);
        }
        const c = przytnijDoProstokata(lok, ...s.lok);
        return c.length > 0 && poleLok(c) > MIN_NACHODZENIE_MM2 ? c : undefined;
      };
      const sprawdzLok = (czesc: Punkt[], id: string) => {
        for (const p of czesc) {
          const odl = Math.max(0, s.odleglosc(p));
          if (odl < wolne) {
            wolne = odl;
            kto = id;
          }
        }
      };
      for (const inny of wpisy) {
        if (wolne <= 0) break; // nic już nie poprawi wyniku
        if (inny === w || !inny.kolizje || !inny.przeszkoda || inny.z[0] >= WYSOKOSC_STREFY_MM)
          continue;
        if (!boxyNachodza(s.box, inny.box)) continue;
        const wspolna = przytnij(inny, inny.obrys);
        if (!wspolna) continue;
        // Mebel nachodzący na właściciela to kolizja, nie przeszkoda w strefie.
        if (nachodzaSie(w, inny) && kolizjaWypuklych(w.obrys, inny.obrys).koliduje) continue;
        sprawdzLok(wspolna, inny.m.id);
      }
      for (const d of dzialowe) {
        if (wolne <= 0) break;
        if (!boxyNachodza(s.box, d.box)) continue;
        const wspolna = przytnij(d, d.wielokat);
        if (wspolna) sprawdzLok(wspolna, d.id);
      }
      if (wolne > 0 && wnetrze && !wWnetrzu(s.prostokat)) {
        zasieg(poZaWnetrzem(s.prostokat), undefined);
      }
      const brakuje = Math.round(s.mm - wolne);
      if (brakuje > 0 && (!najgorsza || brakuje > najgorsza.brakuje)) {
        najgorsza = {
          brakuje,
          mm: s.mm,
          strona: s.strona,
          ...(kto !== undefined ? { z: kto } : {}),
        };
      }
    }
    if (najgorsza) {
      dodaj(w, {
        rodzaj: 'strefa',
        ...(najgorsza.z !== undefined ? { z: najgorsza.z } : {}),
        brakujeMm: najgorsza.brakuje,
        komunikat: `Za mało miejsca ${NAZWY_STRON[najgorsza.strona]}: brakuje ${najgorsza.brakuje} mm do ${najgorsza.mm} mm (ergonomia — nie przepis)`,
      });
    }
  };

  // Mebel – mebel: rzuty nachodzą ORAZ zakresy wysokości nachodzą.
  wpisy.forEach((a, ia) => {
    for (let ib = ia + 1; ib < wpisy.length; ib++) {
      const b = wpisy[ib] as Wpis;
      if (!a.kolizje || !b.kolizje || !nachodzaSie(a, b)) continue;
      if (Math.min(a.z[1], b.z[1]) - Math.max(a.z[0], b.z[0]) <= 0) continue;
      if (kolizjaWypuklych(a.obrys, b.obrys).pole <= MIN_NACHODZENIE_MM2) continue;
      dodaj(a, { rodzaj: 'mebel', z: b.m.id, komunikat: `Mebel nachodzi na „${nazwa(b)}”` });
      dodaj(b, { rodzaj: 'mebel', z: a.m.id, komunikat: `Mebel nachodzi na „${nazwa(a)}”` });
    }
  });

  for (const w of wpisy) {
    // Poza wnętrzem (ściany zewnętrzne).
    if (
      wnetrze &&
      !wWnetrzu(w.obrys) &&
      poZaWnetrzem(w.obrys).reduce((s, c) => s + pole(c), 0) > MIN_NACHODZENIE_MM2
    ) {
      dodaj(w, {
        rodzaj: 'sciana',
        komunikat: 'Mebel wchodzi w ścianę zewnętrzną albo wystaje poza wnętrze domu',
      });
    }
    for (const s of dzialowe) {
      if (!boxyNachodza(w.box, s.box)) continue;
      if (kolizjaWypuklych(w.obrys, s.wielokat).pole > MIN_NACHODZENIE_MM2) {
        dodaj(w, { rodzaj: 'dzialowa', z: s.id, komunikat: 'Mebel wchodzi w ścianę działową' });
        break;
      }
    }
    for (const d of polaDrzwi) {
      if (!boxyNachodza(w.box, d.box)) continue;
      if (kolizjaWypuklych(w.obrys, d.wielokat).pole > MIN_NACHODZENIE_MM2) {
        dodaj(w, { rodzaj: 'drzwi', z: d.id, komunikat: 'Mebel zastawia pole otwierania drzwi' });
        break;
      }
    }
    for (const o of polaOkien) {
      if (!boxyNachodza(w.box, o.box)) continue;
      if (w.z[1] > o.sill && kolizjaWypuklych(w.obrys, o.wielokat).pole > MIN_NACHODZENIE_MM2) {
        dodaj(w, {
          rodzaj: 'okno',
          z: o.id,
          komunikat: 'Mebel zasłania okno (jest wyższy niż parapet)',
        });
        break;
      }
    }
    for (const s of schodyTu) {
      if (!boxyNachodza(w.box, s.box)) continue;
      if (nachodzenie(w.obrys, s.wielokat) > MIN_NACHODZENIE_MM2) {
        dodaj(w, { rodzaj: 'schody', z: s.id, komunikat: 'Mebel stoi na schodach' });
        break;
      }
    }
    for (const s of schodyPod) {
      if (!boxyNachodza(w.box, s.box)) continue;
      if (nachodzenie(w.obrys, s.wielokat) > MIN_NACHODZENIE_MM2) {
        dodaj(w, {
          rodzaj: 'otwor-stropu',
          z: s.id,
          komunikat: 'Mebel stoi nad otworem w stropie (schody z niższej kondygnacji)',
        });
        break;
      }
    }
    if (ergonomia) strefy(w);
    if (!w.poz) {
      dodaj(w, { rodzaj: 'nieznany', komunikat: `Brak mebla „${w.m.catalogId}” w katalogu` });
    } else {
      const pok = pomieszczenieDlaMebla(pomieszczenia, w.m);
      const funkcja = pok?.nadpisanie?.use;
      if (pok && funkcja && !w.poz.pomieszczenia.includes(funkcja)) {
        dodaj(w, {
          rodzaj: 'pomieszczenie',
          komunikat: `Zwykle nie stawia się tego w pomieszczeniu „${pok.nazwa}” (wskazówka, nie zakaz)`,
        });
      }
    }
  }

  return wpisy.flatMap((w) =>
    [...(wynik.get(w.m.id) as OstrzezenieMebla[])].sort(
      (x, y) => KOLEJNOSC.indexOf(x.rodzaj) - KOLEJNOSC.indexOf(y.rodzaj),
    ),
  );
}

function nazwa(w: Wpis): string {
  return w.poz?.nazwa ?? w.m.catalogId;
}

/**
 * Pomieszczenie zawierające środek rzutu mebla (poza otworami pomieszczenia); undefined, gdy
 * środek leży poza pomieszczeniami (np. na ścianie).
 */
export function pomieszczenieDlaMebla(
  pomieszczenia: PomieszczeniaKondygnacji,
  mebel: Pick<Mebel, 'pos' | 'rot' | 'size'>,
): PomieszczenieKondygnacji | undefined {
  const srodek = srodekMebla(mebel);
  return pomieszczenia.pomieszczenia.find(
    (p) =>
      polozeniePunktu(srodek, p.wielokat) !== 'na-zewnatrz' &&
      p.otwory.every((o) => polozeniePunktu(srodek, o) === 'na-zewnatrz'),
  );
}

/** Pomieszczenie mebla `mebelId` na kondygnacji `floorId` domu `domId`. */
export function pomieszczenieMebla(
  projekt: Projekt,
  domId: string,
  floorId: string,
  mebelId: string,
): PomieszczenieKondygnacji | undefined {
  const dom = projekt.objects.find((o) => o.id === domId);
  const mebel =
    dom?.type === 'house'
      ? dom.floors.find((f) => f.id === floorId)?.furniture.find((m) => m.id === mebelId)
      : undefined;
  return mebel
    ? pomieszczenieDlaMebla(pomieszczeniaKondygnacji(projekt, domId, floorId), mebel)
    : undefined;
}

/** Pamięć: dom (obiekt Immera) → kondygnacja → zależności i wynik. */
const cache = new WeakMap<
  Dom,
  Map<
    string,
    {
      sciany: readonly Sciana[];
      katalog: KatalogMebli;
      ergonomia: ErgonomiaMebli | undefined;
      wynik: OstrzezenieMebla[];
    }
  >
>();

/**
 * Ostrzeżenia mebli kondygnacji `floorId` domu `domId` (ADR-040): kolizja z innym meblem (rzut
 * i wysokość), ścianą zewnętrzną / działową, polem drzwi, oknem, schodami, otworem w stropie,
 * strefą dostępu (`brakujeMm`), nieznany `catalogId`, funkcja pomieszczenia. Pamięć podręczna
 * per (dom, kondygnacja) z zależnościami: ściany działowe, katalog, ergonomia (te same referencje
 * = ten sam wynik). Pusta lista, gdy brak domu / kondygnacji.
 */
export function ostrzezeniaMebli(
  projekt: Projekt,
  domId: string,
  floorId: string,
  katalog: KatalogMebli,
  ergonomia?: ErgonomiaMebli,
): OstrzezenieMebla[] {
  const dom = projekt.objects.find((o) => o.id === domId);
  if (dom?.type !== 'house') return [];
  const sciany = scianyKondygnacji(projekt.objects, floorId);
  let wpisy = cache.get(dom);
  if (!wpisy) {
    wpisy = new Map();
    cache.set(dom, wpisy);
  }
  const stary = wpisy.get(floorId);
  if (
    stary &&
    stary.katalog === katalog &&
    stary.ergonomia === ergonomia &&
    stary.sciany.length === sciany.length &&
    stary.sciany.every((s, k) => s === sciany[k])
  ) {
    return stary.wynik;
  }
  const wynik = obliczOstrzezenia(projekt, dom, floorId, sciany, katalog, ergonomia);
  wpisy.set(floorId, { sciany, katalog, ergonomia, wynik });
  return wynik;
}

export interface PozycjaZestawienia {
  catalogId: string;
  /** Nazwa z katalogu; dla nieznanego — `catalogId`. */
  nazwa: string;
  /** Grupa z katalogu; `nieznana` dla pozycji spoza katalogu. */
  grupa: PozycjaMebla['grupa'] | 'nieznana';
  liczba: number;
  /** Nazwy pomieszczeń, w których stoją (bez powtórzeń, alfabetycznie); meble poza pomieszczeniem nie dodają nazwy. */
  pomieszczenia: string[];
}

/**
 * Zestawienie mebli całego projektu po `catalogId` (pod przedmiar, etap 17): liczba sztuk,
 * grupa i pomieszczenia. Posortowane po `catalogId`.
 */
export function zestawienieMebli(projekt: Projekt, katalog: KatalogMebli): PozycjaZestawienia[] {
  const wpisy = new Map<string, { liczba: number; pomieszczenia: Set<string> }>();
  for (const dom of projekt.objects) {
    if (dom.type !== 'house') continue;
    for (const k of dom.floors) {
      if (k.furniture.length === 0) continue;
      const pomieszczenia = pomieszczeniaKondygnacji(projekt, dom.id, k.id);
      for (const m of k.furniture) {
        const w = wpisy.get(m.catalogId) ?? { liczba: 0, pomieszczenia: new Set<string>() };
        w.liczba++;
        const pok = pomieszczenieDlaMebla(pomieszczenia, m);
        if (pok) w.pomieszczenia.add(pok.nazwa);
        wpisy.set(m.catalogId, w);
      }
    }
  }
  return [...wpisy.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([catalogId, w]) => {
      const poz = katalog.pozycje.find((p) => p.id === catalogId);
      return {
        catalogId,
        nazwa: poz?.nazwa ?? catalogId,
        grupa: poz?.grupa ?? 'nieznana',
        liczba: w.liczba,
        pomieszczenia: [...w.pomieszczenia].sort((a, b) => a.localeCompare(b, 'pl')),
      };
    });
}
