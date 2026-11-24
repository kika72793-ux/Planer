import { czyWolne, indeksPrzeszkod, przesunKolo, type IndeksPrzeszkod } from '@/geometria/kolizje';
import type { Punkt } from '@/geometria/odcinki';
import { liniaWewnetrzna, obwiednia, orientacja, polozeniePunktu } from '@/geometria/wielokat';
import { poziomKondygnacji } from '@/projekt/kondygnacje';
import { obrysLokalny } from '@/projekt/obrys';
import type { Projekt } from '@/projekt/schemat';
import { ukladDomu } from '@/projekt/sciany';
import type { Mm } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { KatalogMebli } from '@/wnetrza/katalogMebli';
import { obrysyBudynkow, PROMIEN_PIESZEGO, przeszkodySpaceru, WYSOKOSC_OCZU } from './przeszkody';
import { punktNaScene } from './uklad';

/**
 * Pieszy w scenie (ADR-024): stan, krok symulacji i start. Czyste (bez Reacta i WebGL).
 * Pozycja w mm (liczby rzeczywiste) w układzie działki — to stan sceny, nie dane projektu.
 * Kierunek: `odchylenie` (rad) przeciwnie do zegara od +x działki, `pochylenie` (rad) w górę.
 */

export { PROMIEN_PIESZEGO, WYSOKOSC_OCZU } from './przeszkody';

export const PREDKOSC_CHODU = 1400;
export const PREDKOSC_BIEGU = 3000;
/** Obrót klawiszami strzałek (rad/s): 90°/s. */
export const PREDKOSC_OBROTU = Math.PI / 2;
/** Stały krok symulacji (s). */
export const KROK_SYMULACJI = 1 / 60;
/** Najdłuższy czas klatki wliczany do symulacji (s) i największa liczba kroków na klatkę. */
export const MAKS_CZAS_KLATKI = 0.1;
export const MAKS_KROKOW_NA_KLATKE = 6;
export const MAKS_POCHYLENIE = (80 * Math.PI) / 180;
/** Czułość rozglądania (rad/px). */
export const CZULOSC_MYSZY = 0.0025;
export const CZULOSC_DOTYKU = 0.005;
export const ODSUNIECIE_STARTU = 1500;
const ODSUNIECIA_ZAPASOWE = [ODSUNIECIE_STARTU, 3000, 6000, 10_000] as const;
const POLOZENIA_NA_BOKU = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9] as const;
/** Zapas przy wyborze punktu startu (mm): koło o promieniu r + zapas musi być wolne. */
const ZAPAS_STARTU = 50;
const SIATKA_STARTU = 500;
const PIERSCIEN = 250;
const MAKS_PROMIEN_WYPROWADZENIA = 5000;
/** Odległość punktu patrzenia od oczu (mm). */
const ODLEGLOSC_CELU = 1000;

export const BLAD_BRAK_MIEJSCA = 'Na działce nie ma wolnego miejsca, żeby zacząć spacer';

export interface StanPieszego {
  pozycja: Punkt;
  odchylenie: number;
  pochylenie: number;
  /**
   * Spacer na kondygnacji ponad parterem (E13-01e): poziom jej posadzki (mm nad terenem; oczy są
   * `WYSOKOSC_OCZU` wyżej) i id kondygnacji. Brak — pieszy chodzi po terenie i parterze.
   */
  poziom?: Mm;
  kondygnacja?: string;
}

/** Wejście z klawiatury, joysticka lub przycisków: osie w −1…1; `obrot` > 0 — w lewo (rośnie odchylenie). */
export interface WejsciePieszego {
  naprzod: number;
  wbok: number;
  obrot: number;
  bieg: boolean;
}

export const BEZ_WEJSCIA: WejsciePieszego = { naprzod: 0, wbok: 0, obrot: 0, bieg: false };

/** Czy jest jakiekolwiek wejście (kiedy ma sens rysować kolejną klatkę). */
export const czyJestWejscie = (w: WejsciePieszego): boolean =>
  w.naprzod !== 0 || w.wbok !== 0 || w.obrot !== 0;

/** Indeks przeszkód projektu (budowany raz na projekt). */
export const indeksSpaceru = (
  projekt: Projekt,
  doKondygnacji: string | null = null,
  katalog: KatalogMebli | null = null,
): IndeksPrzeszkod => indeksPrzeszkod(przeszkodySpaceru(projekt, doKondygnacji, katalog));

