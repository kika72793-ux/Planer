import { LICZBA_RODZAJOW, RODZAJE } from './powierzchnie';

/**
 * Generator tekstur proceduralnych (E9-01): bez plików (więc bez licencji), deterministyczny
 * (ziarno), czysty — działa w Node. Jedna warstwa RGBA na rodzaj powierzchni:
 * R — szczegół (jasność, średnia ≈ 0,5; shader mnoży kolor przez 2·R),
 * G — szorstkość (średnia ≈ 0,5), B, A — gradient wysokości (x, y) wokół 0,5 (normalna).
 * Wzór kafelkuje się bezszwowo (szum i wzory okresowe).
 */

export const ROZMIAR_TEKSTURY = 256;

/** Prosty generator liczb pseudolosowych (mulberry32). */
export function generator(ziarno: number): () => number {
  let a = ziarno >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Szum wartościowy okresowy `n`×`n` (gładka interpolacja), wartości 0–1. */
function szumOkresowy(n: number, ziarno: number): (x: number, y: number) => number {
  const los = generator(ziarno);
  const siatka = Float32Array.from({ length: n * n }, () => los());
  const g = (i: number, j: number) =>
    siatka[(((j % n) + n) % n) * n + (((i % n) + n) % n)] as number;
  const gladka = (t: number) => t * t * (3 - 2 * t);
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const u = gladka(x - i);
    const v = gladka(y - j);
    const a = g(i, j) + (g(i + 1, j) - g(i, j)) * u;
    const b = g(i, j + 1) + (g(i + 1, j + 1) - g(i, j + 1)) * u;
    return a + (b - a) * v;
  };
}

/** Szum fraktalny (okresowy w [0,1)²), wartości 0–1. */
function fbm(ziarno: number, baza: number, oktawy: number): (u: number, v: number) => number {
  const warstwy = Array.from({ length: oktawy }, (_, o) =>
    szumOkresowy(baza << o, ziarno + o * 101),
  );
  let suma = 0;
  for (let o = 0; o < oktawy; o++) suma += 0.5 ** o;
  return (u, v) => {
    let w = 0;
    for (let o = 0; o < oktawy; o++)
      w +=
        (warstwy[o] as (x: number, y: number) => number)(u * (baza << o), v * (baza << o)) *
        0.5 ** o;
    return w / suma;
  };
}

/** Pole wysokości 0–1 w (u, v) ∈ [0,1)² dla rodzaju i ziarna. */
type Wysokosc = (u: number, v: number) => number;

function wysokoscRodzaju(nazwa: string, ziarno: number): Wysokosc {
  const drobny = fbm(ziarno, 16, 3);
  const sredni = fbm(ziarno + 7, 6, 3);
  const lisc = fbm(ziarno + 3, 32, 2);
  const polysk = fbm(ziarno, 32, 1);
  const tynk = fbm(ziarno + 5, 48, 2);
  switch (nazwa) {
    case 'cegla':
      return (u, v) => {
        const rzad = Math.floor(v * 8);
        const x = (u * 4 + (rzad % 2) * 0.5) % 1;
        const y = (v * 8) % 1;
        const fuga = x < 0.06 || y < 0.1 ? 0 : 1;
        return fuga * (0.7 + 0.3 * drobny(u, v)) + (1 - fuga) * 0.1;
      };
    case 'kostka':
      return (u, v) => {
        const rzad = Math.floor(v * 8);
        const x = (u * 8 + (rzad % 2) * 0.5) % 1;
        const y = (v * 8) % 1;
        const fuga = x < 0.07 || y < 0.07 ? 0 : 1;
        return fuga * (0.65 + 0.35 * drobny(u, v)) + 0.05;
      };
    case 'dachowka':
      return (u, v) => {
        const rzad = Math.floor(v * 8);
        const x = (u * 8 + (rzad % 2) * 0.5) % 1;
        const y = (v * 8) % 1;
        const fala = 0.5 + 0.5 * Math.cos(2 * Math.PI * x);
        return 0.25 + 0.5 * fala * (0.4 + 0.6 * y) + 0.1 * drobny(u, v);
      };
    case 'drewno':
      return (u, v) => {
        const wlokno = 0.5 + 0.5 * Math.sin(2 * Math.PI * (u * 12 + 2.5 * sredni(u, v)));
        return 0.6 * wlokno + 0.4 * drobny(u, v);
      };
    case 'blacha':
      return (u, v) => {
        const zakladka = 0.5 + 0.5 * Math.sin(2 * Math.PI * u * 6);
        return 0.7 * zakladka + 0.3 * drobny(u, v);
      };
    case 'trawa':
      return (u, v) => 0.5 * drobny(u, v) + 0.5 * lisc(u, v);
    case 'beton':
      return (u, v) => 0.4 * sredni(u, v) + 0.6 * drobny(u, v);
    case 'metal':
      return (u, v) => 0.8 + 0.2 * polysk(u, v);
    case 'tkanina':
      // Splot: siatka nitek osnowy i wątku (okres 1/48) z drobnym szumem włókien.
      return (u, v) => {
        const osnowa = 0.5 + 0.5 * Math.sin(2 * Math.PI * u * 48);
        const watek = 0.5 + 0.5 * Math.sin(2 * Math.PI * v * 48);
        return 0.35 * osnowa + 0.35 * watek + 0.3 * drobny(u, v);
      };
    case 'ceramika':
      // Glazura: prawie gładka, z łagodną falą powierzchni.
      return (u, v) => 0.85 + 0.15 * sredni(u, v);
    case 'lakier':
      // Połysk: bardzo delikatna „skórka pomarańczy”.
      return (u, v) => 0.9 + 0.1 * polysk(u, v);
    case 'szklo':
    case 'szklo-swiatlo':
    case 'lampa':
    case 'neutralna':
      return () => 0.5;
    default: // tynk
      return (u, v) => 0.35 * sredni(u, v) + 0.65 * tynk(u, v);
  }
}

