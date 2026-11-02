import type { Punkt } from '@/geometria/odcinki';
import type { Rgb } from './materialy';
import type { BudowniczySiatki, V3 } from './siatka';

/**
 * Bryły pomocnicze szczegółów architektury (E9-10): prostopadłościan o dowolnej orientacji,
 * graniastosłup wzdłuż odcinka (rura) i półokrągły rynsztok. Wszystko w mm w układzie lokalnym
 * budynku, w części `szczegoly` siatki; obieg trójkątów dobiera `BudowniczySiatki` z oczekiwanej
 * normalnej (na zewnątrz bryły). Czysty: bez Reacta i Three.js.
 */

const CZESC = 'szczegoly' as const;

export const dodaj = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const odejmij = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const razy = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const wektorowy = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dlugosc = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** Punkt (x, y) lokalnego rzutu podniesiony na wysokość `h`. */
export const naWysokosc = (p: Punkt, h: number): V3 => [p[0], p[1], h];

export interface OpcjeBryly {
  /** Rodzaj powierzchni zamiast wynikającego z koloru (np. klosz lampy). */
  rodzaj?: number;
}

export interface OpcjePudelka extends OpcjeBryly {
  /**
   * Ścianki, których nie rysujemy: 0 — −ex, 1 — +ex, 2 — −ey, 3 — +ey, 4 — −ez, 5 — +ez
   * (ukryte w murze albo przylegające do innej bryły).
   */
  pomin?: readonly number[];
}

/**
 * Prostopadłościan o narożniku `o` i krawędziach `ex`, `ey`, `ez` (dowolna orientacja, długości
 * dodatnie). Ścianki zwrócone na zewnątrz; `pomin` — nierysowane.
 */
export function prostopadloscian(
  bld: BudowniczySiatki,
  kolor: Rgb,
  o: V3,
  ex: V3,
  ey: V3,
  ez: V3,
  opcje: OpcjePudelka = {},
): void {
  const naroze = (i: number, j: number, k: number): V3 =>
    dodaj(dodaj(dodaj(o, razy(ex, i)), razy(ey, j)), razy(ez, k));
  const sciany: [V3, V3, V3, V3, V3][] = [
    [naroze(0, 0, 0), naroze(0, 1, 0), naroze(0, 1, 1), naroze(0, 0, 1), razy(ex, -1)],
    [naroze(1, 0, 0), naroze(1, 1, 0), naroze(1, 1, 1), naroze(1, 0, 1), ex],
    [naroze(0, 0, 0), naroze(1, 0, 0), naroze(1, 0, 1), naroze(0, 0, 1), razy(ey, -1)],
    [naroze(0, 1, 0), naroze(1, 1, 0), naroze(1, 1, 1), naroze(0, 1, 1), ey],
    [naroze(0, 0, 0), naroze(1, 0, 0), naroze(1, 1, 0), naroze(0, 1, 0), razy(ez, -1)],
    [naroze(0, 0, 1), naroze(1, 0, 1), naroze(1, 1, 1), naroze(0, 1, 1), ez],
  ];
  sciany.forEach(([a, b, c, d, normalna], i) => {
    if (opcje.pomin?.includes(i)) return;
    bld.czworokat(CZESC, a, b, c, d, kolor, normalna, opcje.rodzaj);
  });
}

/** Dwa wektory prostopadłe do `os` i do siebie (jednostkowe) — przekrój rury. */
function osieRury(os: V3): [V3, V3] {
  const d = razy(os, 1 / dlugosc(os));
  const pomocniczy: V3 = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = wektorowy(d, pomocniczy);
  const e1j = razy(e1, 1 / dlugosc(e1));
  return [e1j, wektorowy(d, e1j)];
}

export interface OpcjeRury extends OpcjeBryly {
  /** Zamknięcie końców: denko przy `a` i przy `b`. */
  denka?: { a?: boolean; b?: boolean };
}

/**
 * Rura (graniastosłup foremny o `boki` bokach, promień `r` opisany na przekroju) od `a` do `b`.
 * Przekrój jest prostopadły do osi, więc skośne odcinki (kolanko) mają prawidłowe ścianki.
 */
