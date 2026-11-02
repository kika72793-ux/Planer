import type { Punkt } from '@/geometria/odcinki';
import { czyWielokatWWielokacie, odsunWielokat } from '@/geometria/wielokat';
import {
  GRUBOSC_DACHU,
  polacieDachu,
  wysokoscDachu,
  wysokoscPolaci,
  type PolacDachu,
} from '@/projekt/dach';
import type { Budynek } from '@/projekt/obiekty';
import { czyObrysProstokatny, obrysLokalny } from '@/projekt/obrys';
import { normalnaBoku } from '@/projekt/sciany';
import type { Mm } from '@/wspolne/jednostki';
import { otworyPrzelotowe } from './budynki';
import { KOLORY_LINIOWE } from './materialy';
import type { BudowniczySiatki, V3 } from './siatka';
import {
  naWysokosc,
  prostopadloscian,
  razy,
  rura,
  rynna,
  type ParametryRynny,
} from './szczegolyBryly';

/**
 * Szczegóły dachu (E9-10): rynny półokrągłe wzdłuż okapów, rury spustowe przy narożnikach ścian, pas
 * podokapowy (obróbka blacharska na czole i krawędzi pokrycia), gąsiory na kalenicy i narożach oraz komin.
 * Wszystko w części `szczegoly`, w mm w układzie lokalnym budynku; elementy wystają poza rzut i ponad
 * pokrycie, więc nie wchodzą do obwiedni obiektu (`obwiedniaBryly`). Czysty: bez Reacta i Three.js.
 */

/** Rynna: promień łuku, odstęp od czoła, zawieszenie pod krawędzią pokrycia (mm). */
export const PROMIEN_RYNNY: Mm = 55;
const ODSTEP_RYNNY: Mm = 12;
const ZAWIESZENIE_RYNNY: Mm = 15;
/** Rura spustowa: promień opisany na sześciokącie, odstęp od ściany (mm). */
export const PROMIEN_RURY: Mm = 45;
const ODSTEP_RURY: Mm = 25;
/** Rura stoi przed ścianą w tej odległości od narożnika (do osi, mm). */
const ODSTEP_RURY_OD_NAROZA: Mm = PROMIEN_RURY + 40;
/** Rynny niżej niż to (dla bardzo stromych dachów z okapem blisko ziemi) pomijamy (mm). */
const NAJNIZSZA_RYNNA: Mm = 600;
/** Pas podokapowy: odstęp od czoła i zasięg na pokrycie (mm). */
const GRUBOSC_OBROBKI: Mm = 8;
const ZASIEG_OBROBKI: Mm = 100;
/** Gąsior: połowa szerokości podstawy i wysokość nad pokryciem (mm). */
const POLOWA_GASIORA: Mm = 110;
const WYSOKOSC_GASIORA: Mm = 70;

const RYNNA = KOLORY_LINIOWE.rynna;

/**
 * Obrys okapu w układzie lokalnym budynku (jak w `projekt/dach.ts`: prostokąt `size` odsunięty o okap
 * albo obrys odsunięty o okap; bok k okapu odpowiada ścianie k). Test pilnuje zgodności z `obrysOkapu`.
 */
export function okapLokalnie(b: Budynek): Punkt[] {
  const o = b.roof.overhang;
  if (czyObrysProstokatny(b)) {
    return [
      [0 - o, 0 - o],
      [b.size[0] + o, 0 - o],
      [b.size[0] + o, b.size[1] + o],
      [0 - o, b.size[1] + o],
    ];
  }
  const obrys = obrysLokalny(b);
  return o === 0 ? obrys : odsunWielokat(obrys, o);
}

const jednostkowy = (p: Punkt, q: Punkt): Punkt => {
  const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
  return [(q[0] - p[0]) / d, (q[1] - p[1]) / d];
};

export interface LiczbyDachu {
  rynny: number;
  rury: number;
  obrobki: number;
  gasiory: number;
}

