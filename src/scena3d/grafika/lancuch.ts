import { NearestFilter } from 'three';
import {
  RenderPipeline,
  type Camera,
  type Node,
  type Scene,
  type WebGPURenderer,
} from 'three/webgpu';
import { convertToTexture, mix, pass, renderOutput, screenSize, vec2, vec4 } from 'three/tsl';
import GTAONode from 'three/addons/tsl/display/GTAONode.js';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { depthAwareBlur } from 'three/addons/tsl/display/depthAwareBlur.js';
import { fxaa } from 'three/addons/tsl/display/FXAANode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import type { EfektyPoziomu } from '@/scena3d/jakosc';
import type { ParametryGlebi } from '@/scena3d/prezentacja';
import type * as Glebia from './glebia';
import { czyObraz, poWczytaniuObrazow } from './obrazy';
import type * as Odbicia from './odbicia';

/**
 * Łańcuch postprocessingu (E9-03, ADR-038): scena → GTAO → bloom → antyaliasing → tone mapping
 * (AgX) i konwersja do sRGB. Ładowany dynamicznie z `Efekty.tsx` (osobny kawałek JS, którego
 * telefon nie pobiera); importuje dodatki `three/addons/tsl/display`.
 *
 * Scena rysuje się do bufora **raz** (bez MSAA — antyaliasing robi FXAA/SMAA); GTAO czyta jej
 * bufor głębi (normalne z głębi, bez MRT), więc liczba wywołań rysowania obiektów jest taka sama
 * jak przy rysowaniu wprost. Przebiegi pełnoekranowe to `QuadMesh` — `renderer.ts` ich nie liczy.
 *
 * Poziom Ultra dokłada SSGI i SSR (E9-03d, `odbicia.ts`, doczytywany osobno): przebieg sceny rysuje
 * wtedy do MRT (normalne, kolor bazowy, odbijalność) — nadal jeden przebieg obiektów. SSGI daje
 * też okluzję, więc zastępuje GTAO; bez SSGI GTAO bierze normalne z MRT, jeśli istnieje.
 *
 * TRAA (antyaliasing czasowy) pominięty: wymaga kolejnych klatek z drganiem kamery i wektorów
 * ruchu, a scena rysuje się tylko na żądanie (`frameloop="demand"`) — po ruchu kamery wyszłaby
 * jedna klatka z niedoprowadzonym do zbieżności drganiem krawędzi.
 */

/** Okluzja otoczenia: promień (m, w jednostkach sceny), próbki i siła (0 — brak, 1 — pełne przyciemnienie). */
export const PARAMETRY_AO = { promien: 0.9, grubosc: 1, probki: 12, sila: 0.9 } as const;
/**
 * Bloom: siła, promień i próg jasności (liniowo, przed tone mappingiem). Oświetlone słońcem ściany
 * mają ok. 1,0–1,4: próg 1,0 zamglił je (welon na całej ścianie), 1,5 zostawia bloom na odblaskach
 * i mocnych źródłach światła — w dziennych widokach wzorców różnica to 0 pikseli (pomiar).
 */
export const PARAMETRY_BLOOM = { sila: 0.12, promien: 0.3, prog: 1.5 } as const;

/** Moduł SSR / SSGI (osobny kawałek JS); `null` — poziom bez tych efektów. */
export type ModulOdbic = typeof Odbicia;

/** Doczytuje moduł SSR / SSGI (dynamiczny import; kawałek nie jest pobierany na poziomach bez tych efektów). */
export function wczytajOdbicia(): Promise<ModulOdbic> {
  return import('./odbicia');
}

/** Moduł głębi ostrości zdjęcia (E9-05, osobny kawałek JS) — `null` w łańcuchu podglądu. */
export type ModulGlebi = typeof Glebia;

/** Głębia ostrości w łańcuchu (tylko zdjęcie, E9-05): moduł wczytany dynamicznie i parametry. */
export interface DodatkiLancucha {
  glebia?: { modul: ModulGlebi; parametry: ParametryGlebi };
}

