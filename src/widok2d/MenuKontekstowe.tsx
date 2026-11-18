import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Punkt } from '@/geometria/odcinki';
import { CEL_DOTYKU_PX } from './gestyProgi';

export interface AkcjaMenu {
  etykieta: string;
  wykonaj: () => void;
}

/** Menu kontekstowe po przytrzymaniu obiektu (E20-01c): przyciski ≥ 44 px, Escape zamyka. */
export default function MenuKontekstowe({
  p,
  akcje,
  naZamknij,
}: {
  p: Punkt;
  akcje: readonly AkcjaMenu[];
  naZamknij: () => void;
}) {
  const zamknij = useRef(naZamknij);
  useEffect(() => {
    zamknij.current = naZamknij;
  });
  useEffect(() => {
    // Faza przechwytywania na `window`, raz: Esc zamyka tylko menu (bez odznaczania obiektu przez
    // widok i bez utraty słuchacza przy ponownym renderze w trakcie obsługi klawisza).
    const klawisz = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      zamknij.current();
    };
    window.addEventListener('keydown', klawisz, true);
    return () => window.removeEventListener('keydown', klawisz, true);
  }, []);
  const ref = useRef<HTMLDivElement>(null);
  // Menu mieści się w rzucie (rodzic z overflow-hidden); fokus na pierwszej pozycji,
  // a po zamknięciu wraca na rzut.
  useLayoutEffect(() => {
    const el = ref.current;
    const rodzic = el?.offsetParent as HTMLElement | null;
    if (!el || !rodzic) return;
    el.style.left = `${Math.max(0, Math.min(p[0], rodzic.clientWidth - el.offsetWidth))}px`;
    el.style.top = `${Math.max(0, Math.min(p[1], rodzic.clientHeight - el.offsetHeight))}px`;
    el.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    return () => rodzic.focus();
  }, [p]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="Menu obiektu"
      data-testid="menu-kontekstowe"
      style={{ left: p[0], top: p[1] }}
      className="absolute z-20 flex min-w-32 flex-col rounded-md border border-obramowanie-mocne bg-powierzchnia text-tekst shadow-lg"
    >
      {akcje.map((a) => (
        <button
          key={a.etykieta}
          type="button"
          role="menuitem"
          style={{ minHeight: CEL_DOTYKU_PX }}
          className="px-4 text-left text-sm hover:bg-powierzchnia-2"
          onClick={() => {
            naZamknij();
            a.wykonaj();
          }}
        >
          {a.etykieta}
        </button>
      ))}
    </div>
  );
}
