import { useEffect, useId, useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { KLUCZE_STAWEK_VAT } from '@/koszty/cennik';
import {
  JEDNOSTKI_CENNIKA,
  MIARA_JEDNOSTKI,
  formatujMiare,
  type JednostkaCennika,
} from '@/koszty/jednostki';
import { kosztorys, type Kosztorys, type PozycjaKosztorysu } from '@/koszty/kosztorys';
import { formatujKwote, parsujKwote } from '@/koszty/kwoty';
import { przedmiar } from '@/koszty/przedmiar';
import type { KatalogMebli } from '@/wnetrza/katalogMebli';
import { REGIONY_KOSZTORYSU, type Operacja, type Projekt } from '@/projekt/schemat';
import { PoleDlugosci } from '@/ui/PoleDlugosci';
import { PoleLiczbowe } from '@/ui/PoleLiczbowe';
import { klasyPrzycisku, Przycisk } from '@/ui/Przycisk';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { Wynik } from '@/wspolne/wynik';
import {
  wczytajDaneKosztorysu,
  wczytajKatalogDoKosztorysu,
  type DaneKosztorysu,
} from './daneKosztorysu';
import { dzisiaj } from './dzien';
import { Pojecie } from './PojecieLeniwe';
import { EksportKosztorysu } from './EksportKosztorysu';
import { useMagazyn, useProjekt } from './kontekst';
import { fabryka, Leniwie, zaplanuj } from './Leniwe';
import { SekcjaWariantow } from './SekcjaWariantow';
import {
  formatujStawke,
  kwotaDoEdycji,
  NAZWA_JEDNOSTKI,
  NAZWA_REGIONU,
  nazwaStawkiVat,
  noweIdPozycji,
  opisBleduKosztorysu,
  parsujIlosc,
  parsujStawke,
  stawkaDoEdycji,
  zalozeniaZProjektu,
  ZASTRZEZENIE_KOSZTORYSU,
} from './kosztorysUi';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import { funkcjaWlaczona } from './funkcje';
import { cenyWlaczone } from './cenyFlaga';
import { liczbaNotowanCelu } from './cenyUi';
import { odmien, POZYCJE, zLiczba } from '@/wspolne/liczebniki';

/** Budżet i wydatki (E17-03b) — osobny leniwy kawałek (wykres, skany), doczytywany z panelem. */
const sekcjaWydatkow = fabryka(
  'SekcjaWydatkow',
  () => import('./SekcjaWydatkow'),
  (m) => m.SekcjaWydatkow,
);

/** Finanse budowy (E22-03b, ADR-051) — zakładka „Finanse”, osobny leniwy kawałek doczytywany po jej wybraniu. */
const panelFinansow = fabryka(
  'PanelFinansow',
  () => import('./PanelFinansow'),
  (m) => m.PanelFinansow,
);

/** Zakładki panelu „Kosztorys” (wzorzec WAI-ARIA: strzałki i Home/End przesuwają zaznaczenie). */
function Zakladki({
  wybrana,
  naWybor,
  idPanelu,
}: {
  wybrana: 'kosztorys' | 'finanse';
  naWybor: (z: 'kosztorys' | 'finanse') => void;
  idPanelu: string;
}) {
  const wszystkie = [
    ['kosztorys', 'Kosztorys'],
    ['finanse', 'Finanse'],
  ] as const;
  const klawisz = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const nowa = e.key === 'ArrowLeft' || e.key === 'Home' ? 'kosztorys' : 'finanse';
    naWybor(nowa);
    document.getElementById(`${idPanelu}-zakl-${nowa}`)?.focus();
  };
  return (
    <div role="tablist" aria-label="Widok panelu kosztorysu" className="mb-3 flex gap-1">
      {wszystkie.map(([id, nazwa]) => (
        <button
          key={id}
          id={`${idPanelu}-zakl-${id}`}
          type="button"
          role="tab"
          aria-selected={wybrana === id}
          aria-controls={`${idPanelu}-widok`}
          tabIndex={wybrana === id ? 0 : -1}
          data-testid={`zakladka-${id}`}
          onClick={() => naWybor(id)}
          onKeyDown={klawisz}
          className={klasyPrzycisku(wybrana === id ? 'podstawowy' : 'drugorzedny', 'm', DOTYK)}
        >
          {nazwa}
        </button>
      ))}
    </div>
  );
}

/** Ceny i sklepy (E18-01e, ADR-047) — osobny leniwy kawałek (baza cen, wykres), doczytywany z panelem. */
const sekcjaCen = fabryka(
  'PanelCen',
  () => import('./PanelCen'),
  (m) => m.SekcjaCenISklepow,
);
const cenyCelu = fabryka(
  'PanelCen',
  () => import('./PanelCen'),
  (m) => m.CenyCelu,
);

/** Lista zakupów (E18-02c, ADR-047) — osobny leniwy kawałek, doczytywany z panelem. */
const sekcjaZakupow = fabryka(
  'ListaZakupow',
  () => import('./ListaZakupow'),
  (m) => m.SekcjaListyZakupow,
);

/** Plik bazy cen (E18-02f) — osobny leniwy kawałek, doczytywany z panelem. */
const sekcjaPlikuCen = fabryka(
  'PlikCen',
  () => import('./PlikCen'),
  (m) => m.SekcjaPlikuCen,
);