const ogranicz = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Jeden krok symulacji o `dt` sekund: obrót, potem ruch ze ślizganiem po przeszkodach. */
export function krokPieszego(
  stan: StanPieszego,
  wejscie: WejsciePieszego,
  indeks: IndeksPrzeszkod,
  dt: number = KROK_SYMULACJI,
): StanPieszego {
  const odchylenie = stan.odchylenie + ogranicz(wejscie.obrot, -1, 1) * PREDKOSC_OBROTU * dt;
  const naprzod = ogranicz(wejscie.naprzod, -1, 1);
  const wbok = ogranicz(wejscie.wbok, -1, 1);
  const dlugosc = Math.hypot(naprzod, wbok);
  const skala = dlugosc > 1 ? 1 / dlugosc : 1;
  const droga = (wejscie.bieg ? PREDKOSC_BIEGU : PREDKOSC_CHODU) * dt * skala;
  const [c, s] = [Math.cos(odchylenie), Math.sin(odchylenie)];
  // Do przodu (c, s); w prawo (s, −c).
  const ruch: Punkt = [(c * naprzod + s * wbok) * droga, (s * naprzod - c * wbok) * droga];
  const pozycja =
    ruch[0] === 0 && ruch[1] === 0
      ? stan.pozycja
      : przesunKolo(indeks, stan.pozycja, ruch, PROMIEN_PIESZEGO);
  return { ...stan, pozycja, odchylenie };
}

/**
 * Akumulator czasu: czas klatki ograniczony do `MAKS_CZAS_KLATKI`, liczba kroków
 * (≤ `MAKS_KROKOW_NA_KLATKE`) i reszta do następnej klatki.
 */
export function akumulujCzas(
  akumulator: number,
  dtKlatki: number,
): { kroki: number; akumulator: number } {
  const suma = akumulator + ogranicz(dtKlatki, 0, MAKS_CZAS_KLATKI);
  const kroki = Math.min(MAKS_KROKOW_NA_KLATKE, Math.floor(suma / KROK_SYMULACJI + 1e-9));
  return { kroki, akumulator: Math.max(0, suma - kroki * KROK_SYMULACJI) };
}

/** Rozglądanie (mysz, dotyk): ruch w prawo obraca w prawo, ruch w dół patrzy w dół. */
export function obrocWidok(
  stan: StanPieszego,
  dx: number,
  dy: number,
  czulosc: number,
): StanPieszego {
  return {
    ...stan,
    odchylenie: stan.odchylenie - dx * czulosc,
    pochylenie: ogranicz(stan.pochylenie - dy * czulosc, -MAKS_POCHYLENIE, MAKS_POCHYLENIE),
  };
}

export interface KameraPieszego {
  /** Metry w układzie sceny. */
  pozycja: [number, number, number];
  /** Punkt 1 m przed oczami. */
  cel: [number, number, number];
}

/**
 * Kamera pieszego: oczy na wysokości `WYSOKOSC_OCZU` nad posadzką (`poziom`), cel 1 m przed nimi (metry przez
 * `uklad`). `teren` (E11-03b) — wysokość terenu w punkcie (mm względem `y = 0` sceny): oczy = teren + wysokość
 * oka; kolizje zostają w rzucie 2D. Bez terenu pieszy chodzi po płaszczyźnie `y = 0`.
 */
export function kameraPieszego(
  stan: StanPieszego,
  srodek: Punkt,
  teren?: ((p: Punkt) => number) | null,
): KameraPieszego {
  const oczy = (teren ? teren(stan.pozycja) : 0) + (stan.poziom ?? 0) + WYSOKOSC_OCZU;
  const pozycja = punktNaScene(stan.pozycja, srodek, oczy);
  // Cel liczony w mm w układzie działki, do sceny dopiero przez `punktNaScene`.
  const poziomo = Math.cos(stan.pochylenie) * ODLEGLOSC_CELU;
  const cel = punktNaScene(
    [
      stan.pozycja[0] + Math.cos(stan.odchylenie) * poziomo,
      stan.pozycja[1] + Math.sin(stan.odchylenie) * poziomo,
    ],
    srodek,
    oczy + Math.sin(stan.pochylenie) * ODLEGLOSC_CELU,
  );
  return { pozycja, cel };
}