/** Spust rury pod rynną: ile pionowo schodzi poniżej spodu okapu, zanim skręci do ściany (mm). */
const ZEJSCIE_POD_PODBITKE: Mm = 120;
/** Najniżej, na jakiej wysokości może kończyć się kolanko rury (mm) — niżej brak miejsca na pion. */
const NAJNIZSZE_KOLANKO: Mm = 300;

/**
 * Rura spustowa przy końcu ściany `bok` (albo początku): pion spod rynny (`punktRynny`) poniżej podbitki,
 * kolanko 45° do ściany i pion do ziemi. false — brak miejsca (otwór przy narożniku, za niski okap).
 */
function rurySpustowa(
  bld: BudowniczySiatki,
  b: Budynek,
  bok: number,
  koniec: 'koniec' | 'poczatek',
  punktRynny: Punkt,
  zDolRynny: number,
  zSpodu: number,
): boolean {
  const obrys = obrysLokalny(b);
  const p = obrys[bok] as Punkt;
  const q = obrys[(bok + 1) % obrys.length] as Punkt;
  const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const u = jednostkowy(p, q);
  const n: Punkt = [u[1], -u[0]];
  const zajete = (s0: number, s1: number) =>
    otworyPrzelotowe(b).some((o) => o.bok === bok && o.b > s0 && o.a < s1);
  const s = koniec === 'koniec' ? dlugosc - ODSTEP_RURY_OD_NAROZA : ODSTEP_RURY_OD_NAROZA;
  if (zajete(s - PROMIEN_RURY - 60, s + PROMIEN_RURY + 60)) return false;
  const odLica = PROMIEN_RURY + ODSTEP_RURY;
  const naScianie: Punkt = [p[0] + u[0] * s + n[0] * odLica, p[1] + u[1] * s + n[1] * odLica];
  const poziomo = Math.hypot(naScianie[0] - punktRynny[0], naScianie[1] - punktRynny[1]);
  const kolanko = poziomo >= 40;
  const zZejscia = zSpodu - ZEJSCIE_POD_PODBITKE;
  const zKolanka = kolanko ? zZejscia - poziomo : zZejscia;
  if (zKolanka < NAJNIZSZE_KOLANKO) return false;
  const kolor = KOLORY_LINIOWE.rynna;
  if (kolanko) {
    rura(
      bld,
      kolor,
      naWysokosc(punktRynny, zDolRynny + 15),
      naWysokosc(punktRynny, zZejscia),
      PROMIEN_RURY,
      6,
    );
    rura(
      bld,
      kolor,
      naWysokosc(punktRynny, zZejscia),
      naWysokosc(naScianie, zKolanka),
      PROMIEN_RURY,
      6,
    );
  } else {
    rura(
      bld,
      kolor,
      naWysokosc(naScianie, zDolRynny + 15),
      naWysokosc(naScianie, zKolanka),
      PROMIEN_RURY,
      6,
    );
  }
  rura(bld, kolor, naWysokosc(naScianie, zKolanka), naWysokosc(naScianie, 0), PROMIEN_RURY, 6, {
    denka: { b: true },
  });
  return true;
}

