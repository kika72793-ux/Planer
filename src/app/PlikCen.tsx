import { useId, useRef, useState } from 'react';
import type { WynikImportuCen } from '@/koszty/plikCen';
import { utworzMigawke } from '@/zapis/autozapis';
import { Przycisk } from '@/ui/Przycisk';
import { pobierzPlik } from '@/ui/Udostepnij';
import { nazwaPlikuZakupow, opisBleduCen } from './cenyUi';
import { useMagazyn, useProjekt } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';

/**
 * „Zapisz bazę cen” i „Wczytaj bazę cen” (E18-02f, ADR-047): plik `*.ceny.json` ze sklepami i
 * notowaniami. Wczytanie: sprawdzenie pliku, podsumowanie „dodano N, pominięto M” w oknie
 * potwierdzenia, migawka `przed-importem-cen`, jedna operacja `mergePriceBook` (jedno „Cofnij”).
 * Błędny plik nie zmienia projektu. Moduł z logiką pliku doczytuje się dopiero po kliknięciu.
 */

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

interface Stan {
  blad: boolean;
  tekst: string;
}

const mnoga = (n: number, jeden: string, kilka: string, wiele: string) =>
  n === 1 ? jeden : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? kilka : wiele;

export function SekcjaPlikuCen({ dzis }: { dzis: string }) {
  const idNaglowka = useId();
  const magazyn = useMagazyn();
  const costs = useProjekt((s) => s.historia.projekt.costs);
  const wejscie = useRef<HTMLInputElement>(null);
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<Stan | null>(null);
  const [bledy, ustawBledy] = useState<string[]>([]);
  const [oczekuje, ustawOczekuje] = useState<{ tekst: string; wynik: WynikImportuCen } | null>(
    null,
  );
  if (!costs) return null;

  const zapisz = async () => {
    if (zajety) return;
    ustawZajety(true);
    ustawBledy([]);
    try {
      const { eksportBazyCen } = await import('@/koszty/plikCen');
      const projekt = magazyn.getState().historia.projekt;
      const nazwa = nazwaPlikuZakupow('ceny', projekt.site.parcelId ?? null, dzis);
      pobierzPlik(new File([eksportBazyCen(projekt, dzis)], nazwa, { type: 'application/json' }));
      ustawStan({ blad: false, tekst: `Zapisano ${nazwa}.` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się zapisać bazy cen. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  const wybierz = async (plik: File | undefined) => {
    if (!plik || zajety) return;
    ustawZajety(true);
    ustawBledy([]);
    ustawStan(null);
    try {
      const { importBazyCen, MAKS_ROZMIAR_PLIKU_CEN } = await import('@/koszty/plikCen');
      if (plik.size > MAKS_ROZMIAR_PLIKU_CEN) {
        ustawStan({ blad: true, tekst: 'Nie wczytano: plik cen jest większy niż 1 MB.' });
        return;
      }
      const tekst = await plik.text();
      const w = importBazyCen(tekst, magazyn.getState().historia.projekt);
      if (!w.ok) {
        ustawStan({ blad: true, tekst: 'Nie wczytano pliku cen — projekt bez zmian.' });
        ustawBledy(w.blad.slice(0, 5));
      } else if (w.wartosc.quotes.length === 0 && w.wartosc.shops.length === 0) {
        ustawStan({
          blad: false,
          tekst: `Dodano 0, pominięto ${w.wartosc.pominiete} — nic do zmiany.`,
        });
      } else {
        ustawOczekuje({ tekst, wynik: w.wartosc });
      }
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się odczytać pliku cen — projekt bez zmian.' });
    } finally {
      ustawZajety(false);
      if (wejscie.current) wejscie.current.value = '';
    }
  };

  const zatwierdz = async () => {
    const o = oczekuje;
    ustawOczekuje(null);
    if (!o) return;
    ustawZajety(true);
    try {
      const { importBazyCen } = await import('@/koszty/plikCen');
      const kopia = await utworzMigawke(magazyn.getState().historia.projekt, 'przed-importem-cen');
      if (
        !kopia.ok &&
        !window.confirm(
          `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
            'Import można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
        )
      ) {
        return;
      }
      // Stan po migawce: edycja w czasie jej tworzenia (await) nie może zostać pominięta.
      const w = importBazyCen(o.tekst, magazyn.getState().historia.projekt);
      if (!w.ok) {
        ustawStan({ blad: true, tekst: 'Nie wczytano pliku cen — projekt bez zmian.' });
        ustawBledy(w.blad.slice(0, 5));
        return;
      }
      const r = magazyn
        .getState()
        .sprobuj({ type: 'mergePriceBook', shops: w.wartosc.shops, quotes: w.wartosc.quotes });
      if (!r.ok) {
        ustawStan({ blad: true, tekst: `Nie wczytano: ${opisBleduCen(r.blad)}` });
        return;
      }
      ustawStan({
        blad: false,
        tekst: `Dodano ${w.wartosc.quotes.length}, pominięto ${w.wartosc.pominiete}.${
          kopia.ok ? ' Poprzedni stan jest w historii wersji.' : ''
        }`,
      });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się wczytać pliku cen — projekt bez zmian.' });
    } finally {
      ustawZajety(false);
    }
  };

  const w = oczekuje?.wynik;
  return (
    <section aria-labelledby={idNaglowka} className="mt-4" data-testid="plik-cen">
      <h3 id={idNaglowka} className="text-sm font-semibold">
        Baza cen w pliku
      </h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Plik zawiera tylko sklepy i notowania cen — bez reszty projektu. Wczytanie dodaje brakujące
        pozycje, niczego nie usuwa i można je cofnąć jednym „Cofnij”.
      </p>
      <div className="flex flex-wrap gap-2">
        <Przycisk rozmiar="xs" className={DOTYK} disabled={zajety} onClick={() => void zapisz()}>
          Zapisz bazę cen
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => wejscie.current?.click()}
        >
          Wczytaj bazę cen
        </Przycisk>
        <input
          ref={wejscie}
          type="file"
          accept=".json,application/json"
          hidden
          tabIndex={-1}
          aria-label="Plik bazy cen"
          data-testid="wybor-pliku-cen"
          onChange={(e) => void wybierz(e.target.files?.[0])}
        />
      </div>
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
        data-testid="stan-pliku-cen"
      >
        {stan?.tekst ?? ''}
      </p>
      {bledy.length > 0 && (
        <ul className="list-disc pl-5 text-xs text-blad" data-testid="bledy-pliku-cen">
          {bledy.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {oczekuje && w && (
        <Potwierdzenie
          tytul="Wczytać bazę cen?"
          opis={`Dodano ${w.quotes.length}, pominięto ${w.pominiete}. Przed zmianą powstanie kopia projektu w historii wersji.`}
          pozycje={[
            `${w.quotes.length} ${mnoga(w.quotes.length, 'notowanie', 'notowania', 'notowań')} do dodania`,
            `${w.shops.length} ${mnoga(w.shops.length, 'nowy sklep', 'nowe sklepy', 'nowych sklepów')}`,
            `${w.pominiete} ${mnoga(w.pominiete, 'pominięte jako duplikat', 'pominięte jako duplikaty', 'pominiętych jako duplikaty')}`,
            ...(w.zmienioneId > 0 ? [`${w.zmienioneId} z nowym identyfikatorem (kolizja)`] : []),
            ...(w.odrzuconeSzablony > 0
              ? [
                  `${w.odrzuconeSzablony} ${mnoga(w.odrzuconeSzablony, 'sklep', 'sklepy', 'sklepów')} bez linku „sprawdź w sklepie” (niepoprawny szablon adresu)`,
                ]
              : []),
          ]}
          zatwierdz="Wczytaj"
          naAnuluj={() => ustawOczekuje(null)}
          naZgode={() => void zatwierdz()}
        />
      )}
    </section>
  );
}
