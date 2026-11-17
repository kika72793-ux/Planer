import { useEffect, useRef, useState } from 'react';
import { PrzyciskUdostepnij, czyMoznaUdostepnic, pobierzPlik } from '@/ui/Udostepnij';
import { flagi } from './kontekst';
import type { Projekt } from '@/projekt/schemat';
import { nazwaPliku, serializuj } from '@/zapis/plikLekki';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { ostrzezenieEksportu } from './eksportRodo';
import { Potwierdzenie } from './Potwierdzenie';

const plikProjektu = (projekt: Projekt) =>
  new File([serializuj(projekt)], nazwaPliku(projekt), { type: 'application/json' });

/**
 * Po zapisie pliku, gdy przeglądarka umie go udostępnić (E20-04c): krótkie okno z „Udostępnij”.
 * Plik jest już zapisany — „Zamknij” kończy bez dalszych działań.
 */
function PoZapisie({ plik, naKoniec }: { plik: File; naKoniec: () => void }) {
  const okno = useRef<HTMLDivElement>(null);
  const zamknij = useRef<HTMLButtonElement>(null);
  const { naKlawisz, naKlikTla } = useOknoModalne({
    okno,
    naZamknij: naKoniec,
    fokusStartowy: zamknij,
    zwrocFokus: true,
  });
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-3"
      onClick={naKlikTla}
    >
      <div
        ref={okno}
        role="dialog"
        aria-modal="true"
        aria-label="Plik projektu zapisany"
        data-testid="po-zapisie"
        className="flex w-full max-w-md flex-col gap-3 rounded-karta bg-powierzchnia p-4 shadow-wyskakujace"
        onKeyDown={naKlawisz}
      >
        <p>Zapisano plik {plik.name}.</p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PrzyciskUdostepnij
            className="min-h-11 min-w-11"
            generuj={async () => plik}
            probka={{ nazwa: plik.name, typ: plik.type }}
            tytul="Plik projektu"
            etykieta="Udostępnij plik projektu"
          />
          <Przycisk ref={zamknij} className="min-h-11 min-w-11" onClick={naKoniec}>
            Zamknij
          </Przycisk>
        </div>
      </div>
    </div>
  );
}

/**
 * Zapis pliku projektu (E16-05, RODO): bez danych osobowych (kontakty wykonawców, notatnik, także w
 * historii zmian) pobiera plik od razu; z nimi najpierw pokazuje ostrzeżenie i prosi o potwierdzenie.
 * Cały moduł jest leniwy — poza JS startowym. `naKoniec` zamyka (anuluje albo kończy) zapis.
 */
export function ZapisPliku({ projekt, naKoniec }: { projekt: Projekt; naKoniec: () => void }) {
  const [rodo] = useState(() => ostrzezenieEksportu(projekt));
  const [zapisany, ustawZapisany] = useState<File | null>(null);
  // Zapis projektu z chwili kliknięcia; potem koniec albo okno „Udostępnij”, gdy przeglądarka umie.
  const zapisz = (doZapisu: Projekt) => {
    const plik = plikProjektu(doZapisu);
    pobierzPlik(plik);
    if (flagi.mobilne && czyMoznaUdostepnic(plik)) ustawZapisany(plik);
    else naKoniec();
  };
  const otwarcie = useRef({ projekt, zapisz });
  useEffect(() => {
    if (rodo === null) otwarcie.current.zapisz(otwarcie.current.projekt);
  }, [rodo]);
  if (zapisany) return <PoZapisie plik={zapisany} naKoniec={naKoniec} />;
  if (rodo === null) return null;
  return (
    <Potwierdzenie
      tytul="Zapisać plik z danymi osobowymi?"
      opis={rodo}
      pozycje={[]}
      zatwierdz="Zapisz plik"
      naAnuluj={naKoniec}
      naZgode={() => zapisz(projekt)}
    />
  );
}