export function rura(
  bld: BudowniczySiatki,
  kolor: Rgb,
  a: V3,
  b: V3,
  r: number,
  boki: number,
  opcje: OpcjeRury = {},
): void {
  const os = odejmij(b, a);
  if (dlugosc(os) < 1e-6) return;
  const [e1, e2] = osieRury(os);
  const pierscien = (srodek: V3, i: number): V3 => {
    const t = (2 * Math.PI * i) / boki;
    return dodaj(srodek, dodaj(razy(e1, r * Math.cos(t)), razy(e2, r * Math.sin(t))));
  };
  for (let i = 0; i < boki; i++) {
    const srodkowy = (2 * Math.PI * (i + 0.5)) / boki;
    const normalna = dodaj(razy(e1, Math.cos(srodkowy)), razy(e2, Math.sin(srodkowy)));
    bld.czworokat(
      CZESC,
      pierscien(a, i),
      pierscien(a, i + 1),
      pierscien(b, i + 1),
      pierscien(b, i),
      kolor,
      normalna,
      opcje.rodzaj,
    );
  }
  const denko = (srodek: V3, normalna: V3) => {
    for (let i = 0; i < boki; i++) {
      bld.trojkat(
        CZESC,
        srodek,
        pierscien(srodek, i),
        pierscien(srodek, i + 1),
        kolor,
        normalna,
        opcje.rodzaj,
      );
    }
  };
  if (opcje.denka?.a) denko(a, razy(os, -1));
  if (opcje.denka?.b) denko(b, os);
}

/** Liczba odcinków łuku półokrągłego rynny (180° / 4 = 45°). */
export const ODCINKI_LUKU_RYNNY = 4;

export interface ParametryRynny {
  /** Promień łuku, mm. */
  promien: number;
  /** Odległość środka łuku od linii okapu (na zewnątrz), mm. */
  wysuniecie: number;
  /** Wysokość środka łuku (górne krawędzie rynny), mm. */
  zSrodka: number;
}

/**
 * Półokrągła rynna wzdłuż odcinka `p` → `q` okapu (układ lokalny), otwarta ku górze, z zewnętrzną
 * normalną `n` (jednostkowa, pozioma). Powierzchnia zewnętrzna i wewnętrzna (jednostronne ścianki
 * widać z obu stron) oraz denka. Profil: kąt 0 — górna krawędź od strony ulicy, 180° — od strony ściany.
 */
export function rynna(
  bld: BudowniczySiatki,
  kolor: Rgb,
  p: Punkt,
  q: Punkt,
  n: Punkt,
  par: ParametryRynny,
): void {
  const profil = (t: number, kat: number): V3 => {
    const odNormalnej = par.wysuniecie + par.promien * Math.cos(kat);
    return [
      p[0] + (q[0] - p[0]) * t + n[0] * odNormalnej,
      p[1] + (q[1] - p[1]) * t + n[1] * odNormalnej,
      par.zSrodka - par.promien * Math.sin(kat),
    ];
  };
  const kat = (i: number) => (Math.PI * i) / ODCINKI_LUKU_RYNNY;
  for (let i = 0; i < ODCINKI_LUKU_RYNNY; i++) {
    const srodkowy = kat(i + 0.5);
    const zewnetrzna: V3 = [
      n[0] * Math.cos(srodkowy),
      n[1] * Math.cos(srodkowy),
      -Math.sin(srodkowy),
    ];
    const rogi: [V3, V3, V3, V3] = [
      profil(0, kat(i)),
      profil(0, kat(i + 1)),
      profil(1, kat(i + 1)),
      profil(1, kat(i)),
    ];
    bld.czworokat(CZESC, ...rogi, kolor, zewnetrzna);
    bld.czworokat(CZESC, ...rogi, kolor, razy(zewnetrzna, -1));
  }
  const kierunek: V3 = [q[0] - p[0], q[1] - p[1], 0];
  const srodek = (t: number): V3 => [
    p[0] + (q[0] - p[0]) * t + n[0] * par.wysuniecie,
    p[1] + (q[1] - p[1]) * t + n[1] * par.wysuniecie,
    par.zSrodka,
  ];
  for (const [t, normalna] of [
    [0, razy(kierunek, -1)],
    [1, kierunek],
  ] as const) {
    for (let i = 0; i < ODCINKI_LUKU_RYNNY; i++) {
      bld.trojkat(CZESC, srodek(t), profil(t, kat(i)), profil(t, kat(i + 1)), kolor, normalna);
    }
  }
}
