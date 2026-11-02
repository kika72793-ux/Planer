import {
  Component,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import type { Projekt } from '@/projekt/schemat';
import { AdaptacjaJakosci } from './AdaptacjaJakosci';
import { Diagnostyka, SondaRenderera, StanRenderera } from './Diagnostyka';
import { HakTestowy } from './HakTestowy';
import { dprPoziomu, poziomJakosci, profilJakosci, promienCieniPoziomu } from './jakosc';
import { Kamera, type UchwytKamery } from './Kamera';
import { modelSceny } from './model';
import { Modele } from './Modele';
import { Podklady3D } from './Podklad3D';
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
import { PrzelacznikJakosci } from './PrzelacznikJakosci';
import { Teren } from './Teren';
import {
  pamiecJakosci,
  poziomDlaTrybu,
  wczytajTryb,
  zapiszTryb,
  type TrybJakosci,
} from './trybJakosci';
import { Efekty, Tonowanie } from './grafika/Efekty';
import { Niebo } from './grafika/Niebo';
import { parametrySwiatla } from './grafika/niebo';
import { polozenieDzialki, polozenieSloncaWarszawa } from './grafika/polozenieSlonca';
import { Powierzchnie } from './grafika/Powierzchnie';
import { PrzygotowanieSceny } from './grafika/Przygotowanie';
import { fabrykaRenderera } from './grafika/renderer';
import { RozpoznawanieKlikniecia } from './zaznaczanie';
import { znacznik } from './znaczniki';

const FOV = 45;
const BRAK_ZAZNACZONYCH: readonly string[] = [];
/** Zwłoka (ms) między ruchem suwaka godziny a przeliczeniem nieba i cieni. */
const ZWLOKA_SLONCA_MS = 250;

const PRZYCISK =
  'rounded border border-stone-300 bg-white/90 px-2 py-1.5 text-sm whitespace-nowrap hover:bg-stone-100 sm:px-3';

function Komunikat({ tresc, dzialanie }: { tresc: string; dzialanie?: ReactNode }) {
  return (
    <div
      role="alert"
      data-testid="scena-3d-komunikat"
      className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-stone-100 p-6 text-center text-stone-800"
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
            className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
          >
            Spróbuj ponownie
          </button>
        }
      />
    );
  }
}

/** Utrata kontekstu WebGL (np. brak pamięci GPU): komunikat i próba przywrócenia. */
function ObslugaKontekstu({ naZmiane }: { naZmiane: (utracony: boolean) => void }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const el = gl.domElement;
    const utrata = (e: Event) => {
      e.preventDefault();
      naZmiane(true);
    };
    const powrot = () => {
      naZmiane(false);
      invalidate();
    };
    el.addEventListener('webglcontextlost', utrata);
    el.addEventListener('webglcontextrestored', powrot);
    return () => {
      el.removeEventListener('webglcontextlost', utrata);
      el.removeEventListener('webglcontextrestored', powrot);
    };
  }, [gl, invalidate, naZmiane]);
  return null;
}

/**
 * Scena 3D projektu (ADR-021). Tylko czyta projekt (właściwość), niczego nie zapisuje.
 * Rysuje się na żądanie (`frameloop="demand"`): po zmianie projektu, ruchu kamery i rozmiaru.
 */
