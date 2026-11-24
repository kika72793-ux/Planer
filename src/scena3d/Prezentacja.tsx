import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Vector2, Vector3, type Object3D, type PerspectiveCamera } from 'three';
import type { WebGPURenderer } from 'three/webgpu';
import { czyRendererProgramowy, opisGpu, urzadzenieOgraniczone, wymuszenieEfektow } from './jakosc';
import { MenuZdjecia, type InformacjeZdjecia } from './MenuZdjecia';
import {
  dostepnoscRozdzielczosci,
  efektyZdjecia,
  glebiaDostepna,
  limitTekstury,
  LICZBA_UJEC,
  pozaPrzelotu,
  przelotZakonczony,
  rozmiarZdjecia,
  torPrzelotu,
  ujeciaNarozniki,
  type IdRozdzielczosci,
  type PozaKamery,
  type RozdzielczoscZdjecia,
  type RozmiarPx,
  type StanPrezentacji,
} from './prezentacja';
import type { WynikZdjecia } from './grafika/zdjecie';
import type { ObwiedniaM } from './uklad';

const PRZYCISK =
  'rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-sm whitespace-nowrap text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-fokus aria-disabled:opacity-60 sm:px-3 niski:px-1.5 niski:text-xs';

/** Najdłuższy krok czasu (s) jednej klatki przelotu: po przerwie (karta w tle) kamera nie skacze. */
const NAJDLUZSZY_KROK_S = 0.1;

/** Uchwyt zdjęcia dla `Scena3D` (rejestrowany przez `ZdjecieSceny`, `null` przy odmontowaniu sceny). */
export interface UchwytZdjecia {
  /** Możliwości zdjęcia teraz (limit tekstury, rozmiar płótna, głębia ostrości). */
  informacje(): InformacjeZdjecia;
  /** Robi zdjęcie bieżącą kamerą; po powrocie renderer ma pierwotny rozmiar i zamówiona jest klatka. */
  zrob(opcje: { rozdzielczosc: RozdzielczoscZdjecia; glebia: boolean }): Promise<WynikZdjecia>;
  /** Źródło zdjęcia fotorealistycznego (E9-07): scena, kamera, rozmiar ekranu i ustawienia tonowania renderera. */
  zrodloFotorealizmu(): ZrodloFotorealizmu;
}

/** Co scena daje zdjęciu fotorealistycznemu (jego renderer jest osobny; scena i kamera tylko do odczytu). */
export interface ZrodloFotorealizmu {
  scena: Object3D;
  kamera: PerspectiveCamera;
  ekran: RozmiarPx;
  toneMapping: number;
  ekspozycja: number;
}

/**
 * Zdjęcie (E9-05) wewnątrz `Canvas`: rejestruje uchwyt, który zna renderer, scenę, kamerę i cel orbity.
 * Moduł rysujący (`grafika/zdjecie.ts`, z łańcuchem efektów i głębią ostrości) doczytuje się dopiero przy
 * pierwszym zdjęciu. Efekty zależą od urządzenia tak samo jak w `Efekty`: Ultra, gdy urządzenie nie jest
 * ograniczone (telefon i renderowanie programowe w trybie Auto są; ręczny wybór poziomu i `?efekty=1` znoszą
 * ograniczenie), inaczej poziom bieżący.
 */
