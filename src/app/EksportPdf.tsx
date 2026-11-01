import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { Projekt } from '@/projekt/schemat';
import { informacjaOZestawie } from '@/reguly/zestaw';
import {
  dobierzUklad,
  obwiedniaRzutu,
  opisRysunku,
  type Arkusz,
  type Skala,
} from '@/widok2d/eksportPdf';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { wyslijZdarzenie } from '@/uslugi/analityka';
import { dzisiaj } from './dzien';
import { listaKontrolna, zestawAplikacji, zestawProcedur } from './zestawAplikacji';

/**
 * Eksport rzutu do PDF w skali (E5-01, ADR-034). Cały moduł (z pdf-lib i czcionkami) ładuje
 * się dopiero po kliknięciu „Eksport PDF” — nie wchodzi do JS startowego (ADR-021).
 */
const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

/** Strony raportu zgodności (E5-02) — silnik reguł doczytywany razem z PDF. */
async function stronyRaportuProjektu(projekt: Projekt) {
  const [{ ocenProjekt }, { porownajZPlanem }, { proceduryObiektow }, { postepListy }, raport] =
    await Promise.all([
      import('@/reguly/ocena'),
      import('@/reguly/wskazniki'),
      import('@/reguly/procedury'),
      import('@/reguly/listaKontrolna'),
      import('@/widok2d/raportZgodnosci'),
    ]);
  const dzien = dzisiaj();
  return raport.stronyRaportu({
    projekt,
    dataWydruku: dzien,
    ocena: ocenProjekt(projekt, zestawAplikacji(), dzien),
    wskazniki: porownajZPlanem(projekt),
    procedury: proceduryObiektow(projekt, zestawProcedur(), dzien),
    lista: postepListy(listaKontrolna(), projekt),
  });
}

export function PanelEksportuPdf({
  projekt,
  naZamknij,
}: {
  projekt: Projekt;
  naZamknij: () => void;
}) {
  const id = useId();
  const obw = useMemo(() => obwiedniaRzutu(projekt), [projekt]);
  const propozycja = useMemo(() => dobierzUklad(obw), [obw]);
  const [skala, ustawSkale] = useState<Skala>(propozycja.ok ? propozycja.wartosc.skala : 200);
  const [arkusz, ustawArkusz] = useState<Arkusz>(propozycja.ok ? propozycja.wartosc.arkusz : 'A3');
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const uklad = useMemo(() => dobierzUklad(obw, { skala, arkusz }), [obw, skala, arkusz]);
  const [zajety, ustawZajety] = useState(false);
  const [zRaportem, ustawZRaportem] = useState(true);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => panelRef.current?.focus(), []);
  const opis = useMemo(
    () =>
      uklad.ok
        ? opisRysunku(
            {
              projekt,
              zestaw: informacjaOZestawie(zestawAplikacji()),
              dataWydruku: dzisiaj(),
            },
            uklad.wartosc,
          )
        : null,
    [projekt, uklad],
  );

  const pobierz = async () => {
    if (!opis || zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Generowanie PDF…' });
    try {
      const [{ zbudujPdf }, lacinska, rozszerzona, raport] = await Promise.all([
        import('@/widok2d/pdf'),
        pobierzBajty(lacUrl),
        pobierzBajty(ekstUrl),
        zRaportem ? stronyRaportuProjektu(projekt) : Promise.resolve([]),
      ]);
      const bajty = await zbudujPdf(opis, { lacinska, rozszerzona }, raport);
      const url = URL.createObjectURL(new Blob([bajty as BlobPart], { type: 'application/pdf' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = opis.nazwaPliku;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      wyslijZdarzenie('eksport-pdf');
      ustawStan({
        blad: false,
        tekst: `Zapisano ${opis.nazwaPliku}. Drukuj w 100%, bez dopasowania do strony.`,
      });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się utworzyć PDF. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  const pole = 'rounded border border-stone-300 bg-white px-2 py-1 text-sm';
  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      aria-label="Eksport PDF"
      data-testid="panel-eksportu-pdf"
      className="rounded border border-stone-200 bg-white p-4 text-sm"
    >
      <h2 className="mb-2 font-semibold">Eksport PDF w skali</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={`${id}-skala`} className="flex flex-col gap-1">
          Skala
          <select
            id={`${id}-skala`}
            className={pole}
            value={skala}
            onChange={(e) => ustawSkale(Number(e.target.value) as Skala)}
          >
            <option value={100}>1:100</option>
            <option value={200}>1:200</option>
          </select>
        </label>
        <label htmlFor={`${id}-arkusz`} className="flex flex-col gap-1">
          Arkusz
          <select
            id={`${id}-arkusz`}
            className={pole}
            value={arkusz}
            onChange={(e) => ustawArkusz(e.target.value as Arkusz)}
          >
            <option value="A4">A4</option>
            <option value="A3">A3</option>
          </select>
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={zRaportem}
            disabled={zajety}
            onChange={(e) => ustawZRaportem(e.target.checked)}
          />
          Dołącz raport zgodności
        </label>
        <button
          type="button"
          className="rounded border border-stone-800 bg-stone-800 px-3 py-1.5 text-white disabled:opacity-40"
          disabled={!uklad.ok || zajety}
          aria-busy={zajety}
          onClick={() => void pobierz()}
        >
          Pobierz PDF
        </button>
        <button
          type="button"
          className="rounded border border-stone-300 bg-white px-3 py-1.5 hover:bg-stone-100"
          onClick={naZamknij}
        >
          Zamknij
        </button>
      </div>
      {uklad.ok ? (
        <p className="mt-2 text-stone-600">
          Strona {uklad.wartosc.arkusz}, {uklad.wartosc.orientacja}. Skala 1:{skala} — drukuj w
          100%, bez dopasowania do strony.
        </p>
      ) : (
        <p role="alert" className="mt-2 text-red-700">
          {uklad.blad}
        </p>
      )}
      {opis && opis.uwagi.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-stone-600">
          {opis.uwagi.map((u) => (
            <li key={u}>{u}</li>
          ))}
        </ul>
      )}
      {stan && (
        <p role={stan.blad ? 'alert' : 'status'} className="mt-2">
          {stan.tekst}
        </p>
      )}
    </section>
  );
}
