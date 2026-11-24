import {
  useDeferredValue,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  ocenUstawienie,
  propozycjeUstawienia,
  type OcenaUstawienia,
  type WynikPropozycji,
} from '@/gotowce/dopasowanie';
import { type OpisUkladu } from '@/gotowce/katalog';
import { operacjaWstawUklad, type UsuwaneZastapienia } from '@/projekt/przeksztalcenia';
import type { Dom, Projekt } from '@/projekt/schemat';
import type { Zestaw } from '@/reguly/schemat';
import {
  STAN_PODGLADU_POCZATKOWY,
  etykietaOceny,
  obrocOCwierc,
  odbijPodglad,
  przeksztalcenieStanu,
  stanZPrzeksztalcenia,
  type StanPodgladu,
} from '@/widok2d/podgladGotowca';
import { Przycisk } from '@/ui/Przycisk';
import { zMinusem } from '@/ui/minus';
import { formatujKat, formatujM, formatujMWDol } from '@/wspolne/jednostki';
import type { Wynik } from '@/wspolne/wynik';
import { ukladGotowca } from './daneGotowcow';
import type { GotowiecRzutu } from './gotoweUkladyUi';
import { opisBezDopisku, opisDomu } from './gotoweUkladyUi';
import { PlakietkaPrzykladowy } from './KartaUkladu';
import { useMagazyn, useProjekt } from './kontekst';
import type { Komunikat } from './plikProjektu';
import { Potwierdzenie } from './Potwierdzenie';
import { wstawGotowiec } from './wstawGotowiec';

/**
 * Ustawienie gotowego układu na działce (E14-02d): propozycje (≤ 4), podgląd na rzucie 2D
 * (przeciąganie, R, „Odbij”), panel oceny i „Wstaw” / „Zastąp dom”. Stan podglądu jest stanem
 * widoku (`useState`) — nie projektem; jedyną zmianą projektu jest jedna operacja po migawce.
 */

const DOTYK = 'max-sm:min-h-11';
/** Czas widoczności komunikatu „Wstawiono układ…” (E23-02b). */
const KOMUNIKAT_MS = 12000; // E23-22: dość długo, by zdążyć stuknąć „Cofnij wstawienie”
const STATUSY = {
  spelnia: ['✓', 'spełnia', 'text-sukces'],
  'nie-spelnia': ['✗', 'nie spełnia', 'text-blad'],
  'wymaga-sprawdzenia': ['!', 'wymaga sprawdzenia', 'text-ostrzezenie'],
  'brak-danych': ['?', 'brak danych', 'text-tekst-slaby'],
} as const;

type StatusSlowem = keyof typeof STATUSY;

function Status({ status }: { status: StatusSlowem }) {
  const [ikona, slowo, klasa] = STATUSY[status];
  return (
    <span className={`font-medium ${klasa}`}>
      <span aria-hidden="true">{ikona} </span>
      {slowo}
    </span>
  );
}

const procent = (setne: number): string =>
  `${Math.trunc(setne / 100)},${String(Math.abs(setne) % 100).padStart(2, '0')} %`;

const ETYKIETY_WSKAZNIKOW = {
  zabudowa: 'Powierzchnia zabudowy',
  'biologicznie-czynna': 'Powierzchnia biologicznie czynna',
  intensywnosc: 'Intensywność zabudowy',
  wysokosc: 'Wysokość',
  'kat-dachu': 'Kąt dachu',
  'linia-zabudowy': 'Linia zabudowy',
} as const;

function wartoscWskaznika(w: OcenaUstawienia['wskazniki'][number]): string {
  if (w.wartosc === null) return '—';
  if (w.jednostka === 'setne-procenta') return procent(w.wartosc);
  if (w.jednostka === 'mm') return formatujM(w.wartosc);
  return formatujKat(w.wartosc);
}

/** Dom w etykietach: wymiary i liczba kondygnacji (nie surowe id). */
const nazwaDomu = (d: Dom): string => `dom (${opisDomu(d)})`;

