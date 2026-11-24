import { useState } from 'react';
import { Przycisk } from '@/ui/Przycisk';
import { pobierzPlik } from '@/ui/udostepnianie';
import type { Projekt } from '@/projekt/schemat';
import { kopiaProjektu } from './kopiaProjektu';

/**
 * Ekran granicy błędu aplikacji (E23-05): zamiast białej strony — projekt jest bezpieczny
 * w tej przeglądarce, można pobrać jego kopię albo odświeżyć stronę.
 */
export default function EkranBledu({ projekt }: { projekt?: (() => Projekt) | undefined }) {
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const pobierz = async () => {
    const wynik = await kopiaProjektu(projekt);
    if (!wynik) {
      ustawStan({ blad: true, tekst: 'Nie udało się odczytać projektu z pamięci przeglądarki.' });
      return;
    }
    pobierzPlik(wynik);
    ustawStan({ blad: false, tekst: `Pobrano plik ${wynik.name}.` });
  };
  return (
    <main
      role="alert"
      data-testid="granica-bledu"
      className="mx-auto flex max-w-lg flex-col gap-3 p-4 text-tekst"
    >
      <h1 className="text-xl font-semibold">Coś poszło nie tak</h1>
      <p>Twój projekt jest zapisany w tej przeglądarce.</p>
      <p className="text-sm text-tekst-slaby">
        Pobierz jego kopię do pliku, a potem odśwież stronę.
      </p>
      <div className="flex flex-wrap gap-2">
        <Przycisk className="min-h-11" onClick={() => void pobierz()}>
          Pobierz kopię projektu
        </Przycisk>
        <Przycisk className="min-h-11" onClick={() => location.reload()}>
          Odśwież
        </Przycisk>
      </div>
      {stan && (
        <p role="status" className={stan.blad ? 'text-blad' : undefined}>
          {stan.tekst}
        </p>
      )}
    </main>
  );
}
