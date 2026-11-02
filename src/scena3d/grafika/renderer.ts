import { WebGPURenderer } from 'three/webgpu';
import { znacznik } from '@/scena3d/znaczniki';

interface BackendRysowania {
  draw: (obiekt: { object: { isQuadMesh?: boolean; name?: string } }, info: unknown) => void;
}

const rysowaniaSceny = new WeakMap<object, number>();

/**
 * Fabryka renderera dla `Canvas` (E9-08, ADR-038): `WebGPURenderer` z automatyczną rezerwą na
 * backend WebGL2 (brak `navigator.gpu` albo `forceWebGL`). Importowany tylko z chunku `Scena3D`.
 */
export function fabrykaRenderera(wymusWebGL: boolean) {
  return async (domyslne: {
    canvas: unknown;
    antialias?: boolean;
    alpha?: boolean;
    powerPreference?: string;
  }): Promise<WebGPURenderer> => {
    const renderer = new WebGPURenderer({
      canvas: domyslne.canvas as HTMLCanvasElement,
      antialias: domyslne.antialias ?? true,
      alpha: domyslne.alpha ?? true,
      powerPreference: domyslne.powerPreference === 'low-power' ? 'low-power' : 'high-performance',
      forceWebGL: wymusWebGL,
    });
    znacznik('renderer-init-start');
    try {
      await renderer.init();
      znacznik('renderer-init-koniec');
    } catch (blad) {
      // Ani WebGPU, ani rezerwa WebGL2 nie ruszyły: komunikat jak przy braku WebGL (GranicaSceny).
      const tresc = blad instanceof Error ? blad.message : String(blad);
      throw new Error(`Nie można utworzyć kontekstu WebGL (WebGPURenderer): ${tresc}`, {
        cause: blad,
      });
    }
    // R3F rysuje przez `render()` (nie przez pętlę animacji renderera), więc licznik `info` sam by
    // się nie zerował. Zerujemy go na początku klatki (jak `autoReset` w WebGLRenderer; `autoReset` wyłączony); przebieg
    // cieni woła `render()` zagnieżdżony, którego nie zerujemy.
    // Pętla animacji renderera zerowałaby `info` co klatkę przeglądarki, także bez rysowania.
    renderer.info.autoReset = false;
    // Licznik rysowań geometrii sceny: renderer dokłada pełnoekranowy przebieg „Output Color
    // Transform” (QuadMesh) i siatka tła nieba (`Background.mesh`), których nie liczymy jako rysowania obiektów projektu.
    const backend = (renderer as unknown as { backend: BackendRysowania }).backend;
    const rysujObiekt = backend.draw.bind(backend);
    backend.draw = (obiekt, info) => {
      if (obiekt.object.isQuadMesh !== true && obiekt.object.name !== 'Background.mesh')
        rysowaniaSceny.set(renderer, (rysowaniaSceny.get(renderer) ?? 0) + 1);
      rysujObiekt(obiekt, info);
    };
    // Trójkąty: też bez przebiegów pełnoekranowych (łańcuch efektów dokłada ich kilkanaście).
    const info = renderer.info as unknown as {
      update: (obiekt: { isQuadMesh?: boolean }, ...reszta: unknown[]) => void;
    };
    const aktualizujInfo = info.update.bind(info);
    info.update = (obiekt, ...reszta) => {
      if (obiekt.isQuadMesh !== true) aktualizujInfo(obiekt, ...reszta);
    };
    const rysuj = renderer.render.bind(renderer);
    let glebokosc = 0;
    renderer.render = (...argumenty: Parameters<typeof rysuj>) => {
      if (glebokosc === 0) {
        renderer.info.reset();
        rysowaniaSceny.set(renderer, 0);
      }
      glebokosc++;
      try {
        return rysuj(...argumenty);
      } finally {
        glebokosc--;
      }
    };
    return renderer;
  };
}

/** Nazwa użytego backendu (do diagnostyki). */
export function nazwaBackendu(renderer: unknown): 'webgpu' | 'webgl' | 'nieznany' {
  const b = (renderer as { backend?: { isWebGPUBackend?: boolean; isWebGLBackend?: boolean } })
    .backend;
  if (b?.isWebGPUBackend) return 'webgpu';
  if (b?.isWebGLBackend) return 'webgl';
  return 'nieznany';
}

interface InfoRenderera {
  info: { render: { drawCalls?: number; calls: number; triangles: number } };
}

/** Wywołania rysowania ostatniej klatki (WebGPURenderer: `drawCalls`; `calls` liczy przebiegi). */
export function wywolaniaRysowania(renderer: unknown): number {
  const policzone = rysowaniaSceny.get(renderer as object);
  if (policzone !== undefined) return policzone;
  const r = (renderer as InfoRenderera).info.render;
  return r.drawCalls ?? r.calls;
}

/** Trójkąty ostatniej klatki. */
export function trojkatyKlatki(renderer: unknown): number {
  return (renderer as InfoRenderera).info.render.triangles;
}
