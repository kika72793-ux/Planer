import {
  Component,
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useId,
  useState,
  type ReactNode,
} from 'react';
import { PrzyciskUdostepnij, pobierzPlik } from '@/ui/Udostepnij';
import { Canvas, useThree } from '@react-three/fiber';
import type { Projekt } from '@/projekt/schemat';
import { AdaptacjaJakosci } from './AdaptacjaJakosci';
import { Diagnostyka, SondaRenderera, StanRenderera } from './Diagnostyka';
import { HakTestowy } from './HakTestowy';
import {
  dprPoziomu,
  poziomJakosci,
  profilJakosci,
  promienCieniPoziomu,
  wymuszenieTrawy,
} from './jakosc';
import { Kamera, type KadrNaZadanie, type UchwytKamery } from './Kamera';
import { ustawKadrOdDrogi } from './kamera';
import { modelSceny } from './model';
import { Modele } from './Modele';
import { Podklady3D } from './Podklad3D';
import {
  PrzelotKamery,
  PrzyciskiPrezentacji,
  ZdjecieSceny,
  type UchwytZdjecia,
} from './Prezentacja';
import {
  LICZBA_UJEC,
  nazwaPlikuZdjecia,
  PREZENTACJA_WLACZONA,
  ROZDZIELCZOSCI,
  type IdRozdzielczosci,
  type InfoZdjecia,
  type StanPrezentacji,
} from './prezentacja';
import type { StanPodkladow } from '@/ui/podklad';
import { czyDiagnostyka, PomiarKlatek } from './pomiar';
import {
  KOMUNIKAT_DOTYK,
  KOMUNIKAT_KLAWIATURA,
  NakladkaDotyku,
  PetlaSpaceru,
  useZdarzeniaSpaceru,
} from './Spacer';
import { indeksSpaceru, SterowanieSpaceru, startPieszego, type StanPieszego } from './spacer';
import { Swiatla } from './Swiatla';
import { AZYMUT_SLONCA, slonce as obliczSlonce, WYSOKOSC_SLONCA } from './oswietlenie';
import { czasPoczatkowy, PanelSlonca, type CzasSlonca } from './PanelSlonca';
import { useKatalogMebli } from './Meble3D';
import { domMaMeble, MEBLE_WLACZONE } from './meble3d';
import type { WidokBudowy } from '@/budowa/model3dWCzasie';
import { kluczBudowy, type BudowaSceny, type ParametryFundamentu } from './budowa3d';
import { opcjePrzelacznika, wybranaKondygnacja } from './kondygnacje3d';
import { PrzelacznikJakosci } from './PrzelacznikJakosci';
import { PrzelacznikKondygnacji } from './PrzelacznikKondygnacji';
import { PanelWidoku } from './PanelWidoku';
import { PodgladLadowania } from './PodgladLadowania';
import { akcjaZKlawisza, opisAkcji, type AkcjaOrbity } from './sterowanieOrbity';
import { EKSPORT_GLTF_WLACZONY, nazwaPlikuEksportu, PODPOWIEDZ_EKSPORTU } from './eksportGltf';
import { PanelFotorealizmu } from './PanelFotorealizmu';
import { BRAK_FOTOREALIZMU, FOTOREALIZM_WLACZONA, type InfoFotorealizmu } from './fotorealizm';
import { Teren, type DaneTerenuSceny } from './Teren';
import { siatkaZBloku, tenSamTeren, zbudujTeren, type TerenNmt } from './terenNmt';
import type { BlokWysokosci, SiatkaWysokosci } from '@/gis/nmt';
import {
  informacjaPoUtracie,
  pamiecJakosci,
  poziomDlaTrybu,
  trybPoUtracieKontekstu,
  wczytajTryb,
  zapiszTryb,
  type TrybJakosci,
} from './trybJakosci';
import { Efekty, Tonowanie } from './grafika/Efekty';
import { Niebo } from './grafika/Niebo';
import { parametrySwiatla } from './grafika/niebo';
import { polozenieDzialki, polozenieSloncaWarszawa } from './grafika/polozenieSlonca';
import { Powierzchnie } from './grafika/Powierzchnie';
import { SwiatloNocne } from './grafika/SwiatloNocne';
import { Trawa } from './grafika/Trawa';
import { AtrybucjaGeoportalu } from './grafika/AtrybucjaGeoportalu';
import { atrybucjaNmt, polaczAtrybucje } from './grafika/atrybucje';
import type { OrtofotoSceny } from './grafika/ortofoto';
import { useTeksturaOrto } from './grafika/useTeksturaOrto';
import { Wiatr } from './grafika/Wiatr';
import { PrzygotowanieSceny } from './grafika/Przygotowanie';
import { fabrykaRenderera } from './grafika/renderer';
import { RozpoznawanieKlikniecia } from './zaznaczanie';
import { znacznik } from './znaczniki';

const FOV = 45;

/** Podpowiedź klawiszy orbity (czytnik ekranu czyta ją po nazwie widoku). */
const PODPOWIEDZ_ORBITY =
  'Strzałki obracają widok, plus i minus przybliżają i oddalają, Shift ze strzałkami przesuwa, Home dopasowuje widok do działki.';

/** Dane terenu wstrzyknięte przez test e2e (blok jak w odpowiedzi `api/gis`); poza buildem e2e nieużywane. */
function siatkaTestowa(): SiatkaWysokosci | null {
  const blok = (window as { __nmtTestowy?: BlokWysokosci }).__nmtTestowy;
  return blok ? siatkaZBloku(blok) : null;
}
/** Zdjęcie terenu wstrzyknięte przez test e2e (`window.__ortofotoTestowe`); poza buildem e2e nieużywane. */
function ortofotoTestowe(): OrtofotoSceny | null {
  return (window as { __ortofotoTestowe?: OrtofotoSceny }).__ortofotoTestowe ?? null;
}
const BRAK_ZAZNACZONYCH: readonly string[] = [];
/** Zwłoka (ms) między ruchem suwaka godziny a przeliczeniem nieba i cieni. */
const ZWLOKA_SLONCA_MS = 250;
/** Jak długo widać informację o obniżeniu jakości po utracie kontekstu grafiki. */
const CZAS_INFORMACJI_MS = 10_000;

/** Czas (ms), po którym czekanie na namalowanie nakładki się kończy (karta w tle nie maluje). */
const LIMIT_MALOWANIA_MS = 500;

/** Czeka, aż przeglądarka namaluje bieżący stan (dwa odświeżenia), nie dłużej niż `LIMIT_MALOWANIA_MS`. */
function poMalowaniu(): Promise<void> {
  return new Promise((ok) => {
    const limit = setTimeout(ok, LIMIT_MALOWANIA_MS);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        clearTimeout(limit);
        ok();
      }),
    );
  });
}

const PRZYCISK =
  'rounded border border-obramowanie-mocne bg-powierzchnia/90 px-2 py-1.5 text-sm whitespace-nowrap text-tekst hover:bg-powierzchnia-2 sm:px-3 niski:px-1.5 niski:text-xs';

function Komunikat({ tresc, dzialanie }: { tresc: string; dzialanie?: ReactNode }) {
  return (
    <div
      role="alert"
      data-testid="scena-3d-komunikat"
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-powierzchnia-2 p-6 text-center text-tekst"
    >
      <p>{tresc}</p>
      {dzialanie}
    </div>
  );
}