export function ZdjecieSceny({
  rejestruj,
  poziom,
  dotyk,
  reczny,
}: {
  rejestruj: (uchwyt: UchwytZdjecia | null) => void;
  poziom: number;
  dotyk: boolean;
  reczny: boolean;
}) {
  const pobierz = useThree((s) => s.get);
  const gl = useThree((s) => s.gl);
  const programowy = useMemo(() => czyRendererProgramowy(opisGpu(gl)), [gl]);
  const wymuszenie = useMemo(() => wymuszenieEfektow(window.location.search), []);
  const ograniczone = urzadzenieOgraniczone({ dotyk, programowy, wymuszenie, reczny });
  // Najnowsze wartości przez ref: uchwyt jest rejestrowany raz, a poziom i tryb zmieniają się w trakcie.
  const aktualne = useRef({ poziom, dotyk, ograniczone });
  useLayoutEffect(() => {
    aktualne.current = { poziom, dotyk, ograniczone };
  });

  useLayoutEffect(() => {
    const ekran = () => {
      const v = pobierz().gl.getDrawingBufferSize(new Vector2());
      return { szerokosc: v.x, wysokosc: v.y };
    };
    rejestruj({
      informacje() {
        const a = aktualne.current;
        return {
          maksTekstury: limitTekstury(pobierz().gl),
          ekran: ekran(),
          glebia: glebiaDostepna(a.poziom, a.ograniczone),
          dotyk: a.dotyk,
        };
      },
      zrodloFotorealizmu() {
        const { gl: renderer, scene, camera } = pobierz();
        const r = renderer as unknown as { toneMapping: number; toneMappingExposure: number };
        return {
          scena: scene,
          kamera: camera as PerspectiveCamera,
          ekran: ekran(),
          toneMapping: r.toneMapping,
          ekspozycja: r.toneMappingExposure,
        };
      },
      async zrob({ rozdzielczosc, glebia }) {
        const { gl: renderer, scene, camera, controls, invalidate } = pobierz();
        const a = aktualne.current;
        const rozmiar = rozmiarZdjecia(rozdzielczosc, ekran());
        const dost = dostepnoscRozdzielczosci(rozdzielczosc, {
          dotyk: a.dotyk,
          maksTekstury: limitTekstury(renderer),
          ekran: ekran(),
        });
        if (!dost.dostepna) throw new Error(`${rozdzielczosc.nazwa}: ${dost.powod}`);
        const zGlebia = glebia && glebiaDostepna(a.poziom, a.ograniczone);
        const { wykonajZdjecie } = await import('./grafika/zdjecie');
        const cel = (controls as unknown as { target?: Vector3 } | null)?.target ?? new Vector3();
        try {
          return await wykonajZdjecie({
            gl: renderer as unknown as WebGPURenderer,
            scena: scene,
            kamera: camera as PerspectiveCamera,
            cel: cel.clone(),
            ...rozmiar,
            efekty: efektyZdjecia(a.poziom, a.ograniczone, zGlebia),
            glebia: zGlebia,
          });
        } finally {
          // Zmiana rozmiaru czyści płótno: scena rysuje się od nowa w pierwotnym rozmiarze.
          invalidate();
        }
      },
    });
    return () => rejestruj(null);
  }, [rejestruj, pobierz]);

  return null;
}

type Sterowanie = { target: Vector3; update: () => unknown } | null;

/** Ustawia kamerę (i cel orbity) w danej pozie; `OrbitControls` zostaje zgodny z kamerą. */
function ustawPoze(poza: PozaKamery, kamera: PerspectiveCamera, sterowanie: Sterowanie) {
  kamera.position.set(...poza.pozycja);
  if (sterowanie) {
    sterowanie.target.set(...poza.cel);
    sterowanie.update();
  } else kamera.lookAt(...poza.cel);
}

/** Przelot ruchomy: orbita wokół działki, klatki rysowane ciągle do końca okrążenia albo odmontowania. */
function PrzelotRuchomy({ obwiednia, naKoniec }: { obwiednia: ObwiedniaM; naKoniec: () => void }) {
  const pobierz = useThree((s) => s.get);
  const przelot = useRef<{ tor: ReturnType<typeof torPrzelotu>; start: PozaKamery; t: number }>(
    null,
  );

  useEffect(() => {
    const { camera, controls, size, setFrameloop, invalidate } = pobierz();
    const cel = (controls as unknown as Sterowanie)?.target;
    przelot.current = {
      tor: torPrzelotu(
        obwiednia,
        (camera as PerspectiveCamera).fov,
        size.width > 0 && size.height > 0 ? size.width / size.height : 1,
      ),
      start: {
        pozycja: [camera.position.x, camera.position.y, camera.position.z],
        cel: cel ? [cel.x, cel.y, cel.z] : [0, 0, 0],
      },
      t: 0,
    };
    // Pętla ciągła tylko na czas przelotu; po nim z powrotem rysowanie na żądanie.
    setFrameloop('always');
    invalidate();
    return () => {
      przelot.current = null;
      setFrameloop('demand');
      invalidate();
    };
  }, [pobierz, obwiednia]);

  useFrame((stan, delta) => {
    const p = przelot.current;
    if (!p) return;
    p.t += Math.min(delta, NAJDLUZSZY_KROK_S);
    ustawPoze(
      pozaPrzelotu(p.tor, p.start, p.t),
      stan.camera as PerspectiveCamera,
      stan.controls as unknown as Sterowanie,
    );
    if (przelotZakonczony(p.tor, p.t)) naKoniec();
  });
  return null;
}

