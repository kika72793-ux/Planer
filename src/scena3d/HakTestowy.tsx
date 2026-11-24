import { useEffect, useLayoutEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Box3, Matrix4, Vector3, type InstancedMesh, type Mesh, type Object3D } from 'three';
import type { Punkt } from '@/geometria/odcinki';
import type { BudowaSceny } from './budowa3d';
import type { Obiekt } from '@/projekt/schemat';
import { MATERIAL_ZAZNACZONY } from './geometriaSceny';
import { SWIATLO_NOCNE } from './grafika/materialPowierzchni';
import { WIATR } from './grafika/materialRoslin';
import { emisjaRodzaju, indeksRodzaju, RODZAJE } from './grafika/powierzchnie';
import { trojkatyKlatki, wywolaniaRysowania } from './grafika/renderer';
import { cienieWKlatce as liczyCienie, opisCieni, stanCieni, type OpisCieni } from './cienie';
import { RODZAJE_INSTANCJI, type RodzajInstancji } from './instancje';
import { poziomJakosci } from './jakosc';
import { obwiednieMebli, type ObwiedniaMebla, type ZakresMebla } from './meble3d';
import type { PomiarKlatek } from './pomiar';
import type { InfoFotorealizmu } from './fotorealizm';
import type { InfoZdjecia, StanPrezentacji } from './prezentacja';
import type { TrybJakosci } from './trybJakosci';
import type { ObwiedniaSiatki } from './siatka';
import { opisWykonczen, wykonczeniaDomu, type OpisWykonczeniaPokoju } from './wykonczenia3d';
import { punktNaScene } from './uklad';
import { kameraPieszego, type SterowanieSpaceru } from './spacer';
import { stanPrzelotuKadru } from './przelotKadru';
import type { TerenNmt } from './terenNmt';
import { stanTeksturyOrto } from './grafika/teksturaOrto';

/** Prostopadłościan obiektu w metrach, w układzie sceny (x, y wzwyż, z). */
export interface ProstopadloscianM {
  min: [number, number, number];
  max: [number, number, number];
}

export interface KlatkaTestowa {
  numer: number;
  /** `document.timeline.currentTime` — równe znacznikowi czasu `requestAnimationFrame` tej klatki. */
  czas: number;
  obiekty: Record<string, ProstopadloscianM>;
  /** Id obiektów narysowanych jako zaznaczone (ze sceny tej klatki), posortowane. */
  zaznaczone: string[];
}

/** Pomiar wydajności (ADR-025), tylko do odczytu. */
export interface WydajnoscTestowa {
  probki: number;
  klS: number | null;
  p50: number | null;
  p95: number | null;
  poziom: number;
  poziomStartowy: number;
  /** Rzeczywisty DPR bufora (`gl.getPixelRatio()`). */
  dpr: number;
  /** Bok mapy cieni (px) albo `null` (poziom bez cieni). */
  rozmiarCieni: number | null;
  /** Czy ostatnia klatka liczyła mapę cieni (stan przed rysowaniem). */
  cienieWKlatce: boolean;
  trojkaty: number;
  /** Liczba instancji w `InstancedMesh` każdego rodzaju. */
  instancje: Record<RodzajInstancji, number>;
}

/** Korona drzewa albo krzew (E9-04): macierz instancji, losowość z id obiektu i LOD (tylko bogate bryły). */
export interface KoronaTestowa {
  rodzaj: RodzajInstancji;
  /** Macierz instancji (16 liczb, kolumnami, układ sceny). */
  macierz: number[];
  /** Ziarna a, b, faza wiatru, odcień — `null` na poziomach bez bogatych brył. */
  losowe: [number, number, number, number] | null;
  /** 1 — pełna bryła (blisko kamery), 0 — uproszczona; `null` bez bogatych brył. */
  lod: 0 | 1 | null;
}

