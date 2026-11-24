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
  type ComponentType,
} from 'react';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { Obiekt } from '@/projekt/schemat';
import { Rzut } from '@/widok2d/Rzut';
import { danePrzelacznika } from '@/widok2d/kondygnacje2d';
import type { KluczMebla } from '@/widok2d/meble2d';
import type { KluczSchodow } from '@/widok2d/schody2d';
import type { KluczPokoju } from '@/widok2d/pomieszczenia2d';
import { kondygnacjaDomu, naAktywnejKondygnacji } from '@/widok2d/kondygnacje2d';
import { PrzelacznikKondygnacji } from '@/widok2d/PrzelacznikKondygnacji';
import { Ikona, type NazwaIkony } from '@/ui/Ikona';
import { SZEROKOSC_CHWYTU } from '@/ui/rozdzielacz';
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
import { obwiednia, pole, type Obwiednia } from '@/geometria/wielokat';
import { formatujPole } from '@/wspolne/jednostki';
import type { StatusAutozapisu } from './autozapis';
import { flagi, useMagazyn, useProjekt } from './kontekst';
import { mobilneWlaczone } from './mobilneFlaga';
import { usePodklady } from './usePodklady';
import { najblizszyBok } from './najblizszyBok';
import { noweIdWymiaru } from './idWymiaru';
import { PanelDzialki } from './PanelDzialki';
import { Paleta } from './Paleta';
import type * as SchowekUi from './schowekUi';
import type { TypObiektu } from '@/projekt/obiekty';
import type { Punkt } from '@/geometria/odcinki';
import type { RodzajOtworu } from '@/projekt/otwory';
import { jestBudynkiem } from '@/projekt/obiekty';
import type { OcenaProjektu } from '@/reguly/ocena';
import { utworzMagazynOceny } from './ocenaNaZywo';
import {
  BladDoczytania,
  Doczytywane,
  fabryka,
  Leniwie,
  wymusGotowe,
  asystent,
  gotoweUklady,
  kartyPanelu,
  historiaWersji,
  listaObiektow,
  oknoFunkcji,
  panelEksportuPdf,
  Warstwy,
  panelObiektu,
  panelRysowania,
  panelListyKontrolnej,
  panelKosztorysu,
  oknoPoradnikow,
  panelPlanuBudowy,
  panelPlanuMiejscowego,
  panelWymiarow,
  panelZgodnosci,
  pomocSkrotow,
  rozdzielacz,
  useGotowe,
  useSilnik,
  wczytajKawalek,
} from './Leniwe';
import { dzisiaj } from './dzien';
import type * as PlikProjektu from './plikProjektu';
import type { Komunikat } from './plikProjektu';
import { trybRysowania, type StanRysowania } from './stanRysowania';
import { PrzelacznikMotywu } from './PrzelacznikMotywu';
import { budowaLubListy } from './budowaFlaga';
import { asystentWlaczony } from './asystentFlaga';
import { PrzyciskPomocy } from './PrzyciskPomocy';
import { gotowceWlaczone } from './gotowceFlaga';
import { poradnikiWlaczone } from './poradnikiFlaga';
import type { GotowiecRzutu } from './gotoweUkladyUi';
import { kosztorysWlaczony } from './kosztorysFlaga';
import { KartaStart, useStart } from './KartaStart';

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
type OknoNaglowka = 'pomoc' | 'eksport' | 'okno-eksportu' | 'historia';

function PrzyciskPaska({
  ikona,
  children,
  waski,
  ...props
}: WlasciwosciPrzycisku & { ikona: NazwaIkony; waski?: boolean }) {
  // `waski`: napis widoczny dopiero na bardzo szerokim ekranie — inaczej sama ikona (tekst dla
  // czytnika zostaje), żeby pasek nie zawijał się do drugiej linii na zwykłym desktopie.
  return (
    <Przycisk rozmiar="pasek" {...props}>
      <Ikona nazwa={ikona} className="shrink-0" />
      <span className={waski ? 'podpis-paska-waski' : 'podpis-paska'}>{children}</span>
    </Przycisk>
  );
}

// E17-00: cały widok 3D (ładowanie sceny, granica błędu, suwak budowy) doczytuje się dopiero przy
// pierwszym wyborze 3D albo najechaniu na przycisk widoku (budżet JS startowego).
const wczytajWidok3D = () => import('./Widok3D'); // jedno wywołanie `import()` — krótszy JS startowy (E21-00)
const Widok3D = lazy(() => wczytajWidok3D().then((m) => ({ default: m.Widok3D })));
const przedladujScene3D = () => void wczytajWidok3D().then((m) => m.przedladujScene3D());

// E8-02: panel podkładów jest leniwy (poza pakietem startowym).
const PanelPodkladu = lazy(() => import('./PanelPodkladu'));
// E16-05: ostrzeżenie RODO przed zapisem pliku (leniwie: logika i okno poza JS startowym).
const zapisPliku = fabryka(
  'OknoRodo',
  () => import('./OknoRodo'),
  (m) => m.ZapisPliku,
);

// E20-00a: paski „Nie wykonano zmiany” i „Zaznaczenie wielu” — leniwie (pojawiają się po akcji).
const paskiZmian = fabryka(
  'PaskiZmian',
  () => import('./PaskiZmian'),
  (m) => m.default,
);

// E20-03a: „Zainstaluj aplikację” — leniwie, w pomocy (nie w nagłówku).
const instalacja = fabryka(
  'Instalacja',
  () => import('./Instalacja'),
  (m) => m.default,
);

// E20-03a: skrót „Na budowie” (`/?panel=budowa`) — Plan budowy doczytuje się od razu; inna wartość = zwykły start.
const PANEL_BUDOWY_Z_ADRESU =
  mobilneWlaczone() && new URLSearchParams(location.search).get('panel') === 'budowa';
