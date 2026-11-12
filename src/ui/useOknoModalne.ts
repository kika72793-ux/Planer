import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react';

/** Elementy, na które da się wejść Tabem (wyłączone i ukryte są pomijane osobno). */
const ELEMENTY_FOKUSU = 'button, select, input, textarea, a[href], [tabindex]:not([tabindex="-1"])';

function fokusowalne(okno: HTMLElement): HTMLElement[] {
  return [...okno.querySelectorAll<HTMLElement>(ELEMENTY_FOKUSU)].filter(
    (el) => !el.matches(':disabled') && el.closest('[hidden]') === null,
  );
}

export interface OpcjeOknaModalnego {
  /** Okno (element z `role="dialog"` / `"alertdialog"`), w którym krąży fokus. */
  okno: RefObject<HTMLElement | null>;
  /** Wywoływane po Esc (i po kliknięciu tła, gdy `zamknijTlem`). */
  naZamknij: () => void;
  /** Fokus na starcie: samo okno (wymaga `tabIndex={-1}`), wskazany element albo nic. */
  fokusStartowy?: 'okno' | RefObject<HTMLElement | null>;
  /**
   * Po zamknięciu fokus wraca do elementu, który był aktywny przy otwarciu; gdy został usunięty
   * z DOM — do elementu zwróconego przez funkcję (zastępnik). `true` = bez zastępnika.
   */
  zwrocFokus?: boolean | (() => HTMLElement | null);
  /** Klawisze nie wychodzą z okna: globalne skróty nie działają pod nim. */
  zatrzymajKlawisze?: boolean;
  /** Esc zamyka okno także wtedy, gdy fokus jest w `<body>` (np. po zniknięciu klikniętego elementu). */
  escGdyFokusWBody?: boolean;
}

/**
 * Wspólne zachowania okna modalnego (E19-00b): pułapka Tab / Shift+Tab, Esc zamyka, fokus startowy
 * i zwrot fokusu do wyzwalacza. Zwraca `naKlawisz` (na element okna) i `naKlikTla` (na tło, gdy
 * kliknięcie tła ma zamykać okno; reaguje tylko na kliknięcie w samo tło).
 */
export function useOknoModalne({
  okno,
  naZamknij,
  fokusStartowy,
  zwrocFokus,
  zatrzymajKlawisze = false,
  escGdyFokusWBody = false,
}: OpcjeOknaModalnego) {
  // Element, który otworzył okno — zapamiętany przy pierwszym renderze.
  const [wyzwalacz] = useState(() => document.activeElement);
  // Najnowsze wartości w efektach bez ich restartu (zastępnik bywa funkcją tworzoną w każdym renderze).
  const najnowsze = useRef({ naZamknij, zwrocFokus });
  useEffect(() => {
    najnowsze.current = { naZamknij, zwrocFokus };
  });

  useEffect(() => {
    if (fokusStartowy === 'okno') okno.current?.focus();
    else fokusStartowy?.current?.focus();
    // Fokus startowy tylko przy otwarciu.
  }, []);

  useEffect(
    () => () => {
      const { zwrocFokus: zwrot } = najnowsze.current;
      if (!zwrot) return;
      if (wyzwalacz instanceof HTMLElement && wyzwalacz.isConnected) wyzwalacz.focus();
      else if (typeof zwrot === 'function') zwrot()?.focus();
    },
    [wyzwalacz],
  );

  useEffect(() => {
    if (!escGdyFokusWBody) return;
    const naKlawisz = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape' && document.activeElement === document.body) {
        najnowsze.current.naZamknij();
      }
    };
    document.addEventListener('keydown', naKlawisz);
    return () => document.removeEventListener('keydown', naKlawisz);
  }, [escGdyFokusWBody]);

  const naKlawisz = (e: KeyboardEvent) => {
    if (zatrzymajKlawisze) e.stopPropagation();
    if (e.key === 'Escape') {
      naZamknij();
      return;
    }
    if (e.key !== 'Tab') return;
    const korzen = okno.current;
    if (!korzen) return;
    const el = fokusowalne(korzen);
    const aktywny = document.activeElement;
    if (el.length === 0) {
      // Nic do fokusu w oknie: fokus zostaje na oknie.
      e.preventDefault();
      korzen.focus();
      return;
    }
    const pierwszy = el[0];
    const ostatni = el[el.length - 1];
    if (e.shiftKey && (aktywny === pierwszy || aktywny === korzen)) {
      e.preventDefault();
      ostatni?.focus();
    } else if (!e.shiftKey && aktywny === ostatni) {
      e.preventDefault();
      pierwszy?.focus();
    }
  };

  const naKlikTla = (e: MouseEvent) => {
    if (e.target === e.currentTarget) naZamknij();
  };

  return { naKlawisz, naKlikTla };
}
