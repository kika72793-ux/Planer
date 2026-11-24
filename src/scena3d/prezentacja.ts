import { efektyPoziomu, type EfektyPoziomu } from './jakosc';
import { kameraPoczatkowa } from './kamera';
import type { ObwiedniaM } from './uklad';

/**
 * Tryb prezentacji (E9-05): zdjęcie PNG, przelot kamery, głębia ostrości. Czysty: bez Reacta, Three.js
 * i WebGL (matematyka kadru, nazwy plików, dostępność rozdzielczości, tor kamery) — komponenty są w
 * `Prezentacja.tsx`, a renderowanie w `grafika/zdjecie.ts` (osobny kawałek JS, ładowany leniwie).
 *
 * Wyłączniki bez wdrożenia: `PREZENTACJA_WLACZONA` (cały tryb), `GLEBIA_WLACZONA` (tylko rozmycie tła) i poziom
 * jakości (głębia ostrości istnieje wyłącznie na poziomach Ultra i Wysoka, `GLEBIA_NAJNIZSZY_POZIOM`; łańcuch
 * efektów zdjęcia to pola `ao`, `bloom`, `aa`, `ssr`, `ssgi` poziomu 0 w `POZIOMY_JAKOSCI`). Przelot i zdjęcie
 * działają tylko z przycisków — nic nie rusza samo, a opcja „Rozmycie tła” jest domyślnie wyłączona.
 */

type Trojka = [number, number, number];

/** Stan prezentacji: nic, przelot kamery (ruchomy albo ujęcia statyczne), robienie zdjęcia. */
export type StanPrezentacji = 'brak' | 'przelot' | 'zdjecie';

/**
 * Wyłącznik całego trybu prezentacji (E9-05): `false` — w nakładce sceny nie ma przycisków „Zdjęcie” i „Przelot”
 * (rollback bez wdrożenia kodu zdjęcia: moduły `grafika/zdjecie` i `grafika/glebia` nie są wtedy nigdy pobierane).
 */
export const PREZENTACJA_WLACZONA = true;
/** Wyłącznik głębi ostrości w zdjęciu (`false` — opcja „Rozmycie tła” znika z menu). */
export const GLEBIA_WLACZONA = true;
/** Głębia ostrości tylko na poziomach Ultra (0) i Wysoka (1) — ADR-025: telefon i słabszy sprzęt jej nie dostają. */
export const GLEBIA_NAJNIZSZY_POZIOM = 1;

// ---------------------------------------------------------------------------------------------
// Zdjęcie

export type IdRozdzielczosci = 'ekran' | 'fullhd' | '4k';

export interface RozdzielczoscZdjecia {
  id: IdRozdzielczosci;
  /** Nazwa w menu. */
  nazwa: string;
  /** `null` — rozmiar bufora ekranu (płótna sceny). */
  szerokosc: number | null;
  wysokosc: number | null;
  /** Wymaga dużo pamięci (bufory efektów ekranowych w pełnym rozmiarze) — nie na telefonie. */
  ciezka: boolean;
}

export const ROZDZIELCZOSCI: readonly RozdzielczoscZdjecia[] = [
  { id: 'ekran', nazwa: 'Ekran', szerokosc: null, wysokosc: null, ciezka: false },
  { id: 'fullhd', nazwa: 'Full HD (1920×1080)', szerokosc: 1920, wysokosc: 1080, ciezka: false },
  { id: '4k', nazwa: '4K (3840×2160)', szerokosc: 3840, wysokosc: 2160, ciezka: true },
];

export interface RozmiarPx {
  szerokosc: number;
  wysokosc: number;
}

/** Limit boku tekstury, gdy renderer go nie ujawnia (zachowawczy: mieści 4K). */
export const LIMIT_TEKSTURY_DOMYSLNY = 4096;

