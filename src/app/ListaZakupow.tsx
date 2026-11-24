import { useEffect, useId, useMemo, useState } from 'react';
import { PrzyciskUdostepnij, pobierzPlik } from '@/ui/Udostepnij';
import {
  koszyki,
  listaZakupow,
  porownanie,
  type Koszyk,
  type PozycjaZakupu,
  type TrybKoszyka,
  type WierszPorownania,
  type ZrodloIlosci,
} from '@/koszty/zakupy';
import { formatujMiare, type Miara } from '@/koszty/jednostki';
import { linkSprawdz } from '@/koszty/linkiSklepow';
import { formatujKwote } from '@/koszty/kwoty';
import type { Material } from '@/koszty/materialy';
import type { PozycjaPrzedmiaru } from '@/koszty/przedmiar';
import type { Operacja, Projekt, Sklep, Zakup } from '@/projekt/schemat';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';
import type { Wynik } from '@/wspolne/wynik';
import { wczytajDaneCen, type DaneCen } from './daneCen';
import {
  NAZWA_JEDNOSTKI_ZAKUPU,
  nazwaPlikuZakupow,
  opisBleduCen,
  opisWieku,
  type RodzajPlikuZakupow,
} from './cenyUi';
import { flagi, useMagazyn, useProjekt } from './kontekst';
import { nazwaDoPliku } from './infoProjektu';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import ekstUrl from '@fontsource/roboto/files/roboto-latin-ext-400-normal.woff?url';
import lacUrl from '@fontsource/roboto/files/roboto-latin-400-normal.woff?url';

/**
 * Sekcja „Lista zakupów” (E18-02c, ADR-047) — leniwy kawałek panelu „Kosztorys”: materiały
 * z przedmiaru modelu (ilość w jednostce zakupu i jej źródło), porównanie cen per sklep, koszyki
 * w trzech trybach, „Kupione” i wybór sklepu (jedna operacja `setPurchase` każda), edycja zużycia
 * i ilości, link „Sprawdź w sklepie”. Pozycje bez normy zużycia są „do uzupełnienia” — ilości nie
 * zgadujemy. Ceny pochodzą tylko z notowań użytkownika; nic nie jest pobierane ze sklepów.
 * PDF listy zakupów (E18-02e) doczytuje się dopiero po kliknięciu. CSV (lista, porównanie, historia cen) liczy się po kliknięciu (E18-02f).
 */

const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

const NAZWA_ZRODLA_ILOSCI: Readonly<Record<ZrodloIlosci, string>> = {
  'norma-z-danych': 'z danych (norma zużycia)',
  'norma-wpisana': 'wpisana przez Ciebie (zużycie)',
  'ilosc-wpisana': 'wpisana przez Ciebie (ilość)',
  'brak-normy': 'brak normy — wpisz',
};

const NAZWA_MIARY: Readonly<Record<Miara, string>> = {
  dlugoscMm: 'm',
  poleMm2: 'm²',
  objetoscMm3: 'm³',
  sztuki: 'szt.',
};

type StawkiVat = Readonly<Record<string, number>>;

/** W trybie e2e test może podstawić przedmiar (wzorzec liczony poza aplikacją). */
const przedmiarE2e = (): readonly PozycjaPrzedmiaru[] | undefined =>
  import.meta.env.MODE === 'e2e'
    ? (window as unknown as { __PLANER_ZAKUPY__?: { przedmiar?: PozycjaPrzedmiaru[] } })
        .__PLANER_ZAKUPY__?.przedmiar
    : undefined;

