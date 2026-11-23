import { useState } from 'react';
import { PrzyciskUdostepnij, pobierzPlik } from '@/ui/Udostepnij';
import { flagi } from './kontekst';
import type { Proces } from '@/budowa/proces';
import type { Kosztorys } from '@/koszty/kosztorys';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { ostrzezenieEksportuWydatkow } from './eksportRodo';
import { nazwaPlikuCsv, type RodzajEksportu } from './kosztorysUi';
import { projektDoNaglowka, projektDoPliku } from './infoProjektu';
import { Potwierdzenie } from './Potwierdzenie';
import { useOpcjeHarmonogramu } from './przerwyDane';
import type { OpcjeHarmonogramu } from '@/budowa/harmonogram';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

/** Budżet z harmonogramem na dziś — te same dane, co w sekcji „Budżet i wydatki”. */
async function policzBudzet(
  k: Kosztorys,
  projekt: Projekt,
  proces: Proces,
  dzis: string,
  opcje: OpcjeHarmonogramu,
) {
  const [{ budzet }, { harmonogram }] = await Promise.all([
    import('@/koszty/budzet'),
    import('@/budowa/harmonogram'),
  ]);
  return budzet(k, projekt, proces, harmonogram(proces, projekt, dzis, opcje));
}

/**
 * Eksport kosztorysu (E17-05c, ADR-042): CSV kosztorysu, wydatków i budżetu oraz PDF. Moduły CSV i
 * PDF (pdf-lib, czcionki) doczytują się dopiero po kliknięciu. CSV wydatków niesie sprzedawców i
 * numery dokumentów — przed pobraniem ostrzeżenie RODO z potwierdzeniem (jak przy „Zapisz plik”).
 * Eksport niczego nie zmienia w projekcie.
 */
