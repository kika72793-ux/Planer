import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import {
  MAKS_OPERACJI_ZBIORCZEJ,
  type Obiekt,
  type Operacja,
  type Projekt,
} from '@/projekt/schemat';
import { Rzut } from '@/widok2d/Rzut';
import { Widok3D, przedladujScene3D } from './Widok3D';
import { Ikona, type NazwaIkony } from '@/ui/Ikona';
import { Rozdzielacz, SZEROKOSC_CHWYTU } from '@/ui/Rozdzielacz';
import {
  KLASY_GRUPY_SEGMENTOW,
  KLASY_SEGMENTU,
  Przycisk,
  type WlasciwosciPrzycisku,
} from '@/ui/Przycisk';
import {
  pamiecPreferencji,
  wczytajPreferencje,
  zapiszPreferencje,
  type WidokGlowny,
} from './preferencje';
import { obwiednia, pole } from '@/geometria/wielokat';
import { formatujPole } from '@/wspolne/jednostki';
import {
  listaMigawek,
  utworzMigawke,
  wczytajMigawke,
  type OpisMigawki,
  type PowodMigawki,
} from '@/zapis/autozapis';
import { MAKS_ROZMIAR_PLIKU, nazwaPliku, serializuj, wczytajTekst } from '@/zapis/plik';
import type { StatusAutozapisu } from './autozapis';
import { opisBledu } from './bledy';
import { useMagazyn, useProjekt } from './kontekst';
import { PanelDzialki } from './PanelDzialki';
import { usePodklady } from './usePodklady';
import { ListaObiektow, najblizszyBok, PanelObiektu } from './PanelObiektu';
import { noweIdWymiaru, PanelWymiarow } from './PanelWymiarow';
import { Paleta, PomocSkrotow } from './Paleta';
import {
  operacjaUsunWiele,
  operacjaWklej,
  operacjaZPalety,
  PRZESUNIECIE_WKLEJENIA,
} from '@/projekt/schowek';
import type { TypObiektu } from '@/projekt/obiekty';
import type { Punkt } from '@/geometria/odcinki';
import { operacjaDodajOtwor, type RodzajOtworu } from '@/projekt/otwory';
import { jestBudynkiem } from '@/projekt/obiekty';
import type { OcenaProjektu } from '@/reguly/ocena';
import { utworzMagazynOceny } from './ocenaNaZywo';
import {
  BladDoczytania,
  Doczytywane,
  Leniwie,
  panelEksportuPdf,
  panelListyKontrolnej,
  panelPlanuMiejscowego,
  panelZgodnosci,
  useGotowe,
  useSilnik,
} from './Leniwe';
import { dzisiaj } from './dzien';
import { useOnline } from './siec';
import { odswiezNaNowaWersje, useNowaWersja } from './sw';
import { PanelRysowania, trybRysowania, type StanRysowania } from './PanelRysowania';
import { PrzelacznikMotywu } from './PrzelacznikMotywu';

interface Komunikat {
  rodzaj: 'info' | 'blad';
  tresc: string;
  szczegoly?: string[];
}

const OPIS_POWODU: Record<PowodMigawki, string> = {
  reczna: 'zapisana ręcznie',
  okresowa: 'automatyczna',
  'przed-wczytaniem': 'przed otwarciem pliku',
  'przed-przywroceniem': 'przed przywróceniem wersji',
  'przed-migracja': 'sprzed aktualizacji aplikacji',
  'przed-importem': 'przed importem działki',
  'przed-rysowaniem-granicy': 'przed narysowaniem nowej granicy',
  'uszkodzony-autozapis': 'uszkodzony autozapis',
  'konflikt-kart': 'z innej karty przeglądarki',
};

/** Największa operacja zbiorcza (`batch`) — jak w schemacie projektu (ADR-019). */

const DOPISEK_KOPII = {
  'z-kopia': ' Poprzedni stan jest w historii wersji.',
  'bez-kopii': '',
} as const;

