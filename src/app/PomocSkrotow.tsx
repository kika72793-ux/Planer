import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { DATA_BUDOWANIA, WERSJA_APLIKACJI } from '@/wspolne/wersja';
import { Przycisk } from '@/ui/Przycisk';
import { flagi } from './kontekst';
import { useOknoModalne } from '@/ui/useOknoModalne';

/**
 * Skróty klawiaturowe (E2-09: „skróty klawiaturowe opisane w pomocy”). Osobny plik, doczytywany
 * dopiero po kliknięciu „Skróty” (budżet JS startowego, E9-11b).
 */
export const SKROTY: readonly [string, string][] = [
  ['Ctrl/⌘ + Z', 'cofnij'],
  ['Ctrl/⌘ + Shift + Z, Ctrl/⌘ + Y', 'ponów'],
  ['Ctrl/⌘ + C', 'kopiuj zaznaczone obiekty'],
  ['Ctrl/⌘ + V', 'wklej (kopia przesunięta o 1 m w prawo i 1 m w dół)'],
  ['Ctrl/⌘ + D', 'powiel zaznaczone'],
  ['Ctrl/⌘ + A', 'zaznacz wszystkie obiekty'],
  ['Delete, Backspace', 'usuń zaznaczone'],
  ['Shift + kliknięcie', 'dodaj obiekt do zaznaczenia albo go z niego usuń'],
  [
    'Zaznacz wiele (przycisk)',
    'dotknięcie obiektu dokłada go do zaznaczenia albo go z niego zdejmuje',
  ],
  ['Esc', 'odznacz; zakończ tryb dodawania; przerwij przeciąganie'],
  ['Shift w trakcie przeciągania', 'siatka 1 cm zamiast 5 cm'],
  ['Liczba + Enter w trakcie przeciągania', 'przesuń dokładnie o tę długość'],
  ['Strzałki (rzut)', 'przesuń widok'],
  ['+ / − (rzut)', 'przybliż / oddal'],
  ['0 (rzut)', 'dopasuj widok'],
  ['← / → (widok 3D, kontener sceny)', 'obróć widok w lewo / w prawo o 15°'],
  ['↑ / ↓ (widok 3D, kontener sceny)', 'podnieś / obniż kamerę o 15°'],
  ['Shift + strzałki (widok 3D)', 'przesuń widok'],
  ['+ / − (widok 3D)', 'przybliż / oddal'],
  ['Home (widok 3D)', 'dopasuj widok do działki'],
  ['W / S, ↑ / ↓ (spacer 3D)', 'idź naprzód / wstecz'],
  ['A / D (spacer 3D)', 'krok w lewo / w prawo'],
  ['← / → (spacer 3D)', 'obróć się w lewo / w prawo'],
  ['Shift (spacer 3D)', 'idź szybciej (bieg)'],
  ['Przeciąganie myszą, kliknięcie sceny (spacer 3D)', 'rozglądaj się'],
  ['Joystick, przeciąganie palcem (spacer 3D, telefon)', 'ruch lewym kciukiem, rozglądanie prawym'],
  ['Esc (spacer 3D)', 'zakończ spacer'],
];

// E23-10a: okno usuwania danych doczytuje się dopiero po kliknięciu przycisku.
const UsunDane = lazy(() => import('./UsunDane'));
// E23-17: instalacja i „Przygotuj do pracy bez sieci” (E20-03) — w pomocy, poza JS startowym.
const Instalacja = lazy(() => import('./Instalacja'));

export function PomocSkrotow({ id, naZamknij }: { id: string; naZamknij: () => void }) {
  const naglowek = useRef<HTMLHeadingElement>(null);
  const [usuwanie, ustawUsuwanie] = useState(false);
  // Po zamknięciu fokus wraca do przycisku, który otworzył okno (E23-01b); Tab nie jest pułapką.
  useOknoModalne({ okno: useRef(null), naZamknij, zwrocFokus: true });
  // Po otwarciu fokus trafia na nagłówek pomocy (czytnik ekranu zaczyna czytać od niej).
  useEffect(() => naglowek.current?.focus(), []);
  return (
    <section
      id={id}
      aria-label="Skróty klawiaturowe"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) naZamknij();
      }}
      className="rounded-karta border border-info-obw bg-info-tlo p-4"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 ref={naglowek} tabIndex={-1} className="font-semibold outline-none">
          Skróty klawiaturowe
        </h2>
        <Przycisk rozmiar="s" onClick={naZamknij}>
          Zamknij
        </Przycisk>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {SKROTY.map(([klawisze, opis]) => (
          <div key={klawisze} className="contents">
            <dt>
              <kbd className="rounded-pole border border-obramowanie-mocne bg-powierzchnia px-1 font-mono text-xs">
                {klawisze}
              </kbd>
            </dt>
            <dd>{opis}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 border-t border-info-obw pt-3 text-sm" data-testid="dane-urzadzenia">
        <h3 className="font-semibold">Dane w tej przeglądarce</h3>
        <p className="mt-1">
          Projekt, zdjęcia i ustawienia są zapisane tylko w tej przeglądarce (
          <a className="text-akcent underline" href="/prywatnosc/">
            polityka prywatności
          </a>
          ).
        </p>
        <Przycisk className="mt-2" wariant="niebezpieczny" onClick={() => ustawUsuwanie(true)}>
          Usuń wszystkie dane z tej przeglądarki
        </Przycisk>
        <p className="mt-2 text-xs text-tekst-slaby" data-testid="wersja-aplikacji">
          Planer Działki, wersja {WERSJA_APLIKACJI} (zbudowano {DATA_BUDOWANIA})
        </p>
      </div>
      {flagi.mobilne && (
        <Suspense fallback={null}>
          <Instalacja />
        </Suspense>
      )}
      {usuwanie && (
        <Suspense fallback={null}>
          <UsunDane naZamknij={() => ustawUsuwanie(false)} />
        </Suspense>
      )}
    </section>
  );
}
