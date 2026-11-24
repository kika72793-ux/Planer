import { KATEGORIA, type TypObiektu } from '@/projekt/obiekty';
import type { PomiarKlatek } from './pomiar';

/**
 * Poziomy jakości sceny (E3-05, ADR-025): tabela, dobór startowy i adaptacja po czasach klatek.
 * Czysty: bez Reacta i Three.js.
 */

export interface PoziomJakosci {
  /** Największy DPR bufora; rzeczywisty to min(to, `devicePixelRatio`). */
  dprMaks: number;
  /** Bok mapy cieni (px); `null` — bez cieni. */
  rozmiarCieni: number | null;
  /** Które obiekty rzucają cień: wszystkie modele, tylko budynki i zadaszenia, albo nikt. */
  rzucaja: 'wszystkie' | 'budynki' | 'nikt';
  /** Szczegół powierzchni (E9-01): 0 — płaskie kolory, 1 — tekstury + PBR, 2 — dodatkowo normalna. */
  szczegol: 0 | 1 | 2;
  /** Renderer (E9-08): WebGPU (z automatyczną rezerwą WebGL2) albo wymuszony WebGL2. */
  renderer: 'webgpu' | 'webgl';
  /** Niebo fizyczne + oświetlenie obrazem z nieba (E9-02); `false` — płaskie tło, bez środowiska. */
  niebo: boolean;
  /**
   * Okluzja otoczenia GTAO (E9-03): `brak`, `polowa` (obliczana w połowie rozdzielczości) albo
   * `pelna`. Wymaga łańcucha efektów (patrz `efektyPoziomu`).
   */
  ao: Okluzja;
  /** Lekki bloom (E9-03); wymaga łańcucha efektów. */
  bloom: boolean;
  /**
   * Antyaliasing: `msaa` — sprzętowy, renderer rysuje wprost (bez łańcucha); `fxaa` i `smaa` —
   * w łańcuchu efektów (bufor sceny bez MSAA).
   */
  aa: Antyaliasing;
  /**
   * Odbicia w ekranie SSR (E9-03d, ADR-038): szyby i metal (powierzchnie o niskiej szorstkości)
   * odbijają to, co widać na ekranie. Tylko Ultra; wymaga łańcucha efektów i przebiegu sceny z MRT.
   */
  ssr: boolean;
  /**
   * Światło odbite SSGI (E9-03d, ADR-038): kolor sąsiednich powierzchni „przecieka” na oświetlone
   * miejsca. Daje też okluzję otoczenia, więc zastępuje wtedy GTAO (`ao` nadal oznacza „AO włączone”).
   * Tylko Ultra; wymaga łańcucha efektów i przebiegu sceny z MRT.
   */
  ssgi: boolean;
  /**
   * Cienie kaskadowe (E9-03c): łączna liczba kaskad — 1 to pojedyncza mapa całej działki, 2 i 3
   * dokładają okna bliskie wokół kamery (ostre blisko, szersze daleko). Bez cieni
   * (`rozmiarCieni: null`) pole nic nie znaczy; na urządzeniu ograniczonym patrz `kaskadyPoziomu`.
   */
  kaskady: 1 | 2 | 3;
  /** Miękkie krawędzie cieni (E9-03c): promień filtru PCF nie mniejszy niż `PROMIEN_MIEKKI`. */
  miekkie: boolean;
  /** Roślinność i teren (E9-04). */
  roslinnosc: RoslinnoscPoziomu;
  /** Szczegóły architektury budynków (E9-10). */
  architektura: ArchitekturaPoziomu;
  /**
   * Kondygnacje domu w 3D (E13-01e, ADR-039): stropy i przełącznik „Pokaż do kondygnacji”. `false` —
   * wyłącznik: scena rysuje dom jak przed etapem 13 (bez stropów, pełny widok); otwory i ściany działowe
   * nadal leżą na poziomie swojej kondygnacji. Stropy nie dokładają wywołań rysowania (część siatki domu).
   */
  kondygnacje: boolean;
  /**
   * Wykończenia pomieszczeń w 3D (E13-04c, ADR-039): posadzki, sufity i okładzina ścian od wnętrza wg
   * `rozstrzygnijWykonczenie` (płaskie okładziny w siatce domu — bez dodatkowych wywołań rysowania). `false`
   * — wyłącznik: dom jak przed E13-04c (poziom 4 = „jak dziś”). Niezależny od `kondygnacje`.
   */
  wykonczenia: boolean;
  /**
   * Meble w 3D (E15-01e, ADR-040): jedna scalona siatka mebli na dom (+1 wywołanie rysowania i +1 w przebiegu
   * cieni, tylko dla domu z meblami). `false` — wyłącznik: scena nie buduje ani nie rysuje mebli, katalog nie
   * jest pobierany.
   */
  meble: boolean;
  /**
   * Budowa w czasie (E16-03b, ADR-041): scena przyjmuje `widokBudowy` i przebudowuje budynki (filtr części,
   * fundament, surowy mur). `false` — wyłącznik: widok budowy jest ignorowany, dom zawsze pełny. Nie dokłada
   * wywołań rysowania (części w siatce domu).
   */
  budowa: boolean;
  /**
   * Teren z NMT (E11-03b, ADR-045): największa liczba trójkątów siatki terenu (z otoczeniem; decymacja węzłów
   * NMT, patrz `krokDecymacji`); 0 — wyłącznik: teren płaski jak przed etapem 11, nawet gdy dane NMT są.
   * Siatka to dwa węzły sceny (działka i otoczenie, jak dotąd): bez dodatkowych wywołań rysowania.
   */
  terenNmt: number;
  /**
   * Ortofotomapa jako tekstura terenu (E11-03c, ADR-045): dłuższy bok tekstury w pikselach (zdjęcie skalowane
   * w dół do tej wartości, z mipmapami); 0 — wyłącznik: teren z trawą jak dotąd, tekstura nie jest wczytywana.
   * Telefon (poziomy 1–3) ≤ 2048 px = ≤ 22 MB (`LIMIT_PAMIECI_ORTO_B`). Bez dodatkowych wywołań rysowania.
   */
  teksturaOrto: number;
}