/**
 * Punkt leży na działce (wewnątrz granicy), jest wolny z zapasem i nie leży we wnętrzu
 * (ani na krawędzi) żadnego z `obrysow` budynków — start nie wypada w domu.
 */
function czyMiejsce(
  projekt: Projekt,
  indeks: IndeksPrzeszkod,
  p: Punkt,
  zapas: number,
  obrysy: readonly Punkt[][] = [],
): boolean {
  return (
    polozeniePunktu(p, projekt.site.boundary as readonly Punkt[]) === 'wewnatrz' &&
    czyWolne(indeks, p, PROMIEN_PIESZEGO + zapas) &&
    obrysy.every((o) => polozeniePunktu(p, o) === 'na-zewnatrz')
  );
}

/** Dom i kondygnacja o danym id wraz z poziomem posadzki; null — nie ma takiej kondygnacji. */
function kondygnacjaDomu(projekt: Projekt, id: string) {
  for (const o of projekt.objects) {
    if (o.type !== 'house') continue;
    const f = o.floors.find((x) => x.id === id);
    if (f) return { dom: o, f, poziom: poziomKondygnacji(o, id) ?? 0 };
  }
  return null;
}

/**
 * Start na kondygnacji ponad parterem (E13-01e): wolny punkt wewnątrz obrysu wewnętrznego domu,
 * najbliższy środkowi jego obwiedni (siatka 250 mm), patrzy wzdłuż osi x domu; null — kondygnacja
 * jest parterem / piwnicą albo nieznana (wtedy start na terenie) lub w domu nie ma miejsca.
 */
function startNaKondygnacji(
  projekt: Projekt,
  indeks: IndeksPrzeszkod,
  id: string | null,
): StanPieszego | null {
  const k = id === null ? null : kondygnacjaDomu(projekt, id);
  if (!k || id === null || (k.f.kind !== 'upper' && k.f.kind !== 'attic')) return null;
  const wewn = liniaWewnetrzna(obrysLokalny(k.dom), k.dom.wallThickness);
  if (!wewn) return null;
  const { naDzialke } = ukladDomu(k.dom);
  const wielokat = wewn.map(naDzialke);
  const { min, max } = obwiednia(wielokat);
  const srodek: Punkt = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  let najblizszy: Punkt | null = null;
  let odleglosc = Infinity;
  for (let x = min[0]; x <= max[0]; x += PIERSCIEN) {
    for (let y = min[1]; y <= max[1]; y += PIERSCIEN) {
      const d = Math.hypot(x - srodek[0], y - srodek[1]);
      if (
        d < odleglosc &&
        polozeniePunktu([x, y], wielokat) === 'wewnatrz' &&
        czyWolne(indeks, [x, y], PROMIEN_PIESZEGO + ZAPAS_STARTU)
      ) {
        najblizszy = [x, y];
        odleglosc = d;
      }
    }
  }
  if (!najblizszy) return null;
  const zero = naDzialke([0, 0]);
  const os = naDzialke([1, 0]);
  return {
    pozycja: najblizszy,
    odchylenie: Math.atan2(os[1] - zero[1], os[0] - zero[0]),
    pochylenie: 0,
    poziom: k.poziom,
    kondygnacja: id,
  };
}

/**
 * Start pieszego (deterministyczny): bok drogi, a bez drogi bok o normalnej zewnętrznej
 * najbliższej lokalnemu −y (remis — mniejszy indeks); środek boku odsunięty o 1500 mm do
 * wnętrza, patrzy do wnętrza. Zajęty punkt → kolejni kandydaci: odsunięcia 1500, 3000, 6000,
 * 10 000 mm (pętla zewnętrzna) × położenia na boku t = 0,5; 0,4; 0,6; … (wewnętrzna); dalej
 * siatka 500 mm po obwiedni granicy — wolny punkt najbliższy środka boku. Z `doKondygnacji` będącą
 * piętrem (E13-01e) pieszy zaczyna w domu na tej kondygnacji (`startNaKondygnacji`).
 */
