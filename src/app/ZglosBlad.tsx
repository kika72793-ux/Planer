import { useEffect, useId, useRef, useState } from 'react';
import { MAKS_OPIS, MIN_OPIS, wyslijZgloszenie } from '@/uslugi/zgloszenie';

/**
 * Formularz „Zgłoś błąd w przepisie” (E5-05). Wysyła wyłącznie wpisany opis, identyfikator
 * reguły i wersję zestawu — nie projekt. Wysłanie = świadoma zgoda użytkownika.
 */
export function ZglosBlad({
  regulaId,
  zestaw,
  naZamknij,
}: {
  regulaId?: string | undefined;
  zestaw: { id: string; wersja: string };
  naZamknij: () => void;
}) {
  const id = useId();
  const [opis, ustawOpis] = useState('');
  const [www, ustawWww] = useState('');
  const [wysyla, ustawWysyla] = useState(false);
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const dlugosc = opis.trim().length;

  const wyslij = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (dlugosc < MIN_OPIS || dlugosc > MAKS_OPIS) {
      ustawStan({ blad: true, tekst: `Opis musi mieć od ${MIN_OPIS} do ${MAKS_OPIS} znaków.` });
      ref.current?.focus();
      return;
    }
    ustawWysyla(true);
    const w = await wyslijZgloszenie({
      ...(regulaId ? { regulaId } : {}),
      zestaw,
      opis: opis.trim(),
      www,
    });
    ustawWysyla(false);
    if (w.ok) {
      ustawOpis('');
      ustawStan({ blad: false, tekst: 'Dziękujemy — zgłoszenie zostało wysłane.' });
    } else {
      ustawStan({ blad: true, tekst: w.blad });
    }
  };

  return (
    <form
      onSubmit={(e) => void wyslij(e)}
      aria-label="Zgłoś błąd w przepisie"
      data-testid="formularz-zgloszenia"
      className="mt-3 rounded border border-stone-300 p-3 text-sm"
    >
      <p className="mb-2 font-semibold">
        Zgłoś błąd w przepisie{regulaId ? ` (reguła ${regulaId})` : ''}
      </p>
      <label htmlFor={`${id}-opis`} className="block">
        Opis błędu
      </label>
      <textarea
        id={`${id}-opis`}
        ref={ref}
        className="mt-1 w-full rounded border border-stone-300 bg-white p-2"
        rows={4}
        maxLength={MAKS_OPIS}
        value={opis}
        aria-describedby={`${id}-info`}
        onChange={(e) => ustawOpis(e.target.value)}
      />
      <p id={`${id}-info`} className="mt-1 text-xs text-stone-600">
        Wysyłamy tylko ten opis, numer reguły i wersję zestawu ({zestaw.id} {zestaw.wersja}) — nie
        Twój projekt. Nie wpisuj danych osobowych.
      </p>
      {/* Honeypot: ukryty przed ludźmi i czytnikami ekranu. */}
      <div aria-hidden="true" className="absolute -left-[9999px]">
        <label>
          Nie wypełniaj
          <input
            tabIndex={-1}
            autoComplete="off"
            value={www}
            onChange={(e) => ustawWww(e.target.value)}
          />
        </label>
      </div>
      <div className="mt-2 flex gap-2">
        <button
          type="submit"
          disabled={wysyla}
          aria-busy={wysyla}
          className="rounded border border-stone-800 bg-stone-800 px-3 py-1.5 text-white disabled:opacity-40"
        >
          Wyślij zgłoszenie
        </button>
        <button
          type="button"
          className="rounded border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100"
          onClick={naZamknij}
        >
          Zamknij
        </button>
      </div>
      {stan && (
        <p role={stan.blad ? 'alert' : 'status'} className="mt-2">
          {stan.tekst}
        </p>
      )}
    </form>
  );
}
