import { useCallback, useEffect, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import type { Object3D, WebGLRenderer } from 'three';
import { cienieWKlatce, stanCieni } from './cienie';
import { nazwaBackendu, trojkatyKlatki, wywolaniaRysowania } from './grafika/renderer';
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
  zapiszKlatke(gl: WebGLRenderer, scena: Object3D): void {
    this.cienieWKlatce = cienieWKlatce(stanCieni(gl.shadowMap, scena), scena);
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
/** Odstęp panelu od góry sceny (px) pod jednym rzędem przycisków: 8 (margines) + 40 (przycisk) + 8. */
const GORA_DOMYSLNA_PX = 56;
/** Miejsce pod panelem (px): pas joysticka (120 + 16 marginesu) — 9,5 rem. */
const DOL_PX = 152;
const f1 = (v: number | null) => (v === null ? '—' : v.toFixed(1));

/** Wewnątrz `Canvas`: oddaje panelowi renderer i zapisuje, czy klatka liczy cienie (przed rysowaniem). */
export function SondaRenderera({ stan }: { stan: StanRenderera }) {
  const gl = useThree((s) => s.gl);
  const scena = useThree((s) => s.scene);
  useEffect(() => {
    stan.podlacz(gl);
    return () => stan.podlacz(null);
  }, [gl, stan]);
  useFrame(() => stan.zapiszKlatke(gl, scena));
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
  // `WebGPURenderer` (E9-08) nie udostępnia kontekstu GL — podajemy użyty backend.
  const backend = gl ? nazwaBackendu(gl) : 'nieznany';
  return backend === 'nieznany' ? 'nieznany' : `backend ${backend}`;
}

export function Diagnostyka({
  pomiar,
  stan,
  poziom,
  adaptacja,
  naAdaptacje,
  gora = GORA_DOMYSLNA_PX,
}: {
  pomiar: PomiarKlatek;
  stan: StanRenderera;
  poziom: number;
  adaptacja: boolean;
  naAdaptacje: (wlaczona: boolean) => void;
  /** Odstęp panelu od górnej krawędzi sceny (px): pod rzędem przycisków, który na wąskim ekranie zawija się. */
  gora?: number;
}) {
  const [odczyt, ustawOdczyt] = useState<Odczyt | null>(null);
  const [komunikat, ustawKomunikat] = useState('');
  const [rozwiniety, ustawRozwiniety] = useState(false);
  // Linia wyniku do ręcznego skopiowania, gdy schowek jest niedostępny (np. http://<IP>:4173).
  const [reczna, ustawReczna] = useState<string | null>(null);
  const poleRecznej = useRef<HTMLTextAreaElement>(null);
  const { rozmiarCieni } = poziomJakosci(poziom);

  const odczytaj = useCallback(() => {
    const { gl, cienieWKlatce } = stan;
    const s = pomiar.statystyki();
    ustawOdczyt({
      klS: s.klS,
      p50: s.p50,
      p95: s.p95,
      probki: s.probki,
      rysowania: gl ? wywolaniaRysowania(gl) : null,
      trojkaty: gl ? trojkatyKlatki(gl) : null,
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

  useEffect(() => {
    if (reczna === null) return;
    poleRecznej.current?.focus();
    poleRecznej.current?.select();
  }, [reczna]);

  const o = odczyt;
  const opis = `poziom ${poziom} (${OPISY_POZIOMOW[poziom] ?? ''})`;
  const mapa = rozmiarCieni === null ? 'brak' : `${rozmiarCieni} px`;

  const kopiuj = async () => {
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
      `GPU ${o.gpu}`,
      `przeglądarka ${navigator.userAgent}`,
    ].join('; ');
    try {
      // Poza bezpiecznym kontekstem (http://<IP>) `navigator.clipboard` nie istnieje.
      const schowek = navigator.clipboard as Clipboard | undefined;
      if (!schowek) throw new Error('brak schowka');
      await schowek.writeText(linia);
      ustawReczna(null);
      ustawKomunikat('Skopiowano wynik.');
    } catch {
      ustawReczna(linia);
      ustawKomunikat('Schowek niedostępny. Zaznacz i skopiuj ręcznie.');
    }
  };

  const przycisk =
    'min-h-8 min-w-8 rounded border border-obramowanie-mocne bg-powierzchnia px-2 py-1 text-xs text-tekst hover:bg-powierzchnia-2';
  return (
    <section
      aria-label="Diagnostyka widoku 3D"
      data-testid="diagnostyka-3d"
      // Wskaźnik na panelu nie może uruchamiać rozglądania spaceru (przechwycenie wskaźnika
      // przez kontener zabrałoby kliknięcie przyciskom i polu wyboru).
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      // Zawsze wewnątrz sceny: pod przyciskami sceny (górny prawy róg; `gora` — wysokość ich rzędu, który
      // na telefonie zawija się do dwóch linii), nad pasem joysticka (120 px + 16 px marginesu → zostawiamy
      // 9,5 rem od dołu). Szerokość: prawa połowa sceny — lewą zajmuje komunikat spaceru
      // (`scena-3d-status`), więc się nie zasłaniają. Rozwinięty panel się przewija (działa od 360 px); na ekranie dotykowym przyciski sceny mają 44 px i zawijają się wyżej, więc wysokość ma dolny próg 9 rem (E20-01a).
      style={{ top: gora, maxHeight: `max(9rem, calc(100% - ${gora + DOL_PX}px))` }}
      className="pointer-events-auto absolute right-2 z-30 flex w-fit max-w-[calc(50%-0.75rem)] flex-col rounded border border-obramowanie-mocne bg-powierzchnia/90 p-2 text-xs text-tekst"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span data-testid="diag-skrot">
          <span data-testid="diag-kls">{f1(o?.klS ?? null)}</span> kl./s · p95{' '}
          <span data-testid="diag-p95">{f1(o?.p95 ?? null)} ms</span> · poz. {poziom}
        </span>
        <button
          type="button"
          className={przycisk}
          aria-expanded={rozwiniety}
          aria-controls="diag-szczegoly"
          onClick={() => ustawRozwiniety((r) => !r)}
        >
          Szczegóły
        </button>
      </div>
      {/* Zawsze w DOM (aria-controls wskazuje istniejący element); zwinięty — `hidden`. */}
      <div id="diag-szczegoly" hidden={!rozwiniety} className="mt-2 min-h-0 overflow-y-auto">
        <dl className="grid grid-cols-[auto_1fr] gap-x-2">
          <dt>Czas klatki p50</dt>
          <dd data-testid="diag-p50">{f1(o?.p50 ?? null)} ms</dd>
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
          <button type="button" className={przycisk} onClick={() => void kopiuj()}>
            Kopiuj wynik
          </button>
          <label className="flex min-h-8 items-center gap-1">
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
        {reczna !== null && (
          <textarea
            ref={poleRecznej}
            readOnly
            rows={4}
            aria-label="Wynik pomiaru do skopiowania"
            value={reczna}
            className="mt-1 w-full rounded border border-obramowanie-mocne bg-powierzchnia p-1 text-tekst"
          />
        )}
      </div>
    </section>
  );
}