/** Pozycje potwierdzenia „Zastąp dom” — liczby usuwanych elementów z `operacjaWstawUklad`. */
export function pozycjeUsuwanych(id: string, u: UsuwaneZastapienia): string[] {
  return [
    `Dom „${id}” z całym wnętrzem`,
    `Ściany działowe: ${u.scianyDzialowe}`,
    `Okna i drzwi: ${u.otwory}`,
    `Pomieszczenia z nazwą: ${u.pokojeZNazwa} (nadpisań pomieszczeń: ${u.pokoje})`,
    `Schody: ${u.schody}`,
    `Meble: ${u.meble}`,
  ];
}

function PanelOceny({
  ocena,
  blad,
  projekt,
}: {
  ocena: OcenaUstawienia | null;
  blad: string | null;
  projekt: Projekt;
}) {
  if (blad) {
    return (
      <p role="alert" className="text-sm text-blad">
        Nie można ocenić tego ustawienia: {blad}
      </p>
    );
  }
  if (!ocena) return <p className="text-sm text-tekst-slaby">Ocena ustawienia…</p>;
  const etykieta = etykietaOceny(ocena);
  const drogaBok = projekt.site.road?.edge;
  const najmniejsze = new Map<number, number>();
  for (const o of ocena.odleglosci) {
    const stara = najmniejsze.get(o.bok);
    if (stara === undefined || o.odlegloscMm < stara) najmniejsze.set(o.bok, o.odlegloscMm);
  }
  const planWidoczny = [...ocena.linieZabudowy, ...ocena.wskazniki].filter(
    (w) => w.status !== 'brak-danych',
  );
  return (
    <div data-testid="ocena-ustawienia" className="flex flex-col gap-2 text-sm">
      <div aria-live="polite" className="flex flex-col gap-0.5">
        {etykieta.teksty.length > 0 ? (
          etykieta.teksty.map((t) => (
            <p key={t} className="font-medium text-blad">
              <span aria-hidden="true">✗ </span>
              {t}
            </p>
          ))
        ) : (
          <p className="font-medium text-sukces">
            <span aria-hidden="true">✓ </span>
            Mieści się w granicach działki i nie koliduje z innymi obiektami
          </p>
        )}
      </div>

      {najmniejsze.size > 0 && (
        <div>
          <h4 className="font-medium">Odległość od granicy działki</h4>
          <ul className="list-disc pl-5">
            {[...najmniejsze]
              .sort((a, b) => a[0] - b[0])
              .map(([bok, mm]) => (
                <li key={bok}>
                  Bok {bok + 1}
                  {bok === drogaBok ? ' (przy drodze)' : ''}: {zMinusem(formatujMWDol(mm))}
                </li>
              ))}
          </ul>
        </div>
      )}

      <div>
        <h4 className="font-medium">Plan miejscowy / WZ</h4>
        {planWidoczny.length === 0 ? (
          <p className="text-tekst-slaby">
            Brak danych planu — wpisz je w panelu „Plan miejscowy / WZ”, a pojawi się porównanie.
          </p>
        ) : (
          <ul className="list-disc pl-5">
            {planWidoczny.map((w, i) => (
              <li key={`${w.klucz}-${w.bok ?? ''}-${w.obiektId ?? ''}-${i}`}>
                {ETYKIETY_WSKAZNIKOW[w.klucz]}
                {w.bok !== undefined ? ` (bok ${w.bok + 1})` : ''}: {wartoscWskaznika(w)} —{' '}
                <Status status={w.status} />
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <h4 className="font-medium">Przepisy</h4>
        {ocena.reguly.liczbaRegul === 0 ? (
          <p className="text-tekst-slaby" data-testid="przepisy-w-przygotowaniu">
            Sprawdzanie przepisów jest w przygotowaniu. Poniżej same zmierzone odległości i
            wskaźniki z Twojego planu miejscowego. Wymagania potwierdzi projektant lub urząd —
            aplikacja nie potwierdza zgodności z przepisami.
          </p>
        ) : (
          ocena.reguly.komunikat && <p className="text-tekst-slaby">{ocena.reguly.komunikat}</p>
        )}
        {ocena.reguly.wyniki.length > 0 && (
          <ul className="list-disc pl-5">
            {ocena.reguly.wyniki.map((w, i) => (
              <li key={`${w.regulaId}-${w.obiektId ?? ''}-${w.element ?? ''}-${i}`}>
                {w.podstawa.nazwaReguly}
                {w.wartosc !== null ? `: ${formatujMWDol(w.wartosc)}` : ''}
                {w.wymagane !== null ? ` (wymagane ${formatujM(w.wymagane)})` : ''} —{' '}
                <Status status={w.status} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {ocena.ostrzezenia.length > 0 && (
        <div>
          <h4 className="font-medium">Uwagi</h4>
          <ul className="list-disc pl-5">
            {ocena.ostrzezenia.map((o, i) => (
              <li key={`${o.obiektId}-${i}`} className="text-ostrzezenie">
                {o.komunikat}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

const ROWNE = (a: StanPodgladu, b: StanPodgladu): boolean =>
  a.odbicie === b.odbicie &&
  a.obrot === b.obrot &&
  a.przesuniecie[0] === b.przesuniecie[0] &&
  a.przesuniecie[1] === b.przesuniecie[1];

function Ustaw({
  opis,
  uklad,
  zestaw,
  dzien,
  naPodglad,
  naKomunikat,
  naZamknij,
  naBlad,
  poWstawieniu,
  wstecz,
}: {
  opis: OpisUkladu;
  uklad: Projekt;
  zestaw: Zestaw | null;
  dzien: string;
  naPodglad: (g: GotowiecRzutu | null) => void;
  naKomunikat: (k: Komunikat) => void;
  naZamknij: () => void;
  naBlad: (komunikat: string | null) => void;
  poWstawieniu?: () => void;
  /** „Wstecz” w dolnym pasku, przed głównym przyciskiem (asystent). */
  wstecz?: () => void;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  const domy = projekt.objects.filter((o): o is Dom => o.type === 'house');
  const [zastap, ustawZastap] = useState<string | null>(null);
  const [poczatkowe] = useState(() => propozycjeUstawienia(projekt, uklad, zestaw, dzien));
  const [wynikProp, ustawWynikProp] = useState<WynikPropozycji>(poczatkowe);
  const [stan, ustawStan] = useState<StanPodgladu>(() => {
    const p = poczatkowe.propozycje[0];
    return p ? stanZPrzeksztalcenia(p.przeksztalcenie) : STAN_PODGLADU_POCZATKOWY;
  });
  const [potwierdzenie, ustawPotwierdzenie] = useState(false);
  const [zajety, ustawZajety] = useState(false);
  // Ocena liczona dla odroczonego stanu: przeciąganie nie blokuje się na każdym ruchu wskaźnika.
  const stanOceny = useDeferredValue(stan);
  const zastapienie = zastap !== null && domy.some((d) => d.id === zastap) ? zastap : null;

  const ocena = useMemo<Wynik<OcenaUstawienia, string> | null>(() => {
    const w = operacjaWstawUklad(
      uklad.objects,
      projekt.objects,
      przeksztalcenieStanu(stanOceny),
      zastapienie ?? undefined,
    );
    return w ? ocenUstawienie(projekt, w.op, zestaw, dzien) : null;
  }, [uklad, projekt, stanOceny, zastapienie, zestaw, dzien]);

  useEffect(() => {
    naPodglad({ uklad, stan, naStan: ustawStan, ocena: ocena?.ok ? ocena.wartosc : null });
  }, [naPodglad, uklad, stan, ocena]);
  useEffect(() => () => naPodglad(null), [naPodglad]);

  const propozycje = wynikProp.propozycje;
  const indeks = propozycje.findIndex((p) => ROWNE(stanZPrzeksztalcenia(p.przeksztalcenie), stan));
  const wybierz = (i: number) => {
    const p = propozycje[i];
    if (p) ustawStan(stanZPrzeksztalcenia(p.przeksztalcenie));
  };
  const przelicz = (odbicie: boolean, doZastapienia: string | null) =>
    propozycjeUstawienia(projekt, uklad, zestaw, dzien, {
      odbicie,
      ...(doZastapienia !== null ? { zastap: doZastapienia } : {}),
    });

  const zmienZastapienie = (id: string | null) => {
    ustawZastap(id);
    const wynik = przelicz(stan.odbicie, id);
    ustawWynikProp(wynik);
    const p = wynik.propozycje[0];
    if (p) ustawStan(stanZPrzeksztalcenia(p.przeksztalcenie));
  };

  const odbij = () => {
    const nowy = odbijPodglad(stan);
    ustawStan(nowy);
    ustawWynikProp(przelicz(nowy.odbicie, zastapienie));
  };

  const wykonaj = async () => {
    // Operacja z aktualnego projektu i stanu w chwili kliknięcia (ocena mogła się jeszcze liczyć).
    // Operację liczy `wstawGotowiec` z projektu bieżącego PO utworzeniu migawki.
    const przeksztalcenie = przeksztalcenieStanu(stan);
    ustawZajety(true);
    naBlad(null);
    const wynik = await wstawGotowiec(
      (biezacy) =>
        operacjaWstawUklad(
          uklad.objects,
          biezacy.objects,
          przeksztalcenie,
          zastapienie ?? undefined,
        )?.op ?? null,
      magazyn,
    );
    if (wynik.rodzaj === 'wstawiono') {
      const po = magazyn.getState().historia.projekt;
      naKomunikat({
        rodzaj: 'info',
        tresc: `${zastapienie ? 'Zastąpiono dom układem' : 'Wstawiono układ'} „${opis.nazwa}”.`,
        akcja: {
          etykieta: 'Cofnij wstawienie',
          // Tylko gdy od wstawienia nic się nie zmieniło — inaczej „Cofnij” cofnęłoby cudzą zmianę.
          wykonaj: () => {
            if (magazyn.getState().historia.projekt === po) magazyn.getState().cofnij();
          },
        },
        znikaPoMs: KOMUNIKAT_MS,
      });
      (poWstawieniu ?? naZamknij)();
      return;
    }
    ustawZajety(false);
    if (wynik.rodzaj === 'blad') naBlad(wynik.komunikat);
  };

  const usuwane =
    potwierdzenie && zastapienie
      ? operacjaWstawUklad(uklad.objects, projekt.objects, przeksztalcenieStanu(stan), zastapienie)
          ?.usuwane
      : null;
  const ocenaOk = ocena?.ok ? ocena.wartosc : null;
  const kolizja = (ocenaOk?.kolizje.length ?? 0) > 0;
  const pozaDzialka = ocenaOk !== null && !ocenaOk.miesciSie;
  const problemy = ocenaOk
    ? [
        ...etykietaOceny(ocenaOk).teksty,
        ...[...new Set(ocenaOk.kolizje.map((k) => k.idIstniejacego))].map(
          (id) => `Koliduje z istniejącym obiektem „${id}”`,
        ),
      ]
    : [];
  const domZastapienia = domy.find((d) => d.id === zastapienie);
  const mimoProblemow = kolizja
    ? pozaDzialka
      ? 'Wstaw mimo kolizji i poza działką'
      : 'Wstaw mimo kolizji'
    : pozaDzialka
      ? 'Wstaw poza działką'
      : null;
  const nazwaPrzyciskuGlownego = domZastapienia
    ? `Zastąp ${nazwaDomu(domZastapienia)}`
    : (mimoProblemow ?? 'Wstaw');
  const wymagaPotwierdzenia = zastapienie !== null || mimoProblemow !== null;
  const idGrupy = useId();

  return (
    <>
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">Propozycje ustawienia</h3>
        {propozycje.length > 0 ? (
          <>
            <div role="group" aria-label="Propozycje ustawienia" className="flex flex-col gap-1">
              {propozycje.map((p, i) => (
                <Przycisk
                  key={i}
                  aria-pressed={i === indeks}
                  className={`justify-start text-left ${DOTYK}`}
                  onClick={() => wybierz(i)}
                >
                  Propozycja {i + 1}: obrót {formatujKat(p.kat)}, najmniej{' '}
                  {formatujMWDol(p.najmniejszaOdlegloscMm)} od granicy
                </Przycisk>
              ))}
            </div>
            <div className="flex gap-1">
              <Przycisk
                className={DOTYK}
                onClick={() =>
                  wybierz((Math.max(indeks, 0) + propozycje.length - 1) % propozycje.length)
                }
              >
                Poprzednia propozycja
              </Przycisk>
              <Przycisk className={DOTYK} onClick={() => wybierz((indeks + 1) % propozycje.length)}>
                Następna propozycja
              </Przycisk>
            </div>
          </>
        ) : (
          <p role="note" data-testid="brak-propozycji" className="text-sm text-ostrzezenie">
            {wynikProp.powod ?? 'Nie znaleziono propozycji ustawienia.'} Przeciągnij układ na
            rzucie, aby ustawić go ręcznie.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <h3 className="font-medium">Podgląd na rzucie</h3>
        <p className="text-sm text-tekst-slaby">
          Przeciągnij układ na rzucie (krok 5 cm, Shift — 1 cm). Uchwyt nad układem obraca go co 15°
          (Shift — co 1°).
        </p>
        <div className="flex flex-wrap gap-1">
          <Przycisk
            className={DOTYK}
            title="Klawisz R"
            onClick={() => ustawStan(obrocOCwierc(stan))}
          >
            Obróć o 90° (R)
          </Przycisk>
          <Przycisk className={DOTYK} aria-pressed={stan.odbicie} onClick={odbij}>
            Odbij
          </Przycisk>
        </div>
      </div>

      {domy.length > 0 && (
        <fieldset className="flex flex-col gap-1 text-sm">
          <legend className="mb-1 font-medium">Istniejący dom</legend>
          <label className={`flex items-center gap-2 ${DOTYK}`}>
            <input
              type="radio"
              name={idGrupy}
              checked={zastapienie === null}
              onChange={() => zmienZastapienie(null)}
            />
            Dodaj obok istniejących obiektów
          </label>
          {domy.map((d) => (
            <label key={d.id} className={`flex items-center gap-2 ${DOTYK}`}>
              <input
                type="radio"
                name={idGrupy}
                checked={zastapienie === d.id}
                onChange={() => zmienZastapienie(d.id)}
              />
              Zastąp {nazwaDomu(d)} tym układem
            </label>
          ))}
        </fieldset>
      )}

      <div className="flex flex-col gap-1">
        <h3 className="font-medium">Ocena ustawienia</h3>
        <PanelOceny
          ocena={ocena?.ok ? ocena.wartosc : null}
          blad={ocena && !ocena.ok ? ocena.blad : null}
          projekt={projekt}
        />
      </div>

      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-obramowanie bg-powierzchnia px-4 py-2">
        {wstecz && (
          <Przycisk className={DOTYK} onClick={wstecz}>
            Wstecz
          </Przycisk>
        )}
        <Przycisk
          wariant="podstawowy"
          className={`${DOTYK}${wstecz ? ' ml-auto' : ''}`}
          disabled={zajety}
          onClick={() => (wymagaPotwierdzenia ? ustawPotwierdzenie(true) : void wykonaj())}
        >
          {nazwaPrzyciskuGlownego}
        </Przycisk>
        {!wstecz && (
          <span className="text-xs text-tekst-slaby">Jedno „Cofnij” cofa całe wstawienie.</span>
        )}
      </div>

      {potwierdzenie && wymagaPotwierdzenia && (!zastapienie || usuwane) && (
        <Potwierdzenie
          tytul={
            zastapienie
              ? `Zastąpić ${domZastapienia ? nazwaDomu(domZastapienia) : 'dom'}?`
              : kolizja
                ? 'Wstawić układ mimo kolizji?'
                : 'Wstawić układ poza działką?'
          }
          opis={
            zastapienie && usuwane
              ? 'Dom i jego wnętrze zostaną usunięte, a na ich miejsce trafi układ. Kopia projektu trafi do historii wersji; całość cofniesz jednym „Cofnij”. Usuwane elementy:'
              : 'Ustawienie ma problemy (poniżej). Kopia projektu trafi do historii wersji; całość cofniesz jednym „Cofnij”. Problemy:'
          }
          pozycje={[
            ...(zastapienie && usuwane ? pozycjeUsuwanych(zastapienie, usuwane) : []),
            ...(zastapienie && problemy.length > 0 ? ['Uwaga na ustawienie:'] : []),
            ...problemy,
          ]}
          zatwierdz={zastapienie ? 'Zastąp dom' : (mimoProblemow ?? 'Wstaw')}
          naAnuluj={() => ustawPotwierdzenie(false)}
          naZgode={() => {
            ustawPotwierdzenie(false);
            void wykonaj();
          }}
        />
      )}
    </>
  );
}

/** Wczytuje układ i pokazuje ustawienie; nagłówek z powrotem do listy i zamknięciem. */
export function UstawienieGotowca({
  opis,
  zestaw,
  dzien,
  naPodglad,
  naKomunikat,
  naZamknij,
  naWstecz,
  etykietaWstecz = 'Wróć do listy',
  wstawPrzyciskWstecz = false,
  poWstawieniu,
}: {
  opis: OpisUkladu;
  zestaw: Zestaw | null;
  dzien: string;
  naPodglad: (g: GotowiecRzutu | null) => void;
  naKomunikat: (k: Komunikat) => void;
  naZamknij: () => void;
  naWstecz: () => void;
  /** Podpis przycisku powrotu (z kreatora: „Wróć do propozycji”). */
  etykietaWstecz?: string;
  /** Asystent (E23-02b): „Wstecz” w dolnym pasku z głównym przyciskiem (jedna kolejność we wszystkich krokach), bez „Zamknij”. */
  wstawPrzyciskWstecz?: boolean;
  /** Po udanym wstawieniu zamiast `naZamknij` (asystent przechodzi do podsumowania). */
  poWstawieniu?: () => void;
}) {
  const [wczytany, ustawWczytany] = useState<{
    klucz: string;
    wynik: Wynik<Projekt, string>;
  } | null>(null);
  const [proba, ustawProbe] = useState(0);
  const [blad, ustawBlad] = useState<string | null>(null);
  const naglowek = useRef<HTMLHeadingElement>(null);
  const idTytulu = useId();
  const klucz = `${opis.id}#${proba}`;
  const uklad = wczytany?.klucz === klucz ? wczytany.wynik : null;

  useEffect(() => {
    let zywy = true;
    void ukladGotowca(opis.id).then((wynik) => zywy && ustawWczytany({ klucz, wynik }));
    return () => {
      zywy = false;
    };
  }, [opis.id, klucz]);
  useEffect(() => {
    naglowek.current?.focus();
  }, []);

  let tresc: ReactNode;
  if (uklad === null) {
    tresc = <p aria-live="polite">Wczytywanie układu…</p>;
  } else if (!uklad.ok) {
    tresc = (
      <div role="alert" className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-sm">
        <p>{uklad.blad}</p>
        <Przycisk className={`mt-2 ${DOTYK}`} onClick={() => ustawProbe((p) => p + 1)}>
          Spróbuj ponownie
        </Przycisk>
      </div>
    );
  } else {
    tresc = (
      <Ustaw
        opis={opis}
        uklad={uklad.wartosc}
        zestaw={zestaw}
        dzien={dzien}
        naPodglad={naPodglad}
        naKomunikat={naKomunikat}
        naZamknij={naZamknij}
        naBlad={ustawBlad}
        poWstawieniu={poWstawieniu}
        {...(wstawPrzyciskWstecz ? { wstecz: naWstecz } : {})}
      />
    );
  }

  return (
    <section
      aria-labelledby={idTytulu}
      data-testid="ustawienie-gotowca"
      className="karta flex flex-col gap-3 p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !(e.target instanceof HTMLSelectElement)) {
          e.stopPropagation();
          naWstecz();
        }
      }}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2
          id={idTytulu}
          ref={naglowek}
          tabIndex={-1}
          className="min-w-0 font-semibold outline-none"
        >
          Ustaw na działce: {opis.nazwa}
        </h2>
        <div className="flex gap-1">
          {!wstawPrzyciskWstecz && (
            <Przycisk className={DOTYK} onClick={naWstecz}>
              {etykietaWstecz}
            </Przycisk>
          )}
          <Przycisk className={DOTYK} onClick={naZamknij}>
            Zamknij
          </Przycisk>
        </div>
      </div>
      <p className="text-sm">{opisBezDopisku(opis)}</p>
      <PlakietkaPrzykladowy />
      {blad && (
        <p
          role="alert"
          className="rounded-karta border border-blad-obw bg-blad-tlo p-2 text-sm text-blad"
        >
          {blad}
        </p>
      )}
      {tresc}
    </section>
  );
}