export function startPieszego(
  projekt: Projekt,
  indeks: IndeksPrzeszkod,
  doKondygnacji: string | null = null,
): Wynik<StanPieszego> {
  const wDomu = startNaKondygnacji(projekt, indeks, doKondygnacji);
  if (wDomu) return sukces(wDomu);
  const granica = projekt.site.boundary as readonly Punkt[];
  const obrysy = obrysyBudynkow(projekt);
  const znak = orientacja(granica) === 'zgodnie' ? -1 : 1;
  // Zewnętrzna normalna boku (a → b) przy obiegu przeciwnym do zegara: (dy, −dx).
  const normalna = (k: number): Punkt => {
    const a = granica[k] as Punkt;
    const b = granica[(k + 1) % granica.length] as Punkt;
    const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [(znak * (b[1] - a[1])) / dl + 0, (-znak * (b[0] - a[0])) / dl + 0];
  };
  let bok = projekt.site.road?.edge ?? 0;
  if (!projekt.site.road) {
    let najlepszy = -Infinity;
    granica.forEach((_, k) => {
      const wynik = -normalna(k)[1];
      if (wynik > najlepszy) {
        najlepszy = wynik;
        bok = k;
      }
    });
  }
  const a = granica[bok] as Punkt;
  const b = granica[(bok + 1) % granica.length] as Punkt;
  const wnetrze: Punkt = [0 - normalna(bok)[0], 0 - normalna(bok)[1]];
  const odchylenie = Math.atan2(wnetrze[1], wnetrze[0]);
  const stan = (pozycja: Punkt): StanPieszego => ({ pozycja, odchylenie, pochylenie: 0 });
  const punktNaBoku = (t: number, odsuniecie: number): Punkt => [
    a[0] + (b[0] - a[0]) * t + wnetrze[0] * odsuniecie,
    a[1] + (b[1] - a[1]) * t + wnetrze[1] * odsuniecie,
  ];
  for (const odsuniecie of ODSUNIECIA_ZAPASOWE) {
    for (const t of POLOZENIA_NA_BOKU) {
      const p = punktNaBoku(t, odsuniecie);
      if (czyMiejsce(projekt, indeks, p, ZAPAS_STARTU, obrysy)) return sukces(stan(p));
    }
  }
  const srodekBoku = punktNaBoku(0.5, 0);
  const { min, max } = obwiednia(granica);
  let najblizszy: Punkt | null = null;
  let odleglosc = Infinity;
  for (let x = min[0]; x <= max[0]; x += SIATKA_STARTU) {
    for (let y = min[1]; y <= max[1]; y += SIATKA_STARTU) {
      const d = Math.hypot(x - srodekBoku[0], y - srodekBoku[1]);
      if (d < odleglosc && czyMiejsce(projekt, indeks, [x, y], ZAPAS_STARTU, obrysy)) {
        najblizszy = [x, y];
        odleglosc = d;
      }
    }
  }
  return najblizszy ? sukces(stan(najblizszy)) : porazka(BLAD_BRAK_MIEJSCA);
}

/**
 * Po zmianie projektu: pozycja nadal wolna — bez zmian; inaczej najbliższy wolny punkt poza budynkami
 * w pierścieniach co 250 mm do 5 m (kierunek patrzenia zostaje), inaczej `startPieszego`.
 * Błąd — brak jakiegokolwiek wolnego miejsca (wyjście ze spaceru z komunikatem).
 */
export function wyprowadzZPrzeszkody(
  stan: StanPieszego,
  projekt: Projekt,
  indeks: IndeksPrzeszkod,
): Wynik<StanPieszego> {
  if (stan.kondygnacja !== undefined) {
    // Spacer na piętrze: kondygnacja zniknęła → start na terenie; poziom mógł się zmienić (wysokości).
    const k = kondygnacjaDomu(projekt, stan.kondygnacja);
    if (!k) return startPieszego(projekt, indeks);
    const poprawiony = { ...stan, poziom: k.poziom };
    if (czyMiejsce(projekt, indeks, poprawiony.pozycja, 0)) return sukces(poprawiony);
    return startPieszego(projekt, indeks, stan.kondygnacja);
  }
  // Pieszy już stojący w budynku (wszedł drzwiami) zostaje; wyprowadzamy tylko z przeszkód.
  if (czyMiejsce(projekt, indeks, stan.pozycja, 0)) return sukces(stan);
  const obrysy = obrysyBudynkow(projekt);
  for (let r = PIERSCIEN; r <= MAKS_PROMIEN_WYPROWADZENIA; r += PIERSCIEN) {
    const ile = Math.max(8, Math.ceil((2 * Math.PI * r) / PIERSCIEN));
    for (let k = 0; k < ile; k++) {
      const kat = (2 * Math.PI * k) / ile;
      const p: Punkt = [stan.pozycja[0] + r * Math.cos(kat), stan.pozycja[1] + r * Math.sin(kat)];
      if (czyMiejsce(projekt, indeks, p, 0, obrysy)) return sukces({ ...stan, pozycja: p });
    }
  }
  const start = startPieszego(projekt, indeks);
  return start.ok ? sukces({ ...start.wartosc, pochylenie: stan.pochylenie }) : start;
}

