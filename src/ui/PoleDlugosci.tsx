import { useId, useState } from 'react';
import { formatujM, parsujDlugosc, type Mm } from '@/wspolne/jednostki';

interface Wlasciwosci {
  etykieta: string;
  wartosc: Mm;
  /** Wywoływane z poprawną długością w mm; zwraca komunikat błędu albo null. */
  naZatwierdz: (mm: Mm) => string | null;
}

/**
 * Pole długości: pokazuje „4,00 m”, przyjmuje „4,00”, „400 cm”, „4000 mm”.
 * Zatwierdza Enterem lub po wyjściu z pola; Escape przywraca wartość.
 */
export function PoleDlugosci({ etykieta, wartosc, naZatwierdz }: Wlasciwosci) {
  const id = useId();
  const [tekst, ustawTekst] = useState<string | null>(null);
  const [blad, ustawBlad] = useState<string | null>(null);

  const zatwierdz = () => {
    if (tekst === null) return;
    const wynik = parsujDlugosc(tekst);
    if (!wynik.ok) {
      ustawBlad(wynik.blad);
      return;
    }
    const odrzucenie = wynik.wartosc === wartosc ? null : naZatwierdz(wynik.wartosc);
    ustawBlad(odrzucenie);
    if (!odrzucenie) ustawTekst(null);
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
        value={tekst ?? formatujM(wartosc)}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-blad` : undefined}
        onFocus={(e) => {
          ustawTekst(formatujM(wartosc).replace(' m', ''));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => ustawTekst(e.target.value)}
        onBlur={zatwierdz}
        onKeyDown={(e) => {
          if (e.key === 'Enter') zatwierdz();
          if (e.key === 'Escape') {
            ustawTekst(null);
            ustawBlad(null);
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
