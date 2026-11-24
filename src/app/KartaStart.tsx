import { useState } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { asystentWlaczony } from './asystentFlaga';
import { useProjekt } from './kontekst';

/**
 * E23-01a (ADR-050 p. 3): karta „Zacznij tutaj” — pierwszy ekran panelu. W kawałku startowym, więc
 * lekka (jedno zdanie i trzy przyciski; klasy w `style.css`). „Co dalej” i spis sekcji: `KartyPanelu`.
 */

const KLUCZ_ZAMKNIECIA = 'planer-dzialki:start-zamkniety';

function zamknieta(): boolean {
  try {
    return localStorage.getItem(KLUCZ_ZAMKNIECIA) === '1';
  } catch {
    return false;
  }
}

/**
 * Czy karta jest widoczna: projekt przykładowy, bez zmian w tej sesji (flaga w pamięci, bez zapisu —
 * „Cofnij” do przykładu karty nie przywraca), nie zamknięta na urządzeniu. Zwraca też zamknięcie
 * (zapamiętane w `localStorage`, `try/catch`). `przyklad` — projekt nie pochodzi z autozapisu ani pliku.
 */
export function useStart(przyklad = true): [boolean, () => void] {
  const zmieniony = useProjekt(
    (s) => s.numerWczytania > 0 || s.historia.projekt.history.length > 0,
  );
  const [ukryta, ustaw] = useState(zamknieta);
  // Projekt wczytany z autozapisu lub pliku nie jest przykładem — także z pustą historią.
  if ((zmieniony || !przyklad) && !ukryta) ustaw(true);
  return [
    !ukryta,
    () => {
      try {
        localStorage.setItem(KLUCZ_ZAMKNIECIA, '1');
      } catch {
        /* pamięć niedostępna — karta wróci przy następnym starcie */
      }
      ustaw(true);
    },
  ];
}

export interface AkcjeStartu {
  naZamknij: () => void;
  naAsystenta: () => void;
  naNumer: () => void;
  naPlik: () => void;
}

export function KartaStart({ akcje }: { akcje: AkcjeStartu }) {
  const przyciski: [string, () => void][] = [
    ['Mam numer działki', akcje.naNumer],
    ['Otwórz plik projektu', akcje.naPlik],
  ];
  if (asystentWlaczony()) przyciski.unshift(['Poprowadź mnie (10 pytań)', akcje.naAsystenta]);
  return (
    <section className="karta-start">
      <h2>Zacznij tutaj</h2>
      <Przycisk onClick={akcje.naZamknij} aria-label="Zamknij kartę startową">
        Zamknij
      </Przycisk>
      <p>To przykład — możesz go obejrzeć w 3D.</p>
      {przyciski.map(([nazwa, f], i) => (
        <Przycisk
          key={nazwa}
          wariant={i ? undefined : 'podstawowy'}
          className="przycisk-start"
          onClick={f}
        >
          {nazwa}
        </Przycisk>
      ))}
    </section>
  );
}
