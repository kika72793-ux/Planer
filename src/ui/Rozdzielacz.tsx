import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import {
  PODZIAL_DOMYSLNY,
  PODZIAL_MAX,
  PODZIAL_MIN,
  procentZKlawisza,
  procentZPolozenia,
  SZEROKOSC_CHWYTU,
} from './rozdzielacz';

export { SZEROKOSC_CHWYTU };

/**
 * Pionowy rozdzielacz dwóch widoków (ADR-026). Ogólny — nie wie nic o projekcie.
 * `wartosc` to udział lewego widoku w % (20…80). Przeciąganie: `setPointerCapture`,
 * `naZmiane` najwyżej raz na klatkę, `naZapis` raz po puszczeniu. Klawiatura zapisuje od razu.
 * `zakres()` zwraca lewą krawędź lewego widoku i prawą krawędź prawego widoku minus szerokość
 * rozdzielacza (px strony).
 */
export function Rozdzielacz({
  wartosc,
  naZmiane,
  naZapis,
  zakres,
  etykieta = 'Proporcje widoków 2D i 3D',
  opisWartosci = (p) => `Rzut 2D: ${p} %`,
}: {
  wartosc: number;
  naZmiane: (p: number) => void;
  naZapis: (p: number) => void;
  zakres: () => { lewa: number; prawa: number } | null;
  etykieta?: string;
  opisWartosci?: (p: number) => string;
}) {
  const palec = useRef<number | null>(null);
  const klatka = useRef<number | null>(null);
  const oczekujaca = useRef<number | null>(null);
  const ostatnia = useRef(wartosc);
  useEffect(() => {
    ostatnia.current = wartosc;
  }, [wartosc]);

  const anulujKlatke = () => {
    if (klatka.current !== null) cancelAnimationFrame(klatka.current);
    klatka.current = null;
  };
  useEffect(() => anulujKlatke, []);

  const zastosuj = () => {
    klatka.current = null;
    if (oczekujaca.current !== null && oczekujaca.current !== ostatnia.current) {
      ostatnia.current = oczekujaca.current;
      naZmiane(oczekujaca.current);
    }
  };
  const planuj = (p: number) => {
    oczekujaca.current = p;
    klatka.current ??= requestAnimationFrame(zastosuj);
  };
  const policz = (e: PointerEvent<HTMLElement>) => {
    const z = zakres();
    return z ? procentZPolozenia(e.clientX, z.lewa, z.prawa) : null;
  };
  const zakoncz = (e: PointerEvent<HTMLElement>) => {
    if (palec.current !== e.pointerId) return;
    palec.current = null;
    anulujKlatke();
    const koncowa = oczekujaca.current ?? ostatnia.current;
    oczekujaca.current = null;
    if (koncowa !== ostatnia.current) {
      ostatnia.current = koncowa;
      naZmiane(koncowa);
    }
    naZapis(koncowa);
  };
  const zmienZKlawiatury = (e: KeyboardEvent<HTMLElement>) => {
    const p = procentZKlawisza(e.key, wartosc);
    if (p === null) return;
    e.preventDefault();
    if (p !== wartosc) naZmiane(p);
    naZapis(p);
  };

  const przyciskiem = (klawisz: 'ArrowLeft' | 'ArrowRight') => {
    const p = procentZKlawisza(klawisz, wartosc);
    if (p === null) return;
    if (p !== wartosc) naZmiane(p);
    naZapis(p);
  };

  return (
    <div className="relative shrink-0" style={{ width: SZEROKOSC_CHWYTU }}>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={etykieta}
        aria-valuenow={wartosc}
        aria-valuemin={PODZIAL_MIN}
        aria-valuemax={PODZIAL_MAX}
        aria-valuetext={opisWartosci(wartosc)}
        tabIndex={0}
        data-testid="rozdzielacz"
        className="group relative z-10 h-full w-full cursor-col-resize touch-none select-none outline-none"
        style={{ width: SZEROKOSC_CHWYTU, touchAction: 'none' }}
        onPointerDown={(e) => {
          if (palec.current !== null || e.button > 0) return;
          palec.current = e.pointerId;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          e.preventDefault();
          oczekujaca.current = null;
        }}
        onPointerMove={(e) => {
          if (palec.current !== e.pointerId) return;
          const p = policz(e);
          if (p !== null) planuj(p);
        }}
        onPointerUp={zakoncz}
        onPointerCancel={zakoncz}
        onLostPointerCapture={zakoncz}
        onDoubleClick={() => {
          if (wartosc !== PODZIAL_DOMYSLNY) naZmiane(PODZIAL_DOMYSLNY);
          naZapis(PODZIAL_DOMYSLNY);
        }}
        onKeyDown={zmienZKlawiatury}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-obramowanie-mocne group-hover:w-0.5 group-hover:bg-tekst-slaby group-focus-visible:w-1 group-focus-visible:bg-fokus"
        />
      </div>
      {/* Alternatywa dla przeciągania (WCAG 2.5.7): przyciski obok chwytu, nie wewnątrz separatora. */}
      <div className="absolute top-2 left-1/2 z-20 flex -translate-x-1/2 flex-col gap-1">
        <button
          type="button"
          aria-label="Węższy widok po lewej"
          disabled={wartosc <= PODZIAL_MIN}
          onClick={() => przyciskiem('ArrowLeft')}
          className="przycisk przycisk-drugorzedny size-6 p-0 text-xs"
        >
          <span aria-hidden="true">‹</span>
        </button>
        <button
          type="button"
          aria-label="Szerszy widok po lewej"
          disabled={wartosc >= PODZIAL_MAX}
          onClick={() => przyciskiem('ArrowRight')}
          className="przycisk przycisk-drugorzedny size-6 p-0 text-xs"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  );
}
