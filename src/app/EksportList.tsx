import { useId, useState } from 'react';
import type { EtapIndeksu, ListaEtapu } from '@/budowa/listy';
import type { FiltrList, PoziomSzczegolow, WidokList } from '@/budowa/postepList';
import type { Projekt } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { PrzyciskUdostepnij, czyMoznaUdostepnic, pobierzPlik } from '@/ui/Udostepnij';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';
import { ostrzezenieEksportuListyPdf } from './eksportRodo';
import { projektDoNaglowka, projektDoPliku } from './infoProjektu';
import { flagi } from './kontekst';
import { Potwierdzenie } from './Potwierdzenie';

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'w-full rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

type Wersja = 'z-wyjasnieniami' | 'ze-szczegolami';
const FILTRY: readonly (readonly [FiltrList, string])[] = [
  ['wszystkie', 'Wszystkie punkty'],
  ['do-zrobienia', 'Tylko do zrobienia'],
  ['moje', 'Tylko moje do zrobienia'],
];
const WERSJE: readonly (readonly [Wersja, string])[] = [
  ['z-wyjasnieniami', 'Z wyjaśnieniami („Po co?”)'],
  ['ze-szczegolami', 'Ze szczegółami (+ „Jak sprawdzić”)'],
];

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

interface Wlasciwosci {
  etapy: readonly EtapIndeksu[];
  listy: readonly ListaEtapu[];
  widok: WidokList;
  projekt: Projekt;
  poziom: PoziomSzczegolow;
  dzis: string;
  /** Etap domyślnie wybrany w zakresie (pusty = całość). */
  etapDomyslny?: string;
}

/**
 * Eksport list kontrolnych (E21-06b, ADR-049 p. 15, ADR-048): „Pobierz PDF” i „Udostępnij PDF”
 * dla etapu albo całości, z filtrem i wersją. Moduł PDF (`listyPdf`, pdf-lib) i czcionki doczytują
 * się dopiero po kliknięciu. PDF niesie „kto” i notatki — przy ich obecności w zakresie najpierw
 * ostrzeżenie RODO z potwierdzeniem (jak przy „Zapisz plik”); udostępnianie wymaga tej zgody przed
 * własnym kliknięciem (arkusz systemowy potrzebuje świeżej aktywacji). Niczego nie zmienia w projekcie.
 */