/** Teren z NMT (E11-03b), tylko odczyt. */
export interface TerenTestowy {
  aktywny: boolean;
  bazaMm: number | null;
  trojkaty: number;
  podloza: { id: string; poziomMm: number }[];
  wysokosc(x: number, y: number): number | null;
  /** Tekstura zdjęcia terenu (E11-03c): liczba żywych tekstur i rozmiar (px) najnowszej. */
  tekstura: { zywych: number; szerokoscPx: number | null; wysokoscPx: number | null };
}

/** Opis terenu ze sceny: liczba trójkątów węzłów `dzialka` i `otoczenie` oraz dane modelu wysokości. */
function odczytajTeren(scena: Object3D, t: TerenNmt | null): TerenTestowy {
  let trojkaty = 0;
  scena.getObjectByName('teren')?.traverse((o) => {
    const g = (o as Mesh).geometry;
    if (t && (o.name === 'dzialka' || o.name === 'otoczenie') && g)
      trojkaty += (g.index?.count ?? g.getAttribute('position').count) / 3;
  });
  return {
    aktywny: t !== null,
    bazaMm: t?.bazaMm ?? null,
    trojkaty,
    podloza: t ? t.podloza.map((p) => ({ id: p.id, poziomMm: p.poziomMm + t.bazaMm })) : [],
    wysokosc: (x, y) => (t ? t.wysokosc([x, y]) + t.bazaMm : null),
    tekstura: stanTeksturyOrto(),
  };
}

/** Roślinność i teren (E9-04), tylko odczyt. */
export interface RoslinnoscTestowa {
  /** Poziom jakości ma bogate bryły drzew i krzewów. */
  bogate: boolean;
  /** Liczba koron w pełnej bryle (blisko) i uproszczonej (daleko), po wszystkich rodzajach. */
  lod: { blisko: number; daleko: number };
  /** Korony po id obiektu. */
  korony: Record<string, KoronaTestowa>;
  /** Trawa: liczba kępek i ich środki (x, z w metrach, układ sceny); poza spacerem 0. */
  trawa: { liczba: number; kepki: [number, number][] };
  /** Wiatr: siła (0 poza spacerem) i czas uniformów (s). */
  wiatr: { sila: number; czas: number };
  /** Granica działki to pas obrzeża (`true`) albo cienka linia (poziom bez obrzeża). */
  obrzeze: boolean;
}

/** Szczegóły architektury budynków (E9-10), tylko odczyt. */
export interface SzczegolyTestowe {
  /**
   * Liczby elementów po id budynku (okna, drzwi, parapety, rynny, rury, obrobki, gasiory, kominy, cokol,
   * lampy, oknaSwiecace); tylko budynki zbudowane ze szczegółami (poziomy 0–3), poziom 4 — pusty słownik.
   */
  budynki: Record<string, Record<string, number>>;
  /** Moc emisji świecących okien teraz: uniform nocy × emisja rodzaju; 0 w dzień i na poziomie bez światła. */
  emisjaSzyb: number;
  /** To samo dla lampy przy drzwiach. */
  emisjaLampy: number;
}

/** Budynek „na dzień” (E16-03b), tylko odczyt. */
export interface BudowaTestowa {
  /** Scena rysuje widok budowy (nie pełny dom): jest `widokBudowy` i poziom jakości go przyjmuje. */
  aktywna: boolean;
  etapId: string | null;
  /** Lista części z widoku (to, co scena dostała). */
  czesci: string[];
  kondygnacjeMurow: number;
  kondygnacjeStropow: number;
  wyglad: { elewacja: string; wnetrze: string } | null;
  obiekty: string[];
  /** Po id budynku: części siatki, które mają trójkąty (w kolejności siatki), i liczby trójkątów. */
  domy: Record<
    string,
    { czesci: string[]; trojkaty: number; trojkatyCzesci: Record<string, number> }
  >;
}