/** Cele dotyku ≥ 44 px na telefonie. */
const DOTYK = 'max-sm:min-h-11 max-sm:min-w-11';
const POLE =
  'min-w-0 rounded-pole border border-obramowanie-mocne bg-powierzchnia px-2 py-1 max-sm:min-h-11';

function useDane(start: boolean): {
  wynik: Wynik<DaneKosztorysu, string[]> | null;
  ponow: () => void;
} {
  const [wynik, ustaw] = useState<Wynik<DaneKosztorysu, string[]> | null>(null);
  const [proba, ustawProbe] = useState(0);
  useEffect(() => {
    if (!start) return;
    let zywy = true;
    void wczytajDaneKosztorysu().then((w) => {
      if (zywy) ustaw(w);
    });
    return () => {
      zywy = false;
    };
  }, [proba, start]);
  return {
    wynik,
    ponow: () => {
      ustaw(null);
      ustawProbe((p) => p + 1);
    },
  };
}

/**
 * Panel „Kosztorys” (E17-02c, ADR-042): przedmiar z modelu × cennik. Tabela wg etapu budowy z ceną
 * (plakietka „Twoja” / „przykładowa — sprawdź” / „brak ceny”), edycją ceny w wierszu, stawkami VAT
 * wpisanymi przez użytkownika, pozycjami własnymi i założeniami fundamentu; sumy netto / VAT / brutto.
 * Każda zmiana to jedna operacja (cofnij/ponów). Cennik, kosztorys i dane cen — leniwie.
 */