/** Ujęcia statyczne (`prefers-reduced-motion`): kamera skacze do narożnika, bez ruchu i bez pętli klatek. */
function PrzelotUjecia({ obwiednia, ujecie }: { obwiednia: ObwiedniaM; ujecie: number }) {
  const pobierz = useThree((s) => s.get);
  useEffect(() => {
    const { camera, controls, size, invalidate } = pobierz();
    const tor = torPrzelotu(
      obwiednia,
      (camera as PerspectiveCamera).fov,
      size.width > 0 && size.height > 0 ? size.width / size.height : 1,
    );
    const poza = ujeciaNarozniki(tor)[Math.min(ujecie, LICZBA_UJEC - 1)];
    if (poza) ustawPoze(poza, camera as PerspectiveCamera, controls as unknown as Sterowanie);
    invalidate();
  }, [pobierz, obwiednia, ujecie]);
  return null;
}

/**
 * Przelot kamery (E9-05) wewnątrz `Canvas`: `ujecie === null` — ruchomy (orbita ~20 s, wysokość i odległość z
 * obwiedni działki, cel = środek), liczba — ujęcie statyczne z narożnika (0…3). Montowany tylko na czas przelotu.
 */
export function PrzelotKamery({
  obwiednia,
  ujecie,
  naKoniec,
}: {
  obwiednia: ObwiedniaM;
  ujecie: number | null;
  naKoniec: () => void;
}) {
  return ujecie === null ? (
    <PrzelotRuchomy obwiednia={obwiednia} naKoniec={naKoniec} />
  ) : (
    <PrzelotUjecia obwiednia={obwiednia} ujecie={ujecie} />
  );
}

/**
 * Przyciski prezentacji w nakładce sceny (E9-05): „Zdjęcie” (menu rozdzielczości), „Przelot” / „Zatrzymaj” i —
 * przy ujęciach statycznych — „Dalej”. Tylko w orbicie (w spacerze nakładki nie ma, jak panelu słońca).
 */
export function PrzyciskiPrezentacji({
  stan,
  ujecie,
  uchwyt,
  kontener,
  naZdjecie,
  naFotorealizm,
  naEksport,
  naPrzelot,
  naDalej,
  naZatrzymaj,
}: {
  stan: StanPrezentacji;
  /** `null` — przelot ruchomy; liczba — numer ujęcia statycznego. */
  ujecie: number | null;
  uchwyt: RefObject<UchwytZdjecia | null>;
  kontener: RefObject<HTMLElement | null>;
  naZdjecie: (rozdzielczosc: IdRozdzielczosci, rozmycie: boolean) => void;
  /** Wybór „Fotorealistyczne (wolne)” w menu zdjęcia (E9-07). */
  naFotorealizm: () => void;
  /** Wybór „Eksport 3D (.glb)” w menu zdjęcia (E9-06). */
  naEksport: () => void;
  naPrzelot: () => void;
  naDalej: () => void;
  naZatrzymaj: () => void;
}) {
  const przelot = stan === 'przelot';
  const zdjecie = stan === 'zdjecie';
  return (
    <>
      <MenuZdjecia
        zajety={zdjecie}
        informacje={() => uchwyt.current?.informacje() ?? null}
        naZdjecie={naZdjecie}
        naFotorealizm={naFotorealizm}
        naEksport={naEksport}
        kontener={kontener}
      />
      <button
        type="button"
        data-testid="przelot-przycisk"
        aria-disabled={zdjecie || undefined}
        onClick={() => {
          if (zdjecie) return;
          if (przelot) naZatrzymaj();
          else naPrzelot();
        }}
        className={PRZYCISK}
      >
        {przelot ? 'Zatrzymaj' : 'Przelot'}
      </button>
      {przelot && ujecie !== null && (
        <button type="button" data-testid="przelot-dalej" onClick={naDalej} className={PRZYCISK}>
          Dalej
        </button>
      )}
    </>
  );
}