/** Rynna, pas podokapowy i rura spustowa wzdłuż okapu połaci. */
function okap(bld: BudowniczySiatki, b: Budynek, polac: PolacDachu, wynik: LiczbyDachu): void {
  // Dach płaski nie dochodzi tu (patrz `dodajRynnyIObrobki`), więc każda połać ma spadek.
  const k = polac.spadek as number;
  const okapy = okapLokalnie(b);
  const p = okapy[k] as Punkt;
  const q = okapy[(k + 1) % okapy.length] as Punkt;
  const u = jednostkowy(p, q);
  const n: Punkt = [u[1], -u[0]];
  const spod = wysokoscPolaci(b, polac, p);
  const gora = spod + GRUBOSC_DACHU;
  const par: ParametryRynny = {
    promien: PROMIEN_RYNNY,
    wysuniecie: PROMIEN_RYNNY + ODSTEP_RYNNY,
    zSrodka: gora - ZAWIESZENIE_RYNNY,
  };
  const dolRynny = par.zSrodka - par.promien;
  if (dolRynny < NAJNIZSZA_RYNNA) return;
  rynna(bld, RYNNA, p, q, n, par);
  wynik.rynny++;

  // Pas podokapowy: osłona czoła i pas blachy na pokryciu (przy dachu czterospadowym z przycięciem na
  // narożach, gdzie sąsiednia połać ma inną płaszczyznę).
  const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const przyciecie = b.roof.type === 'hip' ? ZASIEG_OBROBKI : 0;
  const wzdluz = (d: number): Punkt => [p[0] + u[0] * d, p[1] + u[1] * d];
  const poOdLica = (x: Punkt, odLica: number): Punkt => [
    x[0] + n[0] * odLica,
    x[1] + n[1] * odLica,
  ];
  const czolo = (d: number, h: number): V3 => naWysokosc(poOdLica(wzdluz(d), GRUBOSC_OBROBKI), h);
  bld.czworokat(
    'szczegoly',
    czolo(0, spod + 40),
    czolo(dl, spod + 40),
    czolo(dl, gora + GRUBOSC_OBROBKI),
    czolo(0, gora + GRUBOSC_OBROBKI),
    RYNNA,
    [n[0], n[1], 0],
  );
  if (dl - 2 * przyciecie > 0) {
    const nad = (d: number, odLica: number): V3 => {
      const x = poOdLica(wzdluz(d), odLica);
      const h =
        odLica >= 0
          ? gora + GRUBOSC_OBROBKI
          : wysokoscPolaci(b, polac, x) + GRUBOSC_DACHU + GRUBOSC_OBROBKI;
      return naWysokosc(x, h);
    };
    bld.czworokat(
      'szczegoly',
      nad(przyciecie, GRUBOSC_OBROBKI),
      nad(dl - przyciecie, GRUBOSC_OBROBKI),
      nad(dl - przyciecie, -ZASIEG_OBROBKI),
      nad(przyciecie, -ZASIEG_OBROBKI),
      RYNNA,
      [0, 0, 1],
    );
  }
  wynik.obrobki++;

  // Rura spustowa przy końcu ściany k (gdy tam otwór — przy początku); punkt pod rynną na jej końcu.
  const odRynny = (d: number): Punkt => [
    p[0] + u[0] * d + n[0] * par.wysuniecie,
    p[1] + u[1] * d + n[1] * par.wysuniecie,
  ];
  const spusty: ['koniec' | 'poczatek', Punkt][] = [
    ['koniec', odRynny(dl - 70)],
    ['poczatek', odRynny(70)],
  ];
  for (const [koniec, punkt] of spusty) {
    if (rurySpustowa(bld, b, k, koniec, punkt, dolRynny, spod)) {
      wynik.rury++;
      break;
    }
  }
}

const rowne = (a: Punkt, c: Punkt) => Math.abs(a[0] - c[0]) < 1e-6 && Math.abs(a[1] - c[1]) < 1e-6;