/** Tryb prezentacji (E9-05), tylko odczyt. */
export interface PrezentacjaTestowa {
  stan: StanPrezentacji;
  /** Przelot ruchomy (`ruch`) albo ujęcia statyczne (`ujecia`, `prefers-reduced-motion`); `null` poza przelotem. */
  tryb: 'ruch' | 'ujecia' | null;
  /** Numer ujęcia statycznego (0…3); `null` poza ujęciami. */
  ujecie: number | null;
  /** Ostatnie zdjęcie: rozmiar w pikselach, bajty pliku PNG i użyte efekty; `null` — jeszcze nie było. */
  zdjecie: InfoZdjecia | null;
  /** Pamięć renderera (`info.memory`): tekstury i cele renderowania — po zdjęciu wracają do stanu sprzed. */
  pamiec: { tekstury: number; celeRenderowania: number };
}

export interface MebleDomuTestowe {
  readonly liczba: number;
  readonly trojkaty: number;
  readonly obwiednie: Readonly<Record<string, ObwiedniaMebla>>;
}

/** Meble ze scen siatek `meble:<domId>` (węzły z `userData.idDomuMebli`). */
function odczytajMeble(scena: Object3D): Record<string, MebleDomuTestowe> {
  const wynik: Record<string, MebleDomuTestowe> = {};
  scena.traverse((o) => {
    const id = o.userData['idDomuMebli'];
    const zakresy = o.userData['zakresyMebli'] as ZakresMebla[] | undefined;
    const pozycje = (o as Mesh).geometry?.getAttribute('position');
    if (typeof id !== 'string' || !zakresy || !pozycje) return;
    wynik[id] = {
      liczba: zakresy.length,
      trojkaty: pozycje.count / 3,
      obwiednie: obwiednieMebli(pozycje.array, zakresy),
    };
  });
  return wynik;
}

