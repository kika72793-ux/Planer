import { useId, useRef } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';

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
  // Fokus startowy na „Anuluj”; po zamknięciu (Anuluj, Esc, zgoda) wraca na element otwierający.
  const { naKlawisz } = useOknoModalne({
    okno,
    naZamknij: naAnuluj,
    fokusStartowy: anuluj,
    zwrocFokus: true,
    zatrzymajKlawisze: true,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/40 p-3">
      <div
        ref={okno}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTytulu}
        aria-describedby={idOpisu}
        data-testid="potwierdzenie"
        className="max-h-full w-full max-w-md overflow-y-auto rounded-karta bg-powierzchnia p-4 shadow-wyskakujace"
        onKeyDown={naKlawisz}
      >
        <h2 id={idTytulu} className="font-semibold">
          {tytul}
        </h2>
        <p id={idOpisu} className="mt-1 text-sm text-tekst-slaby">
          {opis}
        </p>
        <ul className="mt-2 list-disc pl-5 text-sm">
          {pozycje.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Przycisk ref={anuluj} onClick={naAnuluj}>
            Anuluj
          </Przycisk>
          <Przycisk wariant="niebezpieczny" onClick={naZgode}>
            {zatwierdz}
          </Przycisk>
        </div>
      </div>
    </div>
  );
}