flagi.mobilne = mobilneWlaczone();
if (PANEL_BUDOWY_Z_ADRESU) wymusGotowe();

const MIEJSCE_KART = <div className="h-24" />;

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
  // Treść (i service worker) doczytuje się zaraz po starcie; region aria-live jest w DOM od razu.
  const [Tresc, ustawTresc] = useState<ComponentType | null>(null);
  useEffect(() => {
    // Stan po odmontowaniu nie szkodzi (App żyje do zamknięcia karty).
    import('./TrescStanuSieci').then(
      (m) => ustawTresc(() => m.TrescStanuSieci),
      () => undefined,
    );
  }, []);
  return (
    <span
      aria-live="polite"
      data-testid="stan-sieci"
      className="flex flex-wrap gap-x-3 text-ostrzezenie"
    >
      {Tresc && <Tresc />}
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

export function App({
  komunikatStartowy,
  statusAutozapisu,
  przyklad = true,
}: {
  komunikatStartowy: string | null;
  /** Projekt startowy to przykład, nie projekt użytkownika (karta „Zacznij tutaj”). */
  przyklad?: boolean;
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
  // E23-02b: komunikat z `znikaPoMs` znika sam (bez „OK”); nowy komunikat zeruje odliczanie.
  useEffect(() => {
    const po = komunikat?.znikaPoMs;
    if (po === undefined) return;
    const t = window.setTimeout(() => ustawKomunikat(null), po);
    return () => window.clearTimeout(t);
  }, [komunikat]);
  /** „Gotowe układy” (E14-02d): dialog i podgląd ustawienia na rzucie — stan widoku, nie projekt. */
  const [gotoweOtwarte, ustawGotoweOtwarte] = useState(false);
  /** Asystent „krok po kroku” (E12-01d): panel niemodalny, otwierany tylko przyciskiem (stan widoku). */
  const [asystentOtwarty, ustawAsystentOtwarty] = useState(false);
  /** Migawka „przed-asystentem” raz na sesję (od otwarcia do zamknięcia panelu; rysowanie granicy sesji nie kończy). */
  const migawkaAsystenta = useRef(false);
  /** Rzut i scena „na żądanie” (E23-02b): dopasowanie do domu po wstawieniu układu i kadr „Obejrzyj w 3D”. */
  const [dopasujRzut, ustawDopasujRzut] = useState<{ klucz: number; obwiednia: Obwiednia } | null>(
    null,
  );
  const [kadr3d, ustawKadr3d] = useState(0);
  /** Bok działki podświetlany w kroku „droga” asystenta (E23-02b) i numery wierzchołków (krok + panel działki). */
  const [bokAsystenta, ustawBokAsystenta] = useState<number | null>(null);
  const [numeryAsystenta, ustawNumeryAsystenta] = useState(false);
  const [numeryPanelu, ustawNumeryPanelu] = useState(false);
  // E23-13: obiekt, którego pole położenia ma fokus — rzut podświetla jego narożnik `pos`.
  const [narozne, ustawNarozne] = useState<string | null>(null);
  const [podgladGotowca, ustawPodgladGotowca] = useState<GotowiecRzutu | null>(null);
  const [startWidoczny, zamknijStart] = useStart(przyklad);
  const przyciskGotowcow = useRef<HTMLButtonElement>(null);
  const przyciskAsystenta = useRef<HTMLButtonElement>(null);
  // E19-01f: okno poradników z nagłówka (`false` — zamknięte).
  const [poradniki, ustawPoradniki] = useState(false);
  /** Okno „Ustawienia → Funkcje” (E21-01b) i licznik wersji funkcji: `key` kontenera paneli (ADR-049 p. 4). */
  const [ustawienia, ustawUstawienia] = useState(false);
  const [wersjaFunkcji, ustawWersjeFunkcji] = useState(0);
  /** Numer próby doczytania `plikProjektu` (nowy adres kawałka po błędzie, jak w `Leniwe`). */
  const probaPliku = useRef(0);
  /** Ostrzeżenie RODO przed zapisem pliku z danymi osobowymi (E16-05) — potwierdzenie, potem zapis. */
  const [zapis, ustawZapis] = useState(0);
  /** Pomoc: skróty klawiaturowe (E2-09). */
  const [okno, ustawOkno] = useState<OknoNaglowka | null>(null);
  const pomocOtwarta = okno === 'pomoc';
  const eksportOtwarty = okno === 'eksport' || okno === 'okno-eksportu';
  /** Ukryte warstwy rzutu z preferencji urządzenia (E22-10b); wypełnia je leniwy przełącznik. */
  const [ukryte, ustawUkryte] = useState<ReadonlySet<string>>(new Set());
  const historiaOtwarta = okno === 'historia';
  /** Menu nagłówka na telefonie pionowo (E23-01b): arkusz z resztą przycisków. */
  const [menu, ustawMenu] = useState(false);
  const idPomocy = useId();
  const przyciskMenu = useRef<HTMLButtonElement>(null);
  // Dotknięcie poza nagłówkiem zamyka arkusz „Menu”.
  useEffect(() => {
    if (!menu) return;
    const poza = (e: PointerEvent) => {
      if (!(e.target as Element).closest('header')) ustawMenu(false);
    };
    document.addEventListener('pointerdown', poza);
    return () => document.removeEventListener('pointerdown', poza);
  }, [menu]);
  const zamknijMenu = () => {
    ustawMenu(false);
    przyciskMenu.current?.focus();
  };
  /** Otwarcie jednego okna zamyka poprzednie (jedno naraz). */
  const przelaczOkno = (o: OknoNaglowka) => {
    ustawOkno((a) => (a === o ? null : o));
    ustawPanelOtwarty(true);
  };
  /** Tryb „Zaznacz wiele” (telefon bez Shifta): dotknięcie obiektu dokłada go do zaznaczenia albo zdejmuje. */
  const [trybWielu, ustawTrybWielu] = useState(false);
  const [rysowanie, ustawRysowanie] = useState<StanRysowania | null>(null);
  /** Aktywna kondygnacja rzutu (E13-01c): stan widoku, nie projektu; null — jeszcze nie wybrana. */
  const [aktywnaKondygnacja, ustawAktywnaKondygnacje] = useState<string | null>(null);
  /** Arkusz panelu na telefonie (na komputerze panel jest zawsze widoczny obok rzutu). */
  const [panelOtwarty, ustawPanelOtwarty] = useState(true);
  // Skrót „Na budowie”: gdy Plan budowy się doczyta, przewiń do niego (na telefonie panel jest pod rzutem).
  useEffect(() => {
    if (!PANEL_BUDOWY_Z_ADRESU) return;
    const szukaj = () => {
      const plan = document.querySelector('[data-testid="plan-budowy"]');
      plan?.scrollIntoView({ block: 'start' });
      return plan !== null;
    };
    if (szukaj()) return;
    const obserwator = new MutationObserver(() => szukaj() && obserwator.disconnect());
    obserwator.observe(document.body, { childList: true, subtree: true });
    return () => obserwator.disconnect();
  }, []);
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
  /** Zaznaczony pokój rzutu (E13-02c): stan widoku; ważny, póki zaznaczony jest jego dom. */
  const [pokojZaznaczony, ustawPokoj] = useState<KluczPokoju | null>(null);
  const pokoj =
    pokojZaznaczony && pokojZaznaczony.domId === zaznaczony?.id ? pokojZaznaczony : null;
  /** Zaznaczone schody rzutu (E13-03c): stan widoku; ważne, póki zaznaczony jest ich dom. */
  const [schodyZaznaczone, ustawSchody] = useState<KluczSchodow | null>(null);
  const schody =
    schodyZaznaczone && schodyZaznaczone.domId === zaznaczony?.id ? schodyZaznaczone : null;
  /** Zaznaczony mebel rzutu (E15-02c): stan widoku; ważny, póki zaznaczony jest jego dom. */
  const [meblaZaznaczone, ustawMebel] = useState<KluczMebla | null>(null);
  /** Przełącznik kondygnacji (E13-01c): tylko gdy jakiś dom ma więcej niż jedną kondygnację. */
  const przelacznik = danePrzelacznika(projekt.objects, zaznaczony?.id ?? null, aktywnaKondygnacja);
  const kondygnacja = przelacznik?.aktywna ?? null;
  /** Kondygnacja zaznaczonego domu dla nowych otworów (dom bez aktywnej kondygnacji — parter). */
  const kondygnacjaOtworow =
    zaznaczony?.type === 'house' ? (kondygnacjaDomu(zaznaczony, kondygnacja) ?? null) : null;
  // Mebel liczy się, póki zaznaczony jest jego dom i pokazywana jest jego kondygnacja.
  const mebel =
    meblaZaznaczone &&
    meblaZaznaczone.domId === zaznaczony?.id &&
    zaznaczony?.type === 'house' &&
    meblaZaznaczone.floorId === kondygnacjaDomu(zaznaczony, kondygnacja ?? '')
      ? meblaZaznaczone
      : null;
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
   * Zaznaczenie z widoku 3D (E15-02d): trafiony mebel (`mebelId`, z `idMeblaTrafienia`) zaznacza
   * mebel w panelu i przełącza rzut na jego kondygnację; inne trafienie czyści zaznaczenie mebla.
   */
  const zaznacz3d = (id: string | null, przelacz: boolean, mebelId?: string) => {
    zaznacz(id, przelacz);
    ustawMebel(null);
    if (!id || !mebelId) return;
    // Rozpoznanie kondygnacji mebla leży w leniwym module (nie zwiększa JS startowego).
    void import('./mebleUi').then((m) => {
      const k = m.kondygnacjaMeblaWProjekcie(magazyn.getState().historia.projekt, id, mebelId);
      if (!k) return;
      ustawAktywnaKondygnacje(k);
      ustawMebel({ domId: id, floorId: k, id: mebelId });
    });
  };

  /** Kopiuj, wklej, powiel, usuń zaznaczone — każda zbiorcza zmiana jedną operacją. */
  const kopiuj = () => {
    if (zaznaczone.length > 0) ustawSchowek({ obiekty: structuredClone(zaznaczone), wklejen: 0 });
  };
  // Operacje schowka (wklej, powiel, usuń, paleta) doczytują się przy pierwszym użyciu (budżet JS startowego).
  const zeSchowkiem = (f: (m: typeof SchowekUi, k: SchowekUi.KontekstSchowka) => void) =>
    void import('./schowekUi').then(
      (m) =>
        f(m, {
          magazyn,
          ustawKomunikat,
          ustawPanelOtwarty,
          czyscBlad: () => ustawKomunikat((k) => (k?.rodzaj === 'blad' ? null : k)),
          ustawSchowek,
          zaznaczWiele,
          zaznacz: (id) => zaznacz(id),
          wyczysc: () => ustawZaznaczenie(null),
        }),
      () =>
        ustawKomunikat({
          rodzaj: 'blad',
          tresc: 'Nie udało się wczytać: schowek. Spróbuj ponownie.',
        }),
    );
  const wklej = (z: { obiekty: Obiekt[]; wklejen: number } | null = schowek) => {
    if (z) zeSchowkiem((m, k) => m.wklej(k, z));
  };
  const powiel = () => {
    if (zaznaczone.length > 0) zeSchowkiem((m, k) => m.powiel(k, zaznaczone));
  };
  const usunZaznaczone = () => {
    zeSchowkiem((m, k) =>
      m.usun(
        k,
        zaznaczone.map((o) => o.id),
      ),
    );
  };
  /** Menu kontekstowe rzutu po przytrzymaniu (E20-01c): te same akcje co przyciski schowka. */
  const akcjeObiektu = (id: string) => {
    const o = projekt.objects.find((x) => x.id === id);
    return [
      { etykieta: 'Powiel', wykonaj: powiel },
      { etykieta: 'Usuń', wykonaj: usunZaznaczone },
      // Obrót ma sens tylko dla obiektów z położeniem i kątem (nie dla łamanych: ogrodzenie, ściana).
      ...(o && 'rot' in o
        ? [{ etykieta: 'Obróć', wykonaj: () => zeSchowkiem((m, k) => m.obroc(k, id)) }]
        : []),
    ];
  };
  /** Schody z palety (E13-03c): proste, na aktywnej kondygnacji domu z przełącznika. */
  const dodajSchody = () => {
    const dom = projekt.objects.find((o) => o.id === przelacznik?.domId);
    if (dom?.type !== 'house' || !przelacznik) return;
    const floorId = przelacznik.aktywna;
    // Domyślne schody (i ich wyliczenia) doczytują się dopiero przy dodawaniu (budżet JS).
    void import('./schodyDomyslne').then((m) =>
      m.dodajSchodyZPalety(
        magazyn,
        dom,
        floorId,
        (id) => {
          zaznacz(dom.id);
          ustawSchody({ domId: dom.id, floorId, id });
        },
        (tresc) => ustawKomunikat({ rodzaj: 'blad', tresc }),
      ),
    );
  };
  /** Dodanie z palety: kliknięcie — środek działki, przeciągnięcie — miejsce upuszczenia. */
  const dodajZPalety = (typ: TypObiektu, srodek?: Punkt) => {
    const o = obwiednia(projekt.site.boundary);
    const punkt: Punkt = srodek ?? [(o.min[0] + o.max[0]) / 2, (o.min[1] + o.max[1]) / 2];
    zeSchowkiem((m, k) =>
      m.zPalety(k, typ, punkt, (op, obiekty) => naAktywnejKondygnacji(op, obiekty, kondygnacja)),
    );
  };
  // Skróty czytają bieżący stan przez ref (obsługa klawiszy rejestrowana raz na zmianę trybu).
  const akcje = useRef({
    kopiuj,
    wklej,
    powiel,
    usunZaznaczone,
    zaznaczWszystko: () => {},
    mebel: null as ((obrot: boolean) => void) | null,
  });
  useEffect(() => {
    akcje.current = {
      kopiuj,
      wklej: () => wklej(),
      powiel,
      usunZaznaczone,
      zaznaczWszystko: () => zaznaczWiele(projekt.objects.map((o) => o.id)),
      // Zaznaczony mebel (E15-02c): R obraca o 90°, Delete usuwa mebel (nie dom).
      mebel: mebel
        ? (obrot: boolean) =>
            void import('@/widok2d/mebleWidoku').then((m) => {
              const op = m.operacjaKlawisza(magazyn.getState().historia.projekt, mebel, obrot);
              if (op) magazyn.getState().wykonaj(op);
              if (!obrot) ustawMebel(null);
            })
        : null,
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
      const usuwa = klawisz === 'delete' || klawisz === 'backspace';
      if (akcje.current.mebel && !ctrl && !e.altKey && (klawisz === 'r' || usuwa)) {
        akcje.current.mebel(klawisz === 'r');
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
   * Otwieranie pliku i przywracanie wersji (z kopią obecnego projektu) doczytują się przy
   * pierwszym użyciu — poza budżetem JS startowego (E9-11b); logika w `plikProjektu.ts`.
   */
  const zPlikiemProjektu = <T,>(
    dzialanie: (m: typeof PlikProjektu, z: PlikProjektu.Zaleznosci) => Promise<T>,
  ) =>
    wczytajKawalek('plikProjektu', () => import('./plikProjektu'), probaPliku.current).then(
      (m) => dzialanie(m, { magazyn, ustawKomunikat }),
      () => {
        probaPliku.current++;
        ustawKomunikat({
          rodzaj: 'blad',
          tresc: 'Nie wczytano obsługi plików. Spróbuj ponownie.',
        });
      },
    );
  const otworzPlik = (plik: File) => zPlikiemProjektu((m, z) => m.otworzPlik(plik, z));

  return (
    <div className="flex h-full flex-col bg-tlo pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] text-tekst">
      <a
        href="#panel"
        // Na telefonie panel może być zwinięty — link najpierw go rozwija (5. recenzja, D7).
        onClick={() => ustawPanelOtwarty(true)}
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:rounded-przycisk focus:bg-powierzchnia focus:px-3 focus:py-2 focus:shadow-wyskakujace"
      >
        Przejdź do panelu
      </a>
      <header
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          if (menu) zamknijMenu();
          else ustawOkno(null);
        }}
        className="relative flex flex-wrap items-center gap-2 max-lg:sm:gap-1 border-b border-obramowanie bg-powierzchnia px-3 py-2 sm:px-4 niski:flex-nowrap niski:gap-1 niski:px-2 niski:py-0"
      >
        <h1 className="mr-auto text-base font-semibold sm:text-lg niski:sr-only max-sm:pointer-coarse:sr-only">
          Planer Działki
        </h1>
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
        <PrzyciskPaska
          ikona="undo-2"
          onClick={() => magazyn.getState().cofnij()}
          disabled={!moznaCofnac}
          title="Ctrl+Z"
        >
          Cofnij
        </PrzyciskPaska>
        <Przycisk
          rozmiar="pasek"
          ref={przyciskMenu}
          aria-expanded={menu}
          onClick={() => ustawMenu((m) => !m)}
          className="przycisk-menu"
        >
          Menu
        </Przycisk>
        <div
          onClick={(e) => {
            if ((e.target as HTMLElement).closest('button')) zamknijMenu();
          }}
          className="menu-naglowka"
          data-otwarte={menu}
        >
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
          <PrzyciskPaska ikona="save" onClick={() => ustawZapis((n) => n + 1)}>
            Zapisz plik
          </PrzyciskPaska>
          <PrzyciskPaska
            ikona="file-text"
            aria-expanded={eksportOtwarty}
            onClick={() => przelaczOkno('eksport')}
          >
            Eksport PDF
          </PrzyciskPaska>
          <PrzyciskPaska ikona="file-text" waski onClick={() => przelaczOkno('okno-eksportu')}>
            Eksport
          </PrzyciskPaska>
          <PrzyciskPaska ikona="history" waski onClick={() => przelaczOkno('historia')}>
            Historia<span className="sr-only"> wersji</span>
          </PrzyciskPaska>
          <PrzyciskPaska
            ikona="keyboard"
            waski
            // E23-17: na dotyku (telefon) pomoc otwiera „Pomoc i dane” z „Menu”, nie ten przycisk.
            className={flagi.mobilne ? 'skroty-dotyk' : undefined}
            aria-expanded={pomocOtwarta}
            aria-controls={pomocOtwarta ? idPomocy : undefined}
            onClick={() => przelaczOkno('pomoc')}
          >
            Skróty
          </PrzyciskPaska>
          {poradnikiWlaczone() && (
            <PrzyciskPaska ikona="file-text" waski onClick={() => ustawPoradniki(true)}>
              Poradniki
            </PrzyciskPaska>
          )}
          <PrzyciskPaska
            ikona="settings-2"
            waski
            data-wejscie-ustawien
            onClick={() => ustawUstawienia(true)}
          >
            Ustawienia
          </PrzyciskPaska>
          <PrzelacznikMotywu />
          {menu && flagi.mobilne && (
            <Leniwie opis="instalacja" zastepczy="" cicho>
              {(proba) => {
                const Instaluj = instalacja(proba);
                return <Instaluj wMenu naPomoc={() => przelaczOkno('pomoc')} />;
              }}
            </Leniwie>
          )}
        </div>
        <input
          ref={wyborPliku}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="wybor-pliku"
          onChange={(e) => {
            const plik = e.target.files?.[0];
            e.target.value = '';
            if (plik) otworzPlik(plik);
          }}
        />
      </header>

      {zapis > 0 && (
        <Leniwie opis="zapis pliku">
          {(proba) => {
            const Zapis = zapisPliku(proba);
            return <Zapis key={zapis} projekt={projekt} naKoniec={() => ustawZapis(0)} />;
          }}
        </Leniwie>
      )}

      {ustawienia && (
        <Leniwie opis="ustawienia funkcji">
          {(proba) => {
            const Okno = oknoFunkcji(proba);
            return (
              <Okno
                naZamknij={() => ustawUstawienia(false)}
                naZmiana={() => ustawWersjeFunkcji((n) => n + 1)}
                naWidok3D={() => wybierzWidok('3d')}
              />
            );
          }}
        </Leniwie>
      )}

      {poradniki && (
        <Leniwie opis="poradniki">
          {(proba) => {
            const Okno = oknoPoradnikow(proba);
            return <Okno poczatkowy={null} naZamknij={() => ustawPoradniki(false)} />;
          }}
        </Leniwie>
      )}

      <main className="flex min-h-0 flex-1 flex-col lg:flex-row niski:flex-row">
        <section
          ref={sekcjaRzutu}
          aria-label="Rzut 2D"
          hidden={widokEfektywny === '3d'}
          style={podzielony ? { flex: `${podzial} 1 0%` } : undefined}
          className="relative min-h-[44vh] flex-1 lg:min-h-0 niski:min-h-0"
        >
          {przelacznik && !rysowanie && (
            <PrzelacznikKondygnacji dane={przelacznik} naWybor={ustawAktywnaKondygnacje} />
          )}
          {doczytaj && (
            <Suspense fallback={null}>
              <Warstwy naZmiane={ustawUkryte} />
            </Suspense>
          )}
          <Rzut
            granica={projekt.site.boundary}
            north={projekt.site.north}
            bokDrogi={projekt.site.road?.edge}
            kluczDopasowania={numerWczytania}
            dopasujDo={dopasujRzut}
            podswietlNarozne={narozne}
            podswietlBok={asystentOtwarty && !rysowanie ? bokAsystenta : null}
            numeryWierzcholkow={(asystentOtwarty && numeryAsystenta) || numeryPanelu}
            rysowanie={
              rysowanie
                ? trybRysowania(rysowanie, ustawRysowanie, (tresc) =>
                    ustawKomunikat({ rodzaj: 'blad', tresc }),
                  )
                : undefined
            }
            kondygnacja={kondygnacja}
            gotowiec={rysowanie ? null : podgladGotowca}
            ukryteWarstwy={ukryte}
            meble={
              rysowanie || ukryte.has('meble')
                ? null
                : { projekt, zaznaczony: mebel, naWybor: ustawMebel }
            }
            schody={rysowanie ? null : { projekt, zaznaczone: schody, naWybor: ustawSchody }}
            pomieszczenia={rysowanie ? null : { projekt, zaznaczony: pokoj, naWybor: ustawPokoj }}
            obiekty={projekt.objects}
            zaznaczony={rysowanie ? null : (zaznaczony?.id ?? null)}
            zaznaczoneDodatkowo={rysowanie ? [] : zaznaczone.slice(0, -1).map((o) => o.id)}
            naZaznacz={zaznacz}
            akcjeObiektu={rysowanie ? undefined : akcjeObiektu}
            naUpusc={rysowanie ? undefined : dodajZPalety}
            naOperacje={(op) => void magazyn.getState().wykonaj(op)}
            wymiarOdBoku={rysowanie ? null : bok}
            lancuch={lancuch}
            wymiaryReczne={ukryte.has('wymiary') ? undefined : projekt.dimensions}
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
            podklad={ukryte.has('podklad') ? null : podkladyLokalne.podklady.rzut}
            geoportal={podkladyLokalne.geo}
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
                      // E14-00a, E20-00a: logika otworów doczytuje się dopiero przy pierwszym kliknięciu.
                      const cel = zaznaczony;
                      const rodzaj = dodawanieOtworu;
                      const kondygnacja = kondygnacjaOtworow ?? undefined;
                      void import('./otworyUi').then((m) =>
                        m.kliknijWSciane(
                          magazyn,
                          cel,
                          bok,
                          rodzaj,
                          t,
                          kondygnacja,
                          ustawKomunikat,
                          () => ustawPanelOtwarty(true),
                        ),
                      );
                    },
                  }
                : null
            }
          />
        </section>

        {podzielony && (
          // Rozdzielacz doczytuje się dopiero w układzie „2D + 3D”; do tego czasu puste pole
          // chwytu o tej samej szerokości (układ nie skacze); bez kawałka widoki działają bez uchwytu.
          <Leniwie
            opis="rozdzielacz widoków"
            cicho
            zastepczy={
              <div aria-hidden="true" className="shrink-0" style={{ width: SZEROKOSC_CHWYTU }} />
            }
          >
            {(proba) => {
              const Dzielnik = rozdzielacz(proba);
              return (
                <Dzielnik
                  wartosc={podzial}
                  naZmiane={ustawPodzial}
                  naZapis={(p) => zapiszPreferencje(pamiecPreferencji(), { podzial: p })}
                  zakres={zakresRozdzielacza}
                />
              );
            }}
          </Leniwie>
        )}

        {byl3d && (
          <div
            ref={sekcjaSceny}
            data-testid="widok-3d"
            hidden={widokEfektywny === '2d'}
            style={podzielony ? { flex: `${100 - podzial} 1 0%` } : undefined}
            className="relative min-h-[44vh] flex-1 lg:min-h-0 niski:min-h-0"
          >
            <div className="absolute inset-0">
              <Suspense fallback={null}>
                <Widok3D
                  projekt={projekt}
                  kluczDopasowania={numerWczytania}
                  kadrOdDrogi={kadr3d}
                  widoczny={widokEfektywny !== '2d'}
                  zaznaczone={rysowanie ? [] : zaznaczone.map((o) => o.id)}
                  naZaznacz={rysowanie ? undefined : zaznacz3d}
                  stan={podkladyLokalne}
                />
              </Suspense>
            </div>
          </div>
        )}

        <aside
          id="panel"
          aria-label="Panel"
          tabIndex={-1}
          data-testid="panel"
          className={`flex min-h-0 flex-col border-t border-obramowanie bg-tlo outline-none lg:max-h-none lg:w-[28rem] lg:border-t-0 lg:border-l niski:w-[min(22rem,42vw)] niski:border-t-0 niski:border-l ${
            panelOtwarty
              ? 'max-h-[55vh] min-[640px]:max-h-[40vh] lg:max-h-none niski:max-h-none'
              : ''
          }`}
        >
          <button
            type="button"
            className="flex items-center justify-center gap-2 border-b border-obramowanie bg-powierzchnia text-sm text-tekst-slaby lg:hidden niski:hidden"
            aria-expanded={panelOtwarty}
            aria-controls="panel-tresc"
            onClick={() => ustawPanelOtwarty((o) => !o)}
          >
            <span aria-hidden="true" className="h-1 w-10 rounded-full bg-obramowanie-mocne" />
            {panelOtwarty ? 'Zwiń panel' : 'Rozwiń panel'}
          </button>
          <div
            key={wersjaFunkcji}
            id="panel-tresc"
            className={`min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-3 sm:p-4 lg:flex niski:flex ${
              panelOtwarty ? 'flex' : 'hidden'
            }`}
          >
            {asystentOtwarty && !rysowanie && (
              <Leniwie opis="asystent">
                {(proba) => {
                  const Asystent = asystent(proba);
                  return (
                    <Asystent
                      zestaw={zestaw}
                      dzien={dzien}
                      naPodglad={ustawPodgladGotowca}
                      naKomunikat={ustawKomunikat}
                      naGotowe={() => ustawGotoweOtwarte(true)}
                      naDopasujRzut={(obwiednia) =>
                        ustawDopasujRzut((d) => ({ klucz: (d?.klucz ?? 0) + 1, obwiednia }))
                      }
                      naObejrzyj3d={() => {
                        ustawKadr3d((k) => k + 1);
                        wybierzWidok(szeroki ? '2d+3d' : '3d');
                      }}
                      naBok={(bok, numery) => {
                        ustawBokAsystenta(bok);
                        ustawNumeryAsystenta(numery);
                      }}
                      migawkaSesji={migawkaAsystenta}
                      naZamknij={() => {
                        ustawAsystentOtwarty(false);
                        przyciskAsystenta.current?.focus();
                      }}
                    />
                  );
                }}
              </Leniwie>
            )}

            {komunikat && (
              <div
                role={komunikat.rodzaj === 'blad' ? 'alert' : 'status'}
                className={`flex items-start justify-between gap-2 rounded-karta border p-3 ${komunikat.znikaPoMs ? 'komunikat-panelu' : ''} ${
                  komunikat.rodzaj === 'blad'
                    ? 'border-blad-obw bg-blad-tlo text-blad'
                    : 'border-info-obw bg-info-tlo text-info'
                }`}
              >
                <div>
                  <p data-testid="komunikat-tresc">{komunikat.tresc}</p>
                  {komunikat.szczegoly && komunikat.szczegoly.length > 0 && (
                    <ul className="mt-1 list-disc pl-5 text-sm">
                      {komunikat.szczegoly.slice(0, 5).map((s) => (
                        <li key={s}>{s}</li>
                      ))}
                    </ul>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  {komunikat.akcja && (
                    <Przycisk
                      onClick={() => {
                        komunikat.akcja?.wykonaj();
                        ustawKomunikat(null);
                      }}
                    >
                      {komunikat.akcja.etykieta}
                    </Przycisk>
                  )}
                  {komunikat.znikaPoMs === undefined && (
                    <Przycisk onClick={() => ustawKomunikat(null)}>OK</Przycisk>
                  )}
                </div>
              </div>
            )}
            {!rysowanie && (
              <>
                {startWidoczny && !asystentOtwarty && (
                  <KartaStart
                    akcje={{
                      naZamknij: zamknijStart,
                      naAsystenta: () => {
                        migawkaAsystenta.current = false;
                        ustawAsystentOtwarty(true);
                      },
                      naNumer: () => {
                        // Sekcja doczytuje się po pierwszym geście (E22-00c) — wtedy sama weźmie fokus.
                        const pole = document.querySelector<HTMLElement>(
                          '[aria-label="Znajdź działkę"] input:not([type])',
                        );
                        if (pole) pole.focus();
                        else document.body.dataset.numer = '1';
                      },
                      naPlik: () => wyborPliku.current?.click(),
                    }}
                  />
                )}
                {/* Miejsce zarezerwowane do czasu doczytania (układ nie skacze pod kursorem). */}
                {doczytaj ? (
                  <Leniwie opis="spis" zastepczy={MIEJSCE_KART}>
                    {(proba) => {
                      const Karty = kartyPanelu(proba);
                      return (
                        <Karty rozwinietaDomyslnie={!startWidoczny} bezCoDalej={asystentOtwarty} />
                      );
                    }}
                  </Leniwie>
                ) : (
                  MIEJSCE_KART
                )}
              </>
            )}
            {pomocOtwarta && (
              <Leniwie opis="skróty klawiaturowe">
                {(proba) => {
                  const Pomoc = pomocSkrotow(proba);
                  return <Pomoc id={idPomocy} naZamknij={() => ustawOkno(null)} />;
                }}
              </Leniwie>
            )}

            {gotoweOtwarte && !rysowanie && (
              <Leniwie opis="gotowe układy">
                {(proba) => {
                  const Gotowe = gotoweUklady(proba);
                  return (
                    <Gotowe
                      zestaw={zestaw}
                      dzien={dzien}
                      naPodglad={ustawPodgladGotowca}
                      naKomunikat={ustawKomunikat}
                      naZamknij={() => {
                        ustawGotoweOtwarte(false);
                        przyciskGotowcow.current?.focus();
                      }}
                    />
                  );
                }}
              </Leniwie>
            )}

            {(ostatniBlad || (zaznaczone.length > 1 && !rysowanie)) && (
              <Leniwie opis="paski zmian" zastepczy={null}>
                {(proba) => {
                  const Paski = paskiZmian(proba);
                  return (
                    <Paski
                      ostatniBlad={ostatniBlad}
                      liczbaZaznaczonych={rysowanie ? 0 : zaznaczone.length}
                      naUsun={usunZaznaczone}
                    />
                  );
                }}
              </Leniwie>
            )}

            {eksportOtwarty && (
              <Leniwie opis="eksport PDF">
                {(proba) => {
                  const Eksport = panelEksportuPdf(proba);
                  return (
                    <Eksport
                      projekt={projekt}
                      kondygnacja={kondygnacja}
                      pelne={okno === 'okno-eksportu'}
                      naWidok3D={() => {
                        if (widokEfektywny === '2d') wybierzWidok('3d');
                        ustawOkno(null);
                      }}
                      naZamknij={() => ustawOkno(null)}
                    />
                  );
                }}
              </Leniwie>
            )}

            {historiaOtwarta && (
              <Leniwie opis="historia wersji">
                {(proba) => {
                  const Historia = historiaWersji(proba);
                  return (
                    <Historia
                      naPlik={zPlikiemProjektu}
                      naZamknij={() => ustawOkno((a) => (a === 'historia' ? null : a))}
                    />
                  );
                }}
              </Leniwie>
            )}

            {zaznaczony && !rysowanie && (
              // Panel obiektu doczytuje się przy pierwszym zaznaczeniu (budżet JS startowego).
              <Leniwie opis="panel obiektu">
                {(proba) => {
                  const Panel = panelObiektu(proba);
                  return (
                    <Panel
                      // Inny obiekt — świeży stan błędów (bez alertu poprzedniego).
                      key={zaznaczony.id}
                      obiekt={zaznaczony}
                      dzialka={projekt.site}
                      bok={bok ?? 0}
                      naBok={ustawBokOdleglosci}
                      lancuch={lancuch}
                      naLancuch={ustawLancuch}
                      dodawanieOtworu={dodawanieOtworu}
                      kondygnacja={kondygnacjaOtworow}
                      naDodawanieOtworu={wlaczDodawanieOtworu}
                      naKondygnacje={ustawAktywnaKondygnacje}
                      pokoj={pokoj}
                      naPokoj={ustawPokoj}
                      mebel={mebel}
                      naMebel={ustawMebel}
                      schody={schody}
                      naSchody={ustawSchody}
                      naOdznacz={() => zaznacz(null)}
                      naPolozenie={ustawNarozne}
                    />
                  );
                }}
              </Leniwie>
            )}

            {/* Widok 3D (E23-01a: w trybie 3D panel otwiera się tu, nie na wierzchołkach działki): osobna karta w kolumnie paneli — nic nie zasłania sceny ani suwaka budowy. */}
            {byl3d && widokEfektywny !== '2d' && !rysowanie && (
              <section aria-label="Widok 3D" className="karta p-3 text-sm">
                <PrzyciskPomocy panel="widok-3d" tytul="Widok 3D" />
              </section>
            )}

            {rysowanie ? (
              <Leniwie opis="rysowanie granicy">
                {(proba) => {
                  const Rysowanie = panelRysowania(proba);
                  return <Rysowanie stan={rysowanie} ustaw={ustawRysowanie} />;
                }}
              </Leniwie>
            ) : (
              <PanelDzialki
                naNumery={ustawNumeryPanelu}
                naRysuj={() => {
                  // Rysowanie granicy wyłącza tryb dodawania wymiaru (nie wraca po nim sam).
                  ustawDodawanieWymiaru(false);
                  ustawDodawanieOtworu(null);
                  ustawRysowanie({ punkty: [], kursor: null });
                }}
              />
            )}

            {!rysowanie && (gotowceWlaczone() || asystentWlaczony()) && (
              <section aria-label="Na start" className="karta flex flex-wrap gap-2 p-3 text-sm">
                <PrzyciskPomocy panel="na-start" tytul="Na start" />
                {asystentWlaczony() && (
                  <Przycisk
                    ref={przyciskAsystenta}
                    className="max-sm:min-h-11"
                    aria-expanded={asystentOtwarty}
                    onClick={() => {
                      migawkaAsystenta.current = false;
                      ustawAsystentOtwarty(true);
                    }}
                  >
                    Asystent — krok po kroku
                  </Przycisk>
                )}
                {gotowceWlaczone() && (
                  <Przycisk
                    ref={przyciskGotowcow}
                    className="max-sm:min-h-11"
                    aria-expanded={gotoweOtwarte}
                    onClick={() => ustawGotoweOtwarte(true)}
                  >
                    Gotowe układy
                  </Przycisk>
                )}
              </section>
            )}

            {!rysowanie && (
              <Paleta
                naDodaj={(typ) => dodajZPalety(typ)}
                naDodajSchody={przelacznik ? dodajSchody : undefined}
              />
            )}

            {/* E16-05: panel wymiarów doczytuje się po pierwszej interakcji (budżet JS startowego). */}
            {!rysowanie && (
              <Doczytywane opis="wymiary i lista obiektów">
                {(proba) => {
                  const Wymiary = panelWymiarow(proba);
                  const Lista = listaObiektow(proba);
                  return (
                    <>
                      <Wymiary
                        wymiary={projekt.dimensions}
                        dodawanie={dodawanieWymiaru}
                        naDodawanie={wlaczDodawanieWymiaru}
                      />
                      <Lista
                        obiekty={projekt.objects}
                        zaznaczone={zaznaczone.map((o) => o.id)}
                        naZaznacz={zaznacz}
                      />
                    </>
                  );
                }}
              </Doczytywane>
            )}

            {!rysowanie && (
              <section
                aria-label="Schowek i zaznaczanie"
                className="flex flex-wrap items-center gap-1.5 karta p-3 text-sm"
              >
                <Przycisk
                  aria-pressed={trybWielu}
                  title="Dotyk dokłada obiekt do zaznaczenia albo go zdejmuje"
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
                <PrzyciskPomocy panel="schowek" tytul="Kopiowanie i powielanie" />
              </section>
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

            {!rysowanie && budowaLubListy() && (
              <Doczytywane opis="plan budowy">
                {(proba) => {
                  const Plan = panelPlanuBudowy(proba);
                  return <Plan naZaznacz={zaznacz} />;
                }}
              </Doczytywane>
            )}

            {!rysowanie && kosztorysWlaczony() && (
              <Doczytywane opis="kosztorys">
                {(proba) => {
                  const Kosztorys = panelKosztorysu(proba);
                  return <Kosztorys />;
                }}
              </Doczytywane>
            )}

            <section aria-label="Projekt" className="karta p-4">
              <h2 className="mb-2 font-semibold">Projekt</h2>
              <p className="text-sm text-tekst-slaby">
                Działka — wierzchołki: {projekt.site.boundary.length} ·{' '}
                <span data-testid="pole-dzialki">
                  pole {formatujPole(pole(projekt.site.boundary))}
                </span>{' '}
                · obiekty: {projekt.objects.length} · zmian w historii: {projekt.history.length}
              </p>
            </section>
          </div>
        </aside>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-obramowanie bg-powierzchnia px-3 py-1.5 text-xs sm:px-4 niski:flex-nowrap niski:py-0">
        {/* Lewa część zawija się we własnym pudle, obok linku (cel dotyku 44 px) — stopka nie rośnie. */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-0.5">
          <StatusZapisu status={statusAutozapisu} />
          <StanSieci />
          <span className="text-tekst-slaby">
            Narzędzie poglądowe
            {/* Na wąskim ekranie skrót (pełne zastrzeżenie — „O Planerze”), żeby stopka miała
              jeden wiersz i nie zabierała wysokości rzutowi. */}
            <span className="hidden sm:inline">
              {' '}
              — wiążące są projekt, MPZP/WZ i decyzje urzędu
            </span>
            .
          </span>
        </div>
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