/**
 * Szczegóły architektury budynków (E9-10). Każde pole to osobny przełącznik, a poziom 4 (Oszczędna)
 * to dawny wygląd (gołe ściany, dach i szyby). Elementy powstają w siatce budynku (część `szczegoly`),
 * więc włączone nie dokładają wywołań rysowania — tylko trójkąty (kilkaset na dom).
 */
export interface ArchitekturaPoziomu {
  /**
   * Okna i drzwi: rama z grubością, parapet zewnętrzny (okna), ościeżnica drzwi z progiem i ciemne,
   * odbijające szkło (SSR na Ultra je odbija).
   */
  okna: boolean;
  /** Rynny wzdłuż okapów, rury spustowe, pas podokapowy (obróbka) i gąsiory na kalenicy i narożach. */
  rynny: boolean;
  /** Komin w kalenicy domu z dachem spadzistym (pozycja z id budynku). */
  komin: boolean;
  /** Pas cokołu (30 cm) u dołu ścian — inna powierzchnia niż tynk. */
  cokol: boolean;
  /**
   * Nocą (słońce pod horyzontem) okna świecą ciepłym światłem, a przy drzwiach wejściowych domu jest lampa
   * (sama emisja — bez świateł punktowych). Bloom z E9-03 podchwytuje je na Ultra.
   */
  swiatloNocne: boolean;
}

/**
 * Roślinność i teren (E9-04). Każde pole to osobny przełącznik: poziom może wyłączyć dowolny efekt,
 * a poziom 4 wraca do wyglądu sprzed E9-04 (jedna elipsoida / stożek, linia granicy, płaski kolor trawy).
 */
export interface RoslinnoscPoziomu {
  /**
   * Bogate bryły drzew i krzewów: korona z kilku płatów (liściaste, krzewy) albo z pięter stożków
   * (iglaste), każda z własnym zestawem losowym z id obiektu. `false` — dawna bryła (132 trójkąty).
   */
  bogate: boolean;
  /**
   * LOD: pełna bryła, gdy średnica korony / odległość od kamery ≥ tej wartości (z histerezą);
   * dalej — uproszczona bryła bazowa. 0 — zawsze uproszczona (nie dotyczy poziomów bez `bogate`).
   */
  lodProg: number;
  /** Ruch koron na wietrze — tylko w spacerze (tam rysujemy klatki przy ruchu); wymaga `bogate`. */
  wiatr: boolean;
  /** Promień (m) wokół pieszego, w którym rysujemy kępki trawy; 0 — bez trawy. */
  trawaPromienM: number;
  /** Bok komórki rozmieszczenia kępek (m): jedna kępka na komórkę, więc mniej = gęściej. */
  trawaKomorkaM: number;
  /** Makro szum koloru trawy terenu (łaty ciemniejsze i jaśniejsze). */
  makro: boolean;
  /** Obrzeże działki jako niski pas w 3D (zamiast cienkiej linii granicy). */
  obrzeze: boolean;
}