/** Błąd tworzenia kontekstu WebGL (R3F rzuca go z `Canvas`; treść zależy od przeglądarki). */
function czyBladWebGL(blad: unknown): boolean {
  const tresc = blad instanceof Error ? `${blad.name} ${blad.message}` : String(blad);
  return /webgl|rendering context|graphics context/i.test(tresc);
}

/** Łapie błędy sceny: osobny komunikat dla braku WebGL i dla innych błędów (z ponowieniem). */
class GranicaSceny extends Component<
  { children: ReactNode; naPonowienie: () => void },
  { blad: unknown; jest: boolean; proba: number }
> {
  override state = { blad: null as unknown, jest: false, proba: 0 };
  static getDerivedStateFromError(blad: unknown) {
    return { blad, jest: true };
  }
  override render() {
    if (!this.state.jest) {
      return <Fragment key={this.state.proba}>{this.props.children}</Fragment>;
    }
    if (czyBladWebGL(this.state.blad)) {
      return (
        <Komunikat tresc="Nie można uruchomić widoku 3D: przeglądarka lub urządzenie nie udostępnia WebGL. Rzut 2D działa dalej." />
      );
    }
    return (
      <Komunikat
        tresc="Widok 3D przestał działać z powodu błędu. Rzut 2D działa dalej."
        dzialanie={
          <button
            type="button"
            onClick={() => {
              this.props.naPonowienie();
              this.setState((s) => ({ blad: null, jest: false, proba: s.proba + 1 }));
            }}
            className="rounded border border-obramowanie-mocne bg-powierzchnia px-3 py-1.5 text-sm text-tekst hover:bg-powierzchnia-2"
          >
            Spróbuj ponownie
          </button>
        }
      />
    );
  }
}

/**
 * Utrata kontekstu grafiki (np. brak pamięci GPU) → komunikat z przyciskiem; przywrócenie → nowy
 * `Canvas`. Nasłuchujemy `onDeviceLost` renderera (oryginał zostaje wywołany): działa na obu
 * backendach — WebGL2 woła go po `webglcontextlost`, a WebGPU nie wysyła żadnego zdarzenia na płótnie.
 * `WebGPURenderer` po utracie urządzenia nie wraca do pracy (three ustawia `_isDeviceLost` na stałe;
 * potem `render` nic nie robi), więc samo `webglcontextrestored` nie wystarcza: trzeba zbudować nowy
 * renderer, czyli nowy `Canvas` (`naPrzywrocenie`, jak „Odśwież widok 3D”). Zdarzenia z już
 * odmontowanego `Canvas` nie docierają: sprzątanie przywraca oryginalny `onDeviceLost`.
 */
function ObslugaKontekstu({
  naUtrate,
  naPrzywrocenie,
}: {
  naUtrate: () => void;
  naPrzywrocenie: () => void;
}) {
  // Renderer czytamy ze stanu R3F (`get`) w efekcie: to jego `onDeviceLost` podmieniamy.
  const pobierz = useThree((s) => s.get);
  // Najnowsze funkcje przez ref: nasłuch nie jest zakładany od nowa przy każdym renderze sceny.
  const utrata = useRef(naUtrate);
  const przywrocenie = useRef(naPrzywrocenie);
  useEffect(() => {
    utrata.current = naUtrate;
    przywrocenie.current = naPrzywrocenie;
  });
  useEffect(() => {
    const renderer = pobierz().gl as unknown as {
      onDeviceLost?: (info: unknown) => void;
      domElement: HTMLCanvasElement;
    };
    const oryginal = renderer.onDeviceLost;
    renderer.onDeviceLost = (info) => {
      oryginal?.call(renderer, info);
      utrata.current();
    };
    const powrot = () => przywrocenie.current();
    renderer.domElement.addEventListener('webglcontextrestored', powrot);
    return () => {
      renderer.onDeviceLost = oryginal;
      renderer.domElement.removeEventListener('webglcontextrestored', powrot);
    };
  }, [pobierz]);
  return null;
}

/**
 * Scena 3D projektu (ADR-021). Tylko czyta projekt (właściwość), niczego nie zapisuje.
 * Rysuje się na żądanie (`frameloop="demand"`): po zmianie projektu, ruchu kamery i rozmiaru.
 */