export interface HakScena {
  readonly klatki: readonly KlatkaTestowa[];
  /** Wierzchołki działki (x, y) w metrach względem środka sceny. */
  readonly teren: readonly (readonly [number, number])[];
  /** Środek sceny w mm w układzie działki. */
  readonly srodek: Punkt;
  /** W spacerze `cel` to punkt patrzenia pieszego (1 m przed oczami). */
  readonly kamera: {
    pozycja: [number, number, number];
    cel: [number, number, number];
  };
  /** Pieszy (ADR-024): pozycja w mm w układzie działki, kąty w radianach; `null` poza spacerem. */
  readonly spacer: { pozycja: Punkt; odchylenie: number; pochylenie: number } | null;
  /** Przelot do kadru „Obejrzyj w 3D” (E23-16): liczba rozpoczętych i zakończonych (lub przerwanych) przelotów. */
  readonly przelotKadru: { readonly rozpoczete: number; readonly zakonczone: number };
  /** Wywołania rysowania ostatniej klatki (`gl.info.render.calls`, z przebiegiem cieni). */
  readonly rysowania: number;
  /** Położenie słońca w scenie (E9-02): azymut (° od północy) i wysokość (°). */
  readonly slonce: { readonly azymut: number; readonly wysokosc: number };
  /**
   * Kondygnacje w 3D (E13-01e): `pokazDo` — id kondygnacji z przełącznika „Pokaż do” (null — wszystkie),
   * `siatki` — liczba narysowanych siatek obiektów (węzły z `userData.idObiektu`, bez instancji zieleni).
   */
  readonly kondygnacje: { readonly pokazDo: string | null; readonly siatki: number };
  /** Budowa w czasie (E16-03b): widok z sceny i części siatek budynków (po id). */
  readonly budowa: BudowaTestowa;
  /**
   * Wykończenia pokojów (E13-04c): `wlaczone` — pole `wykonczenia` poziomu jakości; `pokoje` — per pokój domu
   * kolor podłogi, materiał i rodzaj podłogi, ścian i sufitu oraz ostrzeżenia (nieznany materiał → wygląd domyślny).
   */
  readonly wykonczenia: {
    readonly wlaczone: boolean;
    readonly pokoje: readonly OpisWykonczeniaPokoju[];
  };
  /**
   * Meble w 3D (E15-01e): per dom narysowanych mebli — `liczba`, `trojkaty` siatki i `obwiednie` mebli
   * (id → prostopadłościan `{min, max}` w metrach w układzie sceny, liczony z wierzchołków siatki).
   */
  readonly meble: Readonly<Record<string, MebleDomuTestowe>>;
  /** Pomiar klatek spaceru, poziom jakości i instancje (ADR-025). */
  readonly wydajnosc: WydajnoscTestowa;
  /** Przełącznik jakości (E9-03b): wybrany tryb (`'auto'` albo poziom 0–4) i bieżący poziom. */
  readonly jakosc: { readonly tryb: TrybJakosci; readonly poziom: number };
  /**
   * Tryb cieni w scenie (E9-03c), odczytany ze światła: `kaskadowe` (2–3 kaskady), `pojedyncza`
   * (jedna mapa działki) albo `brak`; `aktywne` — ile okien bliskich działa teraz.
   */
  readonly cienie: OpisCieni;
  /** Roślinność i teren (E9-04): LOD i losowość koron, kępki trawy, wiatr. */
  readonly roslinnosc: RoslinnoscTestowa;
  /**
   * Teren z NMT (E11-03b) — nazwa `terenNmt`, bo `teren` to wierzchołki działki. `aktywny` — scena ma teren
   * z NMT; `bazaMm` — rzędna (mm n.p.m.) odpowiadająca `y = 0`; `trojkaty` — liczba trójkątów narysowanego terenu;
   * `podloza` — id i poziom (mm n.p.m.) wyrównanych podłoży; `wysokosc(x, y)` — teren w punkcie działki (mm n.p.m.).
   */
  readonly terenNmt: TerenTestowy;
  /** Szczegóły architektury budynków (E9-10): liczby elementów i emisja szyb. */
  readonly szczegoly: SzczegolyTestowe;
  /** Tryb prezentacji (E9-05): stan przelotu i zdjęcia, ostatnie zdjęcie, pamięć renderera. */
  readonly prezentacja: PrezentacjaTestowa;
  /**
   * Zdjęcie fotorealistyczne (E9-07): `faza`, `probki`, `cel`, rozdzielczość, pamięć tymczasowego renderera
   * w trakcie (`pamiec`) i po zwolnieniu (`po`: pamięć i czy kontekst WebGL został zwolniony).
   */
  readonly fotorealizm: InfoFotorealizmu;
  /**
   * Jedyna zmiana stanu w haku (ADR-025): wymusza poziom jakości, żeby e2e deterministycznie
   * sprawdzały przebieg cieni po zmianie poziomu. Nie dotyczy projektu (tylko ustawienie widoku).
   */
  ustawPoziom(poziom: number): void;
  /**
   * Widok budowy „na dzień” (E16-03b) bez suwaka z interfejsu (E16-03c): liczy `widokBudowyNaDzien` z danych
   * budowy i bieżącego projektu i podaje go scenie; `null` — pełny dom. Ustawienie widoku, nie projektu.
   * Tryb `'wg-list'` (E22-08b) liczy widok z list kontrolnych (bez planu budowy); widok odświeża się po zmianie projektu.
   */
  ustawDzienBudowy(dzien: string | null, tryb?: 'plan' | 'faktyczny' | 'wg-list'): Promise<void>;
  /**
   * Środek górnej ściany prostopadłościanu obiektu (ostatnia klatka) we współrzędnych strony
   * (px CSS); `null`, gdy obiektu nie ma albo punkt jest poza płótnem. Tylko odczyt.
   */
  punktEkranu(id: string): [number, number] | null;
  /**
   * Punkt działki (x, y) na wysokości h (wszystko w mm) we współrzędnych strony (px CSS) — do próbek piksela
   * (E13-04c); `null` poza płótnem. Tylko odczyt.
   */
  ekranZMm(x: number, y: number, h: number): [number, number] | null;
}

declare global {
  interface Window {
    __scena?: HakScena;
  }
}

const MAKS_KLATEK = 20;

const trojka = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];

const wInstancjach = (o: Object3D): o is InstancedMesh =>
  Array.isArray(o.userData['idObiektow']) && 'instanceMatrix' in o;