export type Okluzja = 'brak' | 'polowa' | 'pelna';
export type Antyaliasing = 'msaa' | 'fxaa' | 'smaa';

/** Wszystkie szczegóły architektury (poziomy 0–3: ta sama referencja, więc zmiana poziomu nie przelicza siatek). */
export const ARCHITEKTURA_PELNA: ArchitekturaPoziomu = {
  okna: true,
  rynny: true,
  komin: true,
  cokol: true,
  swiatloNocne: true,
};

/** Bez szczegółów — wygląd sprzed E9-10 (poziom 4). */
export const ARCHITEKTURA_BRAK: ArchitekturaPoziomu = {
  okna: false,
  rynny: false,
  komin: false,
  cokol: false,
  swiatloNocne: false,
};

export const POZIOMY_JAKOSCI: readonly PoziomJakosci[] = [
  {
    dprMaks: 2,
    rozmiarCieni: 2048,
    rzucaja: 'wszystkie',
    szczegol: 2,
    renderer: 'webgpu',
    niebo: true,
    ao: 'pelna',
    bloom: true,
    aa: 'smaa',
    ssr: true,
    ssgi: true,
    kaskady: 3,
    miekkie: true,
    roslinnosc: {
      bogate: true,
      lodProg: 0.02,
      wiatr: true,
      trawaPromienM: 15,
      trawaKomorkaM: 0.55,
      makro: true,
      obrzeze: true,
    },
    architektura: ARCHITEKTURA_PELNA,
    kondygnacje: true,
    wykonczenia: true,
    meble: true,
    budowa: true,
    terenNmt: 24000,
    teksturaOrto: 4096,
  },
  {
    dprMaks: 1.5,
    rozmiarCieni: 1024,
    rzucaja: 'budynki',
    szczegol: 2,
    renderer: 'webgl',
    niebo: true,
    ao: 'polowa',
    bloom: false,
    aa: 'fxaa',
    ssr: false,
    ssgi: false,
    kaskady: 2,
    miekkie: true,
    roslinnosc: {
      bogate: true,
      lodProg: 0.035,
      wiatr: true,
      trawaPromienM: 10,
      trawaKomorkaM: 0.7,
      makro: true,
      obrzeze: true,
    },
    architektura: ARCHITEKTURA_PELNA,
    kondygnacje: true,
    wykonczenia: true,
    meble: true,
    budowa: true,
    terenNmt: 16000,
    teksturaOrto: 2048,
  },
  {
    dprMaks: 1.25,
    rozmiarCieni: 1024,
    rzucaja: 'budynki',
    szczegol: 1,
    renderer: 'webgl',
    niebo: true,
    ao: 'brak',
    bloom: false,
    aa: 'msaa',
    ssr: false,
    ssgi: false,
    kaskady: 1,
    miekkie: true,
    roslinnosc: {
      bogate: true,
      lodProg: 0.06,
      wiatr: true,
      trawaPromienM: 0,
      trawaKomorkaM: 0,
      makro: true,
      obrzeze: true,
    },
    architektura: ARCHITEKTURA_PELNA,
    kondygnacje: true,
    wykonczenia: true,
    meble: true,
    budowa: true,
    terenNmt: 8000,
    teksturaOrto: 2048,
  },
  {
    dprMaks: 1,
    rozmiarCieni: 512,
    rzucaja: 'budynki',
    szczegol: 1,
    renderer: 'webgl',
    niebo: true,
    ao: 'brak',
    bloom: false,
    aa: 'msaa',
    ssr: false,
    ssgi: false,
    kaskady: 1,
    miekkie: false,
    roslinnosc: {
      bogate: false,
      lodProg: 0,
      wiatr: false,
      trawaPromienM: 0,
      trawaKomorkaM: 0,
      makro: false,
      obrzeze: true,
    },
    architektura: ARCHITEKTURA_PELNA,
    kondygnacje: true,
    wykonczenia: true,
    meble: true,
    budowa: true,
    terenNmt: 4000,
    teksturaOrto: 1024,
  },
  {
    dprMaks: 1,
    rozmiarCieni: null,
    rzucaja: 'nikt',
    szczegol: 0,
    renderer: 'webgl',
    niebo: false,
    ao: 'brak',
    bloom: false,
    aa: 'msaa',
    ssr: false,
    ssgi: false,
    kaskady: 1,
    miekkie: false,
    roslinnosc: {
      bogate: false,
      lodProg: 0,
      wiatr: false,
      trawaPromienM: 0,
      trawaKomorkaM: 0,
      makro: false,
      obrzeze: false,
    },
    architektura: ARCHITEKTURA_BRAK,
    kondygnacje: true,
    wykonczenia: false,
    meble: false,
    budowa: true,
    terenNmt: 2000,
    teksturaOrto: 0,
  },
];

