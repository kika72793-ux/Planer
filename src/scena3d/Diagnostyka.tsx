import { useCallback, useEffect, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { WebGLRenderer } from 'three';
import { poziomJakosci } from './jakosc';
import type { PomiarKlatek } from './pomiar';

/**
 * Tryb diagnostyczny (E3-05, ADR-025): panel pomiaru klatek włączany parametrem adresu
 * `?diagnostyka=1`. Niczego nie zapisuje (projekt, historia, localStorage) i nie wymusza klatek —
 * odświeża tekst zegarem co 500 ms.
 */

/** Stan renderera wystawiony panelowi spoza `Canvas` (zwykły obiekt, bez rerenderów). */
export class StanRenderera {
  gl: WebGLRenderer | null = null;
  /** Czy ostatnia klatka liczyła mapę cieni. */
  cienieWKlatce = false;

  podlacz(gl: WebGLRenderer | null): void {
    this.gl = gl;
  }

  /** Zapisuje stan mapy cieni przed rysowaniem klatki. */
  zapiszKlatke(gl: WebGLRenderer): void {
    const m = gl.shadowMap;
    this.cienieWKlatce = m.enabled && (m.autoUpdate || m.needsUpdate);
  }
}

const OPISY_POZIOMOW = [
  'pełna jakość',
  'telefon: cień od budynków',
  'obniżony DPR',
  'mała mapa cieni',
  'bez cieni',
];

const OKRES_ODSWIEZANIA_MS = 500;
const f1 = (v: number | null) => (v === null ? '—' : v.toFixed(1));

/** Wewnątrz `Canvas`: oddaje panelowi renderer i zapisuje, czy klatka liczy cienie (przed rysowaniem). */
export function SondaRenderera({ stan }: { stan: StanRenderera }) {
  const gl = useThree((s) => s.gl);
  useEffect(() => {
    stan.podlacz(gl);
    return () => stan.podlacz(null);
  }, [gl, stan]);
  useFrame(() => stan.zapiszKlatke(gl));
  return null;
}

interface Odczyt {
  klS: number | null;
  p50: number | null;
  p95: number | null;
  probki: number;
  rysowania: number | null;
  trojkaty: number | null;
  cienie: boolean;
  dpr: number | null;
  bufor: string;
  gpu: string;
}

function gpu(gl: WebGLRenderer | null): string {
  try {
    const kontekst = gl?.getContext();
    const rozszerzenie = kontekst?.getExtension('WEBGL_debug_renderer_info');
    if (kontekst && rozszerzenie) {
      return String(kontekst.getParameter(rozszerzenie.UNMASKED_RENDERER_WEBGL));
    }
  } catch {
    // Brak dostępu do informacji o GPU — zostaje „nieznany”.
  }
  return 'nieznany';
}

export function Diagnostyka({
  pomiar,
  stan,
  poziom,
  adaptacja,
  naAdaptacje,
}: {
  pomiar: PomiarKlatek;
  stan: StanRenderera;
  poziom: number;
  adaptacja: boolean;
  naAdaptacje: (wlaczona: boolean) => void;
}) {
  const [odczyt, ustawOdczyt] = useState<Odczyt | null>(null);
  const [komunikat, ustawKomunikat] = useState('');
  const { rozmiarCieni } = poziomJakosci(poziom);

  const odczytaj = useCallback(() => {
    const { gl, cienieWKlatce } = stan;
    const s = pomiar.statystyki();
    ustawOdczyt({
      klS: s.klS,
      p50: s.p50,
      p95: s.p95,
      probki: s.probki,
      rysowania: gl ? gl.info.render.calls : null,
      trojkaty: gl ? gl.info.render.triangles : null,
      cienie: cienieWKlatce,
      dpr: gl ? gl.getPixelRatio() : null,
      bufor: gl ? `${gl.domElement.width} × ${gl.domElement.height}` : '—',
      gpu: gpu(gl),
    });
  }, [pomiar, stan]);

  useEffect(() => {
    const zegar = setInterval(odczytaj, OKRES_ODSWIEZANIA_MS);
    return () => clearInterval(zegar);
  }, [odczytaj]);

  const o = odczyt;
  const opis = `poziom ${poziom} (${OPISY_POZIOMOW[poziom] ?? ''})`;
  const mapa = rozmiarCieni === null ? 'brak' : `${rozmiarCieni} px`;

  const kopiuj = () => {
    if (!o) return;
    const linia = [
      `kl./s ${f1(o.klS)}`,
      `p50 ${f1(o.p50)} ms`,
      `p95 ${f1(o.p95)} ms`,
      `próbki ${o.probki}`,
      `poziom ${poziom}`,
      `mapa cieni ${mapa}`,
      `DPR ${o.dpr?.toFixed(2) ?? '—'}`,
      `bufor ${o.bufor}`,
      `rysowania ${o.rysowania ?? '—'}`,
      `trójkąty ${o.trojkaty ?? '—'}`,
      `adaptacja ${adaptacja ? 'wł.' : 'wył.'}`,
      `GPU ${o?.gpu ?? 'nieznany'}`,
      `przeglądarka ${navigator.userAgent}`,
    ].join('; ');
    navigator.clipboard.writeText(linia).then(
      () => ustawKomunikat('Skopiowano wynik.'),
      () => ustawKomunikat('Nie udało się skopiować wyniku.'),
    );
  };

  const przycisk =
    'rounded border border-stone-300 bg-white/90 px-2 py-1 text-xs text-stone-900 hover:bg-stone-100';
  return (
    <section
      aria-label="Diagnostyka widoku 3D"
      data-testid="diagnostyka-3d"
      // Wskaźnik na panelu nie może uruchamiać rozglądania spaceru (przechwycenie wskaźnika
      // przez kontener zabrałoby kliknięcie przyciskom i polu wyboru).
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      // Nad joystickiem (120 px + 16 px marginesu) i ponad nakładką dotyku spaceru.
      className="pointer-events-auto absolute bottom-36 left-2 z-30 max-w-[18rem] rounded bg-stone-900/80 p-2 text-xs text-white"
    >
      <dl className="grid grid-cols-[auto_1fr] gap-x-2">
        <dt>Klatki/s</dt>
        <dd data-testid="diag-kls">{f1(o?.klS ?? null)}</dd>
        <dt>Czas klatki p50</dt>
        <dd data-testid="diag-p50">{f1(o?.p50 ?? null)} ms</dd>
        <dt>Czas klatki p95</dt>
        <dd data-testid="diag-p95">{f1(o?.p95 ?? null)} ms</dd>
        <dt>Próbki</dt>
        <dd data-testid="diag-probki">{o?.probki ?? 0}</dd>
        <dt>Rysowania</dt>
        <dd data-testid="diag-rysowania">{o?.rysowania ?? '—'}</dd>
        <dt>Trójkąty</dt>
        <dd data-testid="diag-trojkaty">{o?.trojkaty ?? '—'}</dd>
        <dt>Cienie w klatce</dt>
        <dd data-testid="diag-cienie">{o ? (o.cienie ? 'tak' : 'nie') : '—'}</dd>
        <dt>DPR / bufor</dt>
        <dd data-testid="diag-dpr">
          {o?.dpr?.toFixed(2) ?? '—'} / {o?.bufor ?? '—'}
        </dd>
        <dt>Jakość</dt>
        <dd data-testid="diag-poziom">
          {opis}, mapa cieni: {mapa}
        </dd>
        <dt>GPU</dt>
        <dd data-testid="diag-gpu" className="break-words">
          {o?.gpu ?? 'nieznany'}
        </dd>
      </dl>
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <button
          type="button"
          className={przycisk}
          onClick={() => {
            pomiar.zeruj();
            odczytaj();
          }}
        >
          Zeruj pomiar
        </button>
        <button type="button" className={przycisk} onClick={kopiuj}>
          Kopiuj wynik
        </button>
        <label className="flex items-center gap-1">
          <input
            type="checkbox"
            checked={adaptacja}
            onChange={(e) => naAdaptacje(e.target.checked)}
          />
          Adaptacja jakości
        </label>
      </div>
      <p aria-live="polite" className="mt-1 min-h-4">
        {komunikat}
      </p>
    </section>
  );
}