function pobierzPlik(projekt: Projekt) {
  const url = URL.createObjectURL(new Blob([serializuj(projekt)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nazwaPliku(projekt);
  a.click();
  URL.revokeObjectURL(url);
}

function czyPoleTekstowe(cel: EventTarget | null): boolean {
  return (
    cel instanceof HTMLElement &&
    (cel.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(cel.tagName))
  );
}

/**
 * Przycisk paska górnego: ikona i tekst; na wąskim ekranie (poniżej `sm`) tylko ikona — nazwa
 * dostępna zostaje w tekście dla czytników ekranu (`sr-only`), więc jest taka sama w obu układach.
 */
function PrzyciskPaska({
  ikona,
  children,
  ...props
}: WlasciwosciPrzycisku & { ikona: NazwaIkony }) {
  return (
    <Przycisk rozmiar="pasek" {...props}>
      <Ikona nazwa={ikona} className="shrink-0" />
      <span className="sr-only sm:not-sr-only">{children}</span>
    </Przycisk>
  );
}

// E8-02: panel podkładów jest leniwy (poza pakietem startowym).
const PanelPodkladu = lazy(() => import('./PanelPodkladu'));

const SZEROKI_EKRAN = '(min-width: 1024px)';
const naZmianeEkranu = (cb: () => void) => {
  const m = window.matchMedia(SZEROKI_EKRAN);
  m.addEventListener('change', cb);
  return () => m.removeEventListener('change', cb);
};
const czySzerokiEkran = () => window.matchMedia(SZEROKI_EKRAN).matches;

/**
 * „Offline” i „Nowa wersja” (E5-03): region aria-live stale w DOM (ogłaszany przez czytniki),
 * bez role=status — stopka ma już jeden status (autozapis), na który wskazują testy i czytniki.
 */
function StanSieci() {
  const online = useOnline();
  const nowa = useNowaWersja();
  return (
    <span
      aria-live="polite"
      data-testid="stan-sieci"
      className="flex flex-wrap gap-x-3 text-ostrzezenie"
    >
      {!online && <span>Offline — zapis lokalny działa, wyszukiwanie działki wymaga sieci</span>}
      {nowa && (
        <span>
          Nowa wersja —{' '}
          <button type="button" className="underline" onClick={odswiezNaNowaWersje}>
            odśwież
          </button>
        </span>
      )}
    </span>
  );
}

function StatusZapisu({ status }: { status: StoreApi<StatusAutozapisu> }) {
  const s = useStore(status);
  const tekst = {
    zapisano: 'Zapisano w przeglądarce',
    oczekuje: 'Zapisywanie…',
    blad: `Autozapis nie działa: ${'komunikat' in s ? s.komunikat : ''}`,
    wylaczony: `Autozapis ${'komunikat' in s ? s.komunikat : ''}`,
    konflikt: `Zapisano; ${'komunikat' in s ? s.komunikat : ''}`,
  }[s.stan];
  return (
    <span
      role="status"
      className={
        s.stan === 'blad' || s.stan === 'wylaczony'
          ? 'text-blad'
          : s.stan === 'konflikt'
            ? 'text-ostrzezenie'
            : 'text-tekst-slaby'
      }
    >
      {tekst}
    </span>
  );
}

function HistoriaWersji({
  naPrzywroc,
  naZamknij,
}: {
  naPrzywroc: (id: string) => void;
  naZamknij: () => void;
}) {
  const [migawki, ustawMigawki] = useState<OpisMigawki[] | string | null>(null);
  useEffect(() => {
    void listaMigawek().then((w) => ustawMigawki(w.ok ? w.wartosc : w.blad));
  }, []);
  return (
    <section
      aria-label="Historia wersji"
      className="rounded-karta border border-obramowanie bg-powierzchnia p-4 shadow-karta"
    >
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">Historia wersji</h2>
        <Przycisk onClick={naZamknij}>Zamknij</Przycisk>
      </div>
      {migawki === null && <p className="text-tekst-slaby">Wczytywanie…</p>}
      {typeof migawki === 'string' && <p className="text-blad">{migawki}</p>}
      {Array.isArray(migawki) && migawki.length === 0 && (
        <p className="text-tekst-slaby">Brak zapisanych wersji.</p>
      )}
      {Array.isArray(migawki) && migawki.length > 0 && (
        <ul className="divide-y divide-obramowanie">
          {migawki.map((m) => (
            <li key={m.id} className="flex items-center justify-between gap-2 py-2">
              <span>
                {new Date(m.zapisano).toLocaleString('pl-PL')} —{' '}
                <span className="text-tekst-slaby">{OPIS_POWODU[m.powod]}</span>
              </span>
              <Przycisk onClick={() => naPrzywroc(m.id)}>Przywróć</Przycisk>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function App({
  komunikatStartowy,
  statusAutozapisu,
}: {
  komunikatStartowy: string | null;
  statusAutozapisu: StoreApi<StatusAutozapisu>;
}) {
  const magazyn = useMagazyn();
  const projekt = useProjekt((s) => s.historia.projekt);
  // Silnik oceny i zestaw przepisów doczytują się po pierwszym rysunku; strefy pojawiają się potem.
  const doczytaj = useGotowe();
  const { silnik, blad: bladSilnika, ponow: ponowSilnik } = useSilnik(doczytaj);
  const zestaw = useMemo(() => silnik?.zestawAplikacji() ?? null, [silnik]);
  const [dzien, ustawDzien] = useState(dzisiaj);
  useEffect(() => {
    // Dzień oceny odświeżany raz na minutę (aplikacja może działać przez północ).
    const t = setInterval(() => ustawDzien(dzisiaj()), 60_000);
    return () => clearInterval(t);
  }, []);
  const szerokosci = useMemo(
    () => (silnik && zestaw ? silnik.szerokosciStref(zestaw, dzien) : []),
    [silnik, zestaw, dzien],
  );
  // Ocena zatwierdzonego projektu — raz na referencję projektu (projekt jest niezmienny).
  const ocena = useMemo<OcenaProjektu | null>(
    () => (silnik && zestaw ? silnik.ocenProjekt(projekt, zestaw, dzien) : null),
    [silnik, projekt, zestaw, dzien],
  );
  const oceniaj = useCallback(
    (objects: readonly Obiekt[]) => {
      if (!silnik || !zestaw) throw new Error('Silnik oceny nie jest jeszcze wczytany.');
      return silnik.ocenProjekt({ ...projekt, objects: [...objects] }, zestaw, dzien);
    },
    [silnik, projekt, zestaw, dzien],
  );
  const [magazynOceny] = useState(utworzMagazynOceny);
  const zgodnosc = useMemo(
    () => (ocena ? { szerokosci, ocena, oceniaj, naPodglad: magazynOceny.ustaw } : undefined),
    [szerokosci, ocena, oceniaj, magazynOceny],
  );
  const moznaCofnac = useProjekt((s) => s.historia.cofnij.length > 0);
  const moznaPonowic = useProjekt((s) => s.historia.ponow.length > 0);
  const ostatniBlad = useProjekt((s) => s.ostatniBlad);
  const numerWczytania = useProjekt((s) => s.numerWczytania);
  const [komunikat, ustawKomunikat] = useState<Komunikat | null>(
    komunikatStartowy ? { rodzaj: 'info', tresc: komunikatStartowy } : null,
  );
  const [historiaOtwarta, ustawHistorieOtwarta] = useState(false);
  const [eksportOtwarty, ustawEksportOtwarty] = useState(false);
  /** Pomoc: skróty klawiaturowe (E2-09). */
  const [pomocOtwarta, ustawPomocOtwarta] = useState(false);
  const idPomocy = useId();
  const przyciskSkrotow = useRef<HTMLButtonElement>(null);
  const przyciskEksportu = useRef<HTMLButtonElement>(null);
  /** Tryb „Zaznacz wiele” (telefon bez Shifta): dotknięcie obiektu dokłada go do zaznaczenia albo zdejmuje. */
  const [trybWielu, ustawTrybWielu] = useState(false);
  const [rysowanie, ustawRysowanie] = useState<StanRysowania | null>(null);
  /** Arkusz panelu na telefonie (na komputerze panel jest zawsze widoczny obok rzutu). */
  const [panelOtwarty, ustawPanelOtwarty] = useState(true);
  // Widok to stan interfejsu, nie projektu (ADR-021). Scenę montujemy przy pierwszym wyborze 3D;
  // rzut 2D zostaje zamontowany (ukryty), żeby nie tracił powiększenia.
  // Zapamiętany widok i proporcje (ADR-026) czytamy raz, przy montażu.
  const [preferencje] = useState(() => wczytajPreferencje());
  const [widok, ustawWidok] = useState<WidokGlowny>(preferencje.widok);
  const [podzial, ustawPodzial] = useState(preferencje.podzial);
  const [byl3d, ustawByl3d] = useState(preferencje.widok !== '2d');
  const sekcjaRzutu = useRef<HTMLElement>(null);
  const sekcjaSceny = useRef<HTMLDivElement>(null);
  const szeroki = useSyncExternalStore(naZmianeEkranu, czySzerokiEkran);
  const widokEfektywny: WidokGlowny = widok === '2d+3d' && !szeroki ? '3d' : widok;
  const wybierzWidok = (w: WidokGlowny) => {
    ustawWidok(w);
    zapiszPreferencje(pamiecPreferencji(), { widok: w });
    if (w !== '2d') ustawByl3d(true);
  };
  const podzielony = widokEfektywny === '2d+3d';
  const zakresRozdzielacza = () => {
    const r = sekcjaRzutu.current?.getBoundingClientRect();
    const s = sekcjaSceny.current?.getBoundingClientRect();
    return r && s ? { lewa: r.left, prawa: s.right - SZEROKOSC_CHWYTU } : null;
  };
  const wyborPliku = useRef<HTMLInputElement>(null);
  /**
   * Zaznaczone obiekty (E2-04, E2-09) z numerem wczytania projektu; ostatni na liście jest
   * „główny” (jego panel jest pokazywany, jego przeciąga się na rzucie). Zaznaczenie znika,
   * gdy obiekt zniknął (cofnięcie dodania, usunięcie) — i nie wraca samo po „ponów” — albo gdy
   * wczytano inny projekt (nie przechodzi na obiekt o tym samym id z innego pliku).
   */
  const [zaznaczenie, ustawZaznaczenie] = useState<{ ids: string[]; wczytanie: number } | null>(
    null,
  );
  const zaznaczone =
    zaznaczenie?.wczytanie === numerWczytania
      ? zaznaczenie.ids.flatMap((id) => projekt.objects.filter((o) => o.id === id))
      : [];
  const zaznaczony = zaznaczone.at(-1) ?? null;
  // Korekta stanu w trakcie renderu (wzorzec Reacta „adjusting state when a prop changes”).
  if (zaznaczenie && zaznaczone.length !== zaznaczenie.ids.length) {
    ustawZaznaczenie(
      zaznaczone.length > 0 ? { ...zaznaczenie, ids: zaznaczone.map((o) => o.id) } : null,
    );
  }
  /** Schowek (E2-09): kopie obiektów i liczba wklejeń (każde kolejne przesunięte dalej). */
  const [schowek, ustawSchowek] = useState<{ obiekty: Obiekt[]; wklejen: number } | null>(null);
  /** Łańcuch wymiarów zaznaczonego obiektu i tryb dodawania wymiaru ręcznego (E2-07). */
  const [lancuch, ustawLancuch] = useState(false);
  const podkladyLokalne = usePodklady(doczytaj); // E8-02
  const [dodawanieWymiaru, ustawDodawanieWymiaru] = useState(false);
  /** Dodawanie okna/drzwi kliknięciem w ścianę zaznaczonego budynku (E2-08). */
  const [dodawanieOtworu, ustawDodawanieOtworu] = useState<RodzajOtworu | null>(null);
  // Tryby klikania na rzucie wykluczają się — włączenie jednego wyłącza drugi.
  const wlaczDodawanieWymiaru = (wl: boolean) => {
    ustawDodawanieWymiaru(wl);
    if (wl) ustawDodawanieOtworu(null);
  };
  const wlaczDodawanieOtworu = (r: RodzajOtworu | null) => {
    ustawDodawanieOtworu(r);
    if (r) ustawDodawanieWymiaru(false);
  };
  // Zaznaczony obiekt zniknął (cofnięcie, usunięcie) — tryb dodawania otworu też się kończy.
  if (!zaznaczony && dodawanieOtworu) ustawDodawanieOtworu(null);
  /** Bok granicy w polu „odległość od granicy” (null — najbliższy zaznaczonemu obiektowi). */
  const [bokOdleglosci, ustawBokOdleglosci] = useState<number | null>(null);
  const bok =
    zaznaczony === null
      ? null
      : bokOdleglosci !== null && bokOdleglosci < projekt.site.boundary.length
        ? bokOdleglosci
        : najblizszyBok(zaznaczony, projekt.site.boundary);
  /** Ustawia zaznaczenie; zmiana głównego obiektu kończy tryby dotyczące jednego obiektu. */
  const ustawIds = (ids: string[]) => {
    if ((ids.at(-1) ?? null) !== (zaznaczony?.id ?? null)) {
      ustawBokOdleglosci(null);
      // Tryb dodawania otworu dotyczy jednego budynku — przy zmianie zaznaczenia się kończy.
      ustawDodawanieOtworu(null);
    }
    ustawZaznaczenie(ids.length > 0 ? { ids, wczytanie: numerWczytania } : null);
  };
  /**
   * Zaznacza obiekt; `przelacz` (Shift/Ctrl, tryb „Zaznacz wiele”) dodaje go do zaznaczenia
   * albo z niego usuwa. Puste miejsce w trybie wielokrotnym niczego nie zmienia.
   */
  const zaznacz = (id: string | null, przelacz = false) => {
    const wiele = przelacz || trybWielu;
    if (id === null && wiele) return;
    if (id !== null && wiele) {
      const biezace = zaznaczone.map((o) => o.id);
      ustawIds(biezace.includes(id) ? biezace.filter((x) => x !== id) : [...biezace, id]);
    } else {
      ustawIds(id ? [id] : []);
    }
    // Na telefonie zaznaczenie otwiera arkusz z panelem obiektu (w trybie wielokrotnym nie —
    // zasłaniałby rzut przy kolejnych dotknięciach).
    if (id && !trybWielu) ustawPanelOtwarty(true);
  };
  const zaznaczWiele = ustawIds;

  /**
   * Zbiorcza zmiana projektu; odrzucenie (także zbyt duża operacja) pokazuje powód w panelu,
   * jak w polach wymiarów.
   */
  const wykonajZbiorczo = (op: Operacja): boolean => {
    const blad = (tresc: string) => {
      ustawKomunikat({ rodzaj: 'blad', tresc });
      ustawPanelOtwarty(true);
      return false;
    };
    if (op.type === 'batch' && op.ops.length > MAKS_OPERACJI_ZBIORCZEJ) {
      return blad(
        `Za dużo obiektów naraz (${op.ops.length}); jedna zmiana obejmuje najwyżej ${MAKS_OPERACJI_ZBIORCZEJ}. Zaznacz mniej obiektów.`,
      );
    }
    const wynik = magazyn.getState().sprobuj(op);
    if (!wynik.ok) return blad(`Nie wykonano zmiany: ${opisBledu(wynik.blad)}`);
    ustawKomunikat((k) => (k?.rodzaj === 'blad' ? null : k));
    return true;
  };

  /** Kopiuj, wklej, powiel, usuń zaznaczone — każda zbiorcza zmiana jedną operacją. */
  const kopiuj = () => {
    if (zaznaczone.length > 0) ustawSchowek({ obiekty: structuredClone(zaznaczone), wklejen: 0 });
  };
  const wklej = (z: { obiekty: Obiekt[]; wklejen: number } | null = schowek) => {
    if (!z) return;
    const n = z.wklejen + 1;
    const wynik = operacjaWklej(z.obiekty, projekt.objects, [
      PRZESUNIECIE_WKLEJENIA[0] * n,
      PRZESUNIECIE_WKLEJENIA[1] * n,
    ]);
    if (wynik && wykonajZbiorczo(wynik.op)) {
      ustawSchowek({ ...z, wklejen: n });
      zaznaczWiele(wynik.ids);
    }
  };
  const powiel = () => {
    if (zaznaczone.length === 0) return;
    const wynik = operacjaWklej(zaznaczone, projekt.objects);
    if (wynik && wykonajZbiorczo(wynik.op)) zaznaczWiele(wynik.ids);
  };
  const usunZaznaczone = () => {
    const op = operacjaUsunWiele(zaznaczone.map((o) => o.id));
    if (op && wykonajZbiorczo(op)) ustawZaznaczenie(null);
  };
  /** Dodanie z palety: kliknięcie — środek działki, przeciągnięcie — miejsce upuszczenia. */
  const dodajZPalety = (typ: TypObiektu, srodek?: Punkt) => {
    const o = obwiednia(projekt.site.boundary);
    const punkt: Punkt = srodek ?? [(o.min[0] + o.max[0]) / 2, (o.min[1] + o.max[1]) / 2];
    const { op, id } = operacjaZPalety(projekt.objects, typ, punkt);
    if (magazyn.getState().wykonaj(op)) zaznacz(id);
  };
  // Skróty czytają bieżący stan przez ref (obsługa klawiszy rejestrowana raz na zmianę trybu).
  const akcje = useRef({ kopiuj, wklej, powiel, usunZaznaczone, zaznaczWszystko: () => {} });
  useEffect(() => {
    akcje.current = {
      kopiuj,
      wklej: () => wklej(),
      powiel,
      usunZaznaczone,
      zaznaczWszystko: () => zaznaczWiele(projekt.objects.map((o) => o.id)),
    };
  });

  const rysuje = rysowanie !== null;
  const cosZaznaczone = zaznaczony !== null;
  const dodajeWymiar = dodawanieWymiaru || dodawanieOtworu !== null;
  useEffect(() => {
    const naKlawisz = (e: KeyboardEvent) => {
      if (czyPoleTekstowe(e.target)) return;
      // Okno modalne (potwierdzenie) wstrzymuje skróty — działają dopiero po jego zamknięciu.
      if (document.querySelector('[role="alertdialog"]')) return;
      const klawisz = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (rysuje) {
        // W trybie rysowania: Escape anuluje, Ctrl+Z cofa narożnik, a ponawianie zmian
        // projektu jest wstrzymane — granica nie zmienia się pod rysunkiem.
        if (klawisz === 'escape') ustawRysowanie(null);
        else if (ctrl && klawisz === 'z' && !e.shiftKey)
          ustawRysowanie((s) => s && { ...s, punkty: s.punkty.slice(0, -1) });
        else if (!(ctrl && (klawisz === 'z' || klawisz === 'y'))) return;
        e.preventDefault();
        return;
      }
      if (klawisz === 'escape' && dodajeWymiar) {
        ustawDodawanieWymiaru(false);
        ustawDodawanieOtworu(null);
        e.preventDefault();
        return;
      }
      if (klawisz === 'escape' && cosZaznaczone) {
        ustawZaznaczenie(null);
        e.preventDefault();
        return;
      }
      if ((klawisz === 'delete' || klawisz === 'backspace') && cosZaznaczone) {
        akcje.current.usunZaznaczone();
        e.preventDefault();
        return;
      }
      if (!ctrl) return;
      // Zaznaczony tekst na stronie: Ctrl+C kopiuje go zwyczajnie (nie obiekty).
      if (klawisz === 'c' && window.getSelection()?.toString()) return;
      if (klawisz === 'c' && cosZaznaczone) akcje.current.kopiuj();
      else if (klawisz === 'v') akcje.current.wklej();
      else if (klawisz === 'd' && cosZaznaczone) akcje.current.powiel();
      else if (klawisz === 'a') akcje.current.zaznaczWszystko();
      else if (klawisz === 'z' && !e.shiftKey) magazyn.getState().cofnij();
      else if ((klawisz === 'z' && e.shiftKey) || klawisz === 'y') magazyn.getState().ponow();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', naKlawisz);
    return () => window.removeEventListener('keydown', naKlawisz);
  }, [magazyn, rysuje, cosZaznaczone, dodajeWymiar]);

  /**
   * Podmienia projekt, zostawiając kopię obecnego w historii wersji. Gdy kopii nie da się
   * zrobić (np. pamięć przeglądarki niedostępna), pyta o zgodę — bez niej nic nie zmienia.
   */
  const podmien = async (
    nowy: Projekt,
    powod: PowodMigawki,
  ): Promise<'z-kopia' | 'bez-kopii' | 'anulowano'> => {
    const obecny = magazyn.getState().historia.projekt;
    const kopia = await utworzMigawke(obecny, powod);
    if (
      !kopia.ok &&
      !window.confirm(
        `Nie udało się zachować kopii obecnego projektu (${kopia.blad}).\n\n` +
          'Jeśli chcesz go zachować, anuluj i użyj „Zapisz plik”. Kontynuować i zastąpić projekt?',
      )
    ) {
      return 'anulowano';
    }
    magazyn.getState().wczytaj(nowy);
    return kopia.ok ? 'z-kopia' : 'bez-kopii';
  };

  const otworzPlik = async (plik: File) => {
    if (plik.size > MAKS_ROZMIAR_PLIKU) {
      ustawKomunikat({ rodzaj: 'blad', tresc: 'Plik jest za duży, by był projektem działki' });
      return;
    }
    let tekst: string;
    try {
      tekst = await plik.text();
    } catch (e) {
      ustawKomunikat({
        rodzaj: 'blad',
        tresc: `Nie udało się odczytać pliku ${plik.name}`,
        szczegoly: [e instanceof Error ? e.message : String(e)],
      });
      return;
    }
    const wynik = wczytajTekst(tekst);
    if (!wynik.ok) {
      ustawKomunikat({
        rodzaj: 'blad',
        tresc: wynik.blad.komunikat,
        szczegoly: wynik.blad.szczegoly,
      });
      return;
    }
    if (wynik.wartosc.migracje.length > 0) await utworzMigawke(tekst, 'przed-migracja');
    const podmiana = await podmien(wynik.wartosc.projekt, 'przed-wczytaniem');
    if (podmiana === 'anulowano') return;
    ustawKomunikat({
      rodzaj: 'info',
      tresc: `Otwarto plik ${plik.name}.${DOPISEK_KOPII[podmiana]}`,
    });
  };

  const przywroc = async (id: string) => {
    const wynik = await wczytajMigawke(id);
    if (!wynik.ok) {
      ustawKomunikat({ rodzaj: 'blad', tresc: wynik.blad });
      return;
    }
    const podmiana = await podmien(wynik.wartosc.projekt, 'przed-przywroceniem');
    if (podmiana === 'anulowano') return;
    ustawHistorieOtwarta(false);
    ustawKomunikat({ rodzaj: 'info', tresc: `Przywrócono wersję.${DOPISEK_KOPII[podmiana]}` });
  };

  return (
    <div className="flex h-full flex-col bg-tlo text-tekst">
      <a
        href="#panel"
        // Na telefonie panel może być zwinięty — link najpierw go rozwija (5. recenzja, D7).
        onClick={() => ustawPanelOtwarty(true)}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:rounded-przycisk focus:bg-powierzchnia focus:px-3 focus:py-2 focus:shadow-wyskakujace"
      >
        Przejdź do panelu
      </a>
      <header className="flex flex-wrap items-center gap-2 border-b border-obramowanie bg-powierzchnia px-3 py-2 sm:px-4">
        <h1 className="mr-auto text-base font-semibold sm:text-lg">Planer Działki</h1>
        <div role="group" aria-label="Widok" className={KLASY_GRUPY_SEGMENTOW}>
          {(
            [
              ['2d', '2D'],
              ['3d', '3D'],
              ['2d+3d', '2D + 3D'],
            ] as const
          ).map(([id, nazwa]) => (
            <button
              key={id}
              type="button"
              aria-pressed={widokEfektywny === id}
              onClick={() => wybierzWidok(id)}
              {...(id === '2d'
                ? {}
                : {
                    onPointerEnter: przedladujScene3D,
                    onPointerDown: przedladujScene3D,
                    onFocus: przedladujScene3D,
                  })}
              className={`${KLASY_SEGMENTU} px-2.5 py-1.5 ${id === '2d+3d' ? 'hidden lg:block' : ''}`}
            >
              {nazwa}
            </button>
          ))}
        </div>
        <PrzelacznikMotywu />
        <PrzyciskPaska
          ikona="undo-2"
          onClick={() => magazyn.getState().cofnij()}
          disabled={!moznaCofnac}
          title="Ctrl+Z"
        >
          Cofnij
        </PrzyciskPaska>
        <PrzyciskPaska
          ikona="redo-2"
          onClick={() => magazyn.getState().ponow()}
          disabled={!moznaPonowic}
          title="Ctrl+Shift+Z"
        >
          Ponów
        </PrzyciskPaska>
        <PrzyciskPaska ikona="folder-open" onClick={() => wyborPliku.current?.click()}>
          Otwórz plik
        </PrzyciskPaska>
        <PrzyciskPaska ikona="save" onClick={() => pobierzPlik(projekt)}>
          Zapisz plik
        </PrzyciskPaska>
        <PrzyciskPaska
          ikona="file-text"
          ref={przyciskEksportu}
          aria-expanded={eksportOtwarty}
          onClick={() => {
            ustawEksportOtwarty((o) => !o);
            ustawPanelOtwarty(true);
          }}
        >
          Eksport PDF
        </PrzyciskPaska>
        <PrzyciskPaska
          ikona="history"
          onClick={() => {
            ustawHistorieOtwarta((o) => !o);
            ustawPanelOtwarty(true);
          }}
        >
          Historia wersji
        </PrzyciskPaska>
        <PrzyciskPaska
          ikona="keyboard"
          ref={przyciskSkrotow}
          aria-expanded={pomocOtwarta}
          aria-controls={pomocOtwarta ? idPomocy : undefined}
          onClick={() => {
            ustawPomocOtwarta((o) => !o);
            ustawPanelOtwarty(true);
          }}
        >
          Skróty
        </PrzyciskPaska>
        <input
          ref={wyborPliku}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="wybor-pliku"
          onChange={(e) => {
            const plik = e.target.files?.[0];
            e.target.value = '';
            if (plik) void otworzPlik(plik);
          }}
        />
      </header>

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section
          ref={sekcjaRzutu}
          aria-label="Rzut 2D"
          hidden={widokEfektywny === '3d'}
          style={podzielony ? { flex: `${podzial} 1 0%` } : undefined}
          className="arkusz-jasny relative min-h-[40vh] flex-1 lg:min-h-0"
        >
          <Rzut
            granica={projekt.site.boundary}
            north={projekt.site.north}
            bokDrogi={projekt.site.road?.edge}
            kluczDopasowania={numerWczytania}
            rysowanie={rysowanie ? trybRysowania(rysowanie, ustawRysowanie) : undefined}
            obiekty={projekt.objects}
            zaznaczony={rysowanie ? null : (zaznaczony?.id ?? null)}
            zaznaczoneDodatkowo={rysowanie ? [] : zaznaczone.slice(0, -1).map((o) => o.id)}
            naZaznacz={zaznacz}
            naUpusc={rysowanie ? undefined : dodajZPalety}
            naOperacje={(op) => void magazyn.getState().wykonaj(op)}
            wymiarOdBoku={rysowanie ? null : bok}
            lancuch={lancuch}
            wymiaryReczne={projekt.dimensions}
            dodawanieWymiaru={
              dodawanieWymiaru && !rysowanie
                ? {
                    naDodaj: (a, b) =>
                      void magazyn.getState().wykonaj({
                        type: 'addDimension',
                        dimension: {
                          id: noweIdWymiaru(magazyn.getState().historia.projekt.dimensions),
                          a,
                          b,
                        },
                      }),
                  }
                : null
            }
            zgodnosc={rysowanie ? undefined : zgodnosc}
            podklad={podkladyLokalne.podklady.rzut}
            kalibracja={
              podkladyLokalne.kalibracja && !rysowanie
                ? {
                    punkty: podkladyLokalne.kalibracja,
                    naKlik: podkladyLokalne.dodajPunktKalibracji,
                  }
                : null
            }
            dodawanieOtworu={
              dodawanieOtworu && zaznaczony && jestBudynkiem(zaznaczony) && !rysowanie
                ? {
                    naKlik: (bok, t) => {
                      // Bok 0 to ściana — brak trafienia to tylko null.
                      if (bok === null) {
                        ustawKomunikat({ rodzaj: 'info', tresc: 'Kliknij bliżej ściany budynku' });
                        return;
                      }
                      const op = operacjaDodajOtwor(zaznaczony, bok, dodawanieOtworu, t);
                      // Powód odrzucenia (np. miejsce zajęte) — w ogólnym komunikacie; na telefonie
                      // panel bywa zwinięty (rzut potrzebny do klikania), więc go rozwijamy.
                      if (op.ok) magazyn.getState().wykonaj(op.wartosc);
                      else {
                        ustawKomunikat({ rodzaj: 'blad', tresc: op.blad });
                        ustawPanelOtwarty(true);
                      }
                    },
                  }
                : null
            }
          />
        </section>

        {podzielony && (
          <Rozdzielacz
            wartosc={podzial}
            naZmiane={ustawPodzial}
            naZapis={(p) => zapiszPreferencje(pamiecPreferencji(), { podzial: p })}
            zakres={zakresRozdzielacza}
          />
        )}

        {byl3d && (
          <div
            ref={sekcjaSceny}
            data-testid="widok-3d"
            hidden={widokEfektywny === '2d'}
            style={podzielony ? { flex: `${100 - podzial} 1 0%` } : undefined}
            className="arkusz-jasny relative min-h-[40vh] flex-1 lg:min-h-0"
          >
            <div className="absolute inset-0">
              <Widok3D
                projekt={projekt}
                kluczDopasowania={numerWczytania}
                widoczny={widokEfektywny !== '2d'}
                zaznaczone={rysowanie ? [] : zaznaczone.map((o) => o.id)}
                naZaznacz={rysowanie ? undefined : zaznacz}
                podklady={podkladyLokalne.podklady}
              />
            </div>
          </div>
        )}

        <aside
          id="panel"
          aria-label="Panel"
          tabIndex={-1}
          data-testid="panel"
          className={`flex min-h-0 flex-col border-t border-obramowanie bg-tlo outline-none lg:max-h-none lg:w-[28rem] lg:border-t-0 lg:border-l ${
            panelOtwarty ? 'max-h-[55vh]' : ''
          }`}
        >
          <button
            type="button"
            className="flex items-center justify-center gap-2 border-b border-obramowanie bg-powierzchnia py-1.5 text-sm text-tekst-slaby lg:hidden"
            aria-expanded={panelOtwarty}
            aria-controls="panel-tresc"
            onClick={() => ustawPanelOtwarty((o) => !o)}
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-obramowanie-mocne" />
            {panelOtwarty ? 'Zwiń panel' : 'Rozwiń panel'}
          </button>
          <div
            id="panel-tresc"
            className={`min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-4 lg:flex ${
              panelOtwarty ? 'flex' : 'hidden'
            }`}
          >
            {komunikat && (
              <div
                role={komunikat.rodzaj === 'blad' ? 'alert' : 'status'}
                className={`flex items-start justify-between gap-2 rounded-karta border p-3 ${
                  komunikat.rodzaj === 'blad'
                    ? 'border-blad-obw bg-blad-tlo text-blad'
                    : 'border-info-obw bg-info-tlo text-info'
                }`}
              >
                <div>
                  <p>{komunikat.tresc}</p>
                  {komunikat.szczegoly && komunikat.szczegoly.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {komunikat.szczegoly.slice(0, 5).map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <Przycisk onClick={() => ustawKomunikat(null)}>OK</Przycisk>
              </div>
            )}
            {ostatniBlad && (
              <p
                role="alert"
                className="rounded-karta border border-blad-obw bg-blad-tlo p-3 text-blad"
              >
                Nie wykonano zmiany: {opisBledu(ostatniBlad)}
              </p>
            )}

            {pomocOtwarta && (
              <PomocSkrotow
                id={idPomocy}
                naZamknij={() => {
                  ustawPomocOtwarta(false);
                  przyciskSkrotow.current?.focus();
                }}
              />
            )}

            {!rysowanie && (
              <section
                aria-label="Schowek i zaznaczanie"
                className="flex flex-wrap items-center gap-1.5 rounded-karta border border-obramowanie bg-powierzchnia p-3 shadow-karta text-sm"
              >
                <Przycisk
                  aria-pressed={trybWielu}
                  title="Dotknięcie obiektu dokłada go do zaznaczenia albo zdejmuje"
                  onClick={() => ustawTrybWielu((w) => !w)}
                >
                  Zaznacz wiele
                </Przycisk>
                <Przycisk onClick={kopiuj} disabled={!cosZaznaczone} title="Ctrl+C">
                  Kopiuj
                </Przycisk>
                <Przycisk onClick={() => wklej()} disabled={!schowek} title="Ctrl+V">
                  Wklej
                </Przycisk>
                <Przycisk onClick={powiel} disabled={!cosZaznaczone} title="Ctrl+D">
                  Powiel
                </Przycisk>
                <span data-testid="stan-schowka" className="text-tekst-slaby">
                  {schowek ? `W schowku: ${schowek.obiekty.length}` : 'Schowek pusty'}
                </span>
              </section>
            )}

            {zaznaczone.length > 1 && !rysowanie && (
              <section
                aria-label="Zaznaczenie wielu"
                className="flex flex-wrap items-center justify-between gap-2 rounded-karta border border-zaznaczenie-obw bg-zaznaczenie-tlo p-3 text-sm"
              >
                <span data-testid="liczba-zaznaczonych">
                  Zaznaczono obiektów: {zaznaczone.length}
                </span>
                <span className="flex gap-1">
                  <Przycisk onClick={usunZaznaczone}>Usuń zaznaczone</Przycisk>
                </span>
              </section>
            )}

            {eksportOtwarty && (
              <Leniwie opis="eksport PDF">
                {(proba) => {
                  const Eksport = panelEksportuPdf(proba);
                  return (
                    <Eksport
                      projekt={projekt}
                      naZamknij={() => {
                        ustawEksportOtwarty(false);
                        przyciskEksportu.current?.focus();
                      }}
                    />
                  );
                }}
              </Leniwie>
            )}

            {historiaOtwarta && (
              <HistoriaWersji
                naPrzywroc={(id) => void przywroc(id)}
                naZamknij={() => ustawHistorieOtwarta(false)}
              />
            )}

            {zaznaczony && !rysowanie && (
              <PanelObiektu
                // Inny obiekt — świeży stan błędów (bez alertu poprzedniego).
                key={zaznaczony.id}
                obiekt={zaznaczony}
                dzialka={projekt.site}
                bok={bok ?? 0}
                naBok={ustawBokOdleglosci}
                lancuch={lancuch}
                naLancuch={ustawLancuch}
                dodawanieOtworu={dodawanieOtworu}
                naDodawanieOtworu={wlaczDodawanieOtworu}
                naOdznacz={() => zaznacz(null)}
              />
            )}

            {rysowanie ? (
              <PanelRysowania stan={rysowanie} ustaw={ustawRysowanie} />
            ) : (
              <PanelDzialki
                naRysuj={() => {
                  // Rysowanie granicy wyłącza tryb dodawania wymiaru (nie wraca po nim sam).
                  ustawDodawanieWymiaru(false);
                  ustawDodawanieOtworu(null);
                  ustawRysowanie({ punkty: [], kursor: null });
                }}
              />
            )}

            {!rysowanie && <Paleta naDodaj={(typ) => dodajZPalety(typ)} />}

            {!rysowanie && (
              <PanelWymiarow
                wymiary={projekt.dimensions}
                dodawanie={dodawanieWymiaru}
                naDodawanie={wlaczDodawanieWymiaru}
              />
            )}

            {!rysowanie && (
              <ListaObiektow
                obiekty={projekt.objects}
                zaznaczone={zaznaczone.map((o) => o.id)}
                naZaznacz={zaznacz}
              />
            )}

            {!rysowanie && (
              <Doczytywane opis="plan miejscowy / WZ">
                {(proba) => {
                  const Plan = panelPlanuMiejscowego(proba);
                  return <Plan />;
                }}
              </Doczytywane>
            )}

            {/* E8-02: pod paletą i listą — doczytany panel nie przesuwa palety (przeciąganie). */}
            {!rysowanie && doczytaj && (
              <Suspense fallback={null}>
                <PanelPodkladu stan={podkladyLokalne} />
              </Suspense>
            )}

            {!rysowanie && (
              <Doczytywane opis="zgodność z przepisami">
                {(proba) => {
                  const PanelZ = panelZgodnosci(proba);
                  if (bladSilnika) {
                    return (
                      <BladDoczytania opis="zgodność z przepisami" naPonowienie={ponowSilnik} />
                    );
                  }
                  return ocena ? (
                    <PanelZ ocena={ocena} magazyn={magazynOceny} />
                  ) : (
                    <p className="mb-3 text-sm text-tekst-slaby">
                      Ładowanie: zgodność z przepisami…
                    </p>
                  );
                }}
              </Doczytywane>
            )}

            {!rysowanie && (
              <Doczytywane opis="lista kontrolna">
                {(proba) => {
                  const Lista = panelListyKontrolnej(proba);
                  return <Lista obiekty={projekt.objects} />;
                }}
              </Doczytywane>
            )}

            <section
              aria-label="Projekt"
              className="rounded-karta border border-obramowanie bg-powierzchnia p-4 shadow-karta"
            >
              <h2 className="mb-2 font-semibold">Projekt</h2>
              <p className="text-sm text-tekst-slaby">
                Działka: {projekt.site.boundary.length} wierzchołków ·{' '}
                <span data-testid="pole-dzialki">
                  pole {formatujPole(pole(projekt.site.boundary))}
                </span>{' '}
                · obiekty: {projekt.objects.length} · zmian w historii: {projekt.history.length}
              </p>
            </section>
          </div>
        </aside>
      </main>

      <footer className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-obramowanie bg-powierzchnia px-3 py-1.5 text-xs sm:px-4">
        <StatusZapisu status={statusAutozapisu} />
        <StanSieci />
        <span className="text-tekst-slaby">
          Narzędzie poglądowe
          {/* Na wąskim ekranie skrót (pełne zastrzeżenie — „O Planerze”), żeby stopka miała
              jeden wiersz i nie zabierała wysokości rzutowi. */}
          <span className="hidden sm:inline"> — wiążące są projekt, MPZP/WZ i decyzje urzędu</span>.
        </span>
        <nav aria-label="Informacje" className="flex gap-3">
          <a className="text-akcent underline" href="/o-planerze/">
            O Planerze
          </a>
          {/* Na wąskim ekranie tylko „O Planerze” (stamtąd prowadzą linki do prywatności
              i regulaminu) — stopka w jednym wierszu nie zabiera miejsca rzutowi. */}
          <a className="hidden text-akcent underline sm:inline" href="/prywatnosc/">
            Prywatność
          </a>
          <a className="hidden text-akcent underline sm:inline" href="/regulamin/">
            Regulamin
          </a>
        </nav>
      </footer>
    </div>
  );
}