/**
 * Największy bok tekstury (px) renderera: `MAX_TEXTURE_SIZE` backendu WebGL2 albo
 * `maxTextureDimension2D` urządzenia WebGPU; bez informacji — `LIMIT_TEKSTURY_DOMYSLNY`.
 */
export function limitTekstury(renderer: unknown): number {
  const backend = (
    renderer as {
      backend?: {
        gl?: { getParameter(nazwa: number): unknown; MAX_TEXTURE_SIZE: number } | null;
        device?: { limits?: { maxTextureDimension2D?: number } } | null;
      };
    } | null
  )?.backend;
  try {
    const zWebGpu = backend?.device?.limits?.maxTextureDimension2D;
    if (typeof zWebGpu === 'number' && zWebGpu > 0) return zWebGpu;
    const gl = backend?.gl;
    if (gl) {
      const wartosc = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      if (typeof wartosc === 'number' && wartosc > 0) return wartosc;
    }
  } catch {
    // Kontekst utracony albo bez rozszerzenia — zachowawczy limit.
  }
  return LIMIT_TEKSTURY_DOMYSLNY;
}

/** Docelowy rozmiar zdjęcia w pikselach (`ekran` — bufor płótna; co najmniej 1 × 1). */
export function rozmiarZdjecia(r: RozdzielczoscZdjecia, ekran: RozmiarPx): RozmiarPx {
  return {
    szerokosc: Math.max(1, Math.round(r.szerokosc ?? ekran.szerokosc)),
    wysokosc: Math.max(1, Math.round(r.wysokosc ?? ekran.wysokosc)),
  };
}

export type DostepnoscRozdzielczosci = { dostepna: true } | { dostepna: false; powod: string };

/**
 * Czy rozdzielczość jest dostępna: ciężkie (4K) nie na telefonie i tablecie (`dotyk`, „za mało pamięci”),
 * a żadna nie przekracza limitu tekstury karty graficznej.
 */
export function dostepnoscRozdzielczosci(
  r: RozdzielczoscZdjecia,
  srodowisko: { dotyk: boolean; maksTekstury: number; ekran: RozmiarPx },
): DostepnoscRozdzielczosci {
  if (r.ciezka && srodowisko.dotyk) {
    return { dostepna: false, powod: 'za mało pamięci na tym urządzeniu' };
  }
  const { szerokosc, wysokosc } = rozmiarZdjecia(r, srodowisko.ekran);
  if (Math.max(szerokosc, wysokosc) > srodowisko.maksTekstury) {
    return {
      dostepna: false,
      powod: `przekracza limit karty graficznej (${srodowisko.maksTekstury} px)`,
    };
  }
  return { dostepna: true };
}

/**
 * Kadr dopasowany do proporcji zdjęcia (nie rozciągnięty): nowe pionowe pole widzenia (stopnie), przy którym
 * obraz z ekranu (`proporcjaEkranu`, pionowe pole `fovStopnie`) mieści się w całości w zdjęciu o proporcji
 * `proporcjaCelu`. Zdjęcie szersze od ekranu dokłada widok po bokach (pole pionowe bez zmian); węższe —
 * u góry i u dołu. Nieprawidłowe proporcje → bez zmiany.
 */
export function kadrZdjecia(
  fovStopnie: number,
  proporcjaEkranu: number,
  proporcjaCelu: number,
): number {
  const poprawne = (x: number) => Number.isFinite(x) && x > 0;
  if (!poprawne(fovStopnie) || !poprawne(proporcjaEkranu) || !poprawne(proporcjaCelu)) {
    return fovStopnie;
  }
  const tangens = Math.tan((fovStopnie * Math.PI) / 360);
  const mnoznik = Math.max(1, proporcjaEkranu / proporcjaCelu);
  return (2 * Math.atan(tangens * mnoznik) * 180) / Math.PI;
}

