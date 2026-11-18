import { createRoot } from 'react-dom/client';
import { Potwierdzenie } from './Potwierdzenie';

/**
 * Pytanie „kontynuować bez kopii?” (E23-05), gdy migawka przed podmianą projektu się nie udała.
 * Zastępuje `window.confirm`: okno `Potwierdzenie` (dostępne, przewijane na telefonie), montowane
 * na chwilę poza drzewem aplikacji — wołający dostaje obietnicę, bez własnego stanu. Doczytywane
 * dopiero przy porażce migawki (poza JS startowym).
 * @param skutek zdanie o tym, co się stanie, np. „Wstawienie układu można cofnąć (Cofnij)”.
 */
export function zapytajOBrakKopii(blad: string, skutek: string): Promise<boolean> {
  return new Promise((rozwiaz) => {
    const wezel = document.createElement('div');
    document.body.append(wezel);
    const korzen = createRoot(wezel);
    const koniec = (zgoda: boolean) => {
      korzen.unmount();
      wezel.remove();
      rozwiaz(zgoda);
    };
    korzen.render(
      <Potwierdzenie
        tytul="Nie udało się zachować kopii projektu"
        opis={`Nie udało się zachować kopii obecnego projektu (${blad}). ${skutek}`}
        pozycje={['Jeśli chcesz zachować obecny projekt, anuluj i użyj „Zapisz plik”.']}
        zatwierdz="Kontynuuj bez kopii"
        naZgode={() => koniec(true)}
        naAnuluj={() => koniec(false)}
      />,
    );
  });
}