export interface Lancuch {
  /** Efekty ekranowe, które faktycznie działają (SSGI bywa niedostępne na danym backendzie). */
  readonly uzyte: { readonly ssr: boolean; readonly ssgi: boolean };
  /** Rysuje klatkę (zastępuje `gl.render`). */
  render(): void;
  /** Zwalnia bufory i materiały; wielokrotne wywołanie jest bezpieczne. */
  dispose(): void;
}

/** Obrazy tekstur `SMAANode` (pola prywatne three; brak pola → pusta lista, czyli bez czekania). */
function obrazySmaa(wezel: unknown) {
  const w = wezel as { _areaTexture?: { image?: unknown }; _searchTexture?: { image?: unknown } };
  return [w._areaTexture?.image, w._searchTexture?.image].filter(czyObraz);
}

/**
 * @param naTekstury wywoływane, gdy asynchronicznie wczytywane tekstury łańcucha (SMAA) są
 *   gotowe — wywołujący zamawia wtedy klatkę (rysowanie na żądanie), bo inaczej statyczny obraz
 *   zostałby bez antyaliasingu do pierwszego ruchu kamery.
 */
export function zbudujLancuch(
  renderer: WebGPURenderer,
  scena: Scene,
  kamera: Camera,
  efekty: EfektyPoziomu,
  odbicia: ModulOdbic | null = null,
  naTekstury: () => void = () => undefined,
  dodatki: DodatkiLancucha = {},
): Lancuch {
  const potok = new RenderPipeline(renderer);
  // MRT tylko, gdy poziom ma SSR albo SSGI (i moduł jest wczytany). Bufory przebiegu bez filtrowania:
  // SSR i SSGI próbkują głębię i normalne w punktach pośrednich, a interpolacja skleja je na krawędziach.
  const modul = odbicia !== null && (efekty.ssr || efekty.ssgi) ? odbicia : null;
  const przebieg = pass(
    scena,
    kamera,
    modul !== null
      ? { samples: 0, minFilter: NearestFilter, magFilter: NearestFilter }
      : { samples: 0 },
  );
  const glebia = przebieg.getTextureNode('depth');
  const kolorSceny: Node<'vec4'> = przebieg.getTextureNode('output');
  let kolor = kolorSceny;
  const doZwolnienia: { dispose(): void }[] = [];
  let przestanCzekac: () => void = () => undefined;

  const mrtSceny = modul !== null ? modul.wlaczMrt(przebieg) : null;
  const ssgi = modul !== null && mrtSceny !== null && efekty.ssgi && modul.ssgiDostepne(renderer);

  if (ssgi) {
    // SSGI: okluzja i światło odbite z jednego przebiegu, odszumione przestrzennie (bez akumulacji
    // między klatkami). Światło odbite dostaje kolor bazowy powierzchni.
    const wynik = modul.zbudujSsgi(kolorSceny, glebia, mrtSceny, kamera);
    doZwolnienia.push(...wynik.doZwolnienia);
    // Okluzja z SSGI zastępuje GTAO, ale nadal podlega polu `ao` poziomu (`brak` — tylko światło odbite).
    const oswietlenie =
      efekty.ao === 'brak'
        ? kolor.rgb
        : kolor.rgb.mul(mix(1, wynik.zasloniecie, PARAMETRY_AO.sila));
    kolor = vec4(oswietlenie.add(mrtSceny.albedo.mul(wynik.swiatlo)), kolor.a);
  } else if (efekty.ao !== 'brak') {
    const skala = efekty.ao === 'polowa' ? 0.5 : 1;
    // Normalne z MRT, jeśli przebieg je zapisuje (Ultra bez SSGI); inaczej rekonstruowane z głębi
    // (drugi argument `null`): bez MRT, bez materiałów z normalną.
    const gtao = new GTAONode(glebia, (mrtSceny?.normalne ?? null) as never, kamera);
    gtao.resolutionScale = skala;
    gtao.radius.value = PARAMETRY_AO.promien;
    gtao.thickness.value = PARAMETRY_AO.grubosc;
    gtao.samples.value = PARAMETRY_AO.probki;
    doZwolnienia.push(gtao);
    // Szum GTAO usuwa rozmycie z uwzględnieniem głębi (dwa przebiegi: poziomo, pionowo); krok w uv
    // = 1 piksel bufora AO. Krawędzie sylwet zostają ostre.
    const krok = (x: number, y: number) => vec2(x, y).div(screenSize.mul(skala));
    const poziomo = convertToTexture(
      depthAwareBlur(gtao.getTextureNode(), glebia, krok(1, 0), kamera, 2, PARAMETRY_AO.promien),
      null,
      null,
      { resolutionScale: skala },
    );
    doZwolnienia.push(poziomo);
    const zasloniecie = depthAwareBlur(
      poziomo,
      glebia,
      krok(0, 1),
      kamera,
      2,
      PARAMETRY_AO.promien,
    );
    // Tylko RGB: przezroczystość płótna (alfa) zostaje z rysowania sceny.
    kolor = vec4(kolor.rgb.mul(mix(1, zasloniecie, PARAMETRY_AO.sila)), kolor.a);
  }

  if (modul !== null && mrtSceny !== null && efekty.ssr) {
    // SSR: odbicia szyb i metalu (odbijalność z MRT; reszta powierzchni wychodzi z przebiegu od razu).
    // Odbija kolor sceny sprzed okluzji; dodawane po niej, więc okluzja nie przyciemnia odbicia.
    const wynik = modul.zbudujSsr(kolorSceny, glebia, mrtSceny, kamera);
    doZwolnienia.push(...wynik.doZwolnienia);
    kolor = vec4(kolor.rgb.add(wynik.odbicie), kolor.a);
  }

  if (efekty.bloom) {
    // Niebo (głębia 1) nie świeci: jest jaśniejsze od progu na całej powierzchni i zamgliłoby obraz.
    const naGeometrii = glebia.r.lessThan(1).select(1, 0);
    const swiecenie = bloom(
      vec4(kolor.rgb.mul(naGeometrii), kolor.a),
      PARAMETRY_BLOOM.sila,
      PARAMETRY_BLOOM.promien,
      PARAMETRY_BLOOM.prog,
    );
    doZwolnienia.push(swiecenie);
    kolor = kolor.add(swiecenie);
  }

  if (dodatki.glebia) {
    // Głębia ostrości zdjęcia (E9-05): po bloomie, przed antyaliasingiem — krawędzie plamek wygładza SMAA.
    // Wejście jako tekstura robimy sami (węzeł głębi też by to zrobił, ale nie zwolniłby jej bufora).
    const wejscie = convertToTexture(kolor);
    const wynik = dodatki.glebia.modul.dodajGlebie(
      wejscie,
      przebieg.getViewZNode(),
      dodatki.glebia.parametry,
    );
    doZwolnienia.push(wejscie, wynik);
    kolor = wynik.kolor;
  }

  if (efekty.aa === 'smaa') {
    // SMAA działa przed konwersją do sRGB; tone mapping i sRGB dokłada `RenderPipeline`.
    const wejscie = convertToTexture(kolor);
    const wygladzony = smaa(wejscie);
    doZwolnienia.push(wejscie, wygladzony);
    przestanCzekac = poWczytaniuObrazow(obrazySmaa(wygladzony), naTekstury);
    potok.outputNode = wygladzony;
  } else if (efekty.aa === 'fxaa') {
    // FXAA wymaga sRGB na wejściu: tone mapping i sRGB robimy sami, przed antyaliasingiem.
    potok.outputColorTransform = false;
    const wejscie = convertToTexture(
      renderOutput(kolor, renderer.toneMapping, renderer.outputColorSpace),
    );
    doZwolnienia.push(wejscie);
    potok.outputNode = fxaa(wejscie);
  } else {
    potok.outputNode = kolor;
  }

  let zwolniony = false;
  return {
    uzyte: { ssr: modul !== null && efekty.ssr, ssgi },
    render: () => potok.render(),
    dispose: () => {
      if (zwolniony) return;
      zwolniony = true;
      przestanCzekac();
      for (const w of doZwolnienia) w.dispose();
      przebieg.dispose();
      potok.dispose();
    },
  };
}