/** Gąsior: trójkątny pas na krawędzi wspólnej dwóch połaci (kalenica, naroże), od `p` do `q`. */
function gasior(bld: BudowniczySiatki, b: Budynek, p0: Punkt, q0: Punkt): boolean {
  const wierzch = (x: Punkt) => wysokoscDachu(b, x) + GRUBOSC_DACHU;
  let p = p0;
  let q = q0;
  const u = jednostkowy(p, q);
  const dl = Math.hypot(q[0] - p[0], q[1] - p[1]);
  // Skośne naroże (dach czterospadowy): dolny koniec odsuwamy od okapu, bo pas wystawałby poza obrys.
  if (Math.abs(wierzch(p) - wierzch(q)) > 50) {
    const odciecie = Math.min(2 * POLOWA_GASIORA, dl / 2);
    if (wierzch(p) < wierzch(q)) p = [p[0] + u[0] * odciecie, p[1] + u[1] * odciecie];
    else q = [q[0] - u[0] * odciecie, q[1] - u[1] * odciecie];
  }
  if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 100) return false;
  const bok: Punkt = [-u[1], u[0]];
  const punkt = (x: Punkt, po: number): V3 => {
    const y: Punkt = [x[0] + bok[0] * po * POLOWA_GASIORA, x[1] + bok[1] * po * POLOWA_GASIORA];
    return naWysokosc(
      y,
      po === 0 ? wierzch(x) + WYSOKOSC_GASIORA : wysokoscDachu(b, y) + GRUBOSC_DACHU + 3,
    );
  };
  const dachowka = KOLORY_LINIOWE.dachowka;
  for (const strona of [-1, 1]) {
    bld.czworokat(
      'szczegoly',
      punkt(p, 0),
      punkt(q, 0),
      punkt(q, strona),
      punkt(p, strona),
      dachowka,
      [bok[0] * strona, bok[1] * strona, 1],
    );
  }
  for (const [x, kierunek] of [
    [p, -1],
    [q, 1],
  ] as const) {
    bld.trojkat('szczegoly', punkt(x, 0), punkt(x, -1), punkt(x, 1), dachowka, [
      u[0] * kierunek,
      u[1] * kierunek,
      0,
    ]);
  }
  return true;
}

/** Gąsiory na krawędziach wspólnych połaci (kalenica i naroża); każda krawędź raz. */
function gasiory(bld: BudowniczySiatki, b: Budynek, polacie: readonly PolacDachu[]): number {
  let liczba = 0;
  polacie.forEach((polac, numer) => {
    polac.lokalnie.forEach((p, i) => {
      const q = polac.lokalnie[(i + 1) % polac.lokalnie.length] as Punkt;
      const druga = polacie.findIndex(
        (inna, j) =>
          j > numer &&
          inna.lokalnie.some(
            (c, m) =>
              rowne(c, q) && rowne(inna.lokalnie[(m + 1) % inna.lokalnie.length] as Punkt, p),
          ),
      );
      if (druga >= 0 && gasior(bld, b, p, q)) liczba++;
    });
  });
  return liczba;
}

/** Rynny, rury, obróbki i gąsiory dachu spadzistego (dach płaski nie ma szczegółów). */
export function dodajRynnyIObrobki(bld: BudowniczySiatki, b: Budynek): LiczbyDachu {
  const wynik: LiczbyDachu = { rynny: 0, rury: 0, obrobki: 0, gasiory: 0 };
  if (b.roof.type === 'flat') return wynik;
  const polacie = polacieDachu(b);
  for (const polac of polacie) okap(bld, b, polac, wynik);
  wynik.gasiory = gasiory(bld, b, polacie);
  return wynik;
}

// --- Komin ---------------------------------------------------------------------------------------

/** Komin: bok przekroju, wysokość trzonu nad pokryciem, czapka (mm). */
export const BOK_KOMINA: Mm = 500;
const WYSOKOSC_KOMINA: Mm = 700;
const CZAPKA_KOMINA = { bok: 600, grubosc: 70, otwor: 300 } as const;
/** Odstęp komina od okien dachowych i zagłębienie podstawy w pokryciu (mm). */
const ODSTEP_OD_OKIEN: Mm = 200;
const ZAGLEBIENIE_KOMINA: Mm = 60;
/** Komin w połaci jednospadowej stoi tyle poniżej górnej krawędzi (mm). */
const ZEJSCIE_Z_KRAWEDZI: Mm = 800;

