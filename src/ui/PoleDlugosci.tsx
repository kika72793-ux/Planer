import { useId, useRef, useState } from 'react';
import { formatujMDokladnie, parsujDlugosc, type Mm } from '@/wspolne/jednostki';

interface Wlasciwosci {
  etykieta: string;
  wartosc: Mm;
  /** Wywoływane z poprawną, zmienioną długością w mm; zwraca komunikat błędu albo null. */
  naZatwierdz: (mm: Mm) => string | null;
}

const doEdycji = (mm: Mm) => formatujMDokladnie(mm).replace(' m', '');

/**
 * Pole długości: pokazuje „4,00 m” (albo „4,005 m”, gdy wartość ma milimetry), przyjmuje
 * „4,00”, „400 cm”, „4000 mm”. Zatwierdza Enterem lub po wyjściu z pola; Escape porzuca.
 * Wejście i wyjście bez zmiany tekstu niczego nie zmienia w projekcie.
 */
export function PoleDlugosci({ etykieta, wartosc, naZatwierdz }: Wlasciwosci) {
  const id = useId();
  const [tekst, ustawTekst] = useState<string | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);
  // Ref, nie stan: blur() wywołany w obsłudze Escape widzi go od razu, bez czekania na render.
  const anulowano = useRef(false);
  const tekstPoczatkowy = useRef('');

  const zakoncz = () => {
    ustawTekst(null);
    ustawBlad(null);
  };

  const zatwierdz = () => {
    if (anulowano.current) {
      anulowano.current = false;
      zakoncz();
      return;
    }
    if (tekst === null) return;
    if (tekst.trim() === tekstPoczatkowy.current) {
      zakoncz();
      return;
    }
    const wynik = parsujDlugosc(tekst);
    if (!wynik.ok) {
      ustawBlad(wynik.blad);
      return;
    }
    const odrzucenie = wynik.wartosc === wartosc ? null : naZatwierdz(wynik.wartosc);
    if (odrzucenie) {
      ustawBlad(odrzucenie);
      return;
    }
    zakoncz();
  };

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm text-stone-600">
        {etykieta}
      </label>
      <input
        id={id}
        inputMode="decimal"
        className="rounded border border-stone-300 px-2 py-1 font-mono tabular-nums aria-invalid:border-red-600"
        value={tekst ?? formatujMDokladnie(wartosc)}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-blad` : undefined}
        onFocus={(e) => {
          anulowano.current = false;
          tekstPoczatkowy.current = doEdycji(wartosc);
          ustawTekst(tekstPoczatkowy.current);
          const pole = e.target;
          requestAnimationFrame(() => pole.select());
        }}
        onChange={(e) => {
          // Pisanie po zatwierdzeniu Enterem (pole nadal aktywne): punkt odniesienia to
          // aktualna wartość, nie ta sprzed poprzedniej zmiany.
          if (tekst === null) tekstPoczatkowy.current = doEdycji(wartosc);
          ustawTekst(e.target.value);
        }}
        onBlur={zatwierdz}
        onKeyDown={(e) => {
          if (e.key === 'Enter') zatwierdz();
          if (e.key === 'Escape') {
            anulowano.current = true;
            zakoncz();
            e.currentTarget.blur();
          }
        }}
      />
      {blad && (
        <p id={`${id}-blad`} role="alert" className="text-sm text-red-700">
          {blad}
        </p>
      )}
    </div>
  );
}
