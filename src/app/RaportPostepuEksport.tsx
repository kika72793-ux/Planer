import { useEffect, useId, useMemo, useState } from 'react';
import { proceduraDomu } from '@/budowa/harmonogram';
import { galeriaEtapu, type GaleriaEtapu } from '@/budowa/model3dWCzasie';
import { postepCalosci, punktyEtapu, type WidokList } from '@/budowa/postepList';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { czyMoznaUdostepnic, pobierzPlik } from '@/ui/Udostepnij';
import { udostepnijPlik } from '@/ui/udostepnianie';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { wczytajDaneList, type DaneList } from './daneList';
import { dzisiaj } from './dzien';
import { funkcjaWlaczona } from './funkcje';
import { nazwaDoPliku, projektDoNaglowka } from './infoProjektu';
import { flagi } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';
import { useOpcjeHarmonogramu } from './przerwyDane';
import {
  MAKS_ZDJEC,
  ostrzezeniaRaportu,
  zdjeciaRaportu,
  zmniejszDoJpeg,
  type Wersja,
} from './raportPostepuUi';
import { zdjecia } from './ZdjeciaUi';

/**
 * „Raport postępu” w oknie „Eksport” (E22-08d, ADR-051 p. 9): wersja „dla rodziny” (bez kwot) albo
 * „dla banku” (z kwotami — tylko przy `finanse-budowy`), etapy ze zdjęciami „przed/po”, zgoda na
 * nazwę i adres, ostrzeżenie o danych osobowych i finansowych, „Pobierz” i „Udostępnij”. Zdjęcia
 * z magazynu zmniejszane do JPEG na płótnie; PDF (`raportPostepuPdf`) doczytuje się po kliknięciu.
 * Eksport niczego nie zmienia w projekcie.
 */

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const TYTUL_UDOSTEPNIANIA = 'Raport postępu budowy';

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

interface Stan {
  blad: boolean;
  tekst: string;
}

