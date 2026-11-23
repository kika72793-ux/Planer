import { useId, useState } from 'react';
import type { InfoProjektu } from '@/projekt/schemat';
import { opisBledu } from './bledy';
import { infoPoZmianie } from './infoProjektu';
import { funkcjaWlaczona } from './funkcje';
import { useMagazyn, useProjekt } from './kontekst';
import SekcjaWariantowProjektu from './SekcjaWariantowProjektu';

/**
 * Karta „Projekt” (E21-06c, ADR-050 p. 9): nazwa, inwestor, adres, autor i rewizja. Każde pole to jedna
 * operacja `setProjectInfo`, wysyłana po zatwierdzeniu (Enter albo opuszczenie pola) — jedno „Cofnij”
 * cofa jedno pole. Pusty tekst usuwa pole. Nazwa trafia do tytułu karty przeglądarki, nazw pobieranych
 * plików i tabliczki PDF. Moduł leniwy (doczytuje się po rozwinięciu karty).
 */

const POLE =
  'w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

const POLA: readonly {
  pole: keyof InfoProjektu;
  etykieta: string;
  maks: number;
  autoUzupelnianie?: string;
}[] = [
  { pole: 'name', etykieta: 'Nazwa projektu', maks: 120 },
  { pole: 'investor', etykieta: 'Inwestor', maks: 120, autoUzupelnianie: 'name' },
  { pole: 'address', etykieta: 'Adres inwestycji', maks: 200, autoUzupelnianie: 'street-address' },
  { pole: 'author', etykieta: 'Autor', maks: 120 },
  { pole: 'revision', etykieta: 'Rewizja', maks: 40 },
];

function PoleInfo({ pole, etykieta, maks, autoUzupelnianie }: (typeof POLA)[number]) {
  const id = useId();
  const magazyn = useMagazyn();
  const zapisana = useProjekt((s) => s.historia.projekt.info?.[pole]);
  const [stan, ustawStan] = useState({ zrodlo: zapisana, tekst: zapisana ?? '' });
  const [blad, ustawBlad] = useState<string | null>(null);
  // Zmiana z zewnątrz (Cofnij, Ponów, wczytanie pliku) odświeża pole (wzorzec „stan z propsa”).
  if (stan.zrodlo !== zapisana) {
    ustawStan({ zrodlo: zapisana, tekst: zapisana ?? '' });
    ustawBlad(null);
  }
  const tekst = stan.tekst;
  const ustawTekst = (t: string) => ustawStan({ zrodlo: zapisana, tekst: t });

  const zatwierdz = () => {
    const nowe = tekst.trim();
    if (nowe === (zapisana ?? '')) {
      ustawTekst(nowe);
      return;
    }
    const w = magazyn.getState().sprobuj({
      type: 'setProjectInfo',
      info: infoPoZmianie(magazyn.getState().historia.projekt.info, pole, nowe),
    });
    ustawBlad(w.ok ? null : opisBledu(w.blad));
  };

  return (
    <div className="flex min-w-40 flex-1 flex-col gap-1">
      <label htmlFor={id} className="text-sm text-tekst-slaby">
        {etykieta}
      </label>
      <input
        id={id}
        value={tekst}
        maxLength={maks}
        autoComplete={autoUzupelnianie ?? 'off'}
        aria-invalid={blad !== null}
        aria-describedby={blad ? `${id}-b` : undefined}
        onChange={(e) => ustawTekst(e.target.value)}
        onBlur={zatwierdz}
        onKeyDown={(e) => {
          if (e.key === 'Enter') zatwierdz();
        }}
        className={POLE}
      />
      {blad && (
        <p id={`${id}-b`} role="alert" className="text-xs text-blad">
          {blad}
        </p>
      )}
    </div>
  );
}

export default function KartaProjekt() {
  return (
    <div data-testid="karta-projekt" className="mt-2 flex flex-wrap gap-2">
      {POLA.map((p) => (
        <PoleInfo key={p.pole} {...p} />
      ))}
      {funkcjaWlaczona('warianty') && <SekcjaWariantowProjektu />}
      <p className="w-full text-xs text-tekst-slaby">
        Nazwa trafia do tytułu karty przeglądarki, nazw pobieranych plików i tabliczki PDF.
        Inwestor, adres i autor to dane osobowe — są w pliku projektu (przy zapisie zapytamy o
        zgodę).
      </p>
    </div>
  );
}
