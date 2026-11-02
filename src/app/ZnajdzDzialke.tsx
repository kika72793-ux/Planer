import { useEffect, useId, useRef, useState } from 'react';
import type { BladPobrania, ZapytanieDzialki } from '@/uslugi/uldk';
import {
  PODPOWIEDZ_ID,
  PODPOWIEDZ_NUMERU,
  PODPOWIEDZ_OBREBU,
  walidujFormularz,
  type BledyFormularza,
} from '@/uslugi/uldkWalidacja';
import { useMagazyn } from './kontekst';
import { wczytajKawalek } from './Leniwe';
import type { Podglad } from './PodgladDzialki';
import type * as KlientUldk from './uldkKlient';
import { Przycisk } from '@/ui/Przycisk';

/** Numer próby wczytania kawałka z klientem ULDK (nowy adres po błędzie, jak w `Leniwe`). */
let probaUldk = 0;
const wczytajUldk = () =>
  wczytajKawalek('uldkKlient', () => import('./uldkKlient'), probaUldk).catch((e: unknown) => {
    probaUldk++;
    throw e;
  });

type Tryb = 'id' | 'nr';

/** Sekcja „Znajdź działkę” (E4-03): wyszukanie w ULDK, podgląd kształtu, import jedną operacją. */
export function ZnajdzDzialke({ naRysuj }: { naRysuj: () => void }) {
  const magazyn = useMagazyn();
  const id = useId();
  const [tryb, ustawTryb] = useState<Tryb>('id');
  const [idDzialki, ustawId] = useState('');
  const [obreb, ustawObreb] = useState('');
  const [nr, ustawNr] = useState('');
  const [bledyPol, ustawBledyPol] = useState<BledyFormularza>({});
  const [szuka, ustawSzuka] = useState(false);
  const [importuje, ustawImportuje] = useState(false);
  const [blad, ustawBlad] = useState<BladPobrania | { komunikat: string } | null>(null);
  const [podglad, ustawPodglad] = useState<Podglad | null>(null);
  /** Doczytany kawałek ULDK (klient, import, podgląd) — po pierwszym szukaniu. */
  const [klient, ustawKlienta] = useState<typeof KlientUldk | null>(null);
  const [zaimportowano, ustawZaimportowano] = useState(false);

  const [zapytanie, ustawZapytanie] = useState<ZapytanieDzialki | null>(null);
  const naglowekPodgladu = useRef<HTMLHeadingElement>(null);
  const [fokus, ustawFokus] = useState<'id' | 'obreb' | 'nr' | null>(null);
  const zajety = szuka || importuje;

  // Zapytanie żyje w efekcie: zmiana pola, nowe szukanie i odmontowanie przerywają je w sprzątaniu.
  // Klient ULDK i import granicy (wraz z przeliczeniem układu 1992) doczytują się dopiero przy
  // pierwszym szukaniu — poza budżetem JS startowego (E9-11b); stan „szukam” obejmuje wczytanie.
  useEffect(() => {
    if (!zapytanie) return;
    const ten = new AbortController();
    void (async () => {
      let moduly;
      try {
        moduly = await wczytajUldk();
      } catch {
        if (ten.signal.aborted) return;
        ustawSzuka(false);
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
      ustawSzuka(false);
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
  useEffect(() => {
    if (fokus) document.getElementById(`${id}-${fokus}`)?.focus();
  }, [fokus, bledyPol, id]);

  const zmiana = (f: () => void) => {
    ustawZapytanie(null);
    ustawSzuka(false);
    f();
    ustawPodglad(null);
    ustawBlad(null);
    ustawZaimportowano(false);
  };

  const szukaj = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const bledy = walidujFormularz(tryb === 'id' ? { tryb, id: idDzialki } : { tryb, obreb, nr });
    ustawBledyPol(bledy);
    ustawFokus(null);
    ustawPodglad(null);
    ustawBlad(null);
    ustawZaimportowano(false);
    if (Object.keys(bledy).length > 0) {
      ustawFokus((['id', 'obreb', 'nr'] as const).find((k) => bledy[k]) ?? null);
      return;
    }
    ustawSzuka(true);
    ustawZapytanie(
      tryb === 'id'
        ? { rodzaj: 'id', id: idDzialki.trim() }
        : { rodzaj: 'nr', obreb: obreb.trim(), nr: nr.trim() },
    );
  };

  const importuj = async () => {
    if (!podglad || !klient) return;
    ustawImportuje(true);
    const wynik = await klient.importujDzialke(podglad.import.operacja, magazyn);
    ustawImportuje(false);
    if (wynik.rodzaj === 'anulowano') return;
    if (wynik.rodzaj === 'blad') return ustawBlad({ komunikat: wynik.komunikat });
    ustawPodglad(null);
    ustawZaimportowano(true);
  };

  const pole = (
    klucz: 'id' | 'obreb' | 'nr',
    etykieta: string,
    wartosc: string,
    ustaw: (v: string) => void,
    podpowiedz: string,
  ) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-${klucz}`} className="text-sm">
        {etykieta}
      </label>
      <input
        id={`${id}-${klucz}`}
        className="rounded-pole border border-obramowanie-mocne px-2 py-1 font-mono"
        value={wartosc}
        autoComplete="off"
        aria-invalid={bledyPol[klucz] !== undefined}
        disabled={zajety}
        aria-describedby={`${id}-${klucz}-op${bledyPol[klucz] ? ` ${id}-${klucz}-bl` : ''}`}
        onChange={(e) => zmiana(() => ustaw(e.target.value))}
      />
      <p id={`${id}-${klucz}-op`} className="text-xs text-tekst-slaby">
        {podpowiedz}
      </p>
      {bledyPol[klucz] && (
        <p id={`${id}-${klucz}-bl`} role="alert" className="text-sm text-blad">
          {bledyPol[klucz]}
        </p>
      )}
    </div>
  );

  const ponow =
    blad && 'ponowZaSekund' in blad && blad.ponowZaSekund
      ? ` Spróbuj ponownie za ${blad.ponowZaSekund} s.`
      : '';

  return (
    <section
      aria-label="Znajdź działkę"
      aria-busy={szuka || importuje}
      className="mb-4 rounded-pole border border-obramowanie bg-tlo p-3"
    >
      <h3 className="mb-2 font-semibold">Znajdź działkę</h3>
      <form onSubmit={szukaj} className="flex flex-col gap-2" noValidate>
        <fieldset className="flex flex-wrap gap-4 text-sm">
          <legend className="sr-only">Sposób wyszukiwania</legend>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              disabled={zajety}
              name={`${id}-tryb`}
              checked={tryb === 'id'}
              onChange={() => zmiana(() => (ustawTryb('id'), ustawBledyPol({})))}
            />
            Pełny identyfikator
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              disabled={zajety}
              name={`${id}-tryb`}
              checked={tryb === 'nr'}
              onChange={() => zmiana(() => (ustawTryb('nr'), ustawBledyPol({})))}
            />
            Obręb i numer
          </label>
        </fieldset>
        {tryb === 'id' ? (
          pole('id', 'Identyfikator działki', idDzialki, ustawId, PODPOWIEDZ_ID)
        ) : (
          <>
            {pole('obreb', 'Identyfikator obrębu', obreb, ustawObreb, PODPOWIEDZ_OBREBU)}
            {pole('nr', 'Numer działki', nr, ustawNr, PODPOWIEDZ_NUMERU)}
          </>
        )}
        <div>
          <Przycisk type="submit" disabled={szuka}>
            {szuka ? 'Szukam…' : 'Szukaj'}
          </Przycisk>
        </div>
      </form>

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

      {podglad && klient && (
        <klient.PodgladDzialki
          podglad={podglad}
          importuje={importuje}
          naImportuj={() => void importuj()}
          naglowek={naglowekPodgladu}
        />
      )}
    </section>
  );
}
