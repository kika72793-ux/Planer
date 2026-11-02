import { NAZWA_TYPU } from '@/projekt/obiekty';
import { odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Dzialka, Obiekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';

// Lista obiektów i wybór boku są potrzebne od startu, a panel zaznaczonego obiektu
// (`PanelObiektu`) doczytuje się dopiero po zaznaczeniu — stąd osobny plik (budżet JS, E9-11b).

/** Bok granicy najbliższy obiektowi — domyślny wybór w polu odległości. */
export function najblizszyBok(o: Obiekt, granica: Dzialka['boundary']): number {
  let najlepszy = 0;
  let dMin = Infinity;
  granica.forEach((_, i) => {
    const d = odlegloscOdBoku(o, granica, i)?.odleglosc ?? Infinity;
    if (d < dMin) {
      dMin = d;
      najlepszy = i;
    }
  });
  return najlepszy;
}

/**
 * Lista obiektów — zaznaczanie z klawiatury i czytnika ekranu (alternatywa dla kliknięcia).
 * Shift/Ctrl/⌘ + kliknięcie dokłada obiekt do zaznaczenia (albo go z niego zdejmuje).
 */
export function ListaObiektow({
  obiekty,
  zaznaczone,
  naZaznacz,
}: {
  obiekty: readonly Obiekt[];
  zaznaczone: readonly string[];
  naZaznacz: (id: string, przelacz?: boolean) => void;
}) {
  if (obiekty.length === 0) return null;
  return (
    <section aria-label="Obiekty" className="karta p-4">
      <h2 className="mb-2 font-semibold">Obiekty na działce</h2>
      <ul className="flex flex-wrap gap-1.5">
        {obiekty.map((o) => (
          <li key={o.id}>
            <Przycisk
              aria-pressed={zaznaczone.includes(o.id)}
              rozmiar="s"
              onClick={(e) => naZaznacz(o.id, e.shiftKey || e.ctrlKey || e.metaKey)}
            >
              {NAZWA_TYPU[o.type]} „{o.id}”
            </Przycisk>
          </li>
        ))}
      </ul>
    </section>
  );
}