export const NAJNIZSZY_POZIOM = POZIOMY_JAKOSCI.length - 1;

export interface ProfilJakosci {
  poziomStartowy: number;
  /** `shadow.radius` światła (miękkość krawędzi PCF). */
  promienCieni: number;
}

/** Profil startowy (ADR-021, ADR-025): telefon (wskaźnik dotykowy) — poziom 1, komputer — 0. */
export function profilJakosci(dotyk: boolean): ProfilJakosci {
  return dotyk ? { poziomStartowy: 1, promienCieni: 1 } : { poziomStartowy: 0, promienCieni: 3 };
}

/** Najmniejszy promień filtru PCF (teksele) na poziomach z miękkimi krawędziami (E9-03c). */
export const PROMIEN_MIEKKI = 3;

/**
 * Promień filtru PCF poziomu: poziomy z miękkimi krawędziami (0–2) mają co najmniej `PROMIEN_MIEKKI`
 * (telefon z profilu miałby 1), pozostałe — wartość z profilu urządzenia, jak dotąd.
 */
export function promienCieniPoziomu(numer: number, profil: ProfilJakosci): number {
  return poziomJakosci(numer).miekkie
    ? Math.max(profil.promienCieni, PROMIEN_MIEKKI)
    : profil.promienCieni;
}

/**
 * Wymuszenie trawy parametrem adresu (E9-04): `?trawa=1` — kępki trawy według tabeli poziomu mimo
 * ograniczenia renderowania programowego (diagnostyka, testy), `?trawa=0` — bez trawy; brak parametru
 * lub inna wartość → `null` (decyduje urządzenie).
 */
export function wymuszenieTrawy(search: string): boolean | null {
  const wartosc = new URLSearchParams(search).get('trawa');
  if (wartosc === '1') return true;
  if (wartosc === '0') return false;
  return null;
}

/**
 * Promień trawy (m) faktycznie używany na poziomie (E9-04): z tabeli, ale **renderowanie programowe
 * (SwiftShader, llvmpipe — m.in. e2e) w trybie Auto jej nie rysuje**: tysiące kępek kosztują tam
 * jedną czwartą czasu klatki spaceru (zmierzone), a ADR-025 pilnuje klatek, nie wyglądu. Jak przy łańcuchu
 * efektów i kaskadach cieni ręczny wybór poziomu (`reczny`, E9-03b) znosi ograniczenie, a `wymuszenie`
 * (`?trawa=`) ma pierwszeństwo przed wszystkim.
 */
export function promienTrawy(
  numer: number,
  wejscie: { programowy: boolean; reczny: boolean; wymuszenie: boolean | null },
): number {
  if (wejscie.wymuszenie === false) return 0;
  const ograniczona = wejscie.programowy && !wejscie.reczny && wejscie.wymuszenie !== true;
  return ograniczona ? 0 : poziomJakosci(numer).roslinnosc.trawaPromienM;
}

/** Tryb cieni w scenie: kaskady wokół kamery, jedna mapa działki albo brak cieni. */
export type TrybCieni = 'kaskadowe' | 'pojedyncza' | 'brak';

/**
 * Czy urządzenie jest „ograniczone” dla kaskad cieni: renderowanie programowe (SwiftShader, llvmpipe —
 * m.in. e2e) w trybie Auto dostaje pojedynczą mapę, bo każde przeliczenie okien to kolejne przebiegi
 * cieni liczone na CPU. Poziom wybrany ręcznie (`reczny`, E9-03b) znosi ograniczenie — jak przy
 * łańcuchu efektów. Telefon i tablet (`dotyk`) w trybie Auto też mają jedną mapę (ADR-038).
 */
