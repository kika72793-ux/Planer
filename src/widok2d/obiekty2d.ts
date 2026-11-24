import { odlegloscPunktOdcinek, type Punkt } from '@/geometria/odcinki';
import { polozeniePunktu } from '@/geometria/wielokat';
import { obrysOkapu, polacieDachu } from '@/projekt/dach';
import {
  jestBudynkiem,
  liniaOgrodzenia,
  maDach,
  maPolozenie,
  NAZWA_TYPU,
  pienDrzewa,
  rzutObiektu,
  srodekObiektu,
  type ObiektTypu,
  type TypObiektu,
} from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { parterKondygnacji } from '@/projekt/kondygnacje';
import { czyObrysProstokatny } from '@/projekt/obrys';
import { scianyDomu } from '@/projekt/sciany';
import { drzwiScianyDzialowej, kawalkiScianyDzialowej, pasSciany } from '@/projekt/scianyDzialowe';
import { miejsceEtykiety } from './etykieta';

/**
 * Obiekty na rzucie (E2-04): co narysować dla każdego obiektu — w mm świata (układ działki).
 * Rzut.tsx przelicza to na ekran i przycina do widoku. Moduł nie zna Reacta.
 */

export interface OdcinekRysunku {
  od: Punkt;
  do: Punkt;
}

/** Łuk skrzydła drzwi: zawias w `srodek`, skrzydło od `od` (zamknięte) do `do` (otwarte). */
export interface LukDrzwi {
  srodek: Punkt;
  od: Punkt;
  do: Punkt;
  promien: number;
  /** Kierunek łuku w SVG; brak — 1 (zawias na początku, skrzydło w lewo od osi). */
  sweep?: 0 | 1;
}

export interface RysunekObiektu {
  id: string;
  typ: TypObiektu;
  /** Obrys (wielokąt zamknięty) — null dla ogrodzenia. */
  obrys: Punkt[] | null;
  /** Linia ogrodzenia (łamana otwarta) — null dla pozostałych. */
  linia: Punkt[] | null;
  /** Obrys okapu (linia przerywana) — gdy dach wystaje poza ściany. */
  okap: Punkt[] | null;
  /** Połacie dachu (linie kalenicy i naroży). */
  polacie: Punkt[][];
  /** Okna i drzwi na ścianach, bramy i furtki w ogrodzeniu. */
  okna: OdcinekRysunku[];
  drzwi: OdcinekRysunku[];
  bramy: OdcinekRysunku[];
  /** Symbol instalacji: studnia (koło z krzyżem), szambo/oczyszczalnia (koło lub prostokąt z literą). */
  symbol: { rodzaj: 'studnia' | 'szambo' | 'oczyszczalnia'; srodek: Punkt } | null;
  /**
   * Ściana działowa: pasy o grubości ściany (wielokąty zamknięte, od terenu — bez przerw na
   * drzwi) i łuki skrzydeł drzwi; puste dla pozostałych.
   */
  pasy: Punkt[][];
  luki: LukDrzwi[];
  /** Pień drzewa (koło u środka korony, ADR-023) — null dla pozostałych, także dla krzewu. */
  pien: { srodek: Punkt; srednica: number } | null;
  /** Promienie korony drzewa iglastego (od pnia ku brzegowi korony); puste dla pozostałych. */
  promienie: OdcinekRysunku[];
  /** Etykieta i jej położenie (środek obiektu; dla ogrodzenia — środek pierwszego odcinka). */
  etykieta: string;
  pozycjaEtykiety: Punkt;
  /**
   * Średnica największego koła w obrysie przy etykiecie (mm) — tylko dla obrysu wielokątnego
   * (E2-11); null — wystarczy krótszy bok `size`.
   */
  miejsceEtykiety: number | null;
}

