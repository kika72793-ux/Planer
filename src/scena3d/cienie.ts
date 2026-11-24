import type { Light, LightShadow, Object3D } from 'three';
import type { TrybCieni } from './jakosc';

/**
 * Węzeł kaskad cieni (`grafika/kaskady.ts`) widziany od strony odczytu: okna bliskie (każde z
 * własnym `shadow`), które z nich działają, i łączna liczba kaskad. Bez importu klasy, żeby
 * ten moduł zostawał czysty (testy bez Three.js WebGPU).
 */
interface WezelKaskadOdczyt {
  lights?: readonly { shadow: Pick<LightShadow, 'autoUpdate' | 'needsUpdate'> }[];
  aktywne?: readonly boolean[];
  kaskady?: number;
}

type SwiatloZCieniem = Light & { shadow?: LightShadow & { shadowNode?: unknown } };

/**
 * Czy klatka rysowana teraz liczy mapę cieni (ADR-025): mapa włączona, jest światło rzucające
 * cień (jest wśród dzieci sceny — `Swiatla`) i renderer odświeży mapę (`autoUpdate` albo
 * `needsUpdate`). Odczyt przed rysowaniem: three zeruje `needsUpdate` dopiero po przebiegu cieni.
 */
export function cienieWKlatce(
  mapa: { enabled: boolean; autoUpdate: boolean; needsUpdate: boolean },
  scena: Pick<Object3D, 'children'>,
): boolean {
  if (!mapa.enabled || !(mapa.autoUpdate || mapa.needsUpdate)) return false;
  return scena.children.some((o) => (o as Light).isLight === true && (o as Light).castShadow);
}

function swiatloZCieniem(scena: Pick<Object3D, 'children'>): SwiatloZCieniem | undefined {
  return scena.children.find((o) => (o as Light).isLight === true && (o as Light).castShadow) as
    SwiatloZCieniem | undefined;
}

/** Okna bliskie węzła kaskad, które teraz działają (E9-03c); bez kaskad — pusta lista. */
function aktywneOkna(s: SwiatloZCieniem | undefined) {
  const w = s?.shadow?.shadowNode as WezelKaskadOdczyt | undefined;
  return (w?.lights ?? []).filter((_, i) => w?.aktywne?.[i] === true);
}

/**
 * Stan odświeżania cieni dla `cienieWKlatce`. `WebGPURenderer` (E9-08) nie ma
 * `shadowMap.autoUpdate/needsUpdate` — odświeżanie steruje `light.shadow`, więc czytamy je
 * z pierwszego światła rzucającego cień. Przy kaskadach (E9-03c) liczą się też działające okna
 * bliskie: ich przebieg to też przebieg cieni w tej klatce.
 */
export function stanCieni(
  mapa: { enabled: boolean },
  scena: Pick<Object3D, 'children'>,
): { enabled: boolean; autoUpdate: boolean; needsUpdate: boolean } {
  const s = swiatloZCieniem(scena);
  const okna = aktywneOkna(s);
  return {
    enabled: mapa.enabled,
    autoUpdate: (s?.shadow?.autoUpdate ?? false) || okna.some((o) => o.shadow.autoUpdate),
    needsUpdate: (s?.shadow?.needsUpdate ?? false) || okna.some((o) => o.shadow.needsUpdate),
  };
}

/** Tryb cieni w scenie w danej chwili (E9-03c), odczytany ze światła — nie z tabeli poziomów. */
export interface OpisCieni {
  tryb: TrybCieni;
  /** Łączna liczba kaskad: 0 bez cieni, 1 pojedyncza mapa, 2–3 kaskadowe. */
  kaskady: number;
  /** Ile okien bliskich działa teraz (spacer: wszystkie; orbita daleko od celu: 0). */
  aktywne: number;
}

/**
 * Tryb cieni ze światła rzucającego cień w scenie: `brak` (poziom bez cieni, noc), `pojedyncza`
 * (jedna mapa działki) albo `kaskadowe` (węzeł kaskad z oknami bliskimi).
 */
export function opisCieni(scena: Pick<Object3D, 'children'>): OpisCieni {
  const s = swiatloZCieniem(scena);
  if (!s) return { tryb: 'brak', kaskady: 0, aktywne: 0 };
  const w = s.shadow?.shadowNode as WezelKaskadOdczyt | undefined;
  if (!w?.lights) return { tryb: 'pojedyncza', kaskady: 1, aktywne: 0 };
  return {
    tryb: 'kaskadowe',
    kaskady: Math.max(2, w.kaskady ?? 2),
    aktywne: aktywneOkna(s).length,
  };
}