/** Nazwa pliku zdjęcia: `planer-dzialka-RRRR-MM-DD-GGMM.png` (czas lokalny). */
export function nazwaPlikuZdjecia(czas: Date): string {
  const dwie = (n: number) => String(n).padStart(2, '0');
  const rok = String(czas.getFullYear()).padStart(4, '0');
  return `planer-dzialka-${rok}-${dwie(czas.getMonth() + 1)}-${dwie(czas.getDate())}-${dwie(czas.getHours())}${dwie(czas.getMinutes())}.png`;
}

/** Poziom jakości, według którego powstaje zdjęcie: Ultra, gdy urządzenie nie jest ograniczone; inaczej bieżący. */
export function poziomZdjecia(poziom: number, ograniczone: boolean): number {
  return ograniczone ? poziom : 0;
}

/** Czy zdjęcie może mieć głębię ostrości (opcja „Rozmycie tła”): poziom zdjęcia Ultra albo Wysoka. */
export function glebiaDostepna(poziom: number, ograniczone: boolean): boolean {
  return GLEBIA_WLACZONA && poziomZdjecia(poziom, ograniczone) <= GLEBIA_NAJNIZSZY_POZIOM;
}

/**
 * Efekty zdjęcia. Urządzenie nieograniczone: łańcuch Ultra (AO, bloom, SMAA, SSR, SSGI); ograniczone (telefon,
 * renderowanie programowe): poziom bieżący, czyli zwykle rysowanie wprost (`null`). Głębia ostrości
 * (`glebia`, tylko gdy `glebiaDostepna`) wymaga łańcucha: bez niego powstaje łańcuch z samą głębią i SMAA.
 */
export function efektyZdjecia(
  poziom: number,
  ograniczone: boolean,
  glebia: boolean,
): EfektyPoziomu | null {
  const efekty = efektyPoziomu(poziomZdjecia(poziom, ograniczone), ograniczone);
  if (efekty.lancuch) return efekty;
  return glebia && glebiaDostepna(poziom, ograniczone)
    ? { ...efekty, aa: 'smaa', lancuch: true }
    : null;
}

/** Parametry głębi ostrości (jednostki sceny = metry; `rozmycie` — największy promień plamki w pikselach). */
export interface ParametryGlebi {
  /** Odległość ostrości wzdłuż osi kamery. */
  ostrosc: number;
  /** Odległość od płaszczyzny ostrości, przy której obraz jest w pełni rozmyty. */
  zakres: number;
  rozmycie: number;
}

/**
 * Ostrość na celu kamery (`odleglosc` — kamera → cel orbity). Plamka rośnie płynnie (smoothstep) od płaszczyzny
 * ostrości, a pełne rozmycie następuje w połowie odległości od celu; promień plamki to 10 pikseli przy wysokości
 * 1080 i rośnie z wysokością obrazu — zdjęcie 4K wygląda tak samo jak Full HD.
 */
export function parametryGlebi(odleglosc: number, wysokoscPx: number): ParametryGlebi {
  const o = Number.isFinite(odleglosc) && odleglosc > 0 ? odleglosc : 1;
  const h = Number.isFinite(wysokoscPx) && wysokoscPx > 0 ? wysokoscPx : 1080;
  return { ostrosc: o, zakres: Math.max(2, o / 2), rozmycie: (10 * h) / 1080 };
}

/** Stan ostatniego zdjęcia (hak testowy i komunikat). */
export interface InfoZdjecia {
  szerokosc: number;
  wysokosc: number;
  bajty: number;
  /** Zdjęcie przeszło przez łańcuch efektów (nie wprost). */
  lancuch: boolean;
  glebia: boolean;
}

// ---------------------------------------------------------------------------------------------
// Przelot kamery

/** Czas jednego okrążenia (s). */
export const OKRES_PRZELOTU_S = 20;
/** Czas płynnego wejścia z bieżącej pozy kamery na orbitę przelotu (s). */
export const WEJSCIE_PRZELOTU_S = 1.5;
/** Nachylenie kamery nad terenem w przelocie (°). */
export const NACHYLENIE_PRZELOTU = 30;
/** Liczba ujęć statycznych (narożniki) przy `prefers-reduced-motion`. */
export const LICZBA_UJEC = 4;