/**
 * Wygląd typów: wypełnienie, obrys i kreska (klasy Tailwind dla SVG na tokenach rzutu
 * `--color-rzut-*` z `app/style.css`, osobne wartości w motywie jasnym i ciemnym — E9-11b).
 * Każdy typ ma inne wypełnienie i inną parę wypełnienie/obrys; zadaszenia, nawierzchnie i
 * ogrodzenie mają też własny wzór kreski (ogrodzenie różni się od granicy działki wzorem, nie
 * tylko kolorem), instalacje — symbol. Budynki (dom, garaż, gospodarczy) rozróżnia kolor i
 * etykieta. Eksport PDF (druk) tych kolorów nie używa — rysuje w skali szarości.
 */
export const WYGLAD: Readonly<
  Record<TypObiektu, { wypelnienie: string; obrys: string; kreska?: string }>
> = {
  house: { wypelnienie: 'fill-rzut-dom', obrys: 'stroke-rzut-dom-obrys' },
  garage: { wypelnienie: 'fill-rzut-garaz', obrys: 'stroke-rzut-garaz-obrys' },
  outbuilding: { wypelnienie: 'fill-rzut-gospodarczy', obrys: 'stroke-rzut-gospodarczy-obrys' },
  carport: { wypelnienie: 'fill-rzut-wiata', obrys: 'stroke-rzut-wiata-obrys', kreska: '6 3' },
  gazebo: { wypelnienie: 'fill-rzut-altana', obrys: 'stroke-rzut-altana-obrys', kreska: '2 3' },
  terrace: { wypelnienie: 'fill-rzut-taras', obrys: 'stroke-rzut-taras-obrys', kreska: '8 2 2 2' },
  driveway: { wypelnienie: 'fill-rzut-dojazd', obrys: 'stroke-rzut-dojazd-obrys', kreska: '1 3' },
  parking: { wypelnienie: 'fill-rzut-parking', obrys: 'stroke-rzut-parking-obrys', kreska: '10 4' },
  septic: { wypelnienie: 'fill-rzut-szambo', obrys: 'stroke-rzut-szambo-obrys' },
  well: { wypelnienie: 'fill-rzut-studnia', obrys: 'stroke-rzut-studnia-obrys' },
  // Zieleń (E3-03, ADR-023): korona to koło; drzewo ma pień (i promienie, gdy iglaste),
  // krzew — przerywaną kreskę obrysu i brak pnia.
  tree: { wypelnienie: 'fill-rzut-drzewo', obrys: 'stroke-rzut-drzewo-obrys' },
  shrub: { wypelnienie: 'fill-rzut-krzew', obrys: 'stroke-rzut-krzew-obrys', kreska: '3 2' },
  fence: { wypelnienie: 'fill-none', obrys: 'stroke-rzut-ogrodzenie-obrys', kreska: '12 3 2 3' },
  // Ściana działowa (E8-01): pełny pas o grubości ściany, przerwy na drzwi.
  partition: { wypelnienie: 'fill-rzut-dzialowa', obrys: 'stroke-rzut-dzialowa-obrys' },
};

const srodekOdcinka = (a: Punkt, b: Punkt): Punkt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

/** Punkt w odległości `t` (mm) wzdłuż łamanej. */
export function punktNaLinii(linia: readonly Punkt[], t: number): Punkt {
  let reszta = t;
  for (let i = 1; i < linia.length; i++) {
    const a = linia[i - 1] as Punkt;
    const b = linia[i] as Punkt;
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (reszta <= d || i === linia.length - 1) {
      const u = d === 0 ? 0 : Math.min(reszta, d) / d;
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    }
    reszta -= d;
  }
  return (linia[0] as Punkt) ?? [0, 0];
}

/** Wymiar odcinka łamanej: środek odcinka (mm), długość (mm) i kierunek (jednostkowy). */
export interface DlugoscOdcinka {
  srodek: Punkt;
  dlugosc: number;
  kierunek: Punkt;
}

/** Długości kolejnych odcinków łamanej (ściana działowa, ogrodzenie) — do opisu na rzucie. */
export function dlugosciOdcinkow(linia: readonly Punkt[]): DlugoscOdcinka[] {
  return linia.slice(1).map((q, i) => {
    const p = linia[i] as Punkt;
    const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return {
      srodek: srodekOdcinka(p, q),
      dlugosc,
      kierunek: [(q[0] - p[0]) / dlugosc, (q[1] - p[1]) / dlugosc],
    };
  });
}