/** Kody fizycznych klawiszy obsługiwanych w spacerze (`KeyboardEvent.code`, niezależne od układu). */
export const KODY_KLAWISZY_SPACERU: ReadonlySet<string> = new Set([
  'KeyW',
  'KeyA',
  'KeyS',
  'KeyD',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'ShiftLeft',
  'ShiftRight',
]);

/**
 * Stan sterowania spaceru poza Reactem: wejście zbierane przez obsługę zdarzeń (klawisze,
 * joystick, rozglądanie) i czytane w pętli rysowania oraz bieżący pieszy (dla kamery i haka
 * testowego). To nie jest stan projektu ani Reacta — nic stąd nie trafia do pliku ani historii.
 */
export class SterowanieSpaceru {
  private klawisze = new Set<string>();
  private joystick: [number, number] = [0, 0];
  private dx = 0;
  private dy = 0;
  private obudzenie: (() => void) | null = null;
  private pieszy: StanPieszego | null = null;

  /** Bieżący pieszy; `null` poza spacerem. */
  get stan(): StanPieszego | null {
    return this.pieszy;
  }

  ustawStan(stan: StanPieszego | null): void {
    this.pieszy = stan;
  }

  /** Funkcja proszącą o narysowanie klatki (rysowanie na żądanie). */
  ustawObudzenie(f: (() => void) | null): void {
    this.obudzenie = f;
  }

  private obudz(): void {
    this.obudzenie?.();
  }

  nacisnij(kod: string): void {
    this.klawisze.add(kod);
    this.obudz();
  }

  pusc(kod: string): void {
    this.klawisze.delete(kod);
    this.obudz();
  }

  /** Utrata fokusu, ukrycie karty: żaden klawisz nie zostaje „zacięty”. */
  zwolnijKlawisze(): void {
    this.klawisze.clear();
    this.obudz();
  }

  /** `[wbok, naprzód]`, −1…1. */
  ustawJoystick(wbok: number, naprzod: number): void {
    this.joystick = [wbok, naprzod];
    this.obudz();
  }

  /** Rozglądanie (rad): dodatnie dx — w prawo, dy — w dół. Sumowane do następnej klatki. */
  obroc(dx: number, dy: number): void {
    this.dx += dx;
    this.dy += dy;
    this.obudz();
  }

  /** Zebrane rozglądanie od ostatniego odczytu (i wyzerowanie). */
  pobierzObrot(): [number, number] {
    const wynik: [number, number] = [this.dx, this.dy];
    this.dx = 0;
    this.dy = 0;
    return wynik;
  }

  /** Wejście pieszego z klawiszy i joysticka. */
  wejscie(): WejsciePieszego {
    return wejscieZKlawiszy(this.klawisze, this.joystick);
  }

  /** Zerowanie wejścia (nowy spacer, koniec spaceru). */
  zeruj(): void {
    this.klawisze.clear();
    this.joystick = [0, 0];
    this.dx = 0;
    this.dy = 0;
  }
}

/**
 * Klawisze i joystick → wejście pieszego: W/↑ naprzód, S/↓ wstecz, D w prawo, A w lewo,
 * ← obrót w lewo, → obrót w prawo, Shift — szybciej. Przeciwne klawisze znoszą się.
 */
export function wejscieZKlawiszy(
  klawisze: ReadonlySet<string>,
  joystick: readonly [number, number] = [0, 0],
): WejsciePieszego {
  const os = (plus: readonly string[], minus: readonly string[]) =>
    (plus.some((k) => klawisze.has(k)) ? 1 : 0) - (minus.some((k) => klawisze.has(k)) ? 1 : 0);
  return {
    naprzod: os(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) + joystick[1],
    wbok: os(['KeyD'], ['KeyA']) + joystick[0],
    obrot: os(['ArrowLeft'], ['ArrowRight']),
    bieg: klawisze.has('ShiftLeft') || klawisze.has('ShiftRight'),
  };
}