export default function Scena3D({
  projekt,
  kluczDopasowania = 0,
  widoczny = true,
  zaznaczone = BRAK_ZAZNACZONYCH,
  naZaznacz,
  podklady,
}: {
  projekt: Projekt;
  /** Podkłady lokalne (rzut wnętrza, zdjęcie domu) — poza projektem. */
  podklady?: StanPodkladow;
  /** Zmiana (np. wczytanie pliku) dopasowuje kamerę do nowej działki i kończy spacer. */
  kluczDopasowania?: number;
  /** Widok 3D jest na ekranie; ukrycie kończy spacer (ADR-024). */
  widoczny?: boolean;
  /** Id zaznaczonych obiektów (ADR-026), ostatni = główny; podświetlane w scenie. */
  zaznaczone?: readonly string[];
  /**
   * Wybór obiektu kliknięciem (ADR-026): `(id, shift)`; klik w pustą przestrzeń daje `(null, shift)`.
   * Decyzję (odznaczenie, tryb wielu) podejmuje wywołujący. Bez tego (i w spacerze) scena
   * niczego nie podpina.
   */
  naZaznacz?: (id: string | null, przelacz: boolean) => void;
}) {
  znacznik('scena-render');
  // Teren, słońce i kamera cienia zależą tylko od działki: zmiana obiektu ich nie przelicza.
  const model = useMemo(() => modelSceny(projekt.site), [projekt.site]);
  const dotyk = useMemo(() => window.matchMedia?.('(pointer: coarse)').matches ?? false, []);
  const jakosc = useMemo(() => profilJakosci(dotyk), [dotyk]);
  // Jakość (ADR-025, E9-03b): tryb wybrany w interfejsie i zapamiętany w `localStorage` (brak → Auto).
  // Auto: poziom startowy z profilu, dalej adaptacja po czasach klatek spaceru; inaczej stały poziom.
  const [wybor, ustawWybor] = useState<TrybJakosci>(() => wczytajTryb());
  const [poziom, ustawPoziom] = useState(() => poziomDlaTrybu(wybor, jakosc.poziomStartowy));
  // Renderer (E9-08) wybieramy raz, wg poziomu na starcie (zapamiętany wybór albo profil): zmiana
  // backendu wymagałaby nowego `Canvas`, więc późniejszy wybór poziomu go nie przełącza.
  const [rendererWebGL] = useState(() => poziomJakosci(poziom).renderer === 'webgl');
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
  // Napis „Przygotowuję scenę…” (E9-12) chowa `PrzygotowanieSceny` po pierwszej klatce — bez stanu
  // Reacta: ponowne renderowanie sceny w trakcie startu kosztowałoby kolejne klatki.
  const nakladka = useRef<HTMLParagraphElement>(null);
  const naNarysowana = useCallback(() => {
    if (nakladka.current) nakladka.current.style.display = 'none';
  }, []);
  // Spacer (ADR-024): tryb kamery, start pieszego (null poza spacerem) i komunikat.
  const [start, ustawStart] = useState<StanPieszego | null>(null);
  const [komunikat, ustawKomunikat] = useState('');
  const tryb = start ? 'spacer' : 'orbita';
  const indeks = useMemo(() => indeksSpaceru(projekt), [projekt]);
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
  const rozpocznij = () => {
    const wynik = startPieszego(projekt, indeks);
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
  }
  // Po spacerze fokus wraca na przycisk „Spacer” (kontener spaceru traci `tabIndex`).
  useEffect(() => {
    if (bylSpacer.current && tryb === 'orbita') przyciskSpaceru.current?.focus();
    bylSpacer.current = tryb === 'spacer';
  }, [tryb]);
  // Klik a przeciąganie orbity (ADR-026): ocena przy puszczeniu wskaźnika (przed `click` R3F).
  const [rozpoznawanie] = useState(() => new RozpoznawanieKlikniecia());
  const bylKlik = useRef(false);
  const zaznaczanie = tryb === 'orbita' ? naZaznacz : undefined;
  const naWybor = useMemo(
    () =>
      zaznaczanie
        ? (id: string, przelacz: boolean) => {
            if (bylKlik.current) zaznaczanie(id, przelacz);
          }
        : undefined,
    [zaznaczanie],
  );
  const naPudlo = zaznaczanie
    ? (e: { shiftKey: boolean }) => {
        if (bylKlik.current) zaznaczanie(null, e.shiftKey);
      }
    : undefined;
  const zdarzeniaKlikniecia = zaznaczanie
    ? {
        onPointerDownCapture: (e: React.PointerEvent) => rozpoznawanie.dol(e),
        onPointerUpCapture: (e: React.PointerEvent) => {
          bylKlik.current = rozpoznawanie.gora(e);
        },
        onPointerCancelCapture: (e: React.PointerEvent) => {
          rozpoznawanie.anuluj(e.pointerId);
          bylKlik.current = false;
        },
      }
    : {};
  const zdarzenia = useZdarzeniaSpaceru({
    aktywny: tryb === 'spacer',
    kontener,
    sterowanie,
    zakoncz: () => zakoncz(),
    komunikat: ustawKomunikat,
  });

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
        tabIndex={tryb === 'spacer' ? 0 : undefined}
        data-testid="scena-3d"
        className="relative h-full w-full outline-none"
        {...zdarzenia}
        {...zdarzeniaKlikniecia}
      >
        <Canvas
          key={proba}
          // Pierwsza klatka czeka na wstępną kompilację shaderów; `PrzygotowanieSceny` włącza `demand`.
          frameloop="never"
          gl={fabryka}
          shadows="percentage"
          dpr={Math.max(1, dprPoziomu(poziom, window.devicePixelRatio))}
          camera={{ fov: FOV, near: 0.1, far: 2000 }}
          style={{ touchAction: 'none' }}
          onPointerMissed={naPudlo}
        >
          <ObslugaKontekstu naZmiane={ustawUtracony} />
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
          <Efekty poziom={poziom} dotyk={dotyk} reczny={wybor !== 'auto'} />
          <Teren teren={model.teren} />
          <Modele
            obiekty={projekt.objects}
            srodek={model.srodek}
            poziom={poziom}
            zaznaczone={zaznaczone}
            naWybor={naWybor}
          />
          {podklady && <Podklady3D podklady={podklady} srodek={model.srodek} />}
          <Kamera
            obwiednia={model.obwiednia}
            srodek={model.srodek}
            dopasowania={dopasowania}
            kluczDopasowania={kluczDopasowania}
            tryb={tryb}
            rejestruj={rejestrujKamere}
          />
          {start && (
            <PetlaSpaceru
              projekt={projekt}
              indeks={indeks}
              start={start}
              srodek={model.srodek}
              sterowanie={sterowanie}
              naKoniec={zakoncz}
              pomiary={pomiary}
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
              slonce={polozenieSlonca}
            />
          )}
        </Canvas>
        {/* Stan do pierwszej klatki (kompilacja shaderów trwa sekundę lub więcej). `aria-live`, ale bez
            `role="status"`: istniejące testy szukają jednego `role="status"` w `main`. */}
        <p
          key={proba}
          ref={nakladka}
          aria-live="polite"
          data-testid="scena-3d-przygotowanie"
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-stone-100/70 text-stone-700"
        >
          Przygotowuję scenę…
        </p>
        <div className="absolute top-2 right-2 z-40 flex max-w-[calc(100%-0.5rem)] flex-wrap justify-end gap-1.5 sm:gap-2">
          {tryb === 'orbita' && (
            <PrzelacznikJakosci tryb={wybor} naWybor={wybierzJakosc} kontener={kontener} />
          )}
          {tryb === 'orbita' && (
            <button
              type="button"
              onClick={() => ustawDopasowania((n) => n + 1)}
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
            komunikat
              ? `pointer-events-none absolute top-2 left-2 z-20 rounded bg-stone-900/70 px-3 py-1.5 text-sm text-white ${diagnostyka ? 'max-w-[calc(50%-0.5rem)]' : 'max-w-[60%]'}`
              : 'sr-only'
          }
        >
          {komunikat}
        </div>
        {tryb === 'orbita' && (
          <PanelSlonca
            czas={czas}
            naZmiane={ustawCzas}
            azymut={polozenieSlonca.azymut}
            wysokosc={polozenieSlonca.wysokosc}
          />
        )}
        {tryb === 'spacer' && dotyk && <NakladkaDotyku sterowanie={sterowanie} />}
        {diagnostyka && (
          <Diagnostyka
            pomiar={pomiarPanelu}
            stan={stanRenderera}
            poziom={poziom}
            adaptacja={adaptacjaAktywna}
            naAdaptacje={naAdaptacje}
          />
        )}
        {utracony && (
          <Komunikat
            tresc="Utracono kontekst grafiki (WebGL). Poczekaj chwilę albo odśwież widok."
            dzialanie={
              <button
                type="button"
                onClick={() => {
                  // Nowy `Canvas` zaczyna od orbity: kończymy spacer (ADR-024).
                  zakoncz();
                  ustawUtracony(false);
                  ustawProbe((n) => n + 1);
                }}
                className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-100"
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