export function cienieOgraniczone(wejscie: {
  programowy: boolean;
  reczny: boolean;
  dotyk?: boolean;
}): boolean {
  return (wejscie.programowy || wejscie.dotyk === true) && !wejscie.reczny;
}

/** Liczba kaskad cieni faktycznie używana na poziomie: 0 — bez cieni, 1 — pojedyncza, 2–3 — kaskadowe. */
export function kaskadyPoziomu(numer: number, ograniczone: boolean): number {
  const { rozmiarCieni, kaskady } = poziomJakosci(numer);
  if (rozmiarCieni === null) return 0;
  return ograniczone ? 1 : kaskady;
}

/** Tryb cieni dla liczby kaskad z `kaskadyPoziomu`. */
export function trybCieni(kaskady: number): TrybCieni {
  return kaskady <= 0 ? 'brak' : kaskady === 1 ? 'pojedyncza' : 'kaskadowe';
}

/** Poziom z zakresu tabeli (numer spoza zakresu albo ułamek → najbliższy dozwolony). */
export function poziomJakosci(numer: number): PoziomJakosci {
  const i = Math.min(NAJNIZSZY_POZIOM, Math.max(0, Math.trunc(numer)));
  return POZIOMY_JAKOSCI[i] as PoziomJakosci;
}

/** Efekty obrazu faktycznie włączone na poziomie (E9-03): z tabeli i ograniczeń urządzenia. */
export interface EfektyPoziomu {
  ao: Okluzja;
  bloom: boolean;
  aa: Antyaliasing;
  /** Odbicia w ekranie (E9-03d): tylko w łańcuchu, razem z przebiegiem sceny z MRT. */
  ssr: boolean;
  /** Światło odbite SSGI (E9-03d); zastępuje GTAO jako źródło okluzji. */
  ssgi: boolean;
  /**
   * Czy scena idzie przez łańcuch efektów (render do bufora + przebiegi pełnoekranowe). `false` —
   * renderer rysuje wprost (MSAA); tak jest na poziomach bez AO, bloomu, SSR i SSGI oraz na
   * urządzeniach ograniczonych.
   */
  lancuch: boolean;
}

/**
 * Efekty poziomu. Urządzenie ograniczone (`ograniczone`: telefon i tablet — wskaźnik dotykowy,
 * ADR-025 — albo renderowanie programowe, patrz `czyRendererProgramowy`) nigdy nie dostaje
 * łańcucha: bez AO, bloomu, SSR i SSGI, sprzętowy MSAA; poziom startowy telefonu (1) ma w tabeli AO,
 * ale nie dla niego. Łańcuch istnieje tylko wtedy, gdy jest AO, bloom, SSR albo SSGI (sam
 * antyaliasing nie uzasadnia bufora pośredniego, bo MSAA rysuje wprost); wtedy `aa` pochodzi z
 * tabeli, inaczej to `msaa`. SSR i SSGI wymagają łańcucha (przebieg sceny z MRT), nawet bez AO.
 */
export function efektyPoziomu(numer: number, ograniczone: boolean): EfektyPoziomu {
  const { ao, bloom, aa, ssr, ssgi } = poziomJakosci(numer);
  if (ograniczone || (ao === 'brak' && !bloom && !ssr && !ssgi)) {
    return { ao: 'brak', bloom: false, aa: 'msaa', ssr: false, ssgi: false, lancuch: false };
  }
  return { ao, bloom, aa, ssr, ssgi, lancuch: true };
}

/**
 * Te same efekty bez SSR i SSGI (E9-03d): wracamy do nich, gdy łańcuch z odbiciami przestał rysować.
 * Okluzja wraca do GTAO (`ao` zostaje); bez AO i bloomu łańcucha już nie ma (MSAA, rysowanie wprost).
 */
export function bezOdbic(efekty: EfektyPoziomu): EfektyPoziomu {
  if (efekty.ao === 'brak' && !efekty.bloom) {
    return { ao: 'brak', bloom: false, aa: 'msaa', ssr: false, ssgi: false, lancuch: false };
  }
  return { ...efekty, ssr: false, ssgi: false };
}

/** Fragment `WebGL2RenderingContext`, którego używa `opisGpu` (bez typów DOM — warstwa czysta). */
interface KontekstGl {
  getExtension(nazwa: string): { UNMASKED_RENDERER_WEBGL: number } | null;
  getParameter(nazwa: number): unknown;
  RENDERER: number;
}