/** Łuk drzwi: zawias na początku przerwy, skrzydło otwarte o 90° w lewo od osi. */
function lukDrzwi({ od, do: d }: OdcinekRysunku): LukDrzwi {
  const promien = Math.hypot(d[0] - od[0], d[1] - od[1]);
  const u: Punkt = [(d[0] - od[0]) / promien, (d[1] - od[1]) / promien];
  return { srodek: od, od: d, do: [od[0] - u[1] * promien, od[1] + u[0] * promien], promien };
}

/**
 * Łuk skrzydła z jawnym kierunkiem (E13-03a): zawias w `h`, skrzydło zamknięte kończy się
 * w `wolny`, a otwarte leży o 90° od osi w stronę `normalna` (jednostkowa, w mm świata).
 */
function lukSkrzydla(h: Punkt, wolny: Punkt, normalna: Punkt): LukDrzwi {
  const promien = Math.hypot(wolny[0] - h[0], wolny[1] - h[1]);
  const otwarte: Punkt = [h[0] + normalna[0] * promien, h[1] + normalna[1] * promien];
  const iloczyn = (wolny[0] - h[0]) * (otwarte[1] - h[1]) - (wolny[1] - h[1]) * (otwarte[0] - h[0]);
  return {
    srodek: h,
    od: wolny,
    do: otwarte,
    promien,
    ...(iloczyn > 0 ? {} : { sweep: 0 as const }),
  };
}

/**
 * Łuki drzwi ściany działowej: drzwi ze skrzydłem (`hinge` + `swing`) wg zawiasów i strony
 * (lewo/prawo względem kierunku łamanej), drzwi bez nich — jak dotąd (zawias na początku, w lewo).
 */
function lukiScianyDzialowej(o: ObiektTypu<'partition'>): LukDrzwi[] {
  const luki: LukDrzwi[] = [];
  let poczatek = 0;
  for (let i = 0; i + 1 < o.points.length; i++) {
    const p = o.points[i] as Punkt;
    const q = o.points[i + 1] as Punkt;
    const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: Punkt = [(q[0] - p[0]) / dlugosc, (q[1] - p[1]) / dlugosc];
    const na = (t: number): Punkt => [p[0] + u[0] * t, p[1] + u[1] * t];
    const drzwi = o.doors
      .filter((d) => d.at + d.width / 2 >= poczatek && d.at + d.width / 2 <= poczatek + dlugosc)
      .map((d) => ({
        d,
        a: Math.max(0, d.at - poczatek),
        b: Math.min(dlugosc, d.at + d.width - poczatek),
      }))
      .filter((x) => x.b - x.a > 0)
      .sort((x, y) => x.a - y.a);
    for (const { d, a, b } of drzwi) {
      const [od, doP] = [na(a), na(b)];
      if (d.hinge === undefined || d.swing === undefined) {
        luki.push(lukDrzwi({ od, do: doP }));
        continue;
      }
      const lewo: Punkt = [-u[1], u[0]];
      const n: Punkt = d.swing === 'left' ? lewo : [-lewo[0], -lewo[1]];
      luki.push(d.hinge === 'start' ? lukSkrzydla(od, doP, n) : lukSkrzydla(doP, od, n));
    }
    poczatek += dlugosc;
  }
  return luki;
}

const LICZBA_PROMIENI = 8;

/** Promienie korony iglastej: od 30% do 85% promienia, równomiernie, niezależnie od obrotu. */
function promieniePodKorona(srodek: Punkt, r: number): OdcinekRysunku[] {
  return Array.from({ length: LICZBA_PROMIENI }, (_, i) => {
    const t = (2 * Math.PI * i) / LICZBA_PROMIENI;
    const [c, s] = [Math.cos(t), Math.sin(t)];
    return {
      od: [srodek[0] + 0.3 * r * c, srodek[1] + 0.3 * r * s] as Punkt,
      do: [srodek[0] + 0.85 * r * c, srodek[1] + 0.85 * r * s] as Punkt,
    };
  });
}

