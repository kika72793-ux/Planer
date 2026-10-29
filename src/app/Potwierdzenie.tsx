import { useEffect, useId, useRef, useState } from 'react';

/**
 * Okno potwierdzenia (rola `alertdialog`): lista skutków zmiany, „Anuluj” aktywne na starcie,
 * Esc anuluje, Tab krąży w oknie. Przewija się na wąskim ekranie (telefon od 360 px).
 */
export function Potwierdzenie({
  tytul,
  opis,
  pozycje,
  zatwierdz,
  naZgode,
  naAnuluj,
}: {
  tytul: string;
  opis: string;
  pozycje: readonly string[];
  zatwierdz: string;
  naZgode: () => void;
  naAnuluj: () => void;
}) {
  const idTytulu = useId();
  const idOpisu = useId();
  const anuluj = useRef<HTMLButtonElement>(null);
  const okno = useRef<HTMLDivElement>(null);
  // Element, który otworzył okno — po zamknięciu (Anuluj, Esc, zgoda) wraca na niego fokus.
  const [otwierajacy] = useState(() => document.activeElement);
  useEffect(() => {
    anuluj.current?.focus();
    return () => {
      if (otwierajacy instanceof HTMLElement && otwierajacy.isConnected) otwierajacy.focus();
    };
  }, [otwierajacy]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-3">
      <div
        ref={okno}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        aria-describedby={idOpisu}
        data-testid="potwierdzenie"
        className="max-h-full w-full max-w-md overflow-y-auto rounded bg-white p-4 shadow-lg"
        onKeyDown={(e) => {
          // Klawisze nie wychodzą z okna: globalne skróty (Delete, Ctrl+Z…) nie działają pod nim.
          e.stopPropagation();
          if (e.key === 'Escape') {
            naAnuluj();
          } else if (e.key === 'Tab') {
            const przyciski = [...(okno.current?.querySelectorAll('button') ?? [])];
            const pierwszy = przyciski[0];
            const ostatni = przyciski[przyciski.length - 1];
            if (e.shiftKey && document.activeElement === pierwszy) {
              e.preventDefault();
              ostatni?.focus();
            } else if (!e.shiftKey && document.activeElement === ostatni) {
              e.preventDefault();
              pierwszy?.focus();
            }
          }
        }}
      >
        <h2 id={idTytulu} className="font-semibold">
          {tytul}
        </h2>
        <p id={idOpisu} className="mt-1 text-sm text-stone-700">
          {opis}
        </p>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {pozycje.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            ref={anuluj}
            type="button"
            className="rounded border border-stone-300 px-3 py-1.5 hover:bg-stone-100"
            onClick={naAnuluj}
          >
            Anuluj
          </button>
          <button
            type="button"
            className="rounded border border-red-700 bg-red-700 px-3 py-1.5 text-white hover:bg-red-800"
            onClick={naZgode}
          >
            {zatwierdz}
          </button>
        </div>
      </div>
    </div>
  );
}