/**
 * Opis karty graficznej backendu WebGL2 (`UNMASKED_RENDERER_WEBGL`, gdy przeglądarka go ujawnia);
 * `''` dla WebGPU i gdy brak informacji.
 */
export function opisGpu(renderer: unknown): string {
  const gl = (renderer as { backend?: { gl?: KontekstGl | null } }).backend?.gl;
  if (!gl) return '';
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  } catch {
    return '';
  }
}

/**
 * Czy opis karty graficznej (`UNMASKED_RENDERER_WEBGL`) wskazuje na renderowanie programowe
 * (SwiftShader, llvmpipe, Microsoft Basic Render Driver…). Bez GPU efekty ekranowe kosztowałyby
 * kilka razy więcej niż cała scena (pomiar na SwiftShader: ×2,8 na poziomie 0), więc łańcucha tam nie ma.
 */
export function czyRendererProgramowy(opis: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(opis);
}

/**
 * Wymuszenie efektów parametrem adresu: `?efekty=1` — łańcuch według tabeli mimo ograniczeń
 * urządzenia (telefon, renderowanie programowe; do diagnostyki i testów), `?efekty=0` — bez
 * łańcucha; brak parametru lub inna wartość → `null` (decyduje urządzenie).
 */
export function wymuszenieEfektow(search: string): boolean | null {
  const wartosc = new URLSearchParams(search).get('efekty');
  if (wartosc === '1') return true;
  if (wartosc === '0') return false;
  return null;
}

/**
 * Czy urządzenie jest „ograniczone” dla łańcucha efektów (argument `efektyPoziomu`). Kolejność:
 * 1. `?efekty=` (`wymuszenie`) ma zawsze pierwszeństwo (`1` — nieograniczone, `0` — ograniczone);
 * 2. ręczny wybór poziomu w interfejsie (E9-03b, `reczny`) to świadoma decyzja użytkownika —
 *    telefon i renderowanie programowe dostają wtedy łańcuch, jeśli poziom go ma w tabeli;
 * 3. w trybie Auto decyduje urządzenie (wskaźnik dotykowy albo renderowanie programowe).
 */
export function urzadzenieOgraniczone(wejscie: {
  dotyk: boolean;
  programowy: boolean;
  wymuszenie: boolean | null;
  reczny: boolean;
}): boolean {
  if (wejscie.wymuszenie !== null) return !wejscie.wymuszenie;
  if (wejscie.reczny) return false;
  return wejscie.dotyk || wejscie.programowy;
}

/** DPR bufora na poziomie: min(DPR maks. poziomu, DPR urządzenia); nieprawidłowy DPR urządzenia → 1. */
export function dprPoziomu(numer: number, dprUrzadzenia: number): number {
  const urzadzenia = Number.isFinite(dprUrzadzenia) && dprUrzadzenia > 0 ? dprUrzadzenia : 1;
  return Math.min(poziomJakosci(numer).dprMaks, urzadzenia);
}

/** Czy obiekt tego typu rzuca cień na tym poziomie (telefon: tylko budynki i zadaszenia). */
export function rzucaCien(typ: TypObiektu, numer: number): boolean {
  const { rozmiarCieni, rzucaja } = poziomJakosci(numer);
  if (rozmiarCieni === null || rzucaja === 'nikt') return false;
  if (rzucaja === 'wszystkie') return true;
  const kategoria = KATEGORIA[typ];
  return kategoria === 'budynek' || kategoria === 'zadaszenie';
}

/** Progi adaptacji (ADR-025) — stałe techniczne, nie przepisy. */
export const PROGI_ADAPTACJI = {
  /** W dół: ≥ tylu próbek od ostatniej zmiany… */
  dolMinProbek: 30,
  /** …p95 z ostatnich tylu próbek… */
  dolOknoProbek: 120,
  /** …powyżej tego czasu klatki (ms; 30 kl./s)… */
  dolP95Ms: 1000 / 30,
  /** …i minimum tyle ms od ostatniej zmiany. */
  dolMinCzasMs: 2000,
  /** W górę: ≥ tylu próbek (to samo okno)… */
  goraMinProbek: 180,
  goraOknoProbek: 180,
  /** …p95 poniżej (ms; 50 kl./s)… */
  goraP95Ms: 20,
  goraMinCzasMs: 5000,
  /**
   * Blokada powrotu na poziom, z którego zeszliśmy (ms od zejścia): po 1. zejściu 60 s, po 2.
   * — 120 s, po 3. — do końca spaceru. Zapobiega oscylacji (poziom k szybki, k−1 wolny).
   */
  blokadyPowrotuMs: [60_000, 120_000],
} as const;

