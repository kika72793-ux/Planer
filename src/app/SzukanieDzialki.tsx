import { useEffect, useRef, useState } from 'react';
import type { Operacja } from '@/projekt/schemat';
import type { BladPobrania, ZapytanieDzialki } from '@/uslugi/uldk';
import { useMagazyn } from './kontekst';
import { wczytajKawalek } from './Leniwe';
import type { Podglad } from './PodgladDzialki';
import type * as KlientUldk from './uldkKlient';
import { Przycisk } from '@/ui/Przycisk';
import type { WynikImportu } from './importDzialki';

/** Numer próby wczytania kawałka z klientem ULDK (nowy adres po błędzie, jak w `Leniwe`). */
let probaUldk = 0;
const wczytajUldk = () =>
  wczytajKawalek('uldkKlient', () => import('./uldkKlient'), probaUldk).catch((e: unknown) => {
    probaUldk++;
    throw e;
  });

/**
 * Wynik wyszukiwania działki (E4-03, E16-00): zapytanie do ULDK, komunikaty, podgląd kształtu
 * i import jedną operacją. Doczytywany leniwie dopiero po pierwszym „Szukaj” — formularz
 * (`ZnajdzDzialke`) zostaje w JS startowym, żeby Tab i fokus działały od razu. Nowe szukanie
 * montuje komponent od nowa (`key`), więc stan poprzedniego wyniku znika.
 */
export function SzukanieDzialki({
  zapytanie,
  naRysuj,
  naKoniecSzukania,
  naImportuje,
  importer,
  poImporcie,
}: {
  zapytanie: ZapytanieDzialki;
  naRysuj: () => void;
  naKoniecSzukania: () => void;
  naImportuje: (importuje: boolean) => void;
  /** Własny sposób importu (asystent: migawka i propozycja operacji); domyślnie `importujDzialke`. */
  importer?: (operacja: Operacja) => Promise<WynikImportu>;
  /** Po udanym imporcie (asystent przechodzi do następnego kroku). */
  poImporcie?: () => void;
}) {
  const magazyn = useMagazyn();
  const [importuje, ustawImportuje] = useState(false);
  const [blad, ustawBlad] = useState<BladPobrania | { komunikat: string } | null>(null);
  const [podglad, ustawPodglad] = useState<Podglad | null>(null);
  /** Doczytany kawałek ULDK (klient, import, podgląd). */
  const [klient, ustawKlienta] = useState<typeof KlientUldk | null>(null);
  const [zaimportowano, ustawZaimportowano] = useState(false);
  // Wyłącznik geoportalu doczytywany osobno (dynamiczny import — bez wpływu na kawałek startowy).
  const [geoportal, ustawGeoportal] = useState(false);
  useEffect(() => {
    void import('./geoportalFlaga').then((m) => ustawGeoportal(m.geoportalWlaczony()));
  }, []);
  const naglowekPodgladu = useRef<HTMLHeadingElement>(null);
  // Reakcja rodzica na koniec szukania w ref: efekt zależy tylko od zapytania.
  const koniec = useRef(naKoniecSzukania);
  useEffect(() => {
    koniec.current = naKoniecSzukania;
  });

  // Zapytanie żyje w efekcie: nowe szukanie i odmontowanie przerywają je w sprzątaniu. Klient ULDK
  // i import granicy (wraz z przeliczeniem układu 1992) doczytują się dopiero przy pierwszym szukaniu.
  useEffect(() => {
    const ten = new AbortController();
    void (async () => {
      let moduly;
      try {
        moduly = await wczytajUldk();
      } catch {
        if (ten.signal.aborted) return;
        koniec.current();
        return ustawBlad({
          komunikat:
            'Nie udało się wczytać modułu wyszukiwania działki (brak sieci?). Odśwież stronę albo narysuj granicę ręcznie.',
        });
      }
      if (ten.signal.aborted) return;
      ustawKlienta(moduly);
      const odp = await moduly.pobierzDzialke(
        zapytanie,
        undefined,
        undefined,
        undefined,
        ten.signal,
      );
      if (ten.signal.aborted) return;
      koniec.current();
      if (!odp.ok) return ustawBlad(odp.blad);
      const imp = moduly.importujGraniceUldk(odp.wartosc.geometriaWkt, odp.wartosc.teryt);
      if (!imp.ok) return ustawBlad({ komunikat: imp.blad });
      ustawPodglad({ dzialka: odp.wartosc, import: imp.wartosc });
    })();
    return () => ten.abort();
  }, [zapytanie]);
  useEffect(() => {
    if (podglad) naglowekPodgladu.current?.focus();
  }, [podglad]);

  const importuj = async () => {
    if (!podglad || !klient) return;
    ustawImportuje(true);
    naImportuje(true);
    const operacja = podglad.import.operacja;
    const wynik = await (importer ? importer(operacja) : klient.importujDzialke(operacja, magazyn));
    ustawImportuje(false);
    naImportuje(false);
    if (wynik.rodzaj === 'anulowano') return;
    if (wynik.rodzaj === 'blad') return ustawBlad({ komunikat: wynik.komunikat });
    ustawPodglad(null);
    ustawZaimportowano(true);
    poImporcie?.();
  };

  const ponow =
    blad && 'ponowZaSekund' in blad && blad.ponowZaSekund
      ? ` Spróbuj ponownie za ${blad.ponowZaSekund} s.`
      : '';

  return (
    <>
      {blad && (
        <div role="alert" className="mt-2 text-sm text-blad">
          <p>
            {blad.komunikat}
            {ponow}
          </p>
          {'proponujReczne' in blad && blad.proponujReczne && (
            <Przycisk className="mt-1" onClick={naRysuj}>
              Narysuj granicę ręcznie
            </Przycisk>
          )}
        </div>
      )}

      {zaimportowano && (
        <p role="status" className="mt-2 text-sm text-sukces">
          Granica zaimportowana. Cofnij przywróci poprzednią.
        </p>
      )}
      {zaimportowano && geoportal && (
        <Przycisk
          className="mt-2 min-h-11"
          onClick={() => window.dispatchEvent(new CustomEvent('planer:pobierz-geoportal'))}
        >
          Pobierz zdjęcie i teren
        </Przycisk>
      )}

      {podglad && klient && (
        <klient.PodgladDzialki
          podglad={podglad}
          importuje={importuje}
          naImportuj={() => void importuj()}
          naglowek={naglowekPodgladu}
        />
      )}
    </>
  );
}