/** Prostopadłościany instancji (bez obrotu, więc dokładne), połączone w jeden na id obiektu. */
function dodajInstancje(o: InstancedMesh, obiekty: Record<string, ProstopadloscianM>): void {
  const ids = o.userData['idObiektow'] as readonly string[];
  const obwiednia = o.geometry.boundingBox;
  if (!obwiednia) return;
  o.updateWorldMatrix(true, false);
  const macierz = new Matrix4();
  for (let k = 0; k < Math.min(o.count, ids.length); k++) {
    const id = ids[k] as string;
    o.getMatrixAt(k, macierz);
    const b = obwiednia.clone().applyMatrix4(macierz.premultiply(o.matrixWorld));
    const poprzedni = obiekty[id];
    if (poprzedni) {
      b.union(new Box3(new Vector3(...poprzedni.min), new Vector3(...poprzedni.max)));
    }
    obiekty[id] = { min: trojka(b.min), max: trojka(b.max) };
  }
}

/** Instancje z kolorem różnym od białego (mnożnik zaznaczenia) → id obiektów. */
function dodajZaznaczoneInstancje(o: InstancedMesh, wynik: Set<string>): void {
  const kolor = o.instanceColor;
  if (!kolor) return;
  const ids = o.userData['idObiektow'] as readonly string[];
  for (let k = 0; k < Math.min(o.count, ids.length); k++) {
    if (kolor.getX(k) !== 1 || kolor.getY(k) !== 1 || kolor.getZ(k) !== 1)
      wynik.add(ids[k] as string);
  }
}

/** Roślinność ze sceny: korony z atrybutów instancji, trawa z macierzy kępek. */
function odczytajRoslinnosc(scena: Object3D, poziom: number): RoslinnoscTestowa {
  const wynik: RoslinnoscTestowa = {
    bogate: poziomJakosci(poziom).roslinnosc.bogate,
    lod: { blisko: 0, daleko: 0 },
    korony: {},
    trawa: { liczba: 0, kepki: [] },
    wiatr: { sila: WIATR.sila.value, czas: WIATR.czas.value },
    obrzeze: scena.getObjectByName('obrzeze') !== undefined,
  };
  const macierz = new Matrix4();
  scena.traverse((o) => {
    if (o.name === 'trawa' && 'instanceMatrix' in o) {
      const m = o as InstancedMesh;
      const t = m.instanceMatrix.array;
      wynik.trawa.liczba = m.visible ? m.count : 0;
      for (let k = 0; m.visible && k < m.count; k++) {
        wynik.trawa.kepki.push([t[k * 16 + 12] as number, t[k * 16 + 14] as number]);
      }
      return;
    }
    if (!wInstancjach(o) || !o.name.startsWith('instancje:')) return;
    const rodzaj = o.name.slice('instancje:'.length) as RodzajInstancji;
    if (rodzaj === 'pien') return;
    const ids = o.userData['idObiektow'] as readonly string[];
    const skalaLod = o.geometry.getAttribute('instSkalaLod');
    const losowe = o.geometry.getAttribute('instLosowe');
    for (let k = 0; k < Math.min(o.count, ids.length); k++) {
      o.getMatrixAt(k, macierz);
      const lod = skalaLod ? (skalaLod.getW(k) === 1 ? 1 : 0) : null;
      if (lod === 1) wynik.lod.blisko++;
      else if (lod === 0) wynik.lod.daleko++;
      wynik.korony[ids[k] as string] = {
        rodzaj,
        macierz: macierz.toArray(),
        losowe: losowe ? [losowe.getX(k), losowe.getY(k), losowe.getZ(k), losowe.getW(k)] : null,
        lod,
      };
    }
  });
  return wynik;
}

