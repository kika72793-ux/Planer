import { RODZAJE, LICZBA_RODZAJOW } from './grafika/powierzchnie';
import type { RozmiarPx } from './prezentacja';

/**
 * Zdjęcie fotorealistyczne — śledzenie ścieżek promieni (E9-07). Czysty: bez Reacta, Three.js i WebGL
 * (rozdzielczości, dostępność, parametry z adresu, kafelki, krok pętli, podział trójkątów na rodzaje
 * powierzchni i materiał kopii sceny). Rysowanie jest w `grafika/pathtracing.ts` (osobny kawałek JS,
 * `three-gpu-pathtracer` + BVH ładowane dopiero po „Rozpocznij”), interfejs w `PanelFotorealizmu.tsx`.
 *
 * Wyłącznik bez wdrożenia: `FOTOREALIZM_WLACZONA` (`false` — w menu „Zdjęcie” nie ma opcji, moduł
 * śledzenia ścieżek nigdy się nie pobiera). Telefon i tablet (`(pointer: coarse)`) opcję widzą, ale
 * wyłączoną z opisem — komunikat zamiast zawieszenia karty.
 */

export const FOTOREALIZM_WLACZONA = true;

/** Domyślna liczba próbek na piksel, po której zdjęcie kończy się samo i zapisuje. */
export const PROBKI_DOMYSLNE = 256;
/** Największy obraz (px²): „Ekran” na wyświetlaczu o dużej gęstości jest ograniczany do Full HD. */
export const MAKS_PIKSELI = 1920 * 1080;
/** Powierzchnia obrazu (px²), którą karta rysuje w jednym kafelku (jedno wywołanie rysowania). */
const PIKSELI_NA_KAFELEK = 400_000;
/** Największy podział obrazu na kafelki w jednej osi. */
const MAKS_KAFELKOW_W_OSI = 6;

export type IdRozdzielczosciFoto = 'ekran' | 'fullhd';
export const ROZDZIELCZOSCI_FOTO: readonly { id: IdRozdzielczosciFoto; nazwa: string }[] = [
  { id: 'ekran', nazwa: 'Ekran' },
  { id: 'fullhd', nazwa: 'Full HD (1920×1080)' },
];

/** Fazy zdjęcia: nic, wybór rozdzielczości, budowa sceny i BVH, próbkowanie, zapis PNG. */
export type FazaFotorealizmu = 'brak' | 'konfiguracja' | 'przygotowanie' | 'probkowanie' | 'zapis';

export interface PamiecFotorealizmu {
  tekstury: number;
  geometrie: number;
}

/** Stan do paska postępu i do haka e2e `__scena.fotorealizm`. */
export interface InfoFotorealizmu {
  faza: FazaFotorealizmu;
  probki: number;
  cel: number;
  szerokosc: number;
  wysokosc: number;
  /** Pamięć tymczasowego renderera w trakcie zdjęcia (`info.memory`); `null` — renderera nie ma. */
  pamiec: PamiecFotorealizmu | null;
  /** Po zakończeniu: pamięć renderera po zwolnieniu zasobów i czy kontekst został zwolniony. */
  po: { pamiec: PamiecFotorealizmu; zwolniony: boolean } | null;
}

export const BRAK_FOTOREALIZMU: InfoFotorealizmu = {
  faza: 'brak',
  probki: 0,
  cel: 0,
  szerokosc: 0,
  wysokosc: 0,
  pamiec: null,
  po: null,
};

/** Wynik zwolnienia, gdy anulowano zanim powstał jakikolwiek zasób (np. w trakcie ładowania modułu). */
export const PO_BEZ_ZASOBOW: NonNullable<InfoFotorealizmu['po']> = {
  pamiec: { tekstury: 0, geometrie: 0 },
  zwolniony: true,
};

/** Stan po anulowaniu/zakończeniu: faza „brak”, bez renderera, z wynikiem zwolnienia (`po`). */
export function stanPoZwolnieniu(
  poprzedni: InfoFotorealizmu,
  po: NonNullable<InfoFotorealizmu['po']> = PO_BEZ_ZASOBOW,
): InfoFotorealizmu {
  return { ...poprzedni, faza: 'brak', pamiec: null, po };
}

/** „Zatrzymaj i zapisz” działa tylko w próbkowaniu i dopiero po pierwszej próbce. */
export function czyMoznaZapisac(faza: FazaFotorealizmu, probki: number): boolean {
  return faza === 'probkowanie' && probki >= 1;
}

export type DostepnoscFotorealizmu = { dostepna: true } | { dostepna: false; powod: string };

