import { useState } from 'react';
import { Przycisk } from './Przycisk';
import { czyMoznaUdostepnic, udostepnijPlik } from './udostepnianie';

/** Po tylu ms generacji aktywacja użytkownika mogła wygasnąć — pokazujemy „Udostępnij gotowy plik”. */
const PROG_AKTYWACJI_MS = 1000;

interface Wlasciwosci {
  /** Tworzy plik do udostępnienia (nazwa i typ jak w „Pobierz”). */
  generuj: () => Promise<File>;
  /** Plik-próbka (nazwa, typ) do sprawdzenia `canShare`, zanim plik powstanie. */
  probka: { nazwa: string; typ: string };
  tytul: string;
  etykieta?: string;
  className?: string;
  disabled?: boolean;
  rozmiar?: 'm' | 's' | 'xs';
}

/**
 * Przycisk „Udostępnij” obok „Pobierz” (E20-04c). Widoczny tylko, gdy przeglądarka udostępni taki
 * plik. Plik powstaje przed `share`; gdy generacja trwa dłużej niż sekundę, pojawia się drugi
 * przycisk „Udostępnij gotowy plik” (świeża aktywacja użytkownika). Anulowanie nie jest błędem.
 */
export function PrzyciskUdostepnij({
  generuj,
  probka,
  tytul,
  etykieta = 'Udostępnij',
  className,
  disabled,
  rozmiar,
}: Wlasciwosci) {
  const [zajety, ustawZajety] = useState(false);
  const [gotowy, ustawGotowy] = useState<File | null>(null);
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);

  if (!czyMoznaUdostepnic(new File([], probka.nazwa, { type: probka.typ }))) return null;

  const udostepnij = async (plik: File) => {
    const w = await udostepnijPlik(plik, tytul);
    ustawGotowy(null);
    if (!w.ok) ustawStan({ blad: true, tekst: w.blad });
    else if (w.wartosc === 'udostepniono') {
      ustawStan({ blad: false, tekst: `Udostępniono ${plik.name}.` });
    } else if (w.wartosc === 'pobrano') ustawStan({ blad: false, tekst: `Zapisano ${plik.name}.` });
    else ustawStan(null);
  };

  const naKlik = async () => {
    if (zajety) return;
    ustawZajety(true);
    ustawGotowy(null);
    ustawStan({ blad: false, tekst: 'Przygotowanie pliku…' });
    try {
      const start = Date.now();
      const plik = await generuj();
      if (Date.now() - start > PROG_AKTYWACJI_MS) {
        ustawGotowy(plik);
        ustawStan({ blad: false, tekst: `Plik ${plik.name} jest gotowy.` });
      } else {
        await udostepnij(plik);
      }
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować pliku. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  return (
    <>
      <Przycisk
        rozmiar={rozmiar}
        className={className}
        disabled={disabled || zajety}
        onClick={() => void naKlik()}
      >
        {etykieta}
      </Przycisk>
      {gotowy && (
        <Przycisk rozmiar={rozmiar} className={className} onClick={() => void udostepnij(gotowy)}>
          Udostępnij gotowy plik
        </Przycisk>
      )}
      {stan && (
        <span role={stan.blad ? 'alert' : 'status'} className="text-xs text-tekst-slaby">
          {stan.tekst}
        </span>
      )}
    </>
  );
}

export { czyMoznaUdostepnic, pobierzPlik } from './udostepnianie';