function useDaneCen(): { wynik: Wynik<DaneCen, string[]> | null; ponow: () => void } {
  const [wynik, ustaw] = useState<Wynik<DaneCen, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    let zywy = true;
    void wczytajDaneCen().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, [proba]);
  return {
    wynik,
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

/** Liczba całkowita z pola (spacje dozwolone) w zakresie; inaczej `null`. */
function parsujCalkowita(tekst: string, min: number, maks: number): number | null {
  const t = tekst.replace(/\s/g, '');
  if (!/^\d{1,10}$/.test(t)) return null;
  const n = Number(t);
  return n >= min && n <= maks ? n : null;
}

const pobierzBajty = async (url: string) => {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Nie udało się pobrać czcionki (${res.status}).`);
  return new Uint8Array(await res.arrayBuffer());
};

/** Przycisk „Pobierz PDF”: moduł PDF, pdf-lib i czcionki doczytują się po kliknięciu. */
function EksportPdfZakupow({
  lista,
  wynik,
  costs,
  dzis,
}: {
  lista: readonly PozycjaZakupu[];
  wynik: ReturnType<typeof koszyki>;
  costs: NonNullable<Projekt['costs']>;
  dzis: string;
}) {
  const nazwaWProjekcie = useProjekt((s) => s.historia.projekt.info?.name);
  const numerDzialki = useProjekt((s) => s.historia.projekt.site.parcelId);
  // Plik: nazwa z karty „Projekt” po transliteracji (albo numer działki); nagłówek PDF: z polskimi znakami.
  const nazwaProjektu = nazwaDoPliku(nazwaWProjekcie) ?? numerDzialki ?? null;
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const zrobPlik = async (): Promise<File> => {
    const [{ zbudujPdfListyZakupow, nazwaPlikuListyZakupow }, lacinska, rozszerzona] =
      await Promise.all([
        import('@/widok2d/listaZakupowPdf'),
        pobierzBajty(lacUrl),
        pobierzBajty(ekstUrl),
      ]);
    const { bajty, nazwaPliku: nazwaDomyslna } = await zbudujPdfListyZakupow(
      {
        lista,
        wynik,
        projekt: { costs },
        nazwaProjektu: nazwaWProjekcie ?? numerDzialki ?? null,
        data: dzis,
      },
      { lacinska, rozszerzona },
    );
    const nazwaPliku =
      nazwaWProjekcie === undefined
        ? nazwaDomyslna
        : nazwaPlikuListyZakupow({ nazwaProjektu, data: dzis });
    return new File([bajty as BlobPart], nazwaPliku, { type: 'application/pdf' });
  };
  const pobierz = async () => {
    if (zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Przygotowanie: plik PDF…' });
    try {
      const plik = await zrobPlik();
      pobierzPlik(plik);
      ustawStan({ blad: false, tekst: `Zapisano ${plik.name}.` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować: plik PDF. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };
  return (
    <div className="mt-3" data-testid="eksport-zakupow">
      <Przycisk rozmiar="xs" className={DOTYK} disabled={zajety} onClick={() => void pobierz()}>
        Pobierz PDF: lista zakupów
      </Przycisk>
      {flagi.mobilne && (
        <PrzyciskUdostepnij
          rozmiar="xs"
          className={`${DOTYK} ml-2`}
          disabled={zajety}
          generuj={zrobPlik}
          probka={{ nazwa: 'zakupy.pdf', typ: 'application/pdf' }}
          tytul="Lista zakupów"
          etykieta="Udostępnij PDF: lista zakupów"
        />
      )}
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
        data-testid="stan-eksportu-zakupow"
      >
        {stan?.tekst ?? ''}
      </p>
    </div>
  );
}

/** Przyciski „Pobierz CSV”: moduł `csv` doczytuje się po kliknięciu; plik = bieżący widok listy. */
function EksportCsvZakupow({
  lista,
  wiersze,
  wynik,
  costs,
  materialy,
  dzis,
}: {
  lista: readonly PozycjaZakupu[];
  wiersze: readonly WierszPorownania[];
  wynik: ReturnType<typeof koszyki>;
  costs: NonNullable<Projekt['costs']>;
  materialy: Material[];
  dzis: string;
}) {
  const nazwaWProjekcie = useProjekt((s) => s.historia.projekt.info?.name);
  const numerDzialki = useProjekt((s) => s.historia.projekt.site.parcelId);
  // Plik: nazwa z karty „Projekt” po transliteracji (albo numer działki); nagłówek PDF: z polskimi znakami.
  const nazwaProjektu = nazwaDoPliku(nazwaWProjekcie) ?? numerDzialki ?? null;
  const [zajety, ustawZajety] = useState(false);
  const [stan, ustawStan] = useState<{ blad: boolean; tekst: string } | null>(null);
  const zrobPlik = async (rodzaj: Exclude<RodzajPlikuZakupow, 'ceny'>): Promise<File> => {
    const m = await import('@/koszty/csv');
    const projekt = { costs };
    const tekst =
      rodzaj === 'zakupy'
        ? m.zakupyCsv(lista, wynik, projekt)
        : rodzaj === 'porownanie'
          ? m.porownanieCsv(wiersze, projekt)
          : m.notowaniaCsv(projekt, { cennik: null, materialy: { materialy } });
    return new File([tekst], nazwaPlikuZakupow(rodzaj, nazwaProjektu, dzis), {
      type: 'text/csv;charset=utf-8',
    });
  };
  const pobierz = async (rodzaj: Exclude<RodzajPlikuZakupow, 'ceny'>) => {
    if (zajety) return;
    ustawZajety(true);
    ustawStan({ blad: false, tekst: 'Przygotowanie: plik CSV…' });
    try {
      const plik = await zrobPlik(rodzaj);
      pobierzPlik(plik);
      ustawStan({ blad: false, tekst: `Zapisano ${plik.name}.` });
    } catch {
      ustawStan({ blad: true, tekst: 'Nie udało się przygotować: plik CSV. Spróbuj ponownie.' });
    } finally {
      ustawZajety(false);
    }
  };
  return (
    <div className="mt-3" data-testid="eksport-csv-zakupow">
      <div className="flex flex-wrap gap-2">
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => void pobierz('zakupy')}
        >
          Pobierz CSV: lista zakupów
        </Przycisk>
        {flagi.mobilne && (
          <PrzyciskUdostepnij
            rozmiar="xs"
            className={DOTYK}
            disabled={zajety}
            generuj={() => zrobPlik('zakupy')}
            probka={{ nazwa: 'zakupy.csv', typ: 'text/csv' }}
            tytul="Lista zakupów"
            etykieta="Udostępnij CSV: lista zakupów"
          />
        )}
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => void pobierz('porownanie')}
        >
          Pobierz CSV: porównanie cen
        </Przycisk>
        <Przycisk
          rozmiar="xs"
          className={DOTYK}
          disabled={zajety}
          onClick={() => void pobierz('notowania')}
        >
          Pobierz CSV: historia cen
        </Przycisk>
      </div>
      <p
        aria-live="polite"
        role={stan?.blad ? 'alert' : undefined}
        className={`mt-1 text-xs ${stan?.blad ? 'text-blad' : 'text-tekst-slaby'}`}
        data-testid="stan-csv-zakupow"
      >
        {stan?.tekst ?? ''}
      </p>
    </div>
  );
}

const Blad = ({ tekst }: { tekst: string | null }) =>
  tekst ? (
    <p role="alert" className="my-1 text-sm text-blad">
      {tekst}
    </p>
  ) : null;

export function SekcjaListyZakupow({
  przedmiar,
  dzis,
}: {
  przedmiar: readonly PozycjaPrzedmiaru[];
  dzis: string;
}) {
  const idNaglowka = useId();
  const { wynik, ponow } = useDaneCen();
  const costs = useProjekt((s) => s.historia.projekt.costs);
  if (!costs) return null;
  return (
    <section aria-labelledby={idNaglowka} className="mt-4" data-testid="lista-zakupow">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={idNaglowka} className="mr-auto text-sm font-semibold">
          Lista zakupów
        </h3>
        <PrzyciskPomocy panel="lista-zakupow" tytul="Lista zakupów" />
      </div>
      <p className="mb-2 text-xs text-tekst-slaby">
        Ilości liczy się z przedmiaru modelu. Ceny to Twoje notowania z sekcji „Ceny i sklepy” —
        aplikacja niczego nie pobiera ze sklepów, więc przed zakupem sprawdź ofertę.
      </p>
      {wynik === null && <p className="text-sm text-tekst-slaby">Ładowanie: lista zakupów…</p>}
      {wynik && !wynik.ok && (
        <div role="alert" className="text-sm text-blad">
          <p>Nie udało się wczytać danych cen.</p>
          <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
            Spróbuj ponownie
          </Przycisk>
        </div>
      )}
      {wynik?.ok &&
        (wynik.wartosc.materialy === null ? (
          <p role="alert" className="text-sm text-blad">
            Nie udało się wczytać danych materiałów — lista zakupów jest niedostępna.
          </p>
        ) : (
          <Tresc
            dane={wynik.wartosc}
            materialy={wynik.wartosc.materialy.materialy}
            przedmiar={przedmiarE2e() ?? przedmiar}
            costs={costs}
            dzis={dzis}
          />
        ))}
    </section>
  );
}

function Tresc({
  dane,
  materialy,
  przedmiar,
  costs,
  dzis,
}: {
  dane: DaneCen;
  materialy: Material[];
  przedmiar: readonly PozycjaPrzedmiaru[];
  costs: NonNullable<Projekt['costs']>;
  dzis: string;
}) {
  const id = useId();
  const [tryb, ustawTryb] = useState<TrybKoszyka>('najtaniej');
  const [nieaktualne, ustawNieaktualne] = useState(false);
  const magazyn = useMagazyn();
  const [blad, ustawBlad] = useState<string | null>(null);
  const sklepy = costs.shops ?? [];
  const stawki: StawkiVat = useMemo(() => {
    const s: Record<string, number> = {};
    for (const [k, v] of Object.entries(costs.vatRates ?? {})) if (typeof v === 'number') s[k] = v;
    return s;
  }, [costs.vatRates]);
  const projekt = useMemo(() => ({ costs }), [costs]);
  const opcje = useMemo(() => ({ takzeNieaktualne: nieaktualne }), [nieaktualne]);
  const lista = useMemo(
    () => listaZakupow(przedmiar, { materialy }, projekt),
    [przedmiar, materialy, projekt],
  );
  const wiersze = useMemo(
    () => porownanie(lista, projekt, stawki, dzis, dane.ustawienia, opcje),
    [lista, projekt, stawki, dzis, dane.ustawienia, opcje],
  );
  const wynik = useMemo(
    () => koszyki(wiersze, projekt, tryb, stawki, opcje),
    [wiersze, projekt, tryb, stawki, opcje],
  );
  const material = (mid: string) => materialy.find((m) => m.id === mid);
  const nazwa = (mid: string) => material(mid)?.nazwa ?? mid;
  const nazwaSklepu = (sid: string) => sklepy.find((s) => s.id === sid)?.name ?? sid;

  /** Zmiana decyzji zakupowej materiału; pusty wynik usuwa wpis. */
  const zapisz = (
    mid: string,
    zm: Partial<Zakup>,
    usun: readonly (keyof Zakup)[] = [],
  ): boolean => {
    const nowy = Object.fromEntries(
      Object.entries({ ...costs.purchases?.[mid], ...zm }).filter(
        ([k]) => !(usun as readonly string[]).includes(k),
      ),
    );
    const op: Operacja = {
      type: 'setPurchase',
      materialId: mid,
      purchase: Object.keys(nowy).length === 0 ? null : (nowy as Zakup),
    };
    const w = magazyn.getState().sprobuj(op);
    ustawBlad(w.ok ? null : opisBleduCen(w.blad));
    return w.ok;
  };

  const TRYBY: readonly [TrybKoszyka, string][] = [
    ['jeden-sklep', 'Wszystko w jednym sklepie'],
    ['najtaniej', 'Najtaniej (podział na sklepy)'],
    ['reczny', 'Ręczny wybór sklepu'],
  ];

  return (
    <>
      {lista.length === 0 ? (
        <p className="text-sm text-tekst-slaby" data-testid="lista-zakupow-pusta">
          Żaden materiał nie występuje w przedmiarze modelu.
        </p>
      ) : (
        <>
          <label className="mb-2 flex items-center gap-2 text-sm max-sm:min-h-11">
            <input
              type="checkbox"
              checked={nieaktualne}
              onChange={(e) => ustawNieaktualne(e.target.checked)}
            />
            Uwzględnij ceny, które mogą być nieaktualne
          </label>
          <ul aria-label="Materiały do kupienia" className="flex flex-col gap-2">
            {wiersze.map((w) => (
              <Pozycja
                key={w.materialId}
                w={w}
                material={material(w.materialId)}
                sklepy={sklepy}
                zakup={costs.purchases?.[w.materialId]}
                tryb={tryb}
                zapisz={zapisz}
              />
            ))}
          </ul>
        </>
      )}
      <Blad tekst={blad} />

      <fieldset className="mt-3 border-0 p-0" data-testid="tryb-koszyka">
        <legend className="text-sm font-semibold">Tryb koszyka</legend>
        <div className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:gap-3">
          {TRYBY.map(([t, opis]) => (
            <label key={t} className="flex items-center gap-2 text-sm max-sm:min-h-11">
              <input
                type="radio"
                name={`${id}-tryb`}
                checked={tryb === t}
                onChange={() => ustawTryb(t)}
              />
              {opis}
            </label>
          ))}
        </div>
      </fieldset>

      <Koszyki
        wynik={wynik}
        tryb={tryb}
        nazwa={nazwa}
        nazwaSklepu={nazwaSklepu}
        jednostka={(mid) => NAZWA_JEDNOSTKI_ZAKUPU[material(mid)?.jednostkaZakupu ?? 'szt']}
      />
      <EksportCsvZakupow
        lista={lista}
        wiersze={wiersze}
        wynik={wynik}
        costs={costs}
        materialy={materialy}
        dzis={dzis}
      />
      <EksportPdfZakupow lista={lista} wynik={wynik} costs={costs} dzis={dzis} />
    </>
  );
}

/* ------------------------------------------------------------------------------------ pozycja */

function Pozycja({
  w,
  material,
  sklepy,
  zakup,
  tryb,
  zapisz,
}: {
  w: WierszPorownania;
  material: Material | undefined;
  sklepy: readonly Sklep[];
  zakup: Zakup | undefined;
  tryb: TrybKoszyka;
  zapisz: (mid: string, zm: Partial<Zakup>, usun?: readonly (keyof Zakup)[]) => boolean;
}) {
  const id = useId();
  const p: PozycjaZakupu = w.pozycja;
  const [zuzycie, ustawZuzycie] = useState(zakup?.usage?.qty.toString() ?? '');
  const [na, ustawNa] = useState(zakup?.usage?.per.toString() ?? '1');
  const [ilosc, ustawIlosc] = useState(zakup?.quantity?.toString() ?? '');
  const [blad, ustawBlad] = useState<string | null>(null);
  const jednostka = NAZWA_JEDNOSTKI_ZAKUPU[p.jednostka];
  const miary = material?.zrodla.map((z) => z.miara) ?? [];
  const miaraNormy = NAZWA_MIARY[miary[0] ?? 'sztuki'];
  const doUzupelnienia = p.zrodloIlosci === 'brak-normy' || p.bezNormy.length > 0;

  const zapiszZuzycie = () => {
    const q = parsujCalkowita(zuzycie, 1, 1_000_000);
    const per = parsujCalkowita(na, 1, 1_000_000);
    if (q === null || per === null) return ustawBlad('Zużycie i „na” to liczby całkowite od 1.');
    ustawBlad(null);
    zapisz(p.materialId, { usage: { qty: q, per } });
  };
  const zapiszIlosc = () => {
    const n = parsujCalkowita(ilosc, 0, 1_000_000_000);
    if (n === null) return ustawBlad('Ilość to liczba całkowita od 0.');
    ustawBlad(null);
    zapisz(p.materialId, { quantity: n });
  };

  return (
    <li
      data-testid="pozycja-zakupu"
      data-material={p.materialId}
      data-kupione={p.kupione ? 'tak' : 'nie'}
      className="rounded-pole border border-obramowanie p-2 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{p.nazwa}</strong>
        <label className="flex items-center gap-2 max-sm:min-h-11">
          <input
            type="checkbox"
            checked={p.kupione}
            aria-label={`Kupione: ${p.nazwa}`}
            onChange={(e) =>
              zapisz(p.materialId, { bought: e.target.checked }, e.target.checked ? [] : ['bought'])
            }
          />
          Kupione
        </label>
      </div>
      <p data-testid="ilosc-zakupu" data-ilosc={p.ilosc ?? ''} className="tabular-nums">
        {p.ilosc === null ? (
          <span className="text-ostrzezenie" data-testid="do-uzupelnienia">
            Ilość: do uzupełnienia
          </span>
        ) : (
          <>
            Ilość do kupienia: {p.ilosc} {jednostka}
          </>
        )}
        <span className="text-xs text-tekst-slaby">
          {' '}
          · źródło ilości: {NAZWA_ZRODLA_ILOSCI[p.zrodloIlosci]}
          {p.zapasBp > 0 ? ' · z zapasem' : ''}
        </span>
      </p>
      {p.bezNormy.length > 0 && (
        <ul className="text-xs text-ostrzezenie" aria-label={`Brak normy zużycia: ${p.nazwa}`}>
          {p.bezNormy.map((b) => (
            <li key={b.klucz}>
              Brak normy zużycia dla elementu „{b.element}” (przedmiar:{' '}
              {formatujMiare(b.miara, b.wartosc)} {NAZWA_MIARY[b.miara]}) — wpisz zużycie albo
              ilość.
            </li>
          ))}
        </ul>
      )}
      {p.ostrzezenia.map((o) => (
        <p key={o} className="text-xs text-ostrzezenie">
          {o}
        </p>
      ))}

      {w.brakNotowania ? (
        <p className="text-xs text-tekst-slaby" data-testid="brak-cen">
          Brak notowań cen tego materiału.
        </p>
      ) : (
        <ul aria-label={`Ceny w sklepach: ${p.nazwa}`} className="mt-1 flex flex-col gap-1">
          {w.ceny.map((c) => {
            const najtanszy = w.najtanszy?.sklepId === c.sklepId;
            return (
              <li
                key={c.sklepId}
                data-testid="cena-w-sklepie"
                data-sklep={c.sklepId}
                data-najtanszy={najtanszy ? 'tak' : 'nie'}
                className={`flex flex-wrap gap-x-2 text-xs ${najtanszy ? 'font-semibold' : ''}`}
              >
                <span>{sklepy.find((s) => s.id === c.sklepId)?.name ?? c.sklepId}:</span>
                <span className="tabular-nums" data-gr={c.bruttoGr ?? ''}>
                  {c.bruttoGr === null
                    ? 'nie do porównania'
                    : `${formatujKwote(c.bruttoGr)} brutto / ${jednostka}`}
                </span>
                {c.wartoscGr !== null && (
                  <span className="tabular-nums">razem {formatujKwote(c.wartoscGr)}</span>
                )}
                <span className="font-normal text-tekst-slaby">({opisWieku(c.wiekDni)})</span>
                {najtanszy && <span data-testid="plakietka-najtanszy">najtańszy</span>}
                {c.nieaktualne && <span className="text-ostrzezenie">może być nieaktualna</span>}
                {c.powodBraku === 'inna-jednostka' && (
                  <span className="text-ostrzezenie">inna jednostka niż zakupowa</span>
                )}
                {c.powodBraku === 'netto-bez-stawki' && (
                  <span className="text-ostrzezenie">
                    cena netto — wpisz stawkę VAT w kosztorysie
                  </span>
                )}
              </li>
            );
          })}
          {w.roznicaDoNajdrozszegoGr !== null && (
            <li className="text-xs text-tekst-slaby">
              Różnica do najdroższego: {zMinusem(formatujKwote(w.roznicaDoNajdrozszegoGr))} /{' '}
              {jednostka}
              {w.roznicaWartosciGr !== null
                ? `, razem ${zMinusem(formatujKwote(w.roznicaWartosciGr))}`
                : ''}
            </li>
          )}
        </ul>
      )}

      <div className="mt-1 flex flex-wrap items-center gap-2">
        {sklepy.map((s) => {
          const link = s.searchUrl ? linkSprawdz(s.searchUrl, material?.fraza ?? p.nazwa) : null;
          return link?.ok ? (
            <a
              key={s.id}
              href={link.wartosc}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-label={`Sprawdź w sklepie: ${s.name}, ${p.nazwa} (otwiera nową kartę)`}
              className="inline-flex items-center text-xs underline max-sm:min-h-11"
            >
              Sprawdź w sklepie{sklepy.filter((x) => x.searchUrl).length > 1 ? `: ${s.name}` : ''}
            </a>
          ) : null;
        })}
      </div>

      {tryb === 'reczny' && (
        <div className="mt-1 flex flex-col gap-1">
          <label htmlFor={`${id}-sklep`} className="text-xs text-tekst-slaby">
            Sklep: {p.nazwa}
          </label>
          <select
            id={`${id}-sklep`}
            value={p.sklepId ?? ''}
            className={POLE}
            onChange={(e) =>
              e.target.value === ''
                ? zapisz(p.materialId, {}, ['shopId'])
                : zapisz(p.materialId, { shopId: e.target.value })
            }
          >
            <option value="">(nie wybrano)</option>
            {sklepy.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <details className="mt-1" open={doUzupelnienia && p.ilosc === null}>
        <summary className="cursor-pointer text-xs max-sm:flex max-sm:min-h-11 max-sm:items-center">
          Zużycie i ilość: {p.nazwa}
        </summary>
        <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-zuzycie`} className="text-xs text-tekst-slaby">
              Zużycie ({jednostka}): {p.nazwa}
            </label>
            <input
              id={`${id}-zuzycie`}
              value={zuzycie}
              inputMode="numeric"
              className={POLE}
              onChange={(e) => ustawZuzycie(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-na`} className="text-xs text-tekst-slaby">
              na ({miaraNormy}): {p.nazwa}
            </label>
            <input
              id={`${id}-na`}
              value={na}
              inputMode="numeric"
              className={POLE}
              onChange={(e) => ustawNa(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              aria-label={`Zapisz zużycie: ${p.nazwa}`}
              onClick={zapiszZuzycie}
            >
              Zapisz zużycie
            </Przycisk>
            {zakup?.usage && (
              <Przycisk
                rozmiar="xs"
                className={DOTYK}
                aria-label={`Usuń wpisane zużycie: ${p.nazwa}`}
                onClick={() => {
                  ustawZuzycie('');
                  ustawNa('1');
                  zapisz(p.materialId, {}, ['usage']);
                }}
              >
                Usuń wpisane zużycie
              </Przycisk>
            )}
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-ilosc`} className="text-xs text-tekst-slaby">
              Ilość do kupienia ({jednostka}): {p.nazwa}
            </label>
            <input
              id={`${id}-ilosc`}
              value={ilosc}
              inputMode="numeric"
              className={POLE}
              onChange={(e) => ustawIlosc(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              aria-label={`Zapisz ilość: ${p.nazwa}`}
              onClick={zapiszIlosc}
            >
              Zapisz ilość
            </Przycisk>
            {zakup?.quantity !== undefined && (
              <Przycisk
                rozmiar="xs"
                className={DOTYK}
                aria-label={`Wróć do obliczonej ilości: ${p.nazwa}`}
                onClick={() => {
                  ustawIlosc('');
                  zapisz(p.materialId, {}, ['quantity']);
                }}
              >
                Wróć do obliczonej
              </Przycisk>
            )}
          </div>
        </div>
        <Blad tekst={blad} />
      </details>
    </li>
  );
}

/* ------------------------------------------------------------------------------------ koszyki */

function Koszyki({
  wynik,
  tryb,
  nazwa,
  nazwaSklepu,
  jednostka,
}: {
  wynik: ReturnType<typeof koszyki>;
  tryb: TrybKoszyka;
  nazwa: (mid: string) => string;
  nazwaSklepu: (sid: string) => string;
  jednostka: (mid: string) => string;
}) {
  const lista = (ids: readonly string[]) => ids.map(nazwa).join(', ');
  return (
    <section aria-label="Koszyki" className="mt-2" data-testid="koszyki">
      <h4 className="text-sm font-semibold">Koszyki</h4>
      {wynik.sumaDoKupieniaGr !== null && (
        <p className="text-sm font-semibold tabular-nums" data-testid="suma-do-kupienia">
          Do kupienia razem:{' '}
          <span data-gr={wynik.sumaDoKupieniaGr.toString()}>
            {formatujKwote(wynik.sumaDoKupieniaGr)}
          </span>
        </p>
      )}
      {tryb === 'jeden-sklep' && wynik.koszyki.length > 0 && (
        <p className="text-xs text-tekst-slaby">
          Każdy koszyk to cały zakup w jednym sklepie — wybierz jeden z nich.
        </p>
      )}
      {wynik.koszyki.length === 0 && (
        <p className="text-sm text-tekst-slaby" data-testid="brak-koszykow">
          Brak koszyków — dodaj ceny w sklepach i uzupełnij ilości.
        </p>
      )}
      <ul className="flex flex-col gap-2">
        {wynik.koszyki.map((k) => (
          <KoszykKarta
            key={k.sklepId}
            k={k}
            sklep={nazwaSklepu(k.sklepId)}
            nazwa={nazwa}
            jednostka={jednostka}
          />
        ))}
      </ul>
      {wynik.nieprzypisane.length > 0 && (
        <p className="text-xs text-ostrzezenie" data-testid="nieprzypisane">
          Bez wybranego sklepu: {lista(wynik.nieprzypisane)}.
        </p>
      )}
      {wynik.bezCeny.length > 0 && (
        <p className="text-xs text-ostrzezenie" data-testid="bez-ceny-zakupow">
          Bez użytecznej ceny: {lista(wynik.bezCeny)}.
        </p>
      )}
      {wynik.bezIlosci.length > 0 && (
        <p className="text-xs text-ostrzezenie" data-testid="bez-ilosci">
          Do uzupełnienia (bez ilości): {lista(wynik.bezIlosci)}.
        </p>
      )}
      {wynik.kupione.length > 0 && (
        <p className="text-xs text-tekst-slaby" data-testid="kupione-poza-koszykami">
          Kupione (poza koszykami): {lista(wynik.kupione)}.
        </p>
      )}
      {wynik.ostrzezenia.map((o) => (
        <p key={o} className="text-xs text-ostrzezenie">
          {o}
        </p>
      ))}
    </section>
  );
}

function KoszykKarta({
  k,
  sklep,
  nazwa,
  jednostka,
}: {
  k: Koszyk;
  sklep: string;
  nazwa: (mid: string) => string;
  jednostka: (mid: string) => string;
}) {
  return (
    <li
      data-testid="koszyk"
      data-sklep={k.sklepId}
      className="rounded-pole border border-obramowanie p-2 text-sm"
    >
      <p className="font-medium">
        {sklep}
        {k.komplet ? '' : ' — niekompletny'}
      </p>
      <ul className="text-xs">
        {k.pozycje.map((p) => (
          <li key={p.materialId} className="flex flex-wrap gap-x-2 tabular-nums">
            <span>{nazwa(p.materialId)}:</span>
            <span>
              {p.ilosc} {jednostka(p.materialId)} × {formatujKwote(p.cenaGr)}
            </span>
            <span>= {formatujKwote(p.wartoscGr)}</span>
            {p.nieaktualne && <span className="text-ostrzezenie">cena może być nieaktualna</span>}
          </li>
        ))}
      </ul>
      {k.brakujace.length > 0 && (
        <p className="text-xs text-ostrzezenie">
          Bez ceny w tym sklepie: {k.brakujace.map(nazwa).join(', ')}.
        </p>
      )}
      <p
        className="tabular-nums"
        data-testid="pozycje-koszyka"
        data-gr={k.sumaPozycjiGr.toString()}
      >
        Pozycje: {formatujKwote(k.sumaPozycjiGr)}
      </p>
      <p className="tabular-nums" data-testid="dostawa-koszyka" data-gr={k.dostawaGr ?? ''}>
        Dostawa:{' '}
        {k.dostawaGr === null
          ? 'nieznana (koszt netto — wpisz stawkę VAT w kosztorysie)'
          : formatujKwote(k.dostawaGr)}
      </p>
      <p
        className="font-semibold tabular-nums"
        data-testid="suma-koszyka"
        data-gr={k.suma?.toString() ?? ''}
      >
        Razem: {k.suma === null ? 'nieznane' : formatujKwote(k.suma)}
      </p>
    </li>
  );
}