/** Czy otwór (`floor`; brak = parter) jest na pokazywanej kondygnacji domu (null — wszystkie). */
function naKondygnacji(o: Obiekt, floor: string | undefined, kondygnacja: string | null): boolean {
  if (kondygnacja === null || o.type !== 'house') return true;
  return (floor ?? parterKondygnacji(o)?.id) === kondygnacja;
}

/** Co narysować dla obiektu (w mm świata); `kondygnacja` — pokazywana kondygnacja domu. */
export function rysunekObiektu(o: Obiekt, kondygnacja: string | null = null): RysunekObiektu {
  const etykieta = NAZWA_TYPU[o.type];
  if (!maPolozenie(o)) {
    const linia = liniaOgrodzenia(o);
    const sciana = o.type === 'partition';
    const drzwi = sciana ? drzwiScianyDzialowej(o) : [];
    return {
      id: o.id,
      typ: o.type,
      obrys: null,
      linia,
      okap: null,
      polacie: [],
      okna: [],
      drzwi,
      bramy: sciana
        ? []
        : o.gates.map((b) => ({
            od: punktNaLinii(linia, b.at),
            do: punktNaLinii(linia, b.at + b.width),
          })),
      pasy: sciana
        ? kawalkiScianyDzialowej(o)
            .filter((k) => !k.nadproze)
            .map((k) => pasSciany(k.od, k.do, o.thickness))
        : [],
      luki: sciana ? lukiScianyDzialowej(o) : [],
      symbol: null,
      pien: null,
      promienie: [],
      etykieta,
      pozycjaEtykiety: srodekOdcinka(linia[0] as Punkt, linia[1] as Punkt),
      miejsceEtykiety: null,
    };
  }
  const obrys = rzutObiektu(o);
  const okap = maDach(o) && o.roof.overhang > 0 ? obrysOkapu(o) : null;
  const polacie =
    maDach(o) && o.roof.type !== 'flat' ? polacieDachu(o).map((p) => p.naDzialce) : [];
  // Drzwi zewnętrzne ze skrzydłem (`hinge` + `swing`): do środka = przeciw normalnej zewnętrznej.
  const luki: LukDrzwi[] = jestBudynkiem(o)
    ? scianyDomu(o).flatMap((s) =>
        s.otwory
          .filter(
            (x) =>
              x.otwor.kind === 'door' &&
              x.otwor.hinge !== undefined &&
              x.otwor.swing !== undefined &&
              naKondygnacji(o, x.otwor.floor, kondygnacja),
          )
          .map((x) => {
            const n: Punkt =
              x.otwor.swing === 'out' ? s.normalna : [-s.normalna[0], -s.normalna[1]];
            return x.otwor.hinge === 'start'
              ? lukSkrzydla(x.od, x.do, n)
              : lukSkrzydla(x.do, x.od, n);
          }),
      )
    : [];
  const otwory = jestBudynkiem(o)
    ? scianyDomu(o).flatMap((s) =>
        s.otwory
          .filter((x) => naKondygnacji(o, x.otwor.floor, kondygnacja))
          .map((x) => ({ rodzaj: x.otwor.kind, od: x.od, do: x.do })),
      )
    : [];
  // Obrys wklęsły: środek obwiedni bywa w wycięciu — etykieta w biegunie niedostępności.
  const wielokatny = jestBudynkiem(o) && !czyObrysProstokatny(o);
  const miejsce = wielokatny ? miejsceEtykiety(obrys) : null;
  const srodek = srodekObiektu(o);
  const symbol =
    o.type === 'well'
      ? { rodzaj: 'studnia' as const, srodek }
      : o.type === 'septic'
        ? { rodzaj: o.kind === 'tank' ? ('szambo' as const) : ('oczyszczalnia' as const), srodek }
        : null;
  const pien = o.type === 'tree' ? pienDrzewa(o) : null;
  const promienie =
    o.type === 'tree' && o.kind === 'conifer' ? promieniePodKorona(srodek, o.size[0] / 2) : [];
  return {
    id: o.id,
    typ: o.type,
    obrys,
    linia: null,
    okap,
    polacie,
    okna: otwory.filter((x) => x.rodzaj === 'window').map(({ od, do: d }) => ({ od, do: d })),
    drzwi: otwory.filter((x) => x.rodzaj === 'door').map(({ od, do: d }) => ({ od, do: d })),
    bramy: [],
    pasy: [],
    luki,
    symbol,
    pien,
    promienie,
    etykieta,
    pozycjaEtykiety: miejsce ? miejsce.punkt : srodek,
    miejsceEtykiety: miejsce ? 2 * miejsce.promien : null,
  };
}

