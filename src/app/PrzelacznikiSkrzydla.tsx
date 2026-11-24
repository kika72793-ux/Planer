import { KLASY_GRUPY_SEGMENTOW, KLASY_SEGMENTU, Przycisk } from '@/ui/Przycisk';

/**
 * Skrzydło drzwi (E13-03a, ADR-039): zawiasy po jednej ze stron i kierunek otwierania. Zawiasy
 * i kierunek ustawia się razem — pierwszy wybór dopełnia drugi wartością domyślną, „Bez skrzydła”
 * usuwa oba (przerwa bez łuku). Każda zmiana to jedna operacja.
 */
export function PrzelacznikiSkrzydla<K extends string>({
  id,
  zawiasy,
  kierunek,
  etykietyZawiasow,
  opcjeKierunku,
  naZmien,
}: {
  /** Identyfikator drzwi (do nazw dostępnych grup). */
  id: string;
  zawiasy: 'start' | 'end' | undefined;
  kierunek: K | undefined;
  etykietyZawiasow: readonly [string, string];
  /** Dwie wartości kierunku z etykietami; pierwsza jest domyślna. */
  opcjeKierunku: readonly [readonly [K, string], readonly [K, string]];
  /** Nowa para (zawiasy, kierunek) albo null — bez skrzydła. */
  naZmien: (skrzydlo: { hinge: 'start' | 'end'; swing: K } | null) => void;
}) {
  const domyslnyKierunek = opcjeKierunku[0][0];
  return (
    <div className="col-span-full flex flex-wrap items-center gap-2" data-testid={`skrzydlo-${id}`}>
      <div role="group" aria-label={`Drzwi ${id}: zawiasy`} className={KLASY_GRUPY_SEGMENTOW}>
        {(['start', 'end'] as const).map((h, i) => (
          <button
            key={h}
            type="button"
            aria-pressed={zawiasy === h}
            className={`${KLASY_SEGMENTU} px-2 py-1 text-sm`}
            onClick={() => naZmien({ hinge: h, swing: kierunek ?? domyslnyKierunek })}
          >
            {etykietyZawiasow[i]}
          </button>
        ))}
      </div>
      <div role="group" aria-label={`Drzwi ${id}: otwieranie`} className={KLASY_GRUPY_SEGMENTOW}>
        {opcjeKierunku.map(([wartosc, etykieta]) => (
          <button
            key={wartosc}
            type="button"
            aria-pressed={kierunek === wartosc}
            className={`${KLASY_SEGMENTU} px-2 py-1 text-sm`}
            onClick={() => naZmien({ hinge: zawiasy ?? 'start', swing: wartosc })}
          >
            {etykieta}
          </button>
        ))}
      </div>
      {zawiasy !== undefined && (
        <Przycisk
          rozmiar="xs"
          aria-label={`Drzwi ${id}: bez skrzydła`}
          onClick={() => naZmien(null)}
        >
          Bez skrzydła
        </Przycisk>
      )}
    </div>
  );
}