export function EksportList({
  etapy,
  listy,
  widok,
  projekt,
  poziom,
  dzis,
  etapDomyslny,
}: Wlasciwosci) {
  const id = useId();
  const [etap, ustawEtap] = useState(etapDomyslny ?? '');
  const [filtr, ustawFiltr] = useState<FiltrList>('wszystkie');
  const [wersja, ustawWersje] = useState<Wersja>('z-wyjasnieniami');
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const [pytanie, ustawPytanie] = useState<null | 'pobierz' | 'udostepnij'>(null);
  const [zgoda, ustawZgode] = useState<string | null>(null);

  const zakres = etap === '' ? null : etap;
  const idPunktow =
    zakres === null
      ? null
      : new Set(widok.punkty.filter((p) => p.etapId === zakres).map((p) => p.id));
  const ostrzezenie = ostrzezenieEksportuListyPdf(projekt.checks, idPunktow);
  const zgodaWazna = ostrzezenie === null || zgoda === ostrzezenie;
  const nazwaProjektu = projektDoPliku(projekt);
  const probka = { nazwa: 'listy.pdf', typ: 'application/pdf' };

  const plikPdf = async (): Promise<File> => {
    const [{ zbudujPdfListy, nazwaPlikuListy }, lacinska, rozszerzona] = await Promise.all([
      import('@/widok2d/listyPdf'),
      pobierzBajty(lacUrl),
      pobierzBajty(ekstUrl),
    ]);
    const { bajty, nazwaPliku: nazwaDomyslna } = await zbudujPdfListy(
      {
        etapy,
        listy,
        widok,
        projekt,
        etap: zakres,
        filtr,
        wersja,
        poziom,
        nazwaProjektu: projektDoNaglowka(projekt),
        data: dzis,
      },
      { lacinska, rozszerzona },
    );
    const nazwaPliku =
      projekt.info?.name === undefined
        ? nazwaDomyslna
        : nazwaPlikuListy({ nazwaProjektu, data: dzis });
    return new File([bajty as BlobPart], nazwaPliku, { type: 'application/pdf' });
  };

  const pobierz = async () => {
    if (zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Przygotowanie: plik PDF…' });
    try {
      const plik = await plikPdf();
      pobierzPlik(plik);
      ustawStan({ blad: false, tekst: `Zapisano ${plik.name}.` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować: plik PDF. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };

  const naPobierz = () => {
    if (zgodaWazna) void pobierz();
    else ustawPytanie('pobierz');
  };

  const zgodaNaPlik = () => {
    const co = pytanie;
    ustawPytanie(null);
    ustawZgode(ostrzezenie);
    if (co === 'pobierz') void pobierz();
  };

  const mozeUdostepnic =
    flagi.mobilne && czyMoznaUdostepnic(new File([], probka.nazwa, { type: probka.typ }));

  return (
    <section aria-label="Eksport list kontrolnych" className="mt-4" data-testid="eksport-list">
      <h3 className="text-sm font-semibold">Eksport do PDF</h3>
      <p className="mb-2 text-xs text-tekst-slaby">
        Wydruk etapu albo wszystkich list: kratki, status, data, kto i notatka (skrócona).
      </p>
      <div className="mb-2 grid gap-2 sm:grid-cols-3">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-z`} className="text-sm text-tekst-slaby">
            Zakres wydruku
          </label>
          <select
            id={`${id}-z`}
            value={etap}
            onChange={(e) => ustawEtap(e.target.value)}
            className={POLE}
          >
            <option value="">Wszystkie etapy</option>
            {etapy.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nazwa}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-f`} className="text-sm text-tekst-slaby">
            Które punkty
          </label>
          <select
            id={`${id}-f`}
            value={filtr}
            onChange={(e) => ustawFiltr(e.target.value as FiltrList)}
            className={POLE}
          >
            {FILTRY.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-w`} className="text-sm text-tekst-slaby">
            Wersja wydruku
          </label>
          <select
            id={`${id}-w`}
            value={wersja}
            onChange={(e) => ustawWersje(e.target.value as Wersja)}
            className={POLE}
          >
            {WERSJE.map(([k, n]) => (
              <option key={k} value={k}>
                {n}
              </option>
            ))}
          </select>
        </div>
      </div>
      {ostrzezenie !== null && (
        <p className="mb-2 text-xs text-ostrzezenie" data-testid="eksport-list-rodo">
          {ostrzezenie}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Przycisk rozmiar="xs" className={DOTYK} disabled={zajety} onClick={naPobierz}>
          Pobierz PDF
        </Przycisk>
        {mozeUdostepnic &&
          (zgodaWazna ? (
            <PrzyciskUdostepnij
              rozmiar="xs"
              className={DOTYK}
              disabled={zajety}
              generuj={plikPdf}
              probka={probka}
              tytul="Listy kontrolne"
              etykieta="Udostępnij PDF"
            />
          ) : (
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              disabled={zajety}
              onClick={() => ustawPytanie('udostepnij')}
            >
              Udostępnij PDF
            </Przycisk>
          ))}
      </div>
      {/* Bez role=status: stopka ma już jeden status (autozapis); błąd jako alert. */}
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
        data-testid="stan-eksportu-list"
      >
        {stan?.tekst ?? ''}
      </p>
      {pytanie !== null && ostrzezenie !== null && (
        <Potwierdzenie
          tytul="Pobrać plik z danymi osobowymi?"
          opis={
            pytanie === 'udostepnij'
              ? `${ostrzezenie} Po potwierdzeniu kliknij „Udostępnij PDF” jeszcze raz.`
              : ostrzezenie
          }
          pozycje={[]}
          zatwierdz={pytanie === 'udostepnij' ? 'Rozumiem' : 'Pobierz plik'}
          naAnuluj={() => ustawPytanie(null)}
          naZgode={zgodaNaPlik}
        />
      )}
    </section>
  );
}
