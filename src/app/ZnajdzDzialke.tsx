import { useEffect, useId, useState } from 'react';
import type { Operacja } from '@/projekt/schemat';
import type { ZapytanieDzialki } from '@/uslugi/uldk';
import type { WynikImportu } from './importDzialki';
import {
  PODPOWIEDZ_ID,
  PODPOWIEDZ_NUMERU,
  PODPOWIEDZ_OBREBU,
  walidujFormularz,
  type BledyFormularza,
} from '@/uslugi/uldkWalidacja';
import { fabryka, Leniwie } from './Leniwe';
import { Przycisk } from '@/ui/Przycisk';

const szukanieDzialki = fabryka(
  'SzukanieDzialki',
  () => import('./SzukanieDzialki'),
  (m) => m.SzukanieDzialki,
);

type Tryb = 'id' | 'nr';

/** Sekcja „Znajdź działkę” (E4-03): wyszukanie w ULDK, podgląd kształtu, import jedną operacją. */
export function ZnajdzDzialke({
  naRysuj,
  importer,
  poImporcie,
}: {
  naRysuj: () => void;
  importer?: (operacja: Operacja) => Promise<WynikImportu>;
  poImporcie?: () => void;
}) {
  const id = useId();
  const [tryb, ustawTryb] = useState<Tryb>('id');
  const [idDzialki, ustawId] = useState('');
  const [obreb, ustawObreb] = useState('');
  const [nr, ustawNr] = useState('');
  const [bledyPol, ustawBledyPol] = useState<BledyFormularza>({});
  const [szuka, ustawSzuka] = useState(false);
  const [importuje, ustawImportuje] = useState(false);
  /** Aktywne szukanie: zapytanie i numer (nowy numer = nowy, czysty stan wyniku). */
  const [szukanie, ustawSzukanie] = useState<{ numer: number; zapytanie: ZapytanieDzialki } | null>(
    null,
  );
  const [fokus, ustawFokus] = useState<'id' | 'obreb' | 'nr' | null>(null);
  const zajety = szuka || importuje;

  // Karta „Zacznij tutaj” → „Mam numer działki” przed doczytaniem sekcji (E22-00c).
  useEffect(() => {
    if (document.body.dataset.numer) {
      delete document.body.dataset.numer;
      document.getElementById(`${id}-id`)?.focus();
    }
  }, [id]);

  useEffect(() => {
    if (fokus) document.getElementById(`${id}-${fokus}`)?.focus();
  }, [fokus, bledyPol, id]);

  const zmiana = (f: () => void) => {
    ustawSzukanie(null);
    ustawSzuka(false);
    f();
  };

  const szukaj = (e: React.SyntheticEvent) => {
    e.preventDefault();
    const bledy = walidujFormularz(tryb === 'id' ? { tryb, id: idDzialki } : { tryb, obreb, nr });
    ustawBledyPol(bledy);
    ustawFokus(null);
    ustawSzukanie(null);
    if (Object.keys(bledy).length > 0) {
      ustawFokus((['id', 'obreb', 'nr'] as const).find((k) => bledy[k]) ?? null);
      return;
    }
    ustawSzuka(true);
    const zapytanie: ZapytanieDzialki =
      tryb === 'id'
        ? { rodzaj: 'id', id: idDzialki.trim() }
        : { rodzaj: 'nr', obreb: obreb.trim(), nr: nr.trim() };
    ustawSzukanie((s) => ({ numer: (s?.numer ?? 0) + 1, zapytanie }));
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

      {szukanie && (
        <Leniwie opis="wyszukiwanie działki">
          {(proba) => {
            const Wynik = szukanieDzialki(proba);
            return (
              <Wynik
                key={szukanie.numer}
                zapytanie={szukanie.zapytanie}
                naRysuj={naRysuj}
                naKoniecSzukania={() => ustawSzuka(false)}
                naImportuje={ustawImportuje}
                importer={importer}
                poImporcie={poImporcie}
              />
            );
          }}
        </Leniwie>
      )}
    </section>
  );
}
