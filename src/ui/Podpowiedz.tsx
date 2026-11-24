import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

/**
 * Przycisk-podpowiedź „co to znaczy” (E19-02c, ADR-044): to przycisk, nie dymek `title` ani
 * najechanie myszą — działa dotykiem, klawiaturą i czytnikiem. `aria-expanded` i `aria-controls`
 * wskazują region z treścią obok przycisku; Esc i drugie kliknięcie zamykają, fokus zostaje na
 * przycisku; cel ≥ 44 × 44 px na telefonie. Komponent nie zna danych — treść podaje wołający.
 */
export function Podpowiedz({
  etykieta,
  nazwa,
  children,
  naZmiane,
}: {
  /** Widoczny tekst przycisku (np. skrót „SSO”). */
  etykieta: ReactNode;
  /** Nazwa regionu z treścią (czytnik ekranu), np. „Co to znaczy: SSO”. */
  nazwa: string;
  children: ReactNode;
  /** Wywoływane przy każdej zmianie stanu (np. do doczytania danych przy pierwszym otwarciu). */
  naZmiane?: (otwarta: boolean) => void;
}) {
  const id = useId();
  const przycisk = useRef<HTMLButtonElement>(null);
  const [otwarta, ustaw] = useState(false);
  const zmien = (o: boolean) => {
    ustaw(o);
    naZmiane?.(o);
  };
  const naKlawisz = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !otwarta) return;
    // Esc zamyka tylko podpowiedź — nie odznacza obiektów ani nie zamyka okna pod spodem.
    e.stopPropagation();
    zmien(false);
    // Fokus mógł być w regionie (np. na odnośniku) — po jego zniknięciu wraca na przycisk.
    przycisk.current?.focus();
  };
  return (
    <span onKeyDown={naKlawisz}>
      <button
        ref={przycisk}
        type="button"
        aria-expanded={otwarta}
        aria-controls={otwarta ? id : undefined}
        onClick={() => zmien(!otwarta)}
        className="inline-flex items-center border-b border-dotted border-tekst-slaby text-inherit max-sm:min-h-11 max-sm:min-w-11"
      >
        {etykieta}
      </button>
      {otwarta && (
        <span
          id={id}
          role="region"
          aria-label={nazwa}
          className="my-1 block rounded-pole border border-info-obw bg-info-tlo p-2 text-xs font-normal"
        >
          {children}
        </span>
      )}
    </span>
  );
}