/** Fotorealizm tylko na komputerze (bez `(pointer: coarse)`) i gdy obraz mieści się w teksturze karty. */
export function dostepnoscFotorealizmu(srodowisko: {
  dotyk: boolean;
  maksTekstury: number;
}): DostepnoscFotorealizmu {
  if (srodowisko.dotyk) return { dostepna: false, powod: 'tylko na komputerze' };
  if (srodowisko.maksTekstury < 1920) {
    return { dostepna: false, powod: 'karta graficzna ma za małe tekstury' };
  }
  return { dostepna: true };
}

/** Przeskalowuje obraz do `MAKS_PIKSELI` z zachowaniem proporcji (liczby całkowite, co najmniej 1 × 1). */
export function ograniczRozmiar(r: RozmiarPx, maksPikseli: number = MAKS_PIKSELI): RozmiarPx {
  const szer = Math.max(1, Math.round(r.szerokosc));
  const wys = Math.max(1, Math.round(r.wysokosc));
  if (szer * wys <= maksPikseli) return { szerokosc: szer, wysokosc: wys };
  const skala = Math.sqrt(maksPikseli / (szer * wys));
  return {
    szerokosc: Math.max(1, Math.floor(szer * skala)),
    wysokosc: Math.max(1, Math.floor(wys * skala)),
  };
}

/** Rozmiar zdjęcia: „Ekran” = bufor płótna (do Full HD), „Full HD” = 1920×1080; parametr testowy nadpisuje oba. */
export function rozmiarFoto(
  id: IdRozdzielczosciFoto,
  ekran: RozmiarPx,
  test: ParametryTestowe | null = null,
): RozmiarPx {
  if (test) return { szerokosc: test.szerokosc, wysokosc: test.wysokosc };
  if (id === 'fullhd') return { szerokosc: 1920, wysokosc: 1080 };
  return ograniczRozmiar(ekran);
}

export interface ParametryTestowe {
  szerokosc: number;
  wysokosc: number;
  probki: number;
}

/**
 * Parametr adresu `?fotorealizm=SZERxWYSxPROBKI` (np. `320x180x4`) — tylko obniża jakość zdjęcia (testy na
 * renderowaniu programowym). Poza zakresem 16…1920 px i 1…4096 próbek albo w złym formacie: `null`.
 */
export function parametryTestowe(search: string): ParametryTestowe | null {
  const wartosc = new URLSearchParams(search).get('fotorealizm');
  const m = wartosc ? /^(\d{1,4})x(\d{1,4})x(\d{1,4})$/.exec(wartosc) : null;
  if (!m) return null;
  const [szerokosc, wysokosc, probki] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const wZakresie = (x: number, od: number, doo: number) => x >= od && x <= doo;
  if (!wZakresie(szerokosc, 16, 1920) || !wZakresie(wysokosc, 16, 1920)) return null;
  if (!wZakresie(probki, 1, 4096)) return null;
  return { szerokosc, wysokosc, probki };
}

/** Liczba kafelków w osi: im większy obraz, tym krótsze pojedyncze wywołanie rysowania (nie zawiesza GPU). */
export function kafelki(r: RozmiarPx): number {
  const n = Math.ceil(Math.sqrt((r.szerokosc * r.wysokosc) / PIKSELI_NA_KAFELEK));
  return Math.min(MAKS_KAFELKOW_W_OSI, Math.max(1, n));
}

/** Docelowy czas jednego kroku (jednego kafelka) na karcie graficznej, ms: między krokami interfejs oddycha. */
export const CZAS_KROKU_MS = 40;
/** Największy podział obrazu na kafelki w jednej osi przy adaptacji. */
export const MAKS_KAFELKOW_ADAPTACJA = 16;

/**
 * Nowy podział obrazu na kafelki (w osi) po zmierzeniu kroku: `czasKrokuMs` to czas jednego kafelka przy
 * `biezace` × `biezace` kafelkach. Czas całej próbki ≈ czas kafelka × biezace²; dobieramy tyle kafelków, by krok
 * trwał ok. `CZAS_KROKU_MS`. Wewnątrz pasma [1/3, 3/2] celu bez zmiany (brak oscylacji).
 */
export function kafelkiDlaCzasu(biezace: number, czasKrokuMs: number): number {
  const b = Math.max(1, Math.round(biezace));
  if (!(czasKrokuMs >= 0)) return b;
  if (czasKrokuMs <= CZAS_KROKU_MS * 1.5 && czasKrokuMs >= CZAS_KROKU_MS / 3) return b;
  const calaProbka = czasKrokuMs * b * b;
  const n = Math.ceil(Math.sqrt(calaProbka / CZAS_KROKU_MS));
  return Math.min(MAKS_KAFELKOW_ADAPTACJA, Math.max(1, n));
}