/** Skrót FNV-1a (32 bity) tekstu — własna kopia (import z `grafika/roslinnosc` zamknąłby cykl modułów). */
export function skrot(tekst: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < tekst.length; i++) {
    h ^= tekst.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Najwyższe wierzchołki spodu połaci: jeden (dach namiotowy), dwa skrajne (kalenica, górna krawędź). */
function najwyzsze(b: Budynek, polacie: readonly PolacDachu[]): [Punkt, Punkt] {
  const punkty = polacie.flatMap((polac) =>
    polac.lokalnie.map((v) => ({ v, z: wysokoscPolaci(b, polac, v) })),
  );
  const maks = Math.max(...punkty.map((x) => x.z));
  const gorne = punkty.filter((x) => x.z > maks - 1).map((x) => x.v);
  let para: [Punkt, Punkt] = [gorne[0] as Punkt, gorne[0] as Punkt];
  let najdalsza = -1;
  for (const a of gorne) {
    for (const c of gorne) {
      const d = Math.hypot(a[0] - c[0], a[1] - c[1]);
      if (d > najdalsza) {
        najdalsza = d;
        para = [a, c];
      }
    }
  }
  return para;
}

/**
 * Środek komina dla domu z dachem spadzistym: na kalenicy (dwu-, czterospadowy) albo 800 mm poniżej górnej
 * krawędzi (jednospadowy), w położeniu wybieranym deterministycznie z id budynku (25–75% długości kalenicy;
 * kolejne próby co 10%), tak by przekrój mieścił się w obrysie okapu i nie dotykał okien dachowych.
 * null — brak miejsca (albo dach płaski).
 */
export interface UkladKomina {
  srodek: Punkt;
  /** Kierunki przekroju: wzdłuż kalenicy (jednostkowy) i w poprzek (obrócony o 90°). */
  wzdluz: Punkt;
  wPoprzek: Punkt;
}

export function polozenieKomina(b: Budynek): UkladKomina | null {
  if (b.roof.type === 'flat') return null;
  const polacie = polacieDachu(b);
  const [a, c] = najwyzsze(b, polacie);
  const dlugosc = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const wzdluz: Punkt = dlugosc > 0 ? jednostkowy(a, c) : [1, 0];
  const wPoprzek: Punkt = [-wzdluz[1], wzdluz[0]];
  const obrys = obrysLokalny(b);
  const wDol = b.roof.type === 'shed' ? normalnaBoku(obrys, b.roof.fall) : ([0, 0] as Punkt);
  const zejscie: Punkt = [wDol[0] * ZEJSCIE_Z_KRAWEDZI, wDol[1] * ZEJSCIE_Z_KRAWEDZI];
  const okapy = okapLokalnie(b);
  const polowa = BOK_KOMINA / 2;
  const losowe = (skrot(b.id) % 1000) / 1000;
  const wspolczynniki =
    dlugosc < 1200
      ? [0.5]
      : [0, 0.1, -0.1, 0.2, -0.2, 0.3, -0.3].map((krok) => 0.25 + 0.5 * losowe + krok);
  for (const t of wspolczynniki) {
    if (t < 0.12 || t > 0.88) continue;
    const srodek: Punkt = [
      a[0] + (c[0] - a[0]) * t + zejscie[0],
      a[1] + (c[1] - a[1]) * t + zejscie[1],
    ];
    const naroza = przekrojKomina({ srodek, wzdluz, wPoprzek: wPoprzek }, polowa);
    if (!czyWielokatWWielokacie(naroza, okapy)) continue;
    const xs = naroza.map((n) => n[0]);
    const ys = naroza.map((n) => n[1]);
    const odOkien = b.roof.windows.every(
      (w) =>
        Math.max(...xs) < w.pos[0] - ODSTEP_OD_OKIEN ||
        Math.min(...xs) > w.pos[0] + w.size[0] + ODSTEP_OD_OKIEN ||
        Math.max(...ys) < w.pos[1] - ODSTEP_OD_OKIEN ||
        Math.min(...ys) > w.pos[1] + w.size[1] + ODSTEP_OD_OKIEN,
    );
    if (odOkien) return { srodek, wzdluz, wPoprzek: wPoprzek };
  }
  return null;
}

function przekrojKomina(uklad: UkladKomina, polowa: number): Punkt[] {
  const w = (a: number, c: number): Punkt => [
    uklad.srodek[0] + uklad.wzdluz[0] * a * polowa + uklad.wPoprzek[0] * c * polowa,
    uklad.srodek[1] + uklad.wzdluz[1] * a * polowa + uklad.wPoprzek[1] * c * polowa,
  ];
  return [w(-1, -1), w(1, -1), w(1, 1), w(-1, 1)];
}

/** Komin: trzon z cegły (podstawa wpuszczona w pokrycie), czapka z betonu i ciemny otwór. Zwraca 1 albo 0. */
export function dodajKomin(bld: BudowniczySiatki, b: Budynek): number {
  const uklad = polozenieKomina(b);
  if (!uklad) return 0;
  const naroza = przekrojKomina(uklad, BOK_KOMINA / 2);
  const wierzch = (x: Punkt) => wysokoscDachu(b, x) + GRUBOSC_DACHU;
  const zGory = Math.max(wierzch(uklad.srodek), ...naroza.map(wierzch)) + WYSOKOSC_KOMINA;
  naroza.forEach((x, i) => {
    const y = naroza[(i + 1) % naroza.length] as Punkt;
    const srodekBoku: Punkt = [(x[0] + y[0]) / 2, (x[1] + y[1]) / 2];
    bld.czworokat(
      'szczegoly',
      naWysokosc(x, wierzch(x) - ZAGLEBIENIE_KOMINA),
      naWysokosc(y, wierzch(y) - ZAGLEBIENIE_KOMINA),
      naWysokosc(y, zGory),
      naWysokosc(x, zGory),
      KOLORY_LINIOWE.komin,
      [srodekBoku[0] - uklad.srodek[0], srodekBoku[1] - uklad.srodek[1], 0],
    );
  });
  // Czapka: pudełko bez wierzchu + wierzch jako pierścień wokół otworu.
  const { bok, grubosc, otwor } = CZAPKA_KOMINA;
  const kierunekA: V3 = [uklad.wzdluz[0], uklad.wzdluz[1], 0];
  const kierunekB: V3 = [uklad.wPoprzek[0], uklad.wPoprzek[1], 0];
  const rog = (a: number, c: number, z: number): V3 =>
    naWysokosc(
      [
        uklad.srodek[0] + uklad.wzdluz[0] * a + uklad.wPoprzek[0] * c,
        uklad.srodek[1] + uklad.wzdluz[1] * a + uklad.wPoprzek[1] * c,
      ],
      z,
    );
  prostopadloscian(
    bld,
    KOLORY_LINIOWE.krawedz,
    rog(-bok / 2, -bok / 2, zGory),
    razy(kierunekA, bok),
    razy(kierunekB, bok),
    [0, 0, grubosc],
    { pomin: [5] },
  );
  const zWierzchu = zGory + grubosc;
  const z = otwor / 2;
  const zewnatrz = bok / 2;
  const pierscien: [number, number][][] = [
    [
      [-zewnatrz, -zewnatrz],
      [zewnatrz, -zewnatrz],
      [z, -z],
      [-z, -z],
    ],
    [
      [zewnatrz, -zewnatrz],
      [zewnatrz, zewnatrz],
      [z, z],
      [z, -z],
    ],
    [
      [zewnatrz, zewnatrz],
      [-zewnatrz, zewnatrz],
      [-z, z],
      [z, z],
    ],
    [
      [-zewnatrz, zewnatrz],
      [-zewnatrz, -zewnatrz],
      [-z, -z],
      [-z, z],
    ],
  ];
  for (const [p0, p1, p2, p3] of pierscien as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ][]) {
    bld.czworokat(
      'szczegoly',
      rog(p0[0], p0[1], zWierzchu),
      rog(p1[0], p1[1], zWierzchu),
      rog(p2[0], p2[1], zWierzchu),
      rog(p3[0], p3[1], zWierzchu),
      KOLORY_LINIOWE.krawedz,
      [0, 0, 1],
    );
  }
  bld.czworokat(
    'szczegoly',
    rog(-z, -z, zWierzchu - 25),
    rog(z, -z, zWierzchu - 25),
    rog(z, z, zWierzchu - 25),
    rog(-z, z, zWierzchu - 25),
    KOLORY_LINIOWE.rama,
    [0, 0, 1],
  );
  return 1;
}