function bliskoLamanej(p: Punkt, linia: readonly Punkt[], tolerancja: number): boolean {
  for (let j = 0; j + 1 < linia.length; j++) {
    if (odlegloscPunktOdcinek(p, linia[j] as Punkt, linia[j + 1] as Punkt) <= tolerancja) {
      return true;
    }
  }
  return false;
}

/**
 * Obiekt pod punktem (mm świata) — najwyżej położony, czyli ostatni na liście (rysowany na
 * wierzchu). Wielokąt: punkt wewnątrz lub na brzegu albo bliżej brzegu niż `tolerancja`;
 * ogrodzenie: bliżej linii niż `tolerancja` (mm, zwykle kilka pikseli ekranu).
 */
export function obiektPodPunktem(
  obiekty: readonly Obiekt[],
  p: Punkt,
  tolerancja: number,
): string | null {
  for (let i = obiekty.length - 1; i >= 0; i--) {
    const o = obiekty[i] as Obiekt;
    const blisko = (linia: readonly Punkt[], zamknieta: boolean) => {
      const n = linia.length;
      for (let j = 0; j < (zamknieta ? n : n - 1); j++) {
        const a = linia[j] as Punkt;
        const b = linia[(j + 1) % n] as Punkt;
        if (odlegloscPunktOdcinek(p, a, b) <= tolerancja) return true;
      }
      return false;
    };
    if (!maPolozenie(o)) {
      // Ściana działowa jest gruba — trafienie w cały pas, nie tylko w oś.
      const zapas = o.type === 'partition' ? o.thickness / 2 : 0;
      if (bliskoLamanej(p, liniaOgrodzenia(o), tolerancja + zapas)) return o.id;
      continue;
    }
    const obrys = rzutObiektu(o);
    if (polozeniePunktu(p, obrys) !== 'na-zewnatrz' || blisko(obrys, true)) return o.id;
  }
  return null;
}

/**
 * Ściana budynku pod punktem (mm świata) w promieniu `tolerancja` (E2-08, ADR-020): numer
 * boku obrysu i odległość rzutu punktu od początku ściany wzdłuż niej (jak `at` otworu);
 * null — za daleko.
 */
export function scianaPodPunktem(
  b: Parameters<typeof scianyDomu>[0],
  p: Punkt,
  tolerancja: number,
): { bok: number; t: number } | null {
  let trafiona: { bok: number; t: number; d: number } | null = null;
  for (const s of scianyDomu(b)) {
    const dx = s.do[0] - s.od[0];
    const dy = s.do[1] - s.od[1];
    const u = Math.max(
      0,
      Math.min(1, ((p[0] - s.od[0]) * dx + (p[1] - s.od[1]) * dy) / (dx * dx + dy * dy)),
    );
    const d = Math.hypot(s.od[0] + dx * u - p[0], s.od[1] + dy * u - p[1]);
    if (d <= tolerancja && (!trafiona || d < trafiona.d))
      trafiona = { bok: s.bok, t: u * s.dlugosc, d };
  }
  return trafiona && { bok: trafiona.bok, t: trafiona.t };
}