/** Historia zejść w dół: dla każdego poziomu liczba zejść z niego i czas (ms), do kiedy powrót jest zablokowany. */
export interface HistoriaZejsc {
  readonly zejscia: readonly number[];
  readonly odblokowanieMs: readonly number[];
}

export const PUSTA_HISTORIA: HistoriaZejsc = { zejscia: [], odblokowanieMs: [] };

/** Czas blokady powrotu po `zejscia`-tym zejściu z poziomu (ms); po ostatniej pozycji tabeli — `Infinity`. */
export function blokadaPowrotuMs(zejscia: number): number {
  if (zejscia <= 0) return 0;
  return PROGI_ADAPTACJI.blokadyPowrotuMs[zejscia - 1] ?? Infinity;
}

/** Zapisuje zejście z poziomu `z` w chwili `terazMs`: kolejna blokada powrotu na `z`. */
export function poZejsciu(historia: HistoriaZejsc, z: number, terazMs: number): HistoriaZejsc {
  const zejscia = historia.zejscia.slice();
  const odblokowanie = historia.odblokowanieMs.slice();
  const n = (zejscia[z] ?? 0) + 1;
  zejscia[z] = n;
  odblokowanie[z] = terazMs + blokadaPowrotuMs(n);
  return { zejscia, odblokowanieMs: odblokowanie };
}

/** Czy powrót na poziom `na` jest w chwili `terazMs` zablokowany. */
export function powrotZablokowany(historia: HistoriaZejsc, na: number, terazMs: number): boolean {
  return terazMs < (historia.odblokowanieMs[na] ?? -Infinity);
}

/** Dane do decyzji o zmianie poziomu: z pomiaru adaptacji (zerowanego po każdej zmianie). */
export interface StatystykiAdaptacji {
  /** Próbki od ostatniej zmiany poziomu. */
  probki: number;
  /** p95 (ms) z ostatnich `dolOknoProbek` próbek; `null` bez próbek. */
  p95Dol: number | null;
  /** p95 (ms) z ostatnich `goraOknoProbek` próbek; `null` bez próbek. */
  p95Gora: number | null;
}

export function statystykiAdaptacji(pomiar: PomiarKlatek): StatystykiAdaptacji {
  return {
    probki: pomiar.probki,
    p95Dol: pomiar.statystyki(PROGI_ADAPTACJI.dolOknoProbek).p95,
    p95Gora: pomiar.statystyki(PROGI_ADAPTACJI.goraOknoProbek).p95,
  };
}

/**
 * Następny poziom: w dół (+1), gdy klatki są wolne (p95 > 33,3 ms), w górę (−1, nie wyżej niż
 * `start`), gdy są wyraźnie szybkie (p95 < 20 ms) — z histerezą czasu i liczby próbek oraz
 * blokadą powrotu na poziom, z którego zeszliśmy (`historia`, `terazMs`; ADR-025).
 */
export function nastepnyPoziom(wejscie: {
  poziom: number;
  start: number;
  statystyki: StatystykiAdaptacji;
  odOstatniejZmianyMs: number;
  /** Zejścia w dół dotąd (domyślnie brak). */
  historia?: HistoriaZejsc;
  /** Bieżący czas (ms) w tej samej skali co `historia`. */
  terazMs?: number;
}): number {
  const { poziom, start, statystyki: s, odOstatniejZmianyMs: ms } = wejscie;
  const historia = wejscie.historia ?? PUSTA_HISTORIA;
  const teraz = wejscie.terazMs ?? 0;
  const P = PROGI_ADAPTACJI;
  if (
    poziom < NAJNIZSZY_POZIOM &&
    s.probki >= P.dolMinProbek &&
    s.p95Dol !== null &&
    s.p95Dol > P.dolP95Ms &&
    ms >= P.dolMinCzasMs
  ) {
    return poziom + 1;
  }
  if (
    poziom > start &&
    s.probki >= P.goraMinProbek &&
    s.p95Gora !== null &&
    s.p95Gora < P.goraP95Ms &&
    ms >= P.goraMinCzasMs &&
    !powrotZablokowany(historia, poziom - 1, teraz)
  ) {
    return poziom - 1;
  }
  return poziom;
}
