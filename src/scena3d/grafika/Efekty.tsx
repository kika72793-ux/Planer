import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { AgXToneMapping } from 'three';
import type { Camera, Scene, WebGPURenderer } from 'three/webgpu';
import {
  bezOdbic,
  czyRendererProgramowy,
  efektyPoziomu,
  opisGpu,
  urzadzenieOgraniczone,
  wymuszenieEfektow,
  type EfektyPoziomu,
} from '@/scena3d/jakosc';
import { znacznik } from '@/scena3d/znaczniki';
import type { Lancuch } from './lancuch';

/** Ekspozycja tone mappingu AgX (1 — bez korekty); AgX jest ciemniejszy od ACES, który był domyślny w R3F. */
export const EKSPOZYCJA = 1.2;

/**
 * Tone mapping AgX + ekspozycja (E9-03) dla każdego poziomu: z łańcuchem efektów i bez niego
 * (renderer stosuje go wtedy w przebiegu wyjściowym), więc zmiana poziomu nie zmienia kolorów.
 * R3F ustawia własny tone mapping (ACES) przy konfiguracji — nadpisujemy go po niej.
 */
export function Tonowanie() {
  const pobierz = useThree((s) => s.get);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const gl = pobierz().gl as unknown as WebGPURenderer;
    gl.toneMapping = AgXToneMapping;
    gl.toneMappingExposure = EKSPOZYCJA;
    invalidate();
  }, [pobierz, invalidate]);
  return null;
}

/**
 * Efekty obrazu (E9-03): na poziomach z łańcuchem montuje `LancuchEfektow`, na pozostałych nic —
 * wtedy rysuje R3F (`gl.render`, MSAA). Zmiana ustawień efektów buduje łańcuch od nowa (`key`).
 * W trybie Auto telefon (`dotyk`) i renderowanie programowe (SwiftShader, llvmpipe — m.in. e2e)
 * łańcucha nie dostają; poziom wybrany ręcznie w interfejsie (`reczny`, E9-03b) włącza go według
 * tabeli także tam; `?efekty=1` / `?efekty=0` wymusza decyzję zawsze (odczyt raz przy montażu).
 * Gdy łańcuch z SSR / SSGI (E9-03d) przestanie rysować, budujemy go od nowa bez tych dwóch efektów
 * (do końca sesji sceny), zamiast tracić AO, bloom i antyaliasing.
 */
export function Efekty({
  poziom,
  dotyk,
  reczny = false,
}: {
  poziom: number;
  dotyk: boolean;
  reczny?: boolean;
}) {
  const gl = useThree((s) => s.gl);
  const programowy = useMemo(() => czyRendererProgramowy(opisGpu(gl)), [gl]);
  const wymuszenie = useMemo(() => wymuszenieEfektow(window.location.search), []);
  const ograniczone = urzadzenieOgraniczone({ dotyk, programowy, wymuszenie, reczny });
  const [bezOdbicia, ustawBezOdbic] = useState(false);
  const tabela = efektyPoziomu(poziom, ograniczone);
  const efekty = bezOdbicia ? bezOdbic(tabela) : tabela;
  if (!efekty.lancuch) return null;
  return (
    <LancuchEfektow
      key={`${efekty.ao}-${efekty.bloom}-${efekty.aa}-${efekty.ssr}-${efekty.ssgi}`}
      efekty={efekty}
      naAwarieOdbic={() => ustawBezOdbic(true)}
    />
  );
}

/**
 * Łańcuch postprocessingu podpięty do pętli R3F. Moduł `lancuch` (dodatki TSL: GTAO, bloom,
 * SMAA/FXAA) ładuje się dopiero tutaj — kawałek osobny od `Scena3D`, którego telefon nie pobiera.
 * Dopóki łańcuch nie jest gotowy, rysuje R3F wprost. Gotowy łańcuch subskrybuje `useFrame` z
 * priorytetem 1: dodatni priorytet zabiera R3F rysowanie (`gl.render`), a `frameloop="demand"`
 * zostaje — klatka powstaje tylko na `invalidate()`. Subskrypcje o priorytecie 0 (adaptacja,
 * hak testowy, spacer) wykonują się przed nim, więc czytają scenę tej samej klatki.
 */
function LancuchEfektow({
  efekty,
  naAwarieOdbic,
}: {
  efekty: EfektyPoziomu;
  naAwarieOdbic: () => void;
}) {
  const gl = useThree((s) => s.gl) as unknown as WebGPURenderer;
  const scena = useThree((s) => s.scene) as Scene;
  const kamera = useThree((s) => s.camera) as Camera;
  const invalidate = useThree((s) => s.invalidate);
  const [lancuch, ustawLancuch] = useState<Lancuch | null>(null);
  const { ao, bloom, aa, ssr, ssgi, lancuch: potrzebny } = efekty;

  useEffect(() => {
    let uniewazniony = false;
    let zbudowany: Lancuch | null = null;
    void import('./lancuch')
      .then(async ({ zbudujLancuch, wczytajOdbicia }) => {
        // SSR / SSGI (E9-03d) to osobny kawałek JS, pobierany tylko na poziomie, który je ma.
        const odbicia = ssr || ssgi ? await wczytajOdbicia() : null;
        if (uniewazniony) return;
        zbudowany = zbudujLancuch(
          gl,
          scena,
          kamera,
          { ao, bloom, aa, ssr, ssgi, lancuch: potrzebny },
          odbicia,
          invalidate,
        );
        ustawLancuch(zbudowany);
        if (zbudowany.uzyte.ssr) znacznik('efekty-ssr');
        if (zbudowany.uzyte.ssgi) znacznik('efekty-ssgi');
      })
      .catch((blad: unknown) => {
        // Bez łańcucha scena rysuje się wprost — efekty to dodatek, nie warunek działania.
        console.error('Nie udało się zbudować łańcucha efektów', blad);
      });
    return () => {
      uniewazniony = true;
      ustawLancuch(null);
      zbudowany?.dispose();
      invalidate();
    };
  }, [gl, scena, kamera, ao, bloom, aa, ssr, ssgi, potrzebny, invalidate]);

  useEffect(() => {
    if (lancuch) invalidate();
  }, [lancuch, invalidate]);

  // Priorytet 0 bez łańcucha: nie zabieramy R3F rysowania, zanim nie ma czym je zastąpić. Błąd
  // rysowania (np. shader) zdejmuje łańcuch: przywracamy cel rysowania i wracamy do rysowania wprost
  // (z SSR / SSGI — do łańcucha bez nich).
  useFrame(
    () => {
      if (!lancuch) return;
      try {
        lancuch.render();
      } catch (blad) {
        console.error('Łańcuch efektów przestał działać — rysujemy bez efektów', blad);
        gl.setRenderTarget(null);
        gl.setMRT(null);
        lancuch.dispose();
        ustawLancuch(null);
        if (ssr || ssgi) naAwarieOdbic();
        invalidate();
      }
    },
    lancuch ? 1 : 0,
  );
  return null;
}