/** Ułamek postępu 0…1 (`cel` ≤ 0 → 0). */
export function ulamekPostepu(probki: number, cel: number): number {
  if (!(cel > 0)) return 0;
  return Math.min(1, Math.max(0, probki / cel));
}

export function opisPostepu(probki: number, cel: number): string {
  return `Próbki: ${probki} z ${cel}`;
}

// ---------------------------------------------------------------------------------------------
// Kopia sceny dla śledzenia ścieżek: materiały wg rodzaju powierzchni

/** Przezroczystość szyb w kopii sceny (stochastyczna, bez załamania — szyba to cienka płaszczyzna). */
export const PRZEZROCZYSTOSC_SZKLA = 0.3;
/** Najmniejsza szorstkość: idealne lustro dawałoby szum w odbiciach słońca. */
export const MIN_SZORSTKOSC = 0.04;

export interface MaterialFoto {
  roughness: number;
  metalness: number;
  /** 1 — nieprzezroczysty. */
  przezroczystosc: number;
}

/** Materiał kopii sceny dla rodzaju powierzchni (indeks z atrybutu `powierzchnia`); nieznany indeks → neutralny. */
export function materialFoto(indeks: number): MaterialFoto {
  const i = Number.isInteger(indeks) && indeks >= 0 && indeks < LICZBA_RODZAJOW ? indeks : 0;
  const rodzaj = RODZAJE[i] ?? RODZAJE[0];
  const szklo = rodzaj.nazwa === 'szklo' || rodzaj.nazwa === 'szklo-swiatlo';
  return {
    roughness: Math.max(MIN_SZORSTKOSC, rodzaj.roughness),
    metalness: rodzaj.metalness,
    przezroczystosc: szklo ? PRZEZROCZYSTOSC_SZKLA : 1,
  };
}

/**
 * Rodzaje powierzchni trójkątów siatki bez indeksów: dla każdego rodzaju lista numerów trójkątów.
 * Rodzaj trójkąta to wartość atrybutu `powierzchnia` jego pierwszego wierzchołka (siatki niosą ten sam
 * rodzaj w całym trójkącie); bez atrybutu wszystkie trójkąty są rodzaju 0.
 */
export function trojkatyWgRodzaju(
  rodzaje: ArrayLike<number> | null,
  liczbaTrojkatow: number,
): Map<number, number[]> {
  const wynik = new Map<number, number[]>();
  for (let t = 0; t < liczbaTrojkatow; t++) {
    const surowy = rodzaje ? Math.round(rodzaje[3 * t] ?? 0) : 0;
    const r = surowy >= 0 && surowy < LICZBA_RODZAJOW ? surowy : 0;
    const lista = wynik.get(r);
    if (lista) lista.push(t);
    else wynik.set(r, [t]);
  }
  return wynik;
}

/**
 * Wybiera z atrybutu bez indeksów (`rozmiar` liczb na wierzchołek) dane podanych trójkątów, w kolejności listy.
 */
export function zbierzTrojkaty(
  dane: ArrayLike<number>,
  rozmiar: number,
  trojkaty: readonly number[],
): Float32Array {
  const wynik = new Float32Array(trojkaty.length * 3 * rozmiar);
  let o = 0;
  for (const t of trojkaty) {
    const od = t * 3 * rozmiar;
    for (let i = 0; i < 3 * rozmiar; i++) wynik[o++] = dane[od + i] ?? 0;
  }
  return wynik;
}

/** Łączy kawałki w jedną tablicę (kolejność zachowana). */
export function polacz(kawalki: readonly Float32Array[]): Float32Array {
  let suma = 0;
  for (const k of kawalki) suma += k.length;
  const wynik = new Float32Array(suma);
  let o = 0;
  for (const k of kawalki) {
    wynik.set(k, o);
    o += k.length;
  }
  return wynik;
}

/**
 * Natężenie oświetlenia nieba w kopii sceny: światło półkuli sceny (irradiancja) zamieniamy na luminancję
 * jednolitego nieba (`E / π`) i dodajemy natężenie oświetlenia obrazem sceny.
 */
export function natezenieNieba(hemisfera: number, srodowisko: number): number {
  return Math.max(0, hemisfera) / Math.PI + Math.max(0, srodowisko);
}
