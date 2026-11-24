import { useId, useState } from 'react';

/** Data (ISO „RRRR-MM-DD”) i godzina zegarowa w Warszawie (minuty od północy) do wyliczenia słońca. */
export interface CzasSlonca {
  data: string;
  minuty: number;
}

/** Krok suwaka godziny, minuty. */
export const KROK_GODZINY_MIN = 15;

/** Godzina „GG:MM” z minut od północy. */
export function formatGodziny(minuty: number): string {
  const g = Math.floor(minuty / 60);
  const m = minuty % 60;
  return `${String(g).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Data ISO z lokalnego zegara przeglądarki. */
export function dzisiajIso(teraz: Date = new Date()): string {
  const m = String(teraz.getMonth() + 1).padStart(2, '0');
  const d = String(teraz.getDate()).padStart(2, '0');
  return `${teraz.getFullYear()}-${m}-${d}`;
}

/**
 * Czas początkowy: dziś, 12:00. W buildzie e2e data jest stała (21.06.2026), żeby zrzuty
 * i kierunki cieni były powtarzalne.
 */
export function czasPoczatkowy(tryb: string, teraz: Date = new Date()): CzasSlonca {
  return { data: tryb === 'e2e' ? '2026-06-21' : dzisiajIso(teraz), minuty: 720 };
}

const POLE =
  'rounded border border-obramowanie-mocne bg-powierzchnia px-2 py-1 text-sm text-tekst focus-visible:outline-2 focus-visible:outline-fokus';

/**
 * Nakładka sceny 3D: data i godzina → położenie słońca i cień (planowanie tarasu, okien).
 * Suwak co 15 min (klawiatura: strzałki, Home/End, PageUp/PageDown; dotyk: przeciągnięcie).
 */
export function PanelSlonca({
  czas,
  naZmiane,
  azymut,
  wysokosc,
  wUkladzie = false,
}: {
  /** Panel w kontenerze nakładek (nad nim atrybucja): bez własnego pozycjonowania bezwzględnego. */
  wUkladzie?: boolean;
  czas: CzasSlonca;
  naZmiane: (czas: CzasSlonca) => void;
  azymut: number;
  wysokosc: number;
}) {
  const id = useId();
  const nad = wysokosc >= 0;
  // E20-06, E23-04b: na niskiej scenie (telefon poziomo, wariant `niski`) i na wąskiej (telefon pionowo)
  // panel jest zwinięty za przyciskiem „Słońce”; w innych układach przycisk jest ukryty, a treść widoczna jak dotąd.
  const [rozwiniety, ustawRozwiniety] = useState(false);
  const ukryj = rozwiniety ? '' : ' max-sm:hidden niski:hidden';
  return (
    <div
      role="group"
      aria-label="Słońce i cień"
      data-testid="slonce-panel"
      id={`${id}-tresc`}
      className={`${wUkladzie ? 'pointer-events-auto' : 'absolute bottom-2 left-2 z-20'} flex max-w-[calc(100%-6rem)] flex-wrap items-center sm:max-w-[calc(100%-11rem)] gap-x-3 gap-y-1 rounded border border-obramowanie-mocne bg-powierzchnia/90 px-3 py-1.5 text-sm text-tekst sm:py-2`}
    >
      <button
        type="button"
        data-testid="slonce-przycisk"
        aria-expanded={rozwiniety}
        aria-controls={`${id}-tresc`}
        onClick={() => ustawRozwiniety((r) => !r)}
        className="hidden rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-xs whitespace-nowrap text-tekst hover:bg-powierzchnia-2 pointer-coarse:min-h-11 max-sm:block niski:block"
      >
        Słońce
      </button>
      <label htmlFor={`${id}-data`} className={`flex items-center gap-1.5 ${ukryj}`}>
        Data
        <input
          id={`${id}-data`}
          data-testid="slonce-data"
          type="date"
          value={czas.data}
          onChange={(e) => {
            if (e.target.value) naZmiane({ ...czas, data: e.target.value });
          }}
          className={POLE}
        />
      </label>
      <label
        htmlFor={`${id}-godzina`}
        className={`flex min-w-0 flex-1 flex-wrap pointer-coarse:min-w-56 pointer-coarse:max-w-full items-center gap-x-1.5 gap-y-0.5 ${ukryj}`}
      >
        <span className="shrink-0 whitespace-nowrap">
          Godzina{' '}
          {/* Bez `<output>`: ma niejawną rolę `status`, a strona ma jeden komunikat `status` w `main`. */}
          <span
            data-testid="slonce-godzina-wartosc"
            className="inline-block w-12 font-medium tabular-nums"
          >
            {formatGodziny(czas.minuty)}
          </span>
        </span>
        <input
          id={`${id}-godzina`}
          data-testid="slonce-godzina"
          type="range"
          min={0}
          max={24 * 60 - KROK_GODZINY_MIN}
          step={KROK_GODZINY_MIN}
          value={czas.minuty}
          aria-valuetext={formatGodziny(czas.minuty)}
          onChange={(e) => naZmiane({ ...czas, minuty: Number(e.target.value) })}
          className="h-8 min-w-24 flex-1 touch-pan-x accent-akcent"
        />
      </label>
      <p
        data-testid="slonce-opis"
        className={`sr-only text-xs text-tekst-slaby sm:not-sr-only ${ukryj}`}
      >
        {nad
          ? `Słońce: wysokość ${Math.round(wysokosc)}°, azymut ${Math.round(azymut)}°`
          : 'Słońce pod horyzontem (noc)'}
      </p>
    </div>
  );
}
