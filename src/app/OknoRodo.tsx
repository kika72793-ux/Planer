import { useEffect, useRef, useState } from 'react';
import type { Projekt } from '@/projekt/schemat';
import { ostrzezenieEksportu } from './eksportRodo';
import { Potwierdzenie } from './Potwierdzenie';

/**
 * Zapis pliku projektu (E16-05, RODO): bez danych osobowych (kontakty wykonawców, notatnik, także w
 * historii zmian) pobiera plik od razu; z nimi najpierw pokazuje ostrzeżenie i prosi o potwierdzenie.
 * Cały moduł jest leniwy — poza JS startowym. `naKoniec` zamyka (anuluje albo kończy) zapis.
 */
export function ZapisPliku({
  projekt,
  pobierz,
  naKoniec,
}: {
  projekt: Projekt;
  pobierz: (projekt: Projekt) => void;
  naKoniec: () => void;
}) {
  const [rodo] = useState(() => ostrzezenieEksportu(projekt));
  // Dane zapisu z chwili otwarcia (zapis dotyczy projektu z kliknięcia).
  const otwarcie = useRef({ projekt, pobierz, naKoniec });
  useEffect(() => {
    if (rodo === null) {
      otwarcie.current.pobierz(otwarcie.current.projekt);
      otwarcie.current.naKoniec();
    }
  }, [rodo]);
  if (rodo === null) return null;
  return (
    <Potwierdzenie
      tytul="Zapisać plik z danymi osobowymi?"
      opis={rodo}
      pozycje={[]}
      zatwierdz="Zapisz plik"
      naAnuluj={naKoniec}
      naZgode={() => {
        pobierz(projekt);
        naKoniec();
      }}
    />
  );
}