/** Szczegóły architektury (E9-10) ze scen modeli i bieżąca emisja świecących rodzajów powierzchni. */
function odczytajSzczegoly(scena: Object3D, poziom: number): SzczegolyTestowe {
  const budynki: Record<string, Record<string, number>> = {};
  scena.traverse((o) => {
    const id = o.userData['idObiektu'];
    const liczby = (o as Mesh).geometry?.userData['szczegoly'] as
      Record<string, number> | undefined;
    if (typeof id === 'string' && liczby) budynki[id] = { ...liczby };
  });
  const moc = (nazwa: 'szklo-swiatlo' | 'lampa') =>
    poziomJakosci(poziom).architektura.swiatloNocne
      ? SWIATLO_NOCNE.value *
        emisjaRodzaju(RODZAJE[indeksRodzaju(nazwa)] as (typeof RODZAJE)[number])
      : 0;
  return { budynki, emisjaSzyb: moc('szklo-swiatlo'), emisjaLampy: moc('lampa') };
}

/**
 * Hak testowy (ADR-021) — montowany tylko w buildzie `--mode e2e`. Tylko odczyt: dane liczone
 * w `useFrame` ze sceny, którą ta klatka rysuje. Niczego nie zmienia w projekcie ani w scenie
 * (wyjątek: `ustawPoziom` — poziom jakości widoku).
 */
