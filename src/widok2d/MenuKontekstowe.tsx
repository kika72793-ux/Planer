import { useEffect } from 'react';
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
  useEffect(() => {
    const klawisz = (e: KeyboardEvent) => e.key === 'Escape' && naZamknij();
    window.addEventListener('keydown', klawisz);
    return () => window.removeEventListener('keydown', klawisz);
  }, [naZamknij]);
  return (
    <div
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
