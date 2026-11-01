import { useEffect, useId, useRef, useState } from 'react';
import { importujGraniceUldk, type ImportUldk } from '@/projekt/importUldk';
import {
  pobierzDzialke,
  type BladPobrania,
  type DzialkaUldk,
  type ZapytanieDzialki,
} from '@/uslugi/uldk';
import {
  PODPOWIEDZ_ID,
  PODPOWIEDZ_NUMERU,
  PODPOWIEDZ_OBREBU,
  walidujFormularz,
  type BledyFormularza,
} from '@/uslugi/uldkWalidacja';
import { formatujPole } from '@/wspolne/jednostki';
import { wyslijZdarzenie } from '@/uslugi/analityka';
import { utworzMigawke } from '@/zapis/autozapis';
import { opisBledu } from './bledy';
import { useMagazyn } from './kontekst';

type Tryb = 'id' | 'nr';
interface Podglad {
  dzialka: DzialkaUldk;
  import: ImportUldk;
}

function ObrysSvg({ granica }: { granica: readonly (readonly [number, number])[] }) {
  const xs = granica.map((p) => p[0]);
  const ys = granica.map((p) => p[1]);
  const x0 = Math.min(...xs);
  const y0 = Math.min(...ys);
  const w = Math.max(...xs) - x0 || 1;
  const h = Math.max(...ys) - y0 || 1;
  const m = Math.max(w, h) * 0.05;
  const punkty = granica.map((p) => `${p[0] - x0},${h - (p[1] - y0)}`).join(' ');
  return (
    <svg
      role="img"
      aria-label="Podgląd kształtu działki"
      data-testid="podglad-ksztaltu"
      viewBox={`${-m} ${-m} ${w + 2 * m} ${h + 2 * m}`}
      className="h-40 w-full max-w-xs rounded border border-stone-200 bg-stone-50"
    >
      <polygon points={punkty} fill="#d6e9c6" stroke="#3f6212" strokeWidth={Math.max(w, h) / 100} />
    </svg>
  );
}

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
  const [zaimportowano, ustawZaimportowano] = useState(false);

  const [zapytanie, ustawZapytanie] = useState<ZapytanieDzialki | null>(null);
  const naglowekPodgladu = useRef<HTMLHeadingElement>(null);
  const [fokus, ustawFokus] = useState<'id' | 'obreb' | 'nr' | null>(null);
  const zajety = szuka || importuje;

  // Zapytanie żyje w efekcie: zmiana pola, nowe szukanie i odmontowanie przerywają je w sprzątaniu.
  useEffect(() => {
    if (!zapytanie) return;
    const ten = new AbortController();
    void pobierzDzialke(zapytanie, undefined, undefined, undefined, ten.signal).then((odp) => {
      if (ten.signal.aborted) return;
      ustawSzuka(false);
      if (!odp.ok) return ustawBlad(odp.blad);
      const imp = importujGraniceUldk(odp.wartosc.geometriaWkt, odp.wartosc.teryt);
      if (!imp.ok) return ustawBlad({ komunikat: imp.blad });
      ustawPodglad({ dzialka: odp.wartosc, import: imp.wartosc });
    });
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
    if (!podglad) return;
    ustawImportuje(true);
    const kopia = await utworzMigawke(magazyn.getState().historia.projekt, 'przed-importem');
    ustawImportuje(false);
    if (
      !kopia.ok &&
      !window.confirm(
        `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
          'Nową granicę można cofnąć (Cofnij), ale kopii w historii wersji nie będzie. Kontynuować?',
      )
    ) {
      return;
    }
    const wynik = magazyn.getState().sprobuj(podglad.import.operacja);
    if (!wynik.ok) return ustawBlad({ komunikat: opisBledu(wynik.blad) });
    ustawPodglad(null);
    ustawZaimportowano(true);
    wyslijZdarzenie('import-uldk');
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
        className="rounded border border-stone-300 px-2 py-1 font-mono"
        value={wartosc}
        autoComplete="off"
        aria-invalid={bledyPol[klucz] !== undefined}
        disabled={zajety}
        aria-describedby={`${id}-${klucz}-op${bledyPol[klucz] ? ` ${id}-${klucz}-bl` : ''}`}
        onChange={(e) => zmiana(() => ustaw(e.target.value))}
      />
      <p id={`${id}-${klucz}-op`} className="text-xs text-stone-600">
        {podpowiedz}
      </p>
      {bledyPol[klucz] && (
        <p id={`${id}-${klucz}-bl`} role="alert" className="text-sm text-red-700">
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
      className="mb-4 rounded border border-stone-200 bg-stone-50 p-3"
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
          <button
            type="submit"
            disabled={szuka}
            className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50"
          >
            {szuka ? 'Szukam…' : 'Szukaj'}
          </button>
        </div>
      </form>

      {blad && (
        <div role="alert" className="mt-2 text-sm text-red-700">
          <p>
            {blad.komunikat}
            {ponow}
          </p>
          {'proponujReczne' in blad && blad.proponujReczne && (
            <button
              type="button"
              className="mt-1 rounded border border-stone-300 bg-white px-3 py-1.5 text-stone-900 hover:bg-stone-100"
              onClick={naRysuj}
            >
              Narysuj granicę ręcznie
            </button>
          )}
        </div>
      )}

      {zaimportowano && (
        <p role="status" className="mt-2 text-sm text-green-800">
          Granica zaimportowana. Cofnij przywróci poprzednią.
        </p>
      )}

      {podglad && (
        <div className="mt-3 flex flex-col gap-2" data-testid="podglad-dzialki">
          <h4 ref={naglowekPodgladu} tabIndex={-1} className="font-semibold">
            Podgląd działki
          </h4>
          <ObrysSvg granica={podglad.import.operacja.boundary} />
          <p className="text-sm">
            Działka {podglad.dzialka.numer}, obręb {podglad.dzialka.obreb}, gmina{' '}
            {podglad.dzialka.gmina}
            <br />
            <span data-testid="podglad-pole">pole {formatujPole(podglad.import.poleMm2)}</span>
          </p>
          {podglad.import.ostrzezenia.map((o) => (
            <p key={o} role="note" className="text-sm text-amber-800">
              {o}
            </p>
          ))}
          <p className="text-sm text-stone-700">
            Import zastąpi obecną granicę (kopia trafi do historii wersji).
          </p>
          <div>
            <button
              type="button"
              disabled={importuje}
              className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100 disabled:opacity-50"
              onClick={() => void importuj()}
            >
              Importuj granicę
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