export function SekcjaRaportuPostepu({ projekt }: { projekt: Projekt }) {
  const id = useId();
  const [dane, ustawDane] = useState<DaneList | null>(null);
  const [bladDanych, ustawBladDanych] = useState(false);
  const [wersja, ustawWersje] = useState<Wersja>('dla-rodziny');
  const [wybrane, ustawWybrane] = useState<ReadonlySet<string> | null>(null);
  const [zgoda, ustawZgode] = useState(false);
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<Stan | null>(null);
  const [pytanie, ustawPytanie] = useState<'pobierz' | 'udostepnij' | null>(null);
  const finanse = funkcjaWlaczona('finanse-budowy');
  const proces = dane?.proces ?? null;
  const opcjeH = useOpcjeHarmonogramu(proces, projekt);

  useEffect(() => {
    let zywy = true;
    void wczytajDaneList().then((w) => {
      if (!zywy) return;
      if (w.ok) ustawDane(w.wartosc);
      else ustawBladDanych(true);
    });
    return () => {
      zywy = false;
    };
  }, []);

  const widok: WidokList | null = useMemo(
    () => (dane ? punktyEtapu(dane.listy, projekt, proceduraDomu(projekt), dane.proces) : null),
    [dane, projekt],
  );
  const etapy = useMemo(
    () => (dane ? dane.indeks.etapy.map((e) => ({ id: e.id, nazwa: e.nazwa })) : []),
    [dane],
  );
  const galerie = useMemo(() => {
    const g: Record<string, GaleriaEtapu> = {};
    if (!widok) return g;
    for (const e of etapy) {
      const x = galeriaEtapu(projekt, widok, e.id);
      if (x.przed.length + x.po.length > 0) g[e.id] = x;
    }
    return g;
  }, [widok, etapy, projekt]);
  const etapyZeZdjeciami = etapy.filter((e) => galerie[e.id] !== undefined);
  const aktywne = wybrane ?? new Set(etapyZeZdjeciami.map((e) => e.id));
  const kolejnosc = etapyZeZdjeciami.filter((e) => aktywne.has(e.id)).map((e) => e.id);
  const wybor = zdjeciaRaportu(galerie, kolejnosc);
  const wersjaEfektywna: Wersja = finanse ? wersja : 'dla-rodziny';
  const ostrzezenia = ostrzezeniaRaportu({
    wersja: wersjaEfektywna,
    zgodaNaDane: zgoda,
    zdjec: wybor.zdjec,
  });
  const procent = widok ? postepCalosci(widok) : null;

  const przygotuj = async (): Promise<File> => {
    if (!dane || !widok) throw new Error('dane');
    const [{ zbudujPdfRaportuPostepu, nazwaPlikuRaportuPostepu }, lacinska, rozszerzona, magazyn] =
      await Promise.all([
        import('@/widok2d/raportPostepuPdf'),
        pobierzBajty(lacUrl),
        pobierzBajty(ekstUrl),
        zdjecia(),
      ]);
    const bajty = new Map<string, Uint8Array>();
    for (const zid of wybor.idy) {
      const w = await magazyn.wczytajZdjecie(zid);
      if (!w.ok || !w.wartosc) continue;
      const mala =
        (await zmniejszDoJpeg(w.wartosc.obraz)) ?? (await zmniejszDoJpeg(w.wartosc.miniatura));
      if (mala) bajty.set(zid, mala);
    }
    const bank =
      wersjaEfektywna === 'dla-banku'
        ? await import('./PanelFinansow').then((m) =>
            m.finanseRaportu(projekt, dane.listy, dzisiaj(), opcjeH),
          )
        : null;
    const { bajty: pdf } = await zbudujPdfRaportuPostepu(
      {
        wersja: wersjaEfektywna,
        etapy,
        widok,
        etapyZeZdjeciami: kolejnosc,
        galerie,
        zdjecia: bajty,
        ...(bank ? { budzet: bank.budzet, transze: bank.transze } : {}),
        nazwaProjektu: projektDoNaglowka(projekt),
        adres: projekt.info?.address ?? null,
        zgodaNaDane: zgoda,
        data: dzisiaj(),
      },
      { lacinska, rozszerzona },
    );
    // Nazwa pliku z transliteracją polskich liter (jak DXF i wpisy); nazwa projektu tylko za zgodą.
    const nazwaPliku = nazwaPlikuRaportuPostepu({
      wersja: wersjaEfektywna,
      nazwaProjektu: zgoda ? nazwaDoPliku(projekt.info?.name) : null,
      zgodaNaDane: zgoda,
      data: dzisiaj(),
    });
    return new File([pdf as BlobPart], nazwaPliku, { type: 'application/pdf' });
  };

  const wykonaj = async (tryb: 'pobierz' | 'udostepnij') => {
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Przygotowanie raportu…' });
    try {
      const plik = await przygotuj();
      if (tryb === 'pobierz') {
        pobierzPlik(plik);
        ustawStan({ blad: false, tekst: `Zapisano ${plik.name}.` });
      } else {
        const w = await udostepnijPlik(plik, TYTUL_UDOSTEPNIANIA);
        if (!w.ok) ustawStan({ blad: true, tekst: w.blad });
        else if (w.wartosc === 'anulowano') ustawStan(null);
        else
          ustawStan({
            blad: false,
            tekst: `${w.wartosc === 'udostepniono' ? 'Udostępniono' : 'Zapisano'} ${plik.name}.`,
          });
      }
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować raportu. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  const zadaj = (tryb: 'pobierz' | 'udostepnij') => {
    if (zajety) return;
    if (ostrzezenia.length > 0) ustawPytanie(tryb);
    else void wykonaj(tryb);
  };

  const mozeUdostepnic =
    flagi.mobilne &&
    czyMoznaUdostepnic(new File([], 'raport-postepu.pdf', { type: 'application/pdf' }));
  const gotowy = dane !== null && !zajety;

  return (
    <section
      aria-label="Raport postępu"
      data-testid="eksport-raportu"
      className="mt-4 border-t border-obramowanie pt-3"
    >
      <h3 className="mb-1 font-semibold">Raport postępu</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        PDF z postępem etapów i zdjęciami „przed i po”. Raport informacyjny — nie jest protokołem
        odbioru i nie zastępuje dokumentów wymaganych przez bank.
        {procent !== null && ' Postęp całości liczony z list kontrolnych.'}
      </p>
      {bladDanych && (
        <p role="alert" className="text-xs text-blad">
          Nie udało się wczytać list kontrolnych — raport jest niedostępny.
        </p>
      )}
      {dane === null && !bladDanych && (
        <p className="text-xs text-tekst-slaby">Ładowanie: listy kontrolne…</p>
      )}
      {dane !== null && (
        <div className="flex flex-col gap-3">
          {finanse && (
            <fieldset className="flex flex-col gap-1" aria-labelledby={`${id}-w`}>
              <legend id={`${id}-w`} className="mb-1">
                Wersja raportu
              </legend>
              <label className="flex items-center gap-2 max-sm:min-h-11">
                <input
                  type="radio"
                  name={`${id}-wersja`}
                  checked={wersjaEfektywna === 'dla-rodziny'}
                  onChange={() => ustawWersje('dla-rodziny')}
                />
                Dla rodziny (bez kwot)
              </label>
              <label className="flex items-center gap-2 max-sm:min-h-11">
                <input
                  type="radio"
                  name={`${id}-wersja`}
                  checked={wersjaEfektywna === 'dla-banku'}
                  onChange={() => ustawWersje('dla-banku')}
                />
                Z kwotami (np. do rozmowy z bankiem)
              </label>
            </fieldset>
          )}
          {etapyZeZdjeciami.length > 0 ? (
            <fieldset className="flex flex-col gap-1" aria-labelledby={`${id}-e`}>
              <legend id={`${id}-e`} className="mb-1">
                Etapy ze zdjęciami „przed i po”
              </legend>
              {etapyZeZdjeciami.map((e) => {
                const g = galerie[e.id] as GaleriaEtapu;
                return (
                  <label key={e.id} className="flex items-center gap-2 max-sm:min-h-11">
                    <input
                      type="checkbox"
                      checked={aktywne.has(e.id)}
                      onChange={(ev) => {
                        const nowe = new Set(aktywne);
                        if (ev.target.checked) nowe.add(e.id);
                        else nowe.delete(e.id);
                        ustawWybrane(nowe);
                      }}
                    />
                    <span>
                      {e.nazwa} ({g.przed.length + g.po.length})
                    </span>
                  </label>
                );
              })}
            </fieldset>
          ) : (
            <p className="text-xs text-tekst-slaby">
              Brak zdjęć przy punktach list i wpisach notatnika — raport będzie bez zdjęć.
            </p>
          )}
          <p
            data-testid="raport-liczba-zdjec"
            className="text-xs text-tekst-slaby"
            aria-live="polite"
          >
            Zdjęć w raporcie: {Math.min(wybor.zdjec, MAKS_ZDJEC)}
            {wybor.pominiete > 0 &&
              ` (pominięto ${wybor.pominiete} ponad limit ${MAKS_ZDJEC} na raport)`}
            . Zdjęcia, których nie ma na tym urządzeniu, będą w raporcie jako puste ramki.
          </p>
          <label className="flex items-center gap-2 max-sm:min-h-11">
            <input type="checkbox" checked={zgoda} onChange={(e) => ustawZgode(e.target.checked)} />
            Dołącz nazwę projektu i adres
          </label>
          {ostrzezenia.length > 0 && (
            <div role="note" data-testid="raport-ostrzezenie" className="text-xs text-ostrzezenie">
              <p className="font-medium">Przed udostępnieniem pamiętaj o RODO:</p>
              <ul className="list-disc pl-5">
                {ostrzezenia.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <Przycisk
          className={DOTYK}
          disabled={!gotowy}
          aria-busy={zajety}
          onClick={() => zadaj('pobierz')}
        >
          Pobierz PDF: raport postępu
        </Przycisk>
        {mozeUdostepnic && (
          <Przycisk className={DOTYK} disabled={!gotowy} onClick={() => zadaj('udostepnij')}>
            Udostępnij raport postępu
          </Przycisk>
        )}
      </div>
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        data-testid="stan-raportu"
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
      >
        {stan?.tekst ?? ''}
      </p>
      {pytanie !== null && (
        <Potwierdzenie
          tytul="Raport zawiera dane osobowe lub finansowe"
          opis="Przed udostępnieniem raportu pamiętaj o RODO — w pliku będą:"
          pozycje={ostrzezenia}
          zatwierdz={pytanie === 'pobierz' ? 'Pobierz raport' : 'Udostępnij raport'}
          naAnuluj={() => ustawPytanie(null)}
          naZgode={() => {
            const tryb = pytanie;
            ustawPytanie(null);
            void wykonaj(tryb);
          }}
        />
      )}
    </section>
  );
}