export function HakTestowy({
  teren,
  srodek,
  spacer,
  pomiar,
  poziom,
  poziomStartowy,
  wybor,
  wymusPoziom,
  ustawDzienBudowy,
  slonce,
  prezentacja,
  fotorealizm,
  pokazDo,
  budowa,
  obiekty,
  terenNmt,
}: {
  teren: readonly (readonly [number, number])[];
  srodek: Punkt;
  spacer: SterowanieSpaceru;
  pomiar: PomiarKlatek;
  poziom: number;
  poziomStartowy: number;
  /** Tryb jakości wybrany w interfejsie (E9-03b). */
  wybor: TrybJakosci;
  wymusPoziom: (poziom: number) => void;
  ustawDzienBudowy: (
    dzien: string | null,
    tryb?: 'plan' | 'faktyczny' | 'wg-list',
  ) => Promise<void>;
  /** Położenie słońca (E9-02): azymut i wysokość w stopniach. */
  slonce: { azymut: number; wysokosc: number };
  /** Stan prezentacji (E9-05): stan, numer ujęcia statycznego (`null` — przelot ruchomy) i ostatnie zdjęcie. */
  prezentacja: { stan: StanPrezentacji; ujecie: number | null; zdjecie: InfoZdjecia | null };
  /** Zdjęcie fotorealistyczne (E9-07). */
  fotorealizm: InfoFotorealizmu;
  /** Kondygnacja z przełącznika „Pokaż do” (E13-01e). */
  pokazDo: string | null;
  /** Widok budowy (E16-03b) albo null. */
  budowa: BudowaSceny | null;
  /** Obiekty projektu — źródło opisu wykończeń. */
  obiekty: readonly Obiekt[];
  /** Teren z NMT (E11-03b) albo null (scena płaska). */
  terenNmt: TerenNmt | null;
}) {
  const scena = useThree((s) => s.scene);
  const kamera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const sterowanie = useThree((s) => s.controls) as { target: Vector3 } | null;

  // Jeden bufor na cały czas życia haka: numeracja klatek rośnie bez przerw, także gdy
  // zmienia się projekt (klatka narysowana przed efektem pasywnym trafia do tego samego bufora).
  const klatki = useRef<KlatkaTestowa[]>([]);
  const dane = useRef({
    teren,
    srodek,
    kamera,
    sterowanie,
    gl,
    poziom,
    poziomStartowy,
    wybor,
    slonce,
    prezentacja,
    fotorealizm,
    pokazDo,
    budowa,
    obiekty,
    terenNmt,
  });
  const cienieWKlatce = useRef(false);
  useLayoutEffect(() => {
    dane.current = {
      teren,
      srodek,
      kamera,
      sterowanie,
      gl,
      poziom,
      poziomStartowy,
      wybor,
      slonce,
      prezentacja,
      fotorealizm,
      pokazDo,
      budowa,
      obiekty,
      terenNmt,
    };
  });

  useEffect(() => {
    const bufor = klatki.current;
    window.__scena = {
      get klatki() {
        return bufor.slice();
      },
      get teren() {
        return dane.current.teren;
      },
      get srodek() {
        return dane.current.srodek;
      },
      get kamera() {
        const { kamera: k, sterowanie: st, srodek: sr } = dane.current;
        const p = spacer.stan;
        const cel = p
          ? kameraPieszego(p, sr, dane.current.terenNmt?.wysokosc).cel
          : st
            ? trojka(st.target)
            : ([0, 0, 0] as [number, number, number]);
        return { pozycja: trojka(k.position), cel };
      },
      get przelotKadru() {
        return { ...stanPrzelotuKadru };
      },
      get spacer() {
        const p = spacer.stan;
        return p
          ? {
              pozycja: [p.pozycja[0], p.pozycja[1]] as Punkt,
              odchylenie: p.odchylenie,
              pochylenie: p.pochylenie,
            }
          : null;
      },
      get slonce() {
        return dane.current.slonce;
      },
      get jakosc() {
        return { tryb: dane.current.wybor, poziom: dane.current.poziom };
      },
      get cienie() {
        return opisCieni(scena);
      },
      get rysowania() {
        return wywolaniaRysowania(dane.current.gl);
      },
      get terenNmt() {
        return odczytajTeren(scena, dane.current.terenNmt);
      },
      get roslinnosc() {
        return odczytajRoslinnosc(scena, dane.current.poziom);
      },
      get meble() {
        return odczytajMeble(scena);
      },
      get kondygnacje() {
        let siatki = 0;
        scena.traverse((o) => {
          if (
            typeof o.userData['idObiektu'] === 'string' &&
            (o as Mesh).isMesh &&
            !wInstancjach(o)
          ) {
            siatki++;
          }
        });
        return { pokazDo: dane.current.pokazDo, siatki };
      },
      get wykonczenia() {
        const { obiekty: o, poziom: p } = dane.current;
        const wlaczone = poziomJakosci(p).wykonczenia;
        const domy = o.filter((x): x is Obiekt & { type: 'house' } => x.type === 'house');
        return {
          wlaczone,
          pokoje: wlaczone ? opisWykonczen(domy.map((dom) => wykonczeniaDomu(dom, o))) : [],
        };
      },
      get budowa(): BudowaTestowa {
        const b = dane.current.budowa;
        const domy: BudowaTestowa['domy'] = {};
        scena.traverse((o) => {
          const id = o.userData['idObiektu'];
          const czesci = (o as Mesh).geometry?.userData['czesciSiatki'] as
            Record<string, number> | undefined;
          if (typeof id !== 'string' || !czesci) return;
          const niepuste = Object.entries(czesci).filter(([, n]) => n > 0);
          domy[id] = {
            czesci: niepuste.map(([nazwa]) => nazwa),
            trojkaty: niepuste.reduce((suma, [, n]) => suma + n, 0),
            trojkatyCzesci: Object.fromEntries(niepuste),
          };
        });
        return {
          aktywna: b !== null,
          etapId: b?.widok.etapId ?? null,
          czesci: b ? [...b.widok.czesci] : [],
          kondygnacjeMurow: b?.widok.kondygnacjeMurow ?? 0,
          kondygnacjeStropow: b?.widok.kondygnacjeStropow ?? 0,
          wyglad: b ? { ...b.widok.wyglad } : null,
          obiekty: b ? [...b.widok.obiekty] : [],
          domy,
        };
      },
      get szczegoly() {
        return odczytajSzczegoly(scena, dane.current.poziom);
      },
      get fotorealizm(): InfoFotorealizmu {
        return dane.current.fotorealizm;
      },
      get prezentacja(): PrezentacjaTestowa {
        const { prezentacja: p, gl: g } = dane.current;
        const pamiec = (g as unknown as { info: { memory: Record<string, number> } }).info.memory;
        return {
          stan: p.stan,
          tryb: p.stan === 'przelot' ? (p.ujecie === null ? 'ruch' : 'ujecia') : null,
          ujecie: p.stan === 'przelot' ? p.ujecie : null,
          zdjecie: p.zdjecie,
          pamiec: {
            tekstury: pamiec['textures'] ?? 0,
            celeRenderowania: pamiec['renderTargets'] ?? 0,
          },
        };
      },
      ustawPoziom: wymusPoziom,
      ustawDzienBudowy,
      punktEkranu(id) {
        const b = bufor.at(-1)?.obiekty[id];
        if (!b) return null;
        const { kamera: k, gl: g } = dane.current;
        k.updateMatrixWorld();
        const p = new Vector3((b.min[0] + b.max[0]) / 2, b.max[1], (b.min[2] + b.max[2]) / 2);
        p.project(k);
        if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
        const r = g.domElement.getBoundingClientRect();
        return [
          Math.round(r.left + ((p.x + 1) / 2) * r.width),
          Math.round(r.top + ((1 - p.y) / 2) * r.height),
        ];
      },
      ekranZMm(x, y, h) {
        const { kamera: k, gl: g, srodek: sr } = dane.current;
        k.updateMatrixWorld();
        const p = new Vector3(...punktNaScene([x, y], sr, h)).project(k);
        if (p.z < -1 || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1) return null;
        const r = g.domElement.getBoundingClientRect();
        return [
          Math.round(r.left + ((p.x + 1) / 2) * r.width),
          Math.round(r.top + ((1 - p.y) / 2) * r.height),
        ];
      },
      get wydajnosc() {
        const d = dane.current;
        const instancje = Object.fromEntries(RODZAJE_INSTANCJI.map((r) => [r, 0])) as Record<
          RodzajInstancji,
          number
        >;
        scena.traverse((o) => {
          if (!wInstancjach(o) || !o.name.startsWith('instancje:')) return;
          instancje[o.name.slice('instancje:'.length) as RodzajInstancji] = o.count;
        });
        return {
          ...pomiar.statystyki(),
          poziom: d.poziom,
          poziomStartowy: d.poziomStartowy,
          dpr: d.gl.getPixelRatio(),
          rozmiarCieni: poziomJakosci(d.poziom).rozmiarCieni,
          cienieWKlatce: cienieWKlatce.current,
          trojkaty: trojkatyKlatki(d.gl),
          instancje,
        };
      },
    };
    return () => {
      delete window.__scena;
    };
  }, [spacer, pomiar, scena, wymusPoziom, ustawDzienBudowy]);

  useFrame(() => {
    // Stan przed rysowaniem tej klatki: three zeruje `needsUpdate` dopiero po przebiegu cieni.
    cienieWKlatce.current = liczyCienie(stanCieni(gl.shadowMap, scena), scena);
    const zapis = klatki.current;
    const obiekty: Record<string, ProstopadloscianM> = {};
    const zaznaczone = new Set<string>();
    scena.traverse((o: Object3D) => {
      if (wInstancjach(o)) {
        dodajInstancje(o, obiekty);
        dodajZaznaczoneInstancje(o, zaznaczone);
        return;
      }
      const id = o.userData['idObiektu'];
      if (typeof id !== 'string') return;
      if ((o as Mesh).material === MATERIAL_ZAZNACZONY) zaznaczone.add(id);
      // Szczegóły architektury (E9-10) wystają poza rzut i ponad pokrycie — obwiednia obiektu jest bez nich.
      const bez = (o as Mesh).geometry?.userData['obwiednia'] as ObwiedniaSiatki | undefined;
      if (bez) o.updateWorldMatrix(true, false);
      const b = bez
        ? new Box3(new Vector3(...bez.min), new Vector3(...bez.max)).applyMatrix4(o.matrixWorld)
        : new Box3().setFromObject(o);
      obiekty[id] = { min: trojka(b.min), max: trojka(b.max) };
    });
    const numer = (zapis.at(-1)?.numer ?? 0) + 1;
    zapis.push({
      numer,
      czas: Number(document.timeline.currentTime ?? 0),
      obiekty,
      zaznaczone: [...zaznaczone].sort(),
    });
    if (zapis.length > MAKS_KLATEK) zapis.shift();
  });

  return null;
}