/** Amplituda zmian jasności (R) rodzaju: szkło i neutralna — bez szczegółu. */
function amplitudaJasnosci(nazwa: string): number {
  switch (nazwa) {
    case 'neutralna':
    case 'szklo':
    case 'szklo-swiatlo':
    case 'lampa':
      return 0;
    case 'cegla':
    case 'kostka':
    case 'dachowka':
      return 0.9;
    case 'metal':
      return 0.3;
    case 'ceramika':
    case 'lakier':
      return 0.1;
    case 'tkanina':
      return 0.8;
    default:
      return 0.6;
  }
}

/**
 * Dane tekstury `rozmiar`×`rozmiar`×`LICZBA_RODZAJOW`, RGBA 8 bitów, warstwa po warstwie.
 * Ten sam `ziarno` i `rozmiar` dają identyczne bajty.
 */
export function generujTekstury(ziarno = 1, rozmiar = ROZMIAR_TEKSTURY): Uint8Array {
  const dane = new Uint8Array(rozmiar * rozmiar * 4 * LICZBA_RODZAJOW);
  const bajt = (x: number) => Math.max(0, Math.min(255, Math.round(x * 255)));
  const wysokosc = new Float32Array(rozmiar * rozmiar);
  RODZAJE.forEach((rodzaj, warstwa) => {
    const h = wysokoscRodzaju(rodzaj.nazwa, ziarno + warstwa * 1009);
    const amp = amplitudaJasnosci(rodzaj.nazwa);
    let suma = 0;
    for (let y = 0; y < rozmiar; y++) {
      for (let x = 0; x < rozmiar; x++) {
        const w = h(x / rozmiar, y / rozmiar);
        wysokosc[y * rozmiar + x] = w;
        suma += w;
      }
    }
    const srednia = suma / (rozmiar * rozmiar);
    const wys = (x: number, y: number) =>
      wysokosc[((y + rozmiar) % rozmiar) * rozmiar + ((x + rozmiar) % rozmiar)] as number;
    const baza = warstwa * rozmiar * rozmiar * 4;
    for (let y = 0; y < rozmiar; y++) {
      for (let x = 0; x < rozmiar; x++) {
        const w = wys(x, y) - srednia;
        const gx = (wys(x + 1, y) - wys(x - 1, y)) * 2;
        const gy = (wys(x, y + 1) - wys(x, y - 1)) * 2;
        const o = baza + (y * rozmiar + x) * 4;
        dane[o] = bajt(0.5 + w * amp);
        dane[o + 1] = bajt(0.5 - w * 0.4);
        dane[o + 2] = bajt(0.5 + gx);
        dane[o + 3] = bajt(0.5 + gy);
      }
    }
  });
  return dane;
}
