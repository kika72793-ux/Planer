import { useId, useRef, useState } from 'react';
import type { Wynik } from '@/wspolne/wynik';

export interface WlasciwosciPolaLiczbowego {
  etykieta: string;
  /** Gdy fałsz, etykieta jest tylko dla czytników ekranu (np. w tabeli z nagłówkiem). */
  etykietaWidoczna?: boolean;
  wartosc: number;
  /** Wartość do wyświetlenia poza edycją, np. „4,00 m”. */
  formatuj: (v: number) => string;
  /** Tekst w polu po wejściu w nie, np. „4,00” (bez utraty dokładności). */
  doEdycji: (v: number) => string;
  /**
   * Zamienia wpisany tekst w liczbę. Wyrażenia (E23-09b) liczy parser doczytywany leniwie —
   * wtedy wynik to obietnica: pole zatwierdza po jej spełnieniu (bez przejścia do następnego pola).
   */
  parsuj: (tekst: string) => Wynik<number> | Promise<Wynik<number>>;
  /** Wywoływane z poprawną, zmienioną wartością; zwraca komunikat błędu albo null. */
  naZatwierdz: (v: number) => string | null;
  /**
   * Pole bez wartości (np. pozycja bez ceny): `wartosc` jest tylko zastępcza, więc wpisanie tej samej
   * liczby (np. 0) też zapisuje (recenzja etapu 17, W1).
   */
  pusta?: boolean;
  /**
   * Pole w formularzu wielopolowym, nie ostatnie: klawisz Enter (`enterkeyhint="next"`) zatwierdza
   * wartość i przechodzi do następnego pola; w ostatnim polu klawisz ma podpis „gotowe”.
   */
  dalej?: boolean;
}

/**
 * Pole liczbowe z jednostką: zatwierdza Enterem lub po wyjściu z pola, Escape porzuca.
 * Wejście i wyjście bez zmiany tekstu niczego nie zmienia (recenzja etapu 0, uwagi 1–2).
 */
export function PoleLiczbowe({
  etykieta,
  etykietaWidoczna = true,
  wartosc,
  formatuj,
  doEdycji,
  parsuj,
  naZatwierdz,
  pusta = false,
  dalej = false,
}: WlasciwosciPolaLiczbowego) {
  const id = useId();
  const [tekst, ustawTekst] = useState<string | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  // Ref, nie stan: blur() wywołany w obsłudze Escape widzi go od razu, bez czekania na render.
  const anulowano = useRef(false);
  const tekstPoczatkowy = useRef('');
  // Enter z przejściem dalej już zatwierdził — `onBlur` (ze starym tekstem w domknięciu) nie powtarza.
  const pominBlur = useRef(false);
  // Trwa liczenie wyrażenia: Enter i zaraz po nim blur nie zatwierdzają dwa razy.
  const liczy = useRef(false);

  const zakoncz = () => {
    ustawTekst(null);
    ustawBlad(null);
  };

  /** Zwraca `false`, gdy wartość odrzucono (pole zostaje z komunikatem). */
  const zatwierdz = (): boolean => {
    if (liczy.current) return false;
    if (anulowano.current) {
      anulowano.current = false;
      zakoncz();
      return true;
    }
    if (tekst === null) return true;
    if (tekst.trim() === tekstPoczatkowy.current) {
      zakoncz();
      return true;
    }
    const obiecany = parsuj(tekst);
    if (obiecany instanceof Promise) {
      liczy.current = true;
      void obiecany
        .then(przyjmij, () => ustawBlad('Nie udało się policzyć wyrażenia — wpisz liczbę'))
        .then(() => (liczy.current = false));
      return false;
    }
    return przyjmij(obiecany);
  };

  /** Zatwierdza wynik parsowania; `false`, gdy wartość odrzucono (pole zostaje z komunikatem). */
  const przyjmij = (wynik: Wynik<number>): boolean => {
    if (!wynik.ok) {
      ustawBlad(wynik.blad);
      return false;
    }
    const odrzucenie = !pusta && wynik.wartosc === wartosc ? null : naZatwierdz(wynik.wartosc);
    if (odrzucenie) {
      ustawBlad(odrzucenie);
      return false;
    }
    zakoncz();
    return true;
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className={etykietaWidoczna ? 'text-sm text-tekst-slaby' : 'sr-only'}>
        {etykieta}
      </label>
      <input
        id={id}
        inputMode="decimal"
        enterKeyHint={dalej ? 'next' : 'done'}
        className="w-full min-w-0 rounded-pole border border-obramowanie-mocne px-2 py-1 tabular-nums aria-invalid:border-blad"
        value={tekst ?? formatuj(wartosc)}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-blad` : undefined}
        onFocus={(e) => {
          anulowano.current = false;
          pominBlur.current = false;
          tekstPoczatkowy.current = doEdycji(wartosc);
          ustawTekst(tekstPoczatkowy.current);
          const pole = e.target;
          // Wartość do edycji od razu w DOM i zaznaczona: tekst wpisany zaraz po wejściu w pole
          // (zanim React przerysuje) zastępuje ją, zamiast dopisać się za starym zaznaczeniem.
          pole.value = tekstPoczatkowy.current;
          pole.select();
          // Na telefonie samo select() nie zawsze zaznacza — zakres jawnie (recenzja etapu 17, D3).
          requestAnimationFrame(() => {
            pole.setSelectionRange(0, pole.value.length);
          });
        }}
        onChange={(e) => {
          // Pisanie po zatwierdzeniu Enterem (pole nadal aktywne): punkt odniesienia to
          // aktualna wartość, nie ta sprzed poprzedniej zmiany.
          if (tekst === null) tekstPoczatkowy.current = doEdycji(wartosc);
          ustawTekst(e.target.value);
        }}
        onBlur={() => {
          if (pominBlur.current) pominBlur.current = false;
          else zatwierdz();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            // Najpierw zatwierdzenie (jedna operacja); przejście dalej tylko przy poprawnej wartości i na
            // ekranie dotykowym (klawisz „dalej” klawiatury ekranowej) — z myszą Enter zostawia fokus w polu.
            const pole = e.currentTarget;
            if (zatwierdz() && dalej && matchMedia('(pointer: coarse)').matches) {
              // Tylko widoczne (hidden → brak prostokątów), aktywne pola tekstowe; nie plik ani pole wyboru.
              const lista = [
                ...document.querySelectorAll<HTMLInputElement>(
                  'input:not(:disabled,[type=file],[type=checkbox],[type=radio])',
                ),
              ].filter((i) => i.getClientRects().length);
              const nastepne = lista[lista.indexOf(pole) + 1];
              if (nastepne) {
                pominBlur.current = true;
                nastepne.focus();
                // Blur pola odpalił się synchronicznie w focus() — flaga nie może przetrwać do kolejnego wyjścia.
                pominBlur.current = false;
              }
            }
          }
          if (e.key === 'Escape') {
            anulowano.current = true;
            zakoncz();
            e.currentTarget.blur();
          }
        }}
      />
      {blad && (
        <p id={`${id}-blad`} role="alert" className="text-sm text-blad">
          {blad}
        </p>
      )}
    </div>
  );
}
