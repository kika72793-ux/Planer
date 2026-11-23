import { useEffect, useMemo, useRef, useState } from 'react';
import { PrzyciskUdostepnij, czyMoznaUdostepnic, pobierzPlik } from '@/ui/Udostepnij';
import { flagi } from './kontekst';
import type { Projekt } from '@/projekt/schemat';
import { bezHistorii, plikBezHistorii } from '@/zapis/bezHistorii';
import { serializuj } from '@/zapis/plikLekki';
import { nazwaDoPliku, nazwaPlikuProjektu } from './infoProjektu';
import { Przycisk } from '@/ui/Przycisk';
import { useOknoModalne } from '@/ui/useOknoModalne';
import { ostrzezenieEksportu } from './eksportRodo';
import { Potwierdzenie } from './Potwierdzenie';

/** Nazwa pliku; z `wariant` (ADR-051 p. 5) jego nazwa po transliteracji trafia przed datę. */
const nazwaZWariantem = (projekt: Projekt, wariant?: string): string => {
  const baza = nazwaPlikuProjektu(projekt);
  const slug = wariant === undefined ? null : nazwaDoPliku(wariant);
  return slug === null ? baza : baza.replace(/(-\d{4}-\d{2}-\d{2}\.planer\.json)$/, `-${slug}$1`);
};

const plikProjektu = (projekt: Projekt, wariant?: string) =>
  new File([serializuj(projekt)], nazwaZWariantem(projekt, wariant), { type: 'application/json' });

/**
 * Po zapisie pliku, gdy przeglądarka umie go udostępnić (E20-04c): krótkie okno z „Udostępnij”.
 * Plik jest już zapisany — „Zamknij” kończy bez dalszych działań.
 */
function PoZapisie({
  plik,
  projekt,
  naKoniec,
}: {
  plik: File;
  projekt: Projekt;
  naKoniec: () => void;
}) {
  // Udostępniany plik domyślnie bez historii zmian (ochrona danych osobowych z usuniętych wpisów,
  // ADR-050 p. 4 — decyzja tymczasowa); z historią tylko na wyraźny wybór.
  const [zHistoria, ustawZHistoria] = useState(false);
  const doUdostepnienia = useMemo(
    () => (zHistoria ? plikProjektu(projekt) : plikProjektu(bezHistorii(projekt))),
    [zHistoria, projekt],
  );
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
        {projekt.history.length > 0 && (
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={zHistoria}
              onChange={(e) => ustawZHistoria(e.target.checked)}
            />
            Dołącz historię zmian do udostępnianego pliku (większy plik, może zawierać usunięte
            dane)
          </label>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          <PrzyciskUdostepnij
            className="min-h-11 min-w-11"
            generuj={async () => doUdostepnienia}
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
export function ZapisPliku({
  projekt,
  naKoniec,
  wariant,
}: {
  projekt: Projekt;
  naKoniec: () => void;
  /** Nazwa wariantu do nazwy pobieranego pliku. */
  wariant?: string;
}) {
  // Preferencja „bez historii zmian” (Historia wersji): plik jest mniejszy, wczytuje się ten sam projekt.
  const [doZapisu] = useState(() => (plikBezHistorii() ? bezHistorii(projekt) : projekt));
  const [rodo] = useState(() => ostrzezenieEksportu(doZapisu));
  const [zapisany, ustawZapisany] = useState<File | null>(null);
  // Zapis projektu z chwili kliknięcia; potem koniec albo okno „Udostępnij”, gdy przeglądarka umie.
  const zapisz = (p: Projekt) => {
    const plik = plikProjektu(p, wariant);
    pobierzPlik(plik);
    if (flagi.mobilne && czyMoznaUdostepnic(plik)) ustawZapisany(plik);
    else naKoniec();
  };
  const otwarcie = useRef({ projekt: doZapisu, zapisz });
  useEffect(() => {
    if (rodo === null) otwarcie.current.zapisz(otwarcie.current.projekt);
  }, [rodo]);
  if (zapisany) return <PoZapisie plik={zapisany} projekt={projekt} naKoniec={naKoniec} />;
  if (rodo === null) return null;
  return (
    <Potwierdzenie
      tytul="Zapisać plik z danymi osobowymi?"
      opis={rodo}
      pozycje={[]}
      zatwierdz="Zapisz plik"
      naAnuluj={naKoniec}
      naZgode={() => zapisz(doZapisu)}
    />
  );
}