export function PanelKosztorysu() {
  // Przedmiar i walidacja liczą się dopiero w swojej kolejce (bezczynność, poza gestem dotyku).
  const [start, ustawStart] = useState(false);
  useEffect(() => zaplanuj(() => ustawStart(true)), []);
  const { wynik, ponow } = useDane(start);
  const idNaglowka = useId();
  return (
    <section aria-labelledby={idNaglowka} className="karta p-4" data-testid="kosztorys">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h2 id={idNaglowka} className="mr-auto font-semibold">
          Kosztorys
        </h2>
        <PrzyciskPomocy panel="kosztorys" tytul="Kosztorys" />
      </div>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="zastrzezenie-kosztorysu">
        {ZASTRZEZENIE_KOSZTORYSU}
      </p>
      <p className="mb-2 text-xs text-tekst-slaby" data-testid="slowniczek">
        Pojęcia: <Pojecie id="przedmiar">przedmiar</Pojecie>,{' '}
        <Pojecie id="kosztorys-inwestorski">kosztorys inwestorski</Pojecie>,{' '}
        <Pojecie id="netto">netto</Pojecie>, <Pojecie id="brutto">brutto</Pojecie>,{' '}
        <Pojecie id="vat">VAT</Pojecie>
      </p>
      {wynik === null && <p className="text-sm text-tekst-slaby">Ładowanie: kosztorys…</p>}
      {wynik && !wynik.ok && (
        <div role="alert" className="text-sm text-blad">
          <p>Nie udało się wczytać danych kosztorysu.</p>
          <ul className="list-disc pl-5">
            {wynik.blad.slice(0, 3).map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
          <Przycisk className={`mt-2 ${DOTYK}`} onClick={ponow}>
            Spróbuj ponownie
          </Przycisk>
        </div>
      )}
      {wynik?.ok && <Tresc dane={wynik.wartosc} />}
    </section>
  );
}

const maMeble = (p: Projekt) =>
  p.objects.some((o) => o.type === 'house' && o.floors.some((f) => f.furniture.length > 0));

/**
 * Kosztorys projektu bez widoku — dla raportu postępu „dla banku” (E22-08d): te same dane, założenia
 * i katalog mebli co panel. Leży tu, żeby moduły kosztorysu nie trafiły do osobnych kawałków.
 */
export async function kosztorysProjektu(
  projekt: Projekt,
  dzis: string,
): Promise<{ kosztorys: Kosztorys; proces: DaneKosztorysu['proces'] } | null> {
  const dane = await wczytajDaneKosztorysu();
  if (!dane.ok) return null;
  const d = dane.wartosc;
  const katalog = maMeble(projekt) ? await wczytajKatalogDoKosztorysu() : null;
  const prz = przedmiar(projekt, katalog, zalozeniaZProjektu(d.zalozenia, projekt.costs));
  return {
    kosztorys: kosztorys(prz, d.cennik, projekt, d.vat, dzis, {
      warianty: d.warianty?.grupy ?? [],
    }),
    proces: d.proces,
  };
}

function Tresc({ dane }: { dane: DaneKosztorysu }) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const dzis = dzisiaj();
  const idPanelu = useId();
  const [blad, ustawBlad] = useState<string | null>(null);
  const [otwarte, ustawOtwarte] = useState<ReadonlySet<string>>(new Set());
  // `undefined` — katalog jeszcze się wczytuje; `null` — nie udało się (kosztorys z uwagami).
  const [katalog, ustawKatalog] = useState<KatalogMebli | null | undefined>(undefined);
  const costs = projekt.costs;
  const [zakladka, ustawZakladke] = useState<'kosztorys' | 'finanse'>('kosztorys');
  const potrzebujeKatalogu = maMeble(projekt);
  // Eksport czeka na katalog mebli, gdy jest potrzebny — inaczej plik miałby inne pozycje mebli
  // niż kosztorys po wczytaniu (recenzja etapu 17, W3).
  const czekaNaKatalog = potrzebujeKatalogu && katalog === undefined;
  useEffect(() => {
    if (!potrzebujeKatalogu) return;
    let zywy = true;
    void wczytajKatalogDoKosztorysu().then((k) => {
      if (zywy) ustawKatalog(k);
    });
    return () => {
      zywy = false;
    };
  }, [potrzebujeKatalogu]);

  const prz = useMemo(
    () => przedmiar(projekt, katalog ?? null, zalozeniaZProjektu(dane.zalozenia, costs)),
    [projekt, katalog, dane.zalozenia, costs],
  );
  const grupyWariantow = useMemo(() => dane.warianty?.grupy ?? [], [dane.warianty]);
  const k = useMemo(
    () => kosztorys(prz, dane.cennik, projekt, dane.vat, dzis, { warianty: grupyWariantow }),
    [prz, dane.cennik, dane.vat, projekt, dzis, grupyWariantow],
  );
  const etapy = useMemo(() => dane.proces.etapy.filter((e) => e.wycofany !== true), [dane.proces]);

  /** Komunikat odrzucenia operacji albo null (W5: czytelna przyczyna, np. limit). */
  const sprobuj = (op: Operacja): string | null => {
    const w = magazyn.getState().sprobuj(op);
    return w.ok ? null : opisBleduKosztorysu(w.blad);
  };
  const wykonaj = (op: Operacja): boolean => {
    const b = sprobuj(op);
    ustawBlad(b);
    return b === null;
  };
  /** Dla pól liczbowych: przyczyna odrzucenia pokazuje się przy polu, nie drugi raz nad tabelą. */
  const zapiszPole = (op: Operacja): string | null => {
    ustawBlad(null);
    return sprobuj(op);
  };
  const pozaZakresem = k.pozaZakresem;
  const nazwaPozycji = (klucz: string) => k.pozycje.find((p) => p.klucz === klucz)?.nazwa ?? klucz;

  // Zakładka „Finanse” (E22-03b): tylko przy włączonych funkcjach; domyślnie dotychczasowy widok.
  const maFinanse = funkcjaWlaczona('finanse-budowy') || funkcjaWlaczona('zmiany');
  const opakuj = (tresc: ReactNode) =>
    !maFinanse ? (
      tresc
    ) : (
      <>
        <Zakladki wybrana={zakladka} naWybor={ustawZakladke} idPanelu={idPanelu} />
        <div
          role="tabpanel"
          id={`${idPanelu}-widok`}
          aria-labelledby={`${idPanelu}-zakl-${zakladka}`}
        >
          {zakladka === 'finanse' ? (
            <Leniwie opis="finanse budowy">
              {(proba) => {
                const Finanse = panelFinansow(proba);
                return (
                  <Finanse
                    kosztorys={k}
                    proces={dane.proces}
                    dzis={dzis}
                    cennikId={dane.cennik.id}
                  />
                );
              }}
            </Leniwie>
          ) : (
            tresc
          )}
        </div>
      </>
    );

  if (!costs) {
    return opakuj(
      <>
        <p className="mb-2 text-sm">
          Kosztorys liczy ilości z modelu domu (przedmiar) i mnoży je przez ceny z cennika.
        </p>
        <Przycisk
          wariant="podstawowy"
          className={DOTYK}
          onClick={() =>
            wykonaj({ type: 'setCostPlan', plan: { priceSetId: dane.cennik.id, region: 'PL' } })
          }
        >
          Utwórz kosztorys
        </Przycisk>
        {blad && (
          <p role="alert" className="mt-2 text-sm text-blad">
            {blad}
          </p>
        )}
      </>,
    );
  }

  const nazwaEtapu = (id: string) => etapy.find((e) => e.id === id)?.nazwa ?? id;
  const kolejnosc = [...etapy.map((e) => e.id), ...k.etapy.map((e) => e.etap)].filter(
    (id, i, t) => t.indexOf(id) === i && k.pozycje.some((p) => p.etap === id),
  );
  const przelacz = (id: string) =>
    ustawOtwarte((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const doPierwszejBezCeny = () => {
    const klucz = k.bezCeny[0];
    const poz = k.pozycje.find((p) => p.klucz === klucz);
    if (!poz) return;
    ustawOtwarte((s) => new Set(s).add(poz.etap));
    requestAnimationFrame(() => {
      const wiersz = document.querySelector<HTMLElement>(
        `[data-testid="wiersz-kosztorysu"][data-klucz="${CSS.escape(poz.klucz)}"]`,
      );
      wiersz?.scrollIntoView?.({ block: 'nearest' });
      wiersz?.querySelector<HTMLElement>('input')?.focus();
    });
  };

  const zCena = k.pozycje.length - k.bezCeny.length;
  // Zero pozycji z ceną: suma „0,00 zł” byłaby mylna (laik czyta „za darmo”) — pokazujemy pusty stan.
  const brakCen = k.pozycje.length > 0 && zCena === 0;
  const doPlikuCen = () => {
    const sekcja = document.querySelector<HTMLElement>('[data-testid="plik-cen"]');
    if (!sekcja) return;
    sekcja.scrollIntoView?.({ block: 'start' });
    sekcja.querySelector<HTMLElement>('button:not([disabled])')?.focus();
  };

  return opakuj(
    <>
      <div className="mb-3 flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor={`${idPanelu}-region`} className="text-xs text-tekst-slaby">
            Region cen
          </label>
          <select
            id={`${idPanelu}-region`}
            value={costs.region}
            className={POLE}
            onChange={(e) =>
              wykonaj({
                type: 'setCostPlan',
                plan: {
                  priceSetId: costs.priceSetId,
                  region: e.target.value as (typeof REGIONY_KOSZTORYSU)[number],
                },
              })
            }
          >
            {REGIONY_KOSZTORYSU.map((r) => (
              <option key={r} value={r}>
                {NAZWA_REGIONU[r] ?? r}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-tekst-slaby">
          Cennik: {dane.cennik.nazwa} ({dane.cennik.wersja})
        </p>
      </div>

      {brakCen ? (
        <div
          className="mb-3 rounded-pole border border-obramowanie p-3 text-sm"
          data-testid="kosztorys-bez-cen"
        >
          <p className="font-semibold">Nie mamy jeszcze cen</p>
          <p className="mt-1 text-xs text-tekst-slaby">
            Ilości (przedmiar) policzyliśmy z Twojego domu, ale cennik nie ma jeszcze żadnych cen,
            więc nie pokazujemy sumy — zero złotych wyglądałoby jak „za darmo”. Wpisz ceny z oferty
            wykonawcy (przy każdej pozycji, w rozwiniętym etapie poniżej) albo wczytaj plik cen
            (sekcja „Baza cen w pliku” niżej). Suma pojawi się, gdy wpiszesz pierwszą cenę.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Przycisk
              wariant="podstawowy"
              className={DOTYK}
              data-testid="wpisz-ceny"
              onClick={doPierwszejBezCeny}
            >
              Wpisz ceny
            </Przycisk>
            {cenyWlaczone() && (
              <Przycisk className={DOTYK} data-testid="wczytaj-plik-cen" onClick={doPlikuCen}>
                Wczytaj plik cen
              </Przycisk>
            )}
          </div>
        </div>
      ) : (
        <>
          <dl
            className="mb-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm"
            data-testid="sumy-kosztorysu"
          >
            <dt className="font-semibold">
              {k.bezCeny.length > 0
                ? `Razem brutto (z ceną: ${zCena} z ${k.pozycje.length})`
                : 'Razem brutto'}
            </dt>
            <dd
              className="font-semibold tabular-nums"
              data-testid="suma-brutto"
              data-gr={k.razem.bruttoGr}
            >
              {formatujKwote(k.razem.bruttoGr)}
            </dd>
            <dt className="text-tekst-slaby">Netto</dt>
            <dd className="tabular-nums" data-testid="suma-netto" data-gr={k.razem.nettoGr}>
              {formatujKwote(k.razem.nettoGr)}
            </dd>
            <dt className="text-tekst-slaby">VAT</dt>
            <dd className="tabular-nums" data-testid="suma-vat" data-gr={k.razem.vatGr}>
              {formatujKwote(k.razem.vatGr)}
            </dd>
          </dl>
          {k.niepelny && (
            <div className="mb-3 text-sm text-ostrzezenie" data-testid="kosztorys-niepelny">
              <p>
                <strong>Kosztorys niepełny</strong> — sumy nie obejmują pozycji bez ceny i liczą w
                netto pozycje bez stawki VAT.
              </p>
              {k.bezCeny.length > 0 && (
                <p className="flex flex-wrap items-center gap-2" data-testid="bez-ceny">
                  <span>{zLiczba(k.bezCeny.length, POZYCJE)} bez ceny</span>
                  <Przycisk rozmiar="xs" className={DOTYK} onClick={doPierwszejBezCeny}>
                    Przejdź do pierwszej
                  </Przycisk>
                </p>
              )}
              {k.bezStawki.length > 0 && (
                <p>{zLiczba(k.bezStawki.length, POZYCJE)} bez stawki VAT — wpisz stawkę poniżej.</p>
              )}
              {pozaZakresem.length > 0 && (
                <p data-testid="poza-zakresem">
                  {zLiczba(pozaZakresem.length, POZYCJE)}{' '}
                  {odmien(pozaZakresem.length, ['ma', 'mają', 'ma'])} kwotę poza zakresem obliczeń —
                  została ograniczona, więc sumy nie są dokładne. Sprawdź cenę i ilość:{' '}
                  {pozaZakresem.slice(0, 5).map(nazwaPozycji).join(', ')}
                  {pozaZakresem.length > 5 ? '…' : '.'}
                </p>
              )}
              {k.bezCeny.length + k.bezStawki.length + pozaZakresem.length === 0 && (
                <p data-testid="poza-zakresem">
                  Suma przekroczyła zakres obliczeń i została ograniczona — szczegóły w
                  ostrzeżeniach poniżej.
                </p>
              )}
            </div>
          )}
        </>
      )}
      {blad && (
        <p role="alert" className="mb-2 text-sm text-blad">
          {blad}
        </p>
      )}

      <ol aria-label="Etapy kosztorysu" className="flex flex-col gap-1">
        {kolejnosc.map((id) => {
          const sumy = k.etapy.find((e) => e.etap === id);
          const otwarty = otwarte.has(id);
          const idTresci = `${idPanelu}-etap-${id}`;
          return (
            <li
              key={id}
              className="rounded-pole border border-obramowanie"
              data-testid={`etap-kosztorysu-${id}`}
            >
              <button
                type="button"
                aria-expanded={otwarty}
                aria-controls={otwarty ? idTresci : undefined}
                onClick={() => przelacz(id)}
                className="flex w-full flex-wrap items-center justify-between gap-2 px-2 py-1.5 text-left text-sm font-medium max-sm:min-h-11"
              >
                <span>{nazwaEtapu(id)}</span>
                <span
                  className="text-xs font-normal tabular-nums text-tekst-slaby"
                  data-gr={sumy?.bruttoGr ?? 0}
                >
                  {sumy && k.pozycje.some((p) => p.etap === id && p.cena)
                    ? `${formatujKwote(sumy.bruttoGr)} brutto`
                    : 'bez cen'}
                </span>
              </button>
              {otwarty && (
                <ul id={idTresci} className="flex flex-col gap-2 border-t border-obramowanie p-2">
                  {k.pozycje
                    .filter((p) => p.etap === id)
                    .map((p) => (
                      <WierszKosztorysu
                        key={p.klucz}
                        p={p}
                        dzis={dzis}
                        costs={costs}
                        wykonaj={wykonaj}
                        zapiszPole={zapiszPole}
                      />
                    ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <StawkiVat k={k} costs={costs} wykonaj={wykonaj} zapiszPole={zapiszPole} />
      <PozycjeWlasne
        etapy={etapy.map((e) => ({ id: e.id, nazwa: e.nazwa }))}
        costs={costs}
        wykonaj={wykonaj}
      />
      <Fundament dane={dane} costs={costs} wykonaj={wykonaj} />
      {grupyWariantow.length > 0 && (
        <SekcjaWariantow
          grupy={grupyWariantow}
          przedmiar={prz}
          cennik={dane.cennik}
          vat={dane.vat}
          dzis={dzis}
          costs={costs}
          wykonaj={wykonaj}
        />
      )}
      <Leniwie opis="budżet i wydatki">
        {(proba) => {
          const Wydatki = sekcjaWydatkow(proba);
          return <Wydatki kosztorys={k} proces={dane.proces} dzis={dzis} />;
        }}
      </Leniwie>
      {cenyWlaczone() && (
        <Leniwie opis="ceny i sklepy">
          {(proba) => {
            const Ceny = sekcjaCen(proba);
            return <Ceny cennik={dane.cennik} dzis={dzis} />;
          }}
        </Leniwie>
      )}
      {cenyWlaczone() && (
        <Leniwie opis="lista zakupów">
          {(proba) => {
            const Zakupy = sekcjaZakupow(proba);
            return <Zakupy przedmiar={prz} dzis={dzis} />;
          }}
        </Leniwie>
      )}
      {cenyWlaczone() && (
        <Leniwie opis="plik bazy cen">
          {(proba) => {
            const PlikCen = sekcjaPlikuCen(proba);
            return <PlikCen dzis={dzis} />;
          }}
        </Leniwie>
      )}
      <EksportKosztorysu
        kosztorys={k}
        projekt={projekt}
        proces={dane.proces}
        dzis={dzis}
        czeka={czekaNaKatalog ? 'katalog mebli' : null}
      />
      {k.ostrzezenia.length > 0 && (
        <ul className="mt-3 text-xs text-ostrzezenie" data-testid="ostrzezenia-kosztorysu">
          {k.ostrzezenia.slice(0, 5).map((o) => (
            <li key={o}>⚠ {o}</li>
          ))}
        </ul>
      )}
    </>,
  );
}

function Plakietka({ p }: { p: PozycjaKosztorysu }) {
  if (!p.cena) {
    return (
      <span data-testid="plakietka-ceny" className="font-semibold text-blad">
        brak ceny
      </span>
    );
  }
  if (p.cena.rodzajZrodla === 'notowanie') {
    return (
      <span data-testid="plakietka-ceny" className="font-semibold text-sukces">
        Twoja — z notowania: {p.cena.zrodlo}
      </span>
    );
  }
  if (p.cena.pochodzenie === 'uzytkownik') {
    return (
      <span data-testid="plakietka-ceny" className="font-semibold text-sukces">
        Twoja
      </span>
    );
  }
  return (
    <span
      data-testid="plakietka-ceny"
      className={p.cena.rodzajZrodla === 'poglądowa' ? 'text-ostrzezenie' : 'text-tekst-slaby'}
    >
      {p.cena.rodzajZrodla === 'poglądowa' ? 'przykładowa — sprawdź' : 'z cennika'}
    </span>
  );
}

function WierszKosztorysu({
  p,
  dzis,
  costs,
  wykonaj,
  zapiszPole,
}: {
  p: PozycjaKosztorysu;
  dzis: string;
  costs: NonNullable<Projekt['costs']>;
  wykonaj: (op: Operacja) => boolean;
  zapiszPole: (op: Operacja) => string | null;
}) {
  // Rodzaj ceny z projektu (odświeża go „Cofnij”); stan lokalny tylko dla pozycji bez ceny (W1).
  const [zVatBezCeny, ustawZVatBezCeny] = useState(false);
  const [cenyOtwarte, ustawCenyOtwarte] = useState(false);
  const idCen = useId();
  const zVat = p.cena ? p.cena.zawieraVat : zVatBezCeny;
  const idVat = useId();
  const edytowalna = p.zrodlo === 'przedmiar' && p.pozycjaCennikaId !== undefined;
  const itemId = p.pozycjaCennikaId;
  const moja = itemId === undefined ? undefined : wartoscRekordu(costs.prices, itemId);
  const zapiszCene = (gr: number): string | null =>
    itemId
      ? zapiszPole({
          type: 'setPriceOverride',
          itemId,
          price: { amount: gr, includesVat: zVat, date: dzis, source: 'wpisana przez użytkownika' },
        })
      : null;
  /** Zmiana netto/brutto przy istniejącej cenie — od razu jedna operacja z tą samą kwotą. */
  const zmienRodzaj = (brutto: boolean) => {
    if (!p.cena || !itemId) return ustawZVatBezCeny(brutto);
    if (brutto === p.cena.zawieraVat) return;
    wykonaj({
      type: 'setPriceOverride',
      itemId,
      price: moja
        ? { ...moja, includesVat: brutto }
        : {
            amount: p.cena.kwotaGr,
            includesVat: brutto,
            date: dzis,
            source: 'wpisana przez użytkownika',
          },
    });
  };
  return (
    <li
      className="rounded-pole border border-obramowanie p-2 text-sm"
      data-testid="wiersz-kosztorysu"
      data-klucz={p.klucz}
      data-brak-ceny={p.cena ? undefined : 'true'}
      data-brutto-gr={p.bruttoGr}
    >
      <p className="font-medium">{p.nazwa}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-2 text-xs">
        <dt className="text-tekst-slaby">Ilość</dt>
        <dd data-testid="ilosc-pozycji">
          {formatujMiare(MIARA_JEDNOSTKI[p.jednostka], p.ilosc)}
          {p.jednostka === 'kpl' ? ' (komplet)' : ''}
        </dd>
        <dt className="text-tekst-slaby">Cena jedn.</dt>
        <dd>
          {p.cena ? (
            <>
              <span data-testid="cena-jednostkowa" data-gr={p.cena.kwotaGr}>
                {formatujKwote(p.cena.kwotaGr)} {p.cena.zawieraVat ? 'z VAT' : 'netto'} /{' '}
                {NAZWA_JEDNOSTKI[p.jednostka]}
              </span>{' '}
            </>
          ) : null}
          <Plakietka p={p} />
        </dd>
        {p.cena && (
          <>
            <dt className="text-tekst-slaby">Źródło, data</dt>
            <dd>
              {p.cena.zrodlo ?? 'brak opisu źródła'} · {p.cena.data}
            </dd>
          </>
        )}
        <dt className="text-tekst-slaby">Wartość</dt>
        <dd className="tabular-nums" data-testid="wartosc-pozycji">
          netto {formatujKwote(p.nettoGr)}, VAT {formatujKwote(p.vatGr)},{' '}
          <strong data-gr={p.bruttoGr}>brutto {formatujKwote(p.bruttoGr)}</strong>
        </dd>
      </dl>
      {p.ostrzezenia.length > 0 && (
        <ul className="text-xs text-ostrzezenie">
          {p.ostrzezenia.map((o) => (
            <li key={o}>⚠ {o}</li>
          ))}
        </ul>
      )}
      {edytowalna && (
        <div className="mt-2 flex flex-wrap items-end gap-2 [&_input]:max-sm:min-h-11">
          <PoleLiczbowe
            etykieta={`Cena jednostkowa (zł): ${p.nazwa}`}
            wartosc={p.cena?.kwotaGr ?? 0}
            pusta={!p.cena}
            formatuj={(gr) => (p.cena ? formatujKwote(gr) : '')}
            doEdycji={(gr) => (p.cena ? kwotaDoEdycji(gr) : '')}
            parsuj={parsujKwote}
            naZatwierdz={zapiszCene}
          />
          <div className="flex flex-col gap-1">
            <label htmlFor={idVat} className="text-xs text-tekst-slaby">
              {`Rodzaj ceny: ${p.nazwa}`}
            </label>
            <select
              id={idVat}
              value={zVat ? 'brutto' : 'netto'}
              className={POLE}
              onChange={(e) => zmienRodzaj(e.target.value === 'brutto')}
            >
              <option value="netto">netto (bez VAT)</option>
              <option value="brutto">brutto (z VAT)</option>
            </select>
          </div>
          {itemId && moja && (
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              aria-label={`Wróć do cennika: ${p.nazwa}`}
              onClick={() => wykonaj({ type: 'setPriceOverride', itemId, price: null })}
            >
              Wróć do cennika
            </Przycisk>
          )}
        </div>
      )}
      {cenyWlaczone() && itemId && (
        <div className="mt-2">
          <Przycisk
            rozmiar="xs"
            className={DOTYK}
            aria-expanded={cenyOtwarte}
            aria-controls={cenyOtwarte ? idCen : undefined}
            aria-label={`Ceny w sklepach (${liczbaNotowanCelu(costs, 'price-item', itemId)}): ${p.nazwa}`}
            onClick={() => ustawCenyOtwarte((o) => !o)}
          >
            Ceny w sklepach ({liczbaNotowanCelu(costs, 'price-item', itemId)})
          </Przycisk>
          {cenyOtwarte && (
            <div id={idCen} className="mt-2">
              <Leniwie opis="ceny w sklepach">
                {(proba) => {
                  const Ceny = cenyCelu(proba);
                  return (
                    <Ceny
                      cel={{ kind: 'price-item', id: itemId }}
                      nazwa={p.nazwa}
                      jednostka={p.jednostka}
                      stawkaBp={p.stawka.bp}
                      dzis={dzis}
                    />
                  );
                }}
              </Leniwie>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

/** Stawki VAT: wpisane przez użytkownika mają pierwszeństwo przed regułami; bez nich — pozycje w netto. */
function StawkiVat({
  k,
  costs,
  wykonaj,
  zapiszPole,
}: {
  k: ReturnType<typeof kosztorys>;
  costs: NonNullable<Projekt['costs']>;
  wykonaj: (op: Operacja) => boolean;
  zapiszPole: (op: Operacja) => string | null;
}) {
  return (
    <section aria-label="Stawki VAT" className="mt-4" data-testid="stawki-vat">
      <h3 className="text-sm font-semibold">Stawki VAT</h3>
      <p className="mb-1 text-xs text-tekst-slaby">
        Stawki wpisujesz sam (wpisane przez Ciebie mają pierwszeństwo); bez stawki pozycje liczą się
        w netto.
      </p>
      <ul className="flex flex-col gap-2">
        {KLUCZE_STAWEK_VAT.map((klucz) => {
          const s = k.pozycje.find((p) => p.stawka.klucz === klucz)?.stawka;
          const moja = wartoscRekordu(costs.vatRates, klucz);
          const nazwa = nazwaStawkiVat(klucz);
          const bp = moja ?? s?.bp ?? null;
          const zrodlo =
            moja !== undefined
              ? 'wpisana przez Ciebie'
              : s?.zrodlo === 'przepisy'
                ? 'z przepisów'
                : 'stawka VAT: wpisz z oferty lub faktury';
          return (
            <li
              key={klucz}
              className="flex flex-wrap items-end gap-2 [&_input]:max-sm:min-h-11"
              data-testid={`stawka-${klucz}`}
            >
              <PoleLiczbowe
                etykieta={`Stawka VAT (%): ${nazwa}`}
                wartosc={bp ?? 0}
                pusta={bp === null}
                formatuj={(v) => (bp === null ? '' : formatujStawke(v))}
                doEdycji={(v) => (bp === null ? '' : stawkaDoEdycji(v))}
                parsuj={parsujStawke}
                naZatwierdz={(v) => zapiszPole({ type: 'setVatRate', key: klucz, rate: v })}
              />
              <span className="text-xs text-tekst-slaby" data-testid="zrodlo-stawki">
                {zrodlo}
              </span>
              {moja !== undefined && (
                <Przycisk
                  rozmiar="xs"
                  className={DOTYK}
                  aria-label={`Usuń moją stawkę VAT: ${nazwa}`}
                  onClick={() => wykonaj({ type: 'setVatRate', key: klucz, rate: null })}
                >
                  Usuń moją stawkę
                </Przycisk>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function PozycjeWlasne({
  etapy,
  costs,
  wykonaj,
}: {
  etapy: { id: string; nazwa: string }[];
  costs: NonNullable<Projekt['costs']>;
  wykonaj: (op: Operacja) => boolean;
}) {
  const id = useId();
  const [nazwa, ustawNazwe] = useState('');
  const [etap, ustawEtap] = useState(etapy[0]?.id ?? '');
  const [jednostka, ustawJednostke] = useState<JednostkaCennika>('kpl');
  const [ilosc, ustawIlosc] = useState('1');
  const [cena, ustawCene] = useState('');
  const [zVat, ustawZVat] = useState(false);
  const [blad, ustawBlad] = useState<string | null>(null);
  const dodaj = () => {
    const q = parsujIlosc(ilosc, jednostka);
    const c = parsujKwote(cena);
    if (nazwa.trim() === '') return ustawBlad('Wpisz nazwę pozycji.');
    if (!q.ok) return ustawBlad(q.blad);
    if (!c.ok) return ustawBlad(c.blad);
    const ok = wykonaj({
      type: 'setCostItem',
      item: {
        id: noweIdPozycji(new Set(costs.items.map((x) => x.id))),
        name: nazwa.trim(),
        stageId: etap,
        unit: jednostka,
        quantity: q.wartosc,
        unitPrice: c.wartosc,
        includesVat: zVat,
      },
    });
    if (ok) {
      ustawBlad(null);
      ustawNazwe('');
      ustawCene('');
    }
  };
  return (
    <section aria-label="Pozycje własne" className="mt-4" data-testid="pozycje-wlasne">
      <h3 className="text-sm font-semibold">Pozycje własne</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {costs.items.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center justify-between gap-1">
            <span>
              {p.name} — {formatujMiare(MIARA_JEDNOSTKI[p.unit], p.quantity)},{' '}
              {formatujKwote(p.unitPrice)} {p.includesVat ? 'z VAT' : 'netto'}
            </span>
            <Przycisk
              rozmiar="xs"
              className={DOTYK}
              aria-label={`Usuń pozycję własną ${p.name}`}
              onClick={() => wykonaj({ type: 'removeCostItem', itemId: p.id })}
            >
              Usuń
            </Przycisk>
          </li>
        ))}
      </ul>
      <form
        aria-label="Nowa pozycja własna"
        className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          dodaj();
        }}
      >
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-nazwa`} className="text-xs text-tekst-slaby">
            Nazwa pozycji własnej
          </label>
          <input
            id={`${id}-nazwa`}
            value={nazwa}
            maxLength={120}
            className={POLE}
            onChange={(e) => ustawNazwe(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-etap`} className="text-xs text-tekst-slaby">
            Etap pozycji własnej
          </label>
          <select
            id={`${id}-etap`}
            value={etap}
            className={POLE}
            onChange={(e) => ustawEtap(e.target.value)}
          >
            {etapy.map((e) => (
              <option key={e.id} value={e.id}>
                {e.nazwa}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-jedn`} className="text-xs text-tekst-slaby">
            Jednostka pozycji własnej
          </label>
          <select
            id={`${id}-jedn`}
            value={jednostka}
            className={POLE}
            onChange={(e) => ustawJednostke(e.target.value as JednostkaCennika)}
          >
            {JEDNOSTKI_CENNIKA.map((j) => (
              <option key={j} value={j}>
                {NAZWA_JEDNOSTKI[j]}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-ilosc`} className="text-xs text-tekst-slaby">
            Ilość pozycji własnej
          </label>
          <input
            id={`${id}-ilosc`}
            value={ilosc}
            inputMode="decimal"
            className={POLE}
            onChange={(e) => ustawIlosc(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor={`${id}-cena`} className="text-xs text-tekst-slaby">
            Cena jednostkowa pozycji własnej (zł)
          </label>
          <input
            id={`${id}-cena`}
            value={cena}
            inputMode="decimal"
            className={POLE}
            onChange={(e) => ustawCene(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm max-sm:min-h-11">
          <input type="checkbox" checked={zVat} onChange={(e) => ustawZVat(e.target.checked)} />
          Cena z VAT
        </label>
        {blad && (
          <p role="alert" className="text-sm text-blad sm:col-span-2">
            {blad}
          </p>
        )}
        <div className="sm:col-span-2">
          <Przycisk type="submit" className={DOTYK}>
            Dodaj pozycję własną
          </Przycisk>
        </div>
      </form>
    </section>
  );
}

/** Założenia fundamentu („typowo — do ustalenia z projektantem”): z danych albo nadpisane w projekcie. */
function Fundament({
  dane,
  costs,
  wykonaj,
}: {
  dane: DaneKosztorysu;
  costs: NonNullable<Projekt['costs']>;
  wykonaj: (op: Operacja) => boolean;
}) {
  const z = zalozeniaZProjektu(dane.zalozenia, costs);
  const aktualne = {
    footingWidth: z.lawaSzerokoscMm,
    footingHeight: z.lawaWysokoscMm,
    wallHeight: z.scianaFundamentowaWysokoscMm,
  };
  const zapisz = (zmiana: Partial<typeof aktualne>): string | null =>
    wykonaj({ type: 'setFoundationAssumptions', foundation: { ...aktualne, ...zmiana } })
      ? null
      : 'Nie udało się zapisać założeń.';
  return (
    <section aria-label="Założenia fundamentu" className="mt-4" data-testid="zalozenia-fundamentu">
      <h3 className="text-sm font-semibold">Założenia fundamentu</h3>
      <p className="mb-1 text-xs text-tekst-slaby">
        Typowo — do ustalenia z projektantem ({dane.zalozenia.uwaga}). Zmiana przelicza fundament w
        kosztorysie.
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 [&_input]:max-sm:min-h-11">
        <PoleDlugosci
          etykieta="Szerokość ławy fundamentowej"
          wartosc={aktualne.footingWidth}
          naZatwierdz={(mm) => zapisz({ footingWidth: mm })}
        />
        <PoleDlugosci
          etykieta="Wysokość ławy fundamentowej"
          wartosc={aktualne.footingHeight}
          naZatwierdz={(mm) => zapisz({ footingHeight: mm })}
        />
        <PoleDlugosci
          etykieta="Wysokość ściany fundamentowej"
          wartosc={aktualne.wallHeight}
          naZatwierdz={(mm) => zapisz({ wallHeight: mm })}
        />
      </div>
      {costs.foundation && (
        <Przycisk
          rozmiar="xs"
          className={`mt-1 ${DOTYK}`}
          onClick={() => wykonaj({ type: 'setFoundationAssumptions', foundation: null })}
        >
          Przywróć założenia z danych
        </Przycisk>
      )}
    </section>
  );
}