export function EksportKosztorysu({
  kosztorys,
  projekt,
  proces,
  dzis,
  czeka = null,
}: {
  kosztorys: Kosztorys;
  projekt: Projekt;
  proces: Proces;
  dzis: string;
  /**
   * Co jeszcze się wczytuje (np. „katalog mebli”) — do tego czasu eksport jest wyłączony, żeby plik
   * nie miał innych pozycji niż kosztorys po wczytaniu (recenzja etapu 17, W3).
   */
  czeka?: string | null;
}) {
  const [zajetyEksport, ustawZajety] = useState(false);
  const zajety = zajetyEksport || czeka !== null;
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const [rodo, ustawRodo] = useState<string | null>(null);
  // Plik: nazwa z karty „Projekt” po transliteracji (albo numer działki); nagłówek PDF: z polskimi znakami.
  const nazwaProjektu = projektDoPliku(projekt);
  const udostepnianie = flagi.mobilne;
  const opcjeH = useOpcjeHarmonogramu(proces, projekt);

  const wykonaj = async (opis: string, praca: () => Promise<string>) => {
    if (zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: `Przygotowanie: ${opis}…` });
    try {
      ustawStan({ blad: false, tekst: `Zapisano ${await praca()}.` });
    } catch {
      ustawStan({ blad: true, tekst: `Nie udało się przygotować: ${opis}. Spróbuj ponownie.` });
    } finally {
      ustawZajety(false);
    }
  };

  const plikCsv = async (rodzaj: RodzajEksportu): Promise<File> => {
    const m = await import('@/koszty/csv');
    const tekst =
      rodzaj === 'kosztorys'
        ? m.kosztorysCsv(kosztorys)
        : rodzaj === 'wydatki'
          ? m.wydatkiCsv(projekt)
          : m.budzetCsv(await policzBudzet(kosztorys, projekt, proces, dzis, opcjeH));
    return new File([tekst], nazwaPlikuCsv(rodzaj, nazwaProjektu, dzis), {
      type: 'text/csv;charset=utf-8',
    });
  };

  const csv = (rodzaj: RodzajEksportu) =>
    wykonaj('plik CSV', async () => {
      const plik = await plikCsv(rodzaj);
      pobierzPlik(plik);
      return plik.name;
    });

  const plikPdf = async (): Promise<File> => {
    const [{ zbudujPdfKosztorysu, nazwaPlikuKosztorysu }, lacinska, rozszerzona, budzet] =
      await Promise.all([
        import('@/widok2d/kosztorysPdf'),
        pobierzBajty(lacUrl),
        pobierzBajty(ekstUrl),
        policzBudzet(kosztorys, projekt, proces, dzis, opcjeH),
      ]);
    const { bajty, nazwaPliku: nazwaDomyslna } = await zbudujPdfKosztorysu(
      {
        kosztorys,
        budzet,
        nazwyEtapow: Object.fromEntries(proces.etapy.map((e) => [e.id, e.nazwa])),
        nazwaProjektu: projektDoNaglowka(projekt),
        data: dzis,
      },
      { lacinska, rozszerzona },
    );
    const nazwaPliku =
      projekt.info?.name === undefined
        ? nazwaDomyslna
        : nazwaPlikuKosztorysu({ nazwaProjektu, data: dzis });
    return new File([bajty as BlobPart], nazwaPliku, { type: 'application/pdf' });
  };

  const pdf = () =>
    wykonaj('plik PDF', async () => {
      const plik = await plikPdf();
      pobierzPlik(plik);
      return plik.name;
    });

  const wydatki = () => {
    const ostrzezenie = ostrzezenieEksportuWydatkow(projekt);
    if (ostrzezenie === null) void csv('wydatki');
    else ustawRodo(ostrzezenie);
  };

  return (
    <section aria-label="Eksport kosztorysu" className="mt-4" data-testid="eksport-kosztorysu">
      <h3 className="text-sm font-semibold">Eksport</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        CSV otworzysz w arkuszu kalkulacyjnym (średnik, przecinek dziesiętny). Etapy w CSV mają
        identyfikatory, w PDF — nazwy.
      </p>
      <div className="flex flex-wrap gap-2">
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => void csv('kosztorys')}
        >
          Pobierz CSV: kosztorys
        </Przycisk>
        {udostepnianie && (
          <PrzyciskUdostepnij
            rozmiar="xs"
            className={DOTYK}
            disabled={zajety}
            generuj={() => plikCsv('kosztorys')}
            probka={{ nazwa: 'kosztorys.csv', typ: 'text/csv' }}
            tytul="Kosztorys"
            etykieta="Udostępnij CSV: kosztorys"
          />
        )}
        <Przycisk rozmiar="xs" className={DOTYK} disabled={zajety} onClick={wydatki}>
          Pobierz CSV: wydatki
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => void csv('budzet')}
        >
          Pobierz CSV: budżet
        </Przycisk>
        <Przycisk rozmiar="xs" className={DOTYK} disabled={zajety} onClick={() => void pdf()}>
          Pobierz PDF
        </Przycisk>
        {udostepnianie && (
          <PrzyciskUdostepnij
            rozmiar="xs"
            className={DOTYK}
            disabled={zajety}
            generuj={plikPdf}
            probka={{ nazwa: 'kosztorys.pdf', typ: 'application/pdf' }}
            tytul="Kosztorys"
            etykieta="Udostępnij PDF: kosztorys"
          />
        )}
      </div>
      {czeka !== null && (
        <p className="mt-1 text-xs text-tekst-slaby" data-testid="eksport-czeka">
          Eksport będzie dostępny po wczytaniu: {czeka}…
        </p>
      )}
      {/* Bez role=status: stopka ma już jeden status (autozapis); błąd jako alert. */}
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
        data-testid="stan-eksportu"
      >
        {stan?.tekst ?? ''}
      </p>
      {rodo !== null && (
        <Potwierdzenie
          tytul="Pobrać plik z danymi osobowymi?"
          opis={rodo}
          pozycje={[]}
          zatwierdz="Pobierz plik"
          naAnuluj={() => ustawRodo(null)}
          naZgode={() => {
            ustawRodo(null);
            void csv('wydatki');
          }}
        />
      )}
    </section>
  );
}
