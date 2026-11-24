import { useId, useState } from 'react';
import type { AkcjaOrbity } from './sterowanieOrbity';

const PRZYCISK =
  'min-h-11 min-w-11 items-center justify-center rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 text-sm whitespace-nowrap text-tekst hover:bg-powierzchnia-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-fokus';

const PRZYCISKI: readonly {
  id: string;
  napis: string;
  opis: string;
  akcja: AkcjaOrbity;
}[] = [
  {
    id: 'w-lewo',
    napis: '↶',
    opis: 'Obróć w lewo',
    akcja: { typ: 'obrot', azymut: -1, nachylenie: 0 },
  },
  {
    id: 'w-prawo',
    napis: '↷',
    opis: 'Obróć w prawo',
    akcja: { typ: 'obrot', azymut: 1, nachylenie: 0 },
  },
  { id: 'przybliz', napis: '+', opis: 'Przybliż', akcja: { typ: 'zoom', kierunek: 1 } },
  { id: 'oddal', napis: '−', opis: 'Oddal', akcja: { typ: 'zoom', kierunek: -1 } },
  { id: 'z-gory', napis: 'Z góry', opis: 'Widok z góry', akcja: { typ: 'widok', widok: 'gora' } },
  { id: 'z-boku', napis: 'Z boku', opis: 'Widok z boku', akcja: { typ: 'widok', widok: 'bok' } },
];

/**
 * Przyciski sterowania orbitą (E23-04b; WCAG 2.5.7 — to samo co przeciąganie, bez przeciągania): obrót,
 * przybliżenie, widok z góry i z boku. Na telefonie pionowo i na niskiej scenie zwinięte do przycisku
 * „⋯ Widok”, żeby nie zasłaniać sceny; na większych ekranach widoczne zawsze.
 */
export function PanelWidoku({ naAkcje }: { naAkcje: (akcja: AkcjaOrbity) => void }) {
  const id = useId();
  const [rozwiniety, ustawRozwiniety] = useState(false);
  const ukryj = rozwiniety ? '' : ' max-sm:hidden niski:hidden';
  return (
    <div
      role="group"
      aria-label="Sterowanie widokiem 3D"
      data-testid="widok-panel"
      className="pointer-events-auto absolute right-2 bottom-2 z-30 flex max-w-[calc(100%-1rem)] flex-col items-end gap-1.5"
    >
      <button
        type="button"
        data-testid="widok-przycisk"
        aria-expanded={rozwiniety}
        aria-controls={`${id}-przyciski`}
        onClick={() => ustawRozwiniety((r) => !r)}
        className={`${PRZYCISK} hidden max-sm:inline-flex niski:inline-flex`}
      >
        ⋯ Widok
      </button>
      <div
        id={`${id}-przyciski`}
        className={`flex flex-wrap justify-end gap-1.5 sm:grid sm:grid-cols-2${ukryj}`}
      >
        {PRZYCISKI.map((p) => (
          <button
            key={p.id}
            type="button"
            data-testid={`widok-${p.id}`}
            aria-label={p.opis}
            title={p.opis}
            onClick={() => naAkcje(p.akcja)}
            className={`inline-flex ${PRZYCISK}`}
          >
            {p.napis}
          </button>
        ))}
      </div>
    </div>
  );
}
