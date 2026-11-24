import type { Obiekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { nazwaObiektu } from '@/widok2d/zgodnosc';
import { PrzyciskPomocy } from './PrzyciskPomocy';

// E14-00a: lista doczytuje się po pierwszej interakcji (`Doczytywane`); `najblizszyBok` jest w osobnym pliku.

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
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Obiekty na działce</h2>
        <PrzyciskPomocy panel="lista-obiektow" tytul="Obiekty na działce" />
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {obiekty.map((o) => (
          <li key={o.id}>
            <Przycisk
              data-obiekt-id={o.id}
              aria-pressed={zaznaczone.includes(o.id)}
              rozmiar="s"
              onClick={(e) => naZaznacz(o.id, e.shiftKey || e.ctrlKey || e.metaKey)}
            >
              {nazwaObiektu(obiekty, o.id)}
            </Przycisk>
          </li>
        ))}
      </ul>
    </section>
  );
}