export default function Scena3D({
  projekt,
  kluczDopasowania = 0,
  kadrOdDrogi = 0,
  widoczny = true,
  zaznaczone = BRAK_ZAZNACZONYCH,
  naZaznacz,
  podklady,
  widokBudowy = null,
  fundamentBudowy,
  nmt,
  ortofoto,
  atrybucjaNmt: atrybucjaNmtProp,
  udostepnianie = false,
}: {
  projekt: Projekt;
  /** Przycisk „Udostępnij” przy zdjęciu sceny (E20-04c); wyłącznik z `app`. */
  udostepnianie?: boolean;
  /**
   * Teren z NMT (E11-03b, ADR-045): siatka wysokości działki z `src/gis` (poza projektem — jak podkłady).
   * Brak (`null`/`undefined`, offline, brak danych) — scena płaska jak dotąd, bez błędów. Wyłącznik:
   * `PoziomJakosci.terenNmt` (0). W buildzie e2e, gdy prop nie jest podany, dane może wstrzyknąć test
   * (`window.__nmtTestowy`, blok jak w odpowiedzi `api/gis`).
   */
  nmt?: SiatkaWysokosci | null;
  /**
   * Zdjęcie jako tekstura terenu (E11-03c, ADR-045): układ mozaiki, adres obrazu i atrybucja z danych (poza
   * projektem). Brak — teren z trawą jak dotąd. Wyłącznik: `PoziomJakosci.teksturaOrto` (0; rozmiar tekstury
   * w px). Atrybucja widoczna w nakładce sceny, dopóki tekstura jest wczytana. W buildzie e2e, gdy prop
   * nie jest podany: `window.__ortofotoTestowe`.
   */
  ortofoto?: OrtofotoSceny | null;
  /**
   * Atrybucja NMT z datą pobrania (z aplikacji; E11-09): pokazywana, gdy scena ma teren z NMT — także bez zdjęcia.
   * Brak — tekst z `dane/gis/zrodla.json` bez daty.
   */
  atrybucjaNmt?: string | null;
  /** Podkłady lokalne (rzut wnętrza, zdjęcie domu) — poza projektem. */
  podklady?: StanPodkladow;
  /** Zmiana (np. wczytanie pliku) dopasowuje kamerę do nowej działki i kończy spacer. */
  kluczDopasowania?: number;
  /** Żądanie kadru od drogi (E23-02b): kolejny numer ustawia kamerę orbity na 1,6 m od strony boku drogi (0 — brak). */
  kadrOdDrogi?: number;
  /** Widok 3D jest na ekranie; ukrycie kończy spacer (ADR-024). */
  widoczny?: boolean;
  /** Id zaznaczonych obiektów (ADR-026), ostatni = główny; podświetlane w scenie. */
  zaznaczone?: readonly string[];
  /**
   * Wybór obiektu kliknięciem (ADR-026): `(id, shift)`; klik w pustą przestrzeń daje `(null, shift)`.
   * Decyzję (odznaczenie, tryb wielu) podejmuje wywołujący. Bez tego (i w spacerze) scena
   * niczego nie podpina.
   */
  naZaznacz?: (id: string | null, przelacz: boolean, mebelId?: string) => void;
  /**
   * Budynek „na dzień” (E16-03b, ADR-041): widok z `src/budowa` (`widokBudowyNaDzien`) albo null — pełny dom.
   * Scena przebudowuje budynki (części, kondygnacje, fundament, surowy mur) i filtruje obiekty; spacer i eksport
   * glTF zawsze pokazują pełny dom. Wyłącznik: `PoziomJakosci.budowa`.
   */
  widokBudowy?: WidokBudowy | null;
  /** Parametry fundamentu (z `dane/budowa/model-3d.json`); brak — `FUNDAMENT_DOMYSLNY`. */
  fundamentBudowy?: ParametryFundamentu;
}) {
  znacznik('scena-render');
  // Teren, słońce i kamera cienia zależą tylko od działki: zmiana obiektu ich nie przelicza.
  const model = useMemo(() => modelSceny(projekt.site), [projekt.site]);
  // „Obejrzyj w 3D” (E23-02b): kadr od drogi liczony z działki; brak drogi — kadr domyślny.
  const kadr = useMemo<KadrNaZadanie | null>(() => {
    if (kadrOdDrogi <= 0 || !projekt.site.road) return null;
    return {
      klucz: kadrOdDrogi,
      ustawienie: (fov, proporcja) => ustawKadrOdDrogi(projekt, fov, proporcja),
    };
  }, [kadrOdDrogi, projekt]);
  const siatkaNmt = useMemo(
    () => nmt ?? (import.meta.env.MODE === 'e2e' ? siatkaTestowa() : null),
    [nmt],
  );
  // Model terenu: po zmianie projektu zostaje ta sama referencja, jeśli podłoża (budynki, nawierzchnie) są te same —
  // inaczej każda edycja (np. nazwy) przebudowywałaby siatkę terenu.
  const nowyTeren = useMemo(
    () =>
      siatkaNmt
        ? zbudujTeren({ siatka: siatkaNmt, site: projekt.site, obiekty: projekt.objects })
        : null,
    [siatkaNmt, projekt.site, projekt.objects],
  );
  const [stanTerenu, ustawStanTerenu] = useState<TerenNmt | null>(nowyTeren);
  let terenNmt = stanTerenu;
  if (!tenSamTeren(stanTerenu, nowyTeren)) {
    ustawStanTerenu(nowyTeren);
    terenNmt = nowyTeren;
  }
  const dotyk = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);
  const jakosc = useMemo(() => profilJakosci(dotyk), [dotyk]);
  // `?trawa=1|0` (E9-04): wymuszenie trawy mimo ograniczenia renderowania programowego albo jej wyłączenie.
  const trawaWymuszona = useMemo(() => wymuszenieTrawy(window.location.search), []);
  // Jakość (ADR-025, E9-03b): tryb wybrany w interfejsie i zapamiętany w `localStorage` (brak → Auto).
  // Auto: poziom startowy z profilu, dalej adaptacja po czasach klatek spaceru; inaczej stały poziom.
  const [wybor, ustawWybor] = useState<TrybJakosci>(() => wczytajTryb());
  const [poziom, ustawPoziom] = useState(() => poziomDlaTrybu(wybor, jakosc.poziomStartowy));
  // Teren z NMT (E11-03b): poziom z `terenNmt` = 0 wyłącza go całkiem (scena płaska jak przed etapem 11).
  const teren = poziomJakosci(poziom).terenNmt > 0 ? terenNmt : null;
  const wysokoscTerenu = teren?.wysokosc ?? null;
  const ortofotoWejscie = useMemo(
    () => ortofoto ?? (import.meta.env.MODE === 'e2e' ? ortofotoTestowe() : null),
    [ortofoto],
  );
  const maksBokOrto = poziomJakosci(poziom).teksturaOrto;
  const orto = maksBokOrto > 0 ? ortofotoWejscie : null;
  const teksturaOrto = useTeksturaOrto(orto, maksBokOrto);
  // Atrybucje (ADR-045): NMT zawsze przy terenie z NMT, zdjęcie przy wczytanej teksturze.
  const tekstAtrybucji = polaczAtrybucje(
    teren ? (atrybucjaNmtProp ?? atrybucjaNmt()) : null,
    orto && teksturaOrto ? orto.atrybucja : null,
  );
  const droga = projekt.site.road?.edge;
  const daneTerenu = useMemo<DaneTerenuSceny | null>(
    () =>
      teren
        ? {
            model: teren,
            srodek: model.srodek,
            granica: projekt.site.boundary as readonly [number, number][],
            krawedzDrogi: droga,
          }
        : null,
    [teren, model.srodek, projekt.site.boundary, droga],
  );
  // Renderer (E9-08) wybieramy wg poziomu na starcie (zapamiętany wybór albo profil): zmiana backendu
  // wymaga nowego `Canvas`, więc późniejszy wybór poziomu go nie przełącza. Wyjątek: odtworzenie sceny
  // po utracie kontekstu przy Ultra (`odtworz`) — nowy `Canvas` dostaje renderer niższego poziomu.
  const [rendererWebGL, ustawRendererWebGL] = useState(
    () => poziomJakosci(poziom).renderer === 'webgl',
  );
  const fabryka = useMemo(() => fabrykaRenderera(rendererWebGL), [rendererWebGL]);
  // Wyłączenie adaptacji w panelu diagnostycznym (nie jest zapamiętywane); ręczny wybór trybu też ją wyłącza.
  const [adaptacja, ustawAdaptacje] = useState(true);
  const adaptacjaAktywna = adaptacja && wybor === 'auto';
  const wybierzJakosc = useCallback(
    (nowy: TrybJakosci) => {
      if (nowy === 'auto') ustawAdaptacje(true);
      // Auto z Auto nie cofa poziomu wybranego przez adaptację; Auto po ręcznym — poziom startowy.
      if (nowy === wybor && nowy === 'auto') return;
      ustawWybor(nowy);
      ustawPoziom(poziomDlaTrybu(nowy, jakosc.poziomStartowy));
      zapiszTryb(pamiecJakosci(), nowy);
    },
    [wybor, jakosc.poziomStartowy],
  );
  // Przełącznik adaptacji w panelu diagnostycznym: wyłączenie jest tymczasowe (bez zapisu), włączenie
  // to wybór „Auto” (po ręcznym wyborze wraca poziom startowy).
  const naAdaptacje = useCallback(
    (wlaczona: boolean) => (wlaczona ? wybierzJakosc('auto') : ustawAdaptacje(false)),
    [wybierzJakosc],
  );
  // Słońce (E9-02): data i godzina z nakładki + położenie działki → azymut i wysokość.
  const [czas, ustawCzas] = useState<CzasSlonca>(() => czasPoczatkowy(import.meta.env.MODE));
  const origin2180 = projekt.site.origin2180;
  // Scena (niebo PMREM, mapa cieni) przelicza się dopiero, gdy suwak chwilę postoi.
  const [czasSceny, ustawCzasSceny] = useState(czas);
  useEffect(() => {
    const t = setTimeout(() => ustawCzasSceny(czas), ZWLOKA_SLONCA_MS);
    return () => clearTimeout(t);
  }, [czas]);
  const miejsce = useMemo(() => polozenieDzialki({ origin2180 }), [origin2180]);
  const polozenie = useMemo(
    () =>
      polozenieSloncaWarszawa(czasSceny.data, czasSceny.minuty, miejsce.szerokosc, miejsce.dlugosc),
    [czasSceny, miejsce],
  );
  // Nieprawidłowa data (np. puste pole) → ostatnie stałe położenie z E3-01.
  const polozenieSlonca = polozenie ?? { azymut: AZYMUT_SLONCA, wysokosc: WYSOKOSC_SLONCA };
  const slonceSceny = useMemo(
    () =>
      obliczSlonce(
        projekt.site.north,
        model.obwiednia,
        polozenieSlonca.azymut,
        polozenieSlonca.wysokosc,
      ),
    [projekt.site.north, model.obwiednia, polozenieSlonca.azymut, polozenieSlonca.wysokosc],
  );
  const swiatloSceny = useMemo(
    () => parametrySwiatla(polozenieSlonca.wysokosc),
    [polozenieSlonca.wysokosc],
  );

  const [pomiarPanelu] = useState(() => new PomiarKlatek());
  const [pomiarAdaptacji] = useState(() => new PomiarKlatek());
  const pomiary = useMemo(() => [pomiarPanelu, pomiarAdaptacji], [pomiarPanelu, pomiarAdaptacji]);
  const [stanRenderera] = useState(() => new StanRenderera());
  const diagnostyka = useMemo(() => czyDiagnostyka(window.location.search), []);
  const [dopasowania, ustawDopasowania] = useState(0);
  const [utracony, ustawUtracony] = useState(false);
  const [proba, ustawProbe] = useState(0);
  // Jednozdaniowa informacja (znika po chwili), np. o obniżeniu jakości po utracie kontekstu grafiki.
  const [informacja, ustawInformacje] = useState('');
  useEffect(() => {
    if (!informacja) return;
    const t = setTimeout(() => ustawInformacje(''), CZAS_INFORMACJI_MS);
    return () => clearTimeout(t);
  }, [informacja]);
  // Utrata kontekstu przy ręcznie wybranym Ultra: po odtworzeniu schodzimy o poziom (patrz `odtworz`).
  const utrataPrzyUltra = useRef(false);
  // Napis „Przygotowuję scenę…” (E9-12) chowa `PrzygotowanieSceny` po pierwszej klatce — bez stanu
  // Reacta: ponowne renderowanie sceny w trakcie startu kosztowałoby kolejne klatki.
  const nakladka = useRef<HTMLDivElement>(null);
  const naNarysowana = useCallback(() => {
    if (nakladka.current) nakladka.current.style.display = 'none';
    // E20-08: koniec wstrzymania doczytań paneli (flaga z `app/Widok3D`).
    delete document.documentElement.dataset.l3d;
  }, []);
  // Spacer (ADR-024): tryb kamery, start pieszego (null poza spacerem) i komunikat.
  const [start, ustawStart] = useState<StanPieszego | null>(null);
  const [komunikat, ustawKomunikat] = useState('');
  const tryb = start ? 'spacer' : 'orbita';
  // Tryb prezentacji (E9-05): przelot kamery (ruchomy albo ujęcia statyczne) i zdjęcie PNG.
  const [prezentacja, ustawPrezentacje] = useState<StanPrezentacji>('brak');
  const [ujecie, ustawUjecie] = useState<number | null>(null);
  const [ostatnieZdjecie, ustawOstatnieZdjecie] = useState<InfoZdjecia | null>(null);
  const [plikZdjecia, ustawPlikZdjecia] = useState<File | null>(null);
  const uchwytZdjecia = useRef<UchwytZdjecia | null>(null);
  // Zdjęcie fotorealistyczne (E9-07): panel otwarty / zamknięty i ostatni stan (hak e2e, zaznaczenia).
  const [fotoOtwarte, ustawFotoOtwarte] = useState(false);
  const [infoFoto, ustawInfoFoto] = useState<InfoFotorealizmu>(BRAK_FOTOREALIZMU);
  const naStanFoto = useCallback((nowy: InfoFotorealizmu) => {
    // Sprzątanie panelu zeruje stan, ale wynik zwolnienia zasobów (`po`) zostaje do następnego zdjęcia.
    ustawInfoFoto((poprzedni) =>
      nowy.faza === 'brak' && !nowy.po && poprzedni.po
        ? { ...BRAK_FOTOREALIZMU, po: poprzedni.po }
        : nowy,
    );
  }, []);
  const naKoniecFoto = useCallback((komunikat: string) => {
    ustawFotoOtwarte(false);
    ustawInformacje(komunikat);
  }, []);
  // Panel diagnostyczny leży pod rzędem przycisków sceny; z przyciskami prezentacji rząd zawija się na telefonie.
  const rzadPrzyciskow = useRef<HTMLDivElement>(null);
  const [goraDiagnostyki, ustawGoraDiagnostyki] = useState(56);
  useLayoutEffect(() => {
    const rzad = rzadPrzyciskow.current;
    if (!diagnostyka || !rzad || typeof ResizeObserver === 'undefined') return;
    // Margines 8 px nad rzędem i 8 px pod nim; pierwszy odczyt przychodzi zaraz po `observe`.
    const obserwator = new ResizeObserver(() =>
      ustawGoraDiagnostyki(Math.ceil(rzad.getBoundingClientRect().height) + 16),
    );
    obserwator.observe(rzad);
    return () => obserwator.disconnect();
  }, [diagnostyka]);
  const rejestrujZdjecie = useCallback((u: UchwytZdjecia | null) => {
    uchwytZdjecia.current = u;
  }, []);
  const zatrzymajPrzelot = useCallback(() => {
    ustawPrezentacje((s) => (s === 'przelot' ? 'brak' : s));
    ustawUjecie(null);
  }, []);
  // „Pokaż do kondygnacji” (E13-01e): stan widoku, nie projektu; nieznane id (po zmianie projektu) = wszystkie.
  const [pokazDoWybor, ustawPokazDo] = useState<string | null>(null);
  const kondygnacjeWlaczone = poziomJakosci(poziom).kondygnacje;
  const przelacznikKondygnacji = useMemo(
    () => (kondygnacjeWlaczone ? opcjePrzelacznika(projekt.objects) : null),
    [projekt.objects, kondygnacjeWlaczone],
  );
  const pokazDo = przelacznikKondygnacji ? wybranaKondygnacja(projekt.objects, pokazDoWybor) : null;
  const domyZMeblami = useMemo(
    () => projekt.objects.some((o) => o.type === 'house' && domMaMeble(o)),
    [projekt.objects],
  );
  const katalogMebli = useKatalogMebli(MEBLE_WLACZONE && domyZMeblami);
  const indeks = useMemo(
    () => indeksSpaceru(projekt, pokazDo, katalogMebli),
    [projekt, pokazDo, katalogMebli],
  );
  // Budowa (E16-03b): w spacerze zawsze pełny dom. Referencja jest stała, dopóki widok się nie zmieni
  // (rodzic może liczyć widok w każdym renderze) — zmiana referencji przebudowuje siatki domów.
  // Tylko build e2e: widok budowy z haka `ustawDzienBudowy` (suwak „na dzień” to E16-03c, w interfejsie).
  const [widokE2e, ustawWidokE2e] = useState<WidokBudowy | null>(null);
  // Żądanie widoku z haka (dzień i tryb) — widok liczy się od nowa po każdej zmianie projektu (E22-08b:
  // odhaczenie punktu listy dokłada część/kondygnację bez ponownego wołania haka).
  const [zadanieE2e, ustawZadanieE2e] = useState<{ dzien: string; tryb: string } | null>(null);
  const ustawDzienBudowy = useCallback(async (dzien: string | null, trybBudowy = 'plan') => {
    if (import.meta.env.MODE !== 'e2e') return;
    ustawZadanieE2e(dzien === null ? null : { dzien, tryb: trybBudowy });
    if (dzien === null) ustawWidokE2e(null);
  }, []);
  useEffect(() => {
    if (import.meta.env.MODE !== 'e2e' || zadanieE2e === null) return;
    let zywy = true;
    void (async () => {
      const [proces, model, czas, schematProcesu, schematModelu] = await Promise.all([
        import('@dane/budowa/proces.json'),
        import('@dane/budowa/model-3d.json'),
        import('@/budowa/model3dWCzasie'),
        import('@/budowa/proces'),
        import('@/budowa/model3d'),
      ]);
      const procesDanych = schematProcesu.schematProcesu.parse(proces.default);
      const tryb =
        zadanieE2e.tryb === 'faktyczny' || zadanieE2e.tryb === 'wg-list' ? zadanieE2e.tryb : 'plan';
      const widokList =
        tryb === 'wg-list' && import.meta.env.MODE === 'e2e'
          ? await (await import('./listyE2e')).widokListE2e(projekt, procesDanych)
          : undefined;
      if (!zywy) return;
      ustawWidokE2e(
        czas.widokBudowyNaDzien(
          procesDanych,
          schematModelu.schematModelu3d.parse(model.default),
          projekt,
          zadanieE2e.dzien,
          tryb,
          widokList,
        ),
      );
    })();
    return () => {
      zywy = false;
    };
  }, [zadanieE2e, projekt]);
  const widokDoSceny = widokBudowy ?? widokE2e;
  const kandydatBudowy: BudowaSceny | null =
    widokDoSceny && tryb !== 'spacer'
      ? { widok: widokDoSceny, ...(fundamentBudowy ? { fundament: fundamentBudowy } : {}) }
      : null;
  const kluczWidokuBudowy = kandydatBudowy
    ? `${kluczBudowy(kandydatBudowy)}|${kandydatBudowy.widok.etapId}|${kandydatBudowy.widok.obiekty.join(',')}`
    : '';
  const [stalaBudowa, ustawStalaBudowe] = useState({
    klucz: kluczWidokuBudowy,
    wartosc: kandydatBudowy,
  });
  let budowa = stalaBudowa.wartosc;
  if (stalaBudowa.klucz !== kluczWidokuBudowy) {
    budowa = kandydatBudowy;
    ustawStalaBudowe({ klucz: kluczWidokuBudowy, wartosc: kandydatBudowy });
  }
  const kontener = useRef<HTMLDivElement>(null);
  const przyciskSpaceru = useRef<HTMLButtonElement>(null);
  const bylSpacer = useRef(false);
  const uchwytKamery = useRef<UchwytKamery | null>(null);
  const [sterowanie] = useState(() => new SterowanieSpaceru());
  const rejestrujKamere = useCallback((u: UchwytKamery | null) => {
    uchwytKamery.current = u;
  }, []);

  const zakoncz = useCallback((tresc = '') => {
    ustawStart(null);
    ustawKomunikat(tresc);
  }, []);
  const naUtrate = useCallback(() => {
    utrataPrzyUltra.current = trybPoUtracieKontekstu(wybor) !== null;
    ustawUtracony(true);
  }, [wybor]);
  // Nowy `Canvas` (nowy renderer): po przywróceniu kontekstu i z przycisku „Odśwież widok 3D”. Zaczyna od
  // orbity, więc kończymy spacer (ADR-024). Utrata przy ręcznym Ultra: o poziom niżej na tę sesję — bez
  // `zapiszTryb`, zapamiętany wybór użytkownika zostaje.
  const odtworz = useCallback(() => {
    const nizszy = utrataPrzyUltra.current ? trybPoUtracieKontekstu(wybor) : null;
    utrataPrzyUltra.current = false;
    if (nizszy !== null) {
      const poziomNizszy = poziomDlaTrybu(nizszy, jakosc.poziomStartowy);
      ustawWybor(nizszy);
      ustawPoziom(poziomNizszy);
      // Ultra to WebGPU (tabela poziomów); po utracie urządzenia wracamy na WebGL2, jak poziom niżej.
      ustawRendererWebGL(poziomJakosci(poziomNizszy).renderer === 'webgl');
    }
    zakoncz();
    // Nowy renderer: przelot i zdjęcie (z rozmiarem starego) nie mają już czego kończyć.
    ustawPrezentacje('brak');
    ustawUjecie(null);
    ustawFotoOtwarte(false);
    ustawInformacje(nizszy !== null ? informacjaPoUtracie(nizszy) : '');
    ustawUtracony(false);
    ustawProbe((n) => n + 1);
  }, [wybor, jakosc.poziomStartowy, zakoncz]);
  const rozpocznij = () => {
    zatrzymajPrzelot();
    const wynik = startPieszego(projekt, indeks, pokazDo);
    if (!wynik.ok) {
      ustawKomunikat(wynik.blad);
      return;
    }
    uchwytKamery.current?.zapamietaj();
    sterowanie.zeruj();
    ustawKomunikat(dotyk ? KOMUNIKAT_DOTYK : KOMUNIKAT_KLAWIATURA);
    ustawStart(wynik.wartosc);
  };
  // Ukrycie widoku 3D albo nowy plik kończy spacer (dopasowanie stanu w trakcie renderu).
  const [poprzedni, ustawPoprzedni] = useState({ widoczny, kluczDopasowania });
  if (poprzedni.widoczny !== widoczny || poprzedni.kluczDopasowania !== kluczDopasowania) {
    ustawPoprzedni({ widoczny, kluczDopasowania });
    if (start) {
      ustawStart(null);
      ustawKomunikat('');
    }
    if (prezentacja === 'przelot') {
      ustawPrezentacje('brak');
      ustawUjecie(null);
    }
    if (fotoOtwarte) ustawFotoOtwarte(false);
  }
  // Spacer kończy zdjęcie fotorealistyczne (panel jest tylko w orbicie).
  if (tryb !== 'orbita' && fotoOtwarte) ustawFotoOtwarte(false);
  const naPrzelot = () => {
    if (prezentacja !== 'brak' || utracony || tryb !== 'orbita') return;
    // `prefers-reduced-motion`: zamiast ruchu cztery ujęcia statyczne (narożniki) z przyciskiem „Dalej”.
    const ruch = !(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    ustawUjecie(ruch ? null : 0);
    ustawPrezentacje('przelot');
  };
  const naDalej = () => {
    if (ujecie === null) return;
    if (ujecie + 1 >= LICZBA_UJEC) zatrzymajPrzelot();
    else ustawUjecie(ujecie + 1);
  };
  // Esc kończy przelot (nie dociera wtedy do skrótów edytora: odznaczenia obiektu).
  useEffect(() => {
    if (prezentacja !== 'przelot') return;
    const naKlawisz = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      zatrzymajPrzelot();
    };
    window.addEventListener('keydown', naKlawisz, true);
    return () => window.removeEventListener('keydown', naKlawisz, true);
  }, [prezentacja, zatrzymajPrzelot]);
  // Zdjęcie PNG (E9-05): nakładka „Przygotowuję zdjęcie…” musi być namalowana, zanim główny wątek zajmie się
  // renderowaniem; po zdjęciu czekamy na klatkę w pierwotnym rozmiarze, dopiero potem zdejmujemy nakładkę.
  const zrobZdjecie = async (id: IdRozdzielczosci, rozmycie: boolean) => {
    const uchwyt = uchwytZdjecia.current;
    const rozdzielczosc = ROZDZIELCZOSCI.find((r) => r.id === id);
    if (!uchwyt || !rozdzielczosc || prezentacja === 'zdjecie' || utracony) return;
    zatrzymajPrzelot();
    ustawPrezentacje('zdjecie');
    ustawInformacje('');
    try {
      await poMalowaniu();
      const wynik = await uchwyt.zrob({ rozdzielczosc, glebia: rozmycie });
      const plik = new File([wynik.blob], nazwaPlikuZdjecia(new Date()), { type: wynik.blob.type });
      pobierzPlik(plik);
      ustawPlikZdjecia(plik);
      const { szerokosc, wysokosc, bajty, lancuch, glebia } = wynik;
      ustawOstatnieZdjecie({ szerokosc, wysokosc, bajty, lancuch, glebia });
      ustawInformacje(
        `Zapisano zdjęcie ${szerokosc}×${wysokosc} px (${Math.max(1, Math.round(bajty / 1024))} kB).`,
      );
    } catch (blad) {
      ustawInformacje(
        `Nie udało się zrobić zdjęcia: ${blad instanceof Error ? blad.message : String(blad)}`,
      );
    } finally {
      await poMalowaniu();
      ustawPrezentacje('brak');
    }
  };
  // Eksport 3D (E9-06): model z projektu (nie z żywej sceny) do `.glb`; moduł eksportera doczytuje się dopiero tu.
  const eksportuje = useRef(false);
  const eksportuj3d = async () => {
    if (!EKSPORT_GLTF_WLACZONY || eksportuje.current || prezentacja === 'zdjecie' || utracony)
      return;
    eksportuje.current = true;
    zatrzymajPrzelot();
    ustawInformacje('Przygotowuję plik…');
    try {
      await poMalowaniu();
      const { eksportujGlb, pobierzPlikGlb } = await import('./grafika/eksportGltf');
      // Teren z NMT i zdjęcie trafiają do pliku, gdy włączone poziomem jakości (E11-03c); atrybucja → asset.copyright.
      const dane = await eksportujGlb(projekt, {
        nmt: teren ? siatkaNmt : null,
        ortofoto: orto,
        atrybucjaNmt: atrybucjaNmtProp ?? atrybucjaNmt(),
      });
      const nazwa = nazwaPlikuEksportu(new Date());
      pobierzPlikGlb(dane, nazwa);
      ustawInformacje(
        `Zapisano plik ${nazwa} (${Math.max(1, Math.round(dane.byteLength / 1024))} kB). ${PODPOWIEDZ_EKSPORTU}`,
      );
    } catch (blad) {
      ustawInformacje(
        `Nie udało się wyeksportować modelu: ${blad instanceof Error ? blad.message : String(blad)}`,
      );
    } finally {
      eksportuje.current = false;
    }
  };
  // Po spacerze fokus wraca na przycisk „Spacer” (kontener spaceru traci `tabIndex`).
  useEffect(() => {
    if (bylSpacer.current && tryb === 'orbita') przyciskSpaceru.current?.focus();
    bylSpacer.current = tryb === 'spacer';
  }, [tryb]);
  // Klik a przeciąganie orbity (ADR-026): ocena przy puszczeniu wskaźnika (przed `click` R3F).
  const [rozpoznawanie] = useState(() => new RozpoznawanieKlikniecia());
  const bylKlik = useRef(false);
  // Przelot i zdjęcie: bez wyboru obiektów (klik w scenę kończy przelot) i bez podświetlenia zaznaczenia w kadrze.
  const zaznaczanie = tryb === 'orbita' && prezentacja === 'brak' ? naZaznacz : undefined;
  const naWybor = useMemo(
    () =>
      zaznaczanie
        ? (id: string, przelacz: boolean, mebelId?: string) => {
            if (bylKlik.current) zaznaczanie(id, przelacz, mebelId);
          }
        : undefined,
    [zaznaczanie],
  );
  const naPudlo = zaznaczanie
    ? (e: { shiftKey: boolean }) => {
        if (bylKlik.current) zaznaczanie(null, e.shiftKey);
      }
    : undefined;
  // Początek gestu: kliknięcie sceny (płótna) kończy przelot ruchomy i nie jest początkiem zaznaczania;
  // gest zaczyna wtedy zwykłe sterowanie orbitą, bo `OrbitControls` dostaje to samo zdarzenie.
  const przelotRuchomy = prezentacja === 'przelot' && ujecie === null;
  const naDolCapture = (e: React.PointerEvent) => {
    if (przelotRuchomy && e.target instanceof HTMLCanvasElement) {
      zatrzymajPrzelot();
      return;
    }
    if (zaznaczanie) rozpoznawanie.dol(e);
  };
  const zdarzeniaKlikniecia = zaznaczanie
    ? {
        onPointerMoveCapture: (e: React.PointerEvent) => rozpoznawanie.ruch(e),
        onPointerUpCapture: (e: React.PointerEvent) => {
          bylKlik.current = rozpoznawanie.gora(e);
        },
        onPointerCancelCapture: (e: React.PointerEvent) => {
          rozpoznawanie.anuluj(e.pointerId);
          bylKlik.current = false;
        },
      }
    : {};
  const opisUjecia =
    prezentacja === 'przelot' && ujecie !== null
      ? `Ujęcie ${ujecie + 1} z ${LICZBA_UJEC}. „Dalej” pokazuje następne, „Zatrzymaj” kończy.`
      : '';
  const zdarzenia = useZdarzeniaSpaceru({
    aktywny: tryb === 'spacer',
    kontener,
    sterowanie,
    zakoncz: () => zakoncz(),
    komunikat: ustawKomunikat,
  });

  // Orbita z klawiatury i przycisków (E23-04b): ta sama akcja z obu źródeł; komunikat dla czytnika w `aria-live`.
  const idPodpowiedzi = useId();
  const [opisOrbity, ustawOpisOrbity] = useState({ tekst: '', n: 0 });
  const naAkcjeOrbity = useCallback(
    (akcja: AkcjaOrbity) => {
      if (akcja.typ === 'dopasuj') {
        zatrzymajPrzelot();
        ustawDopasowania((n) => n + 1);
      } else {
        // Ruch ręczny kończy przelot ruchomy (jak przeciągnięcie sceny).
        zatrzymajPrzelot();
        if (!uchwytKamery.current?.ruch(akcja)) return;
      }
      // Kolejny ten sam komunikat musi zmienić treść, inaczej czytnik go nie powtórzy.
      ustawOpisOrbity((p) => ({ tekst: opisAkcji(akcja), n: p.n + 1 }));
    },
    [zatrzymajPrzelot],
  );
  const naKlawiszOrbity = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Tylko klawisze naciśnięte na samym kontenerze: suwak słońca i przyciski mają własne strzałki.
    if (tryb !== 'orbita' || e.target !== e.currentTarget || e.defaultPrevented) return;
    const akcja = akcjaZKlawisza(e);
    if (!akcja) return;
    e.preventDefault();
    e.stopPropagation();
    naAkcjeOrbity(akcja);
  };

  return (
    <GranicaSceny naPonowienie={zakoncz}>
      <div
        ref={kontener}
        role={tryb === 'spacer' ? 'application' : 'region'}
        aria-label={
          tryb === 'spacer'
            ? 'Widok 3D — spacer: W A S D lub strzałki — ruch, Shift — szybciej, Esc — koniec'
            : 'Widok 3D'
        }
        aria-describedby={tryb === 'orbita' ? `${idPodpowiedzi}-orbita` : undefined}
        tabIndex={0}
        data-testid="scena-3d"
        className="relative h-full w-full touch-none focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-fokus"
        onKeyDown={naKlawiszOrbity}
        {...zdarzenia}
        {...zdarzeniaKlikniecia}
        onPointerDownCapture={naDolCapture}
      >
        <Canvas
          // Klucze rodzeństwa muszą się różnić: `Canvas` i napis niżej z tym samym kluczem (`proba`)
          // dawały zdublowany klucz, więc React nie usuwał starego `Canvas` po odtworzeniu sceny
          // (w DOM zostawał drugi `<canvas>`, a stary renderer nie był zwalniany).
          key={`canvas-${proba}`}
          // Pierwsza klatka czeka na wstępną kompilację shaderów; `PrzygotowanieSceny` włącza `demand`.
          frameloop="never"
          gl={fabryka}
          shadows="percentage"
          dpr={Math.max(1, dprPoziomu(poziom, window.devicePixelRatio))}
          camera={{ fov: FOV, near: 0.1, far: 2000 }}
          style={{ touchAction: 'none' }}
          onPointerMissed={naPudlo}
        >
          <ObslugaKontekstu naUtrate={naUtrate} naPrzywrocenie={odtworz} />
          <Tonowanie />
          <AdaptacjaJakosci
            poziom={poziom}
            start={jakosc.poziomStartowy}
            aktywna={adaptacjaAktywna}
            pomiar={pomiarAdaptacji}
            naZmiane={ustawPoziom}
            sesja={start}
          />
          {diagnostyka && <SondaRenderera stan={stanRenderera} />}
          <Niebo
            azymut={polozenieSlonca.azymut}
            wysokosc={polozenieSlonca.wysokosc}
            north={projekt.site.north}
            poziom={poziom}
          />
          <Swiatla
            slonce={slonceSceny}
            swiatlo={swiatloSceny}
            poziom={poziom}
            promienCieni={promienCieniPoziomu(poziom, jakosc)}
            reczny={wybor !== 'auto'}
            dotyk={dotyk}
            obiekty={projekt.objects}
            site={projekt.site}
          />
          <Powierzchnie poziom={poziom} />
          <SwiatloNocne
            aktywne={swiatloSceny.noc && poziomJakosci(poziom).architektura.swiatloNocne}
          />
          <Efekty poziom={poziom} dotyk={dotyk} reczny={wybor !== 'auto'} />
          <ZdjecieSceny
            rejestruj={rejestrujZdjecie}
            poziom={poziom}
            dotyk={dotyk}
            reczny={wybor !== 'auto'}
          />
          <Teren
            teren={model.teren}
            poziom={poziom}
            nmt={daneTerenu}
            srodek={model.srodek}
            orto={orto}
            tekstura={teksturaOrto}
          />
          <Modele
            obiekty={projekt.objects}
            srodek={model.srodek}
            poziom={poziom}
            zaznaczone={prezentacja === 'brak' && !fotoOtwarte ? zaznaczone : BRAK_ZAZNACZONYCH}
            naWybor={naWybor}
            doKondygnacji={pokazDo}
            budowa={budowa}
            teren={teren}
          />
          {podklady && (
            <Podklady3D podklady={podklady} srodek={model.srodek} wysokoscTerenu={wysokoscTerenu} />
          )}
          {/* Roślinność (E9-04): wiatr tylko w spacerze (poziomy 0–2), trawa wokół pieszego (0–1). */}
          <Wiatr aktywny={tryb === 'spacer' && poziomJakosci(poziom).roslinnosc.wiatr} />
          {tryb === 'spacer' && !teren && poziomJakosci(poziom).roslinnosc.trawaPromienM > 0 && (
            <Trawa
              boundary={projekt.site.boundary}
              obiekty={projekt.objects}
              srodek={model.srodek}
              poziom={poziom}
              reczny={wybor !== 'auto'}
              wymuszenie={trawaWymuszona}
            />
          )}
          <Kamera
            obwiednia={model.obwiednia}
            srodek={model.srodek}
            dopasowania={dopasowania}
            kluczDopasowania={kluczDopasowania}
            kadr={kadr}
            poziom={poziom}
            tryb={tryb}
            rejestruj={rejestrujKamere}
            teren={teren}
          />
          {prezentacja === 'przelot' && tryb === 'orbita' && (
            <PrzelotKamery
              obwiednia={model.obwiednia}
              ujecie={ujecie}
              naKoniec={zatrzymajPrzelot}
            />
          )}
          {start && (
            <PetlaSpaceru
              projekt={projekt}
              indeks={indeks}
              start={start}
              srodek={model.srodek}
              sterowanie={sterowanie}
              naKoniec={zakoncz}
              pomiary={pomiary}
              wysokoscTerenu={wysokoscTerenu}
            />
          )}
          <PrzygotowanieSceny naNarysowana={naNarysowana} />
          {import.meta.env.MODE === 'e2e' && (
            <HakTestowy
              teren={model.teren.dzialka}
              srodek={model.srodek}
              spacer={sterowanie}
              pomiar={pomiarPanelu}
              poziom={poziom}
              poziomStartowy={jakosc.poziomStartowy}
              wybor={wybor}
              wymusPoziom={ustawPoziom}
              ustawDzienBudowy={ustawDzienBudowy}
              slonce={polozenieSlonca}
              prezentacja={{ stan: prezentacja, ujecie, zdjecie: ostatnieZdjecie }}
              fotorealizm={infoFoto}
              pokazDo={pokazDo}
              budowa={budowa}
              obiekty={projekt.objects}
              terenNmt={teren}
            />
          )}
        </Canvas>
        {/* Stan do pierwszej klatki (kompilacja shaderów trwa sekundę lub więcej). `aria-live`, ale bez
            `role="status"`: istniejące testy szukają jednego `role="status"` w `main`. */}
        <PodgladLadowania
          key={`przygotowanie-${proba}`}
          ref={nakladka}
          dzialka={model.teren.dzialka}
          tekstury={orto ? (teksturaOrto ? 'gotowe' : 'trwa') : 'brak'}
        />
        {/* Zdjęcie (E9-05): nakładka zasłania scenę (renderer na chwilę dostaje rozmiar zdjęcia) i blokuje
            gesty. Zawsze w DOM, żeby czytniki odczytały zmianę treści; `aria-live`, bez `role="status"`. */}
        <p
          aria-live="polite"
          data-testid="zdjecie-przygotowanie"
          className={
            prezentacja === 'zdjecie'
              ? 'absolute inset-0 z-30 flex cursor-progress items-center justify-center bg-tlo/80 text-tekst'
              : 'sr-only'
          }
        >
          {prezentacja === 'zdjecie' ? 'Przygotowuję zdjęcie…' : ''}
        </p>
        <div
          ref={rzadPrzyciskow}
          data-testid="scena-3d-przyciski"
          className="absolute top-2 right-2 z-40 flex max-w-[calc(100%-0.5rem)] flex-wrap justify-end gap-1.5 sm:gap-2 niski:flex-nowrap niski:gap-1"
        >
          {tryb === 'orbita' && (
            <PrzelacznikJakosci tryb={wybor} naWybor={wybierzJakosc} kontener={kontener} />
          )}
          {przelacznikKondygnacji && tryb === 'orbita' && (
            <PrzelacznikKondygnacji
              kondygnacje={przelacznikKondygnacji.kondygnacje}
              wybrana={pokazDo}
              naWybor={ustawPokazDo}
            />
          )}
          {PREZENTACJA_WLACZONA && tryb === 'orbita' && (
            <PrzyciskiPrezentacji
              stan={prezentacja}
              ujecie={ujecie}
              uchwyt={uchwytZdjecia}
              kontener={kontener}
              naZdjecie={(id, rozmycie) => void zrobZdjecie(id, rozmycie)}
              naFotorealizm={() => {
                if (!FOTOREALIZM_WLACZONA || prezentacja === 'zdjecie' || utracony) return;
                zatrzymajPrzelot();
                ustawInformacje('');
                ustawFotoOtwarte(true);
              }}
              naEksport={() => void eksportuj3d()}
              naPrzelot={naPrzelot}
              naDalej={naDalej}
              naZatrzymaj={zatrzymajPrzelot}
            />
          )}
          {tryb === 'orbita' && (
            <button
              type="button"
              onClick={() => {
                zatrzymajPrzelot();
                ustawDopasowania((n) => n + 1);
              }}
              className={PRZYCISK}
            >
              Dopasuj widok
            </button>
          )}
          {tryb === 'orbita' ? (
            <button ref={przyciskSpaceru} type="button" onClick={rozpocznij} className={PRZYCISK}>
              Spacer
            </button>
          ) : (
            <button
              ref={przyciskSpaceru}
              type="button"
              onClick={() => zakoncz()}
              className={PRZYCISK}
            >
              Zakończ spacer
            </button>
          )}
        </div>
        {/* Strefa komunikatów jest w DOM zawsze (czytniki odczytują zmianę treści); bez `role`,
            bo istniejące testy szukają jednego `role="status"` w `main`. Z panelem diagnostycznym
            komunikat zajmuje lewą połowę sceny (panel — prawą), więc się nie zasłaniają. */}
        <div
          aria-live="polite"
          aria-atomic="true"
          data-testid="scena-3d-status"
          className={
            komunikat || informacja || opisUjecia
              ? `pointer-events-none absolute top-2 left-2 z-20 rounded border border-obramowanie-mocne bg-powierzchnia/90 px-3 py-1.5 text-sm text-tekst ${diagnostyka ? 'max-w-[calc(50%-0.5rem)]' : 'max-w-[60%]'}`
              : 'sr-only'
          }
        >
          {komunikat || informacja || opisUjecia}
        </div>
        {udostepnianie && plikZdjecia && (
          <div className="absolute top-1/2 right-2 z-20 flex -translate-y-1/2 items-center gap-2">
            <PrzyciskUdostepnij
              className="min-h-11 min-w-11"
              generuj={async () => plikZdjecia}
              probka={{ nazwa: plikZdjecia.name, typ: plikZdjecia.type }}
              tytul="Zdjęcie sceny 3D"
              etykieta="Udostępnij zdjęcie"
            />
          </div>
        )}
        {FOTOREALIZM_WLACZONA && fotoOtwarte && tryb === 'orbita' && (
          <PanelFotorealizmu uchwyt={uchwytZdjecia} naStan={naStanFoto} naKoniec={naKoniecFoto} />
        )}
        {/* Lewy dolny róg: atrybucja (ADR-045) nad panelem słońca — nie zasłania przycisków ani statusu. */}
        {tekstAtrybucji ? (
          <div className="pointer-events-none absolute bottom-2 left-2 z-20 flex max-w-[calc(100%-6rem)] sm:max-w-[calc(100%-11rem)] flex-col items-start gap-1">
            <AtrybucjaGeoportalu tekst={tekstAtrybucji} />
            {tryb === 'orbita' && (
              <PanelSlonca
                czas={czas}
                naZmiane={ustawCzas}
                azymut={polozenieSlonca.azymut}
                wysokosc={polozenieSlonca.wysokosc}
                wUkladzie
              />
            )}
          </div>
        ) : (
          tryb === 'orbita' && (
            <PanelSlonca
              czas={czas}
              naZmiane={ustawCzas}
              azymut={polozenieSlonca.azymut}
              wysokosc={polozenieSlonca.wysokosc}
            />
          )
        )}
        {tryb === 'orbita' && (
          <>
            <p id={`${idPodpowiedzi}-orbita`} className="sr-only">
              {PODPOWIEDZ_ORBITY}
            </p>
            <p
              aria-live="polite"
              aria-atomic="true"
              data-testid="orbita-status"
              className="sr-only"
            >
              {opisOrbity.tekst}
              {opisOrbity.n % 2 === 0 ? '' : '\u00a0'}
            </p>
            <PanelWidoku naAkcje={naAkcjeOrbity} />
          </>
        )}
        {tryb === 'spacer' && dotyk && <NakladkaDotyku sterowanie={sterowanie} />}
        {diagnostyka && (
          <Diagnostyka
            pomiar={pomiarPanelu}
            stan={stanRenderera}
            poziom={poziom}
            adaptacja={adaptacjaAktywna}
            naAdaptacje={naAdaptacje}
            gora={goraDiagnostyki}
          />
        )}
        {utracony && (
          <Komunikat
            tresc="Utracono kontekst grafiki (WebGL). Poczekaj chwilę albo odśwież widok."
            dzialanie={
              <button
                type="button"
                onClick={odtworz}
                className="rounded border border-obramowanie-mocne bg-powierzchnia px-3 py-1.5 text-sm text-tekst hover:bg-powierzchnia-2"
              >
                Odśwież widok 3D
              </button>
            }
          />
        )}
      </div>
    </GranicaSceny>
  );
}