export interface TorPrzelotu {
  /** Środek działki (m, układ sceny): cel kamery. */
  cel: Trojka;
  /** Promień orbity w poziomie (m). */
  promien: number;
  /** Wysokość kamery nad terenem (m). */
  wysokosc: number;
  okresS: number;
}

export interface PozaKamery {
  pozycja: Trojka;
  cel: Trojka;
}

/**
 * Tor przelotu z obwiedni działki: odległość jak w kamerze początkowej (cała działka w kadrze), nachylenie
 * `NACHYLENIE_PRZELOTU`, cel = środek obwiedni.
 */
export function torPrzelotu(obwiednia: ObwiedniaM, fov: number, proporcja: number): TorPrzelotu {
  const u = kameraPoczatkowa(obwiednia, fov, proporcja);
  const odleglosc = Math.hypot(
    u.pozycja[0] - u.cel[0],
    u.pozycja[1] - u.cel[1],
    u.pozycja[2] - u.cel[2],
  );
  const nachylenie = (NACHYLENIE_PRZELOTU * Math.PI) / 180;
  return {
    cel: u.cel,
    promien: odleglosc * Math.cos(nachylenie),
    wysokosc: odleglosc * Math.sin(nachylenie),
    okresS: OKRES_PRZELOTU_S,
  };
}

/** Azymut (rad) kamery względem celu orbity: 0 — od strony +z (południowej), dodatni — ku +x. */
export function azymutKamery(cel: Trojka, pozycja: Trojka): number {
  return Math.atan2(pozycja[0] - cel[0], pozycja[2] - cel[2]);
}

const gladko = (x: number) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

const mieszaj = (a: Trojka, b: Trojka, w: number): Trojka => [
  a[0] + (b[0] - a[0]) * w,
  a[1] + (b[1] - a[1]) * w,
  a[2] + (b[2] - a[2]) * w,
];

/** Punkt orbity przelotu o azymucie `kat` (rad). */
export function punktOrbity(tor: TorPrzelotu, kat: number): Trojka {
  return [
    tor.cel[0] + tor.promien * Math.sin(kat),
    tor.wysokosc,
    tor.cel[2] + tor.promien * Math.cos(kat),
  ];
}

/**
 * Poza kamery w chwili `t` (s) od startu przelotu. Okrążenie zaczyna się od azymutu bieżącej kamery, a przez
 * pierwsze `WEJSCIE_PRZELOTU_S` pozycja i cel płynnie (smoothstep) przechodzą z `start` na orbitę — bez skoku.
 * Po `okresS` kamera wraca na azymut startowy (`przelotZakonczony`).
 */
export function pozaPrzelotu(tor: TorPrzelotu, start: PozaKamery, t: number): PozaKamery {
  const kat = azymutKamery(tor.cel, start.pozycja) + (2 * Math.PI * Math.max(0, t)) / tor.okresS;
  const w = gladko(t / WEJSCIE_PRZELOTU_S);
  return {
    pozycja: mieszaj(start.pozycja, punktOrbity(tor, kat), w),
    cel: mieszaj(start.cel, tor.cel, w),
  };
}

/** Czy minęło pełne okrążenie. */
export function przelotZakonczony(tor: TorPrzelotu, t: number): boolean {
  return t >= tor.okresS;
}

/** Cztery ujęcia statyczne z narożników działki (azymuty 45°, 135°, 225°, 315°), cel = środek. */
export function ujeciaNarozniki(tor: TorPrzelotu): PozaKamery[] {
  return Array.from({ length: LICZBA_UJEC }, (_, k) => ({
    pozycja: punktOrbity(tor, Math.PI / 4 + (k * Math.PI) / 2),
    cel: tor.cel,
  }));
}
