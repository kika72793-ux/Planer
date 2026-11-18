import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { pomocWlaczona } from './asystentFlaga';
import { fabryka, Leniwie } from './Leniwe';

/** Treść pomocy doczytuje się dopiero po pierwszym otwarciu (poza JS startowym, ADR-046). */
const pomocPanelu = fabryka(
  'PomocPanelu',
  () => import('./PomocPanelu'),
  (m) => m.default,
);

/**
 * Przycisk „Pomoc: <tytuł>” w panelu (E12-03c, ADR-046): mały i statyczny — jeden na panel z `PANELE`.
 * E23-01a: stoi w linii nagłówka sekcji (wiersz `flex flex-wrap`, nagłówek z `mr-auto`); region pomocy
 * (`basis-full`) zawija się pod wiersz.
 * Jak `Podpowiedz`: przycisk (nie dymek), `aria-expanded` i `aria-controls` wskazują region obok,
 * Esc i drugie kliknięcie zamykają, fokus zostaje na przycisku; cel ≥ 44 px na telefonie. Treść
 * (z `pomoc-paneli.json`) i „Co dalej?” są w leniwym `PomocPanelu`.
 */
export function PrzyciskPomocy({ panel, tytul }: { panel: string; tytul: string }) {
  const id = useId();
  const przycisk = useRef<HTMLButtonElement>(null);
  const [otwarta, ustaw] = useState(false);
  if (!pomocWlaczona()) return null;
  const naKlawisz = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || !otwarta) return;
    e.stopPropagation(); // Esc zamyka tylko pomoc — nie odznacza obiektów
    ustaw(false);
    przycisk.current?.focus();
  };
  return (
    <>
      <button
        ref={przycisk}
        type="button"
        aria-label={`Pomoc: ${tytul}`}
        aria-expanded={otwarta}
        aria-controls={otwarta ? id : undefined}
        data-pomoc={panel}
        onClick={() => ustaw(!otwarta)}
        onKeyDown={naKlawisz}
        className="przycisk-pomocy"
      >
        ?
      </button>
      {otwarta && (
        <div
          id={id}
          role="region"
          aria-label={`Pomoc: ${tytul}`}
          className="pomoc-region"
          onKeyDown={naKlawisz}
        >
          <Leniwie opis="pomoc">
            {(proba) => {
              const Pomoc = pomocPanelu(proba);
              return <Pomoc panel={panel} />;
            }}
          </Leniwie>
        </div>
      )}
    </>
  );
}
