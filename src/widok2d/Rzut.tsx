import {
  lazy,
  type ComponentProps,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { useKameraZywa } from './kameraZywa';
import type { AkcjaMenu } from './MenuKontekstowe';
import { CEL_DOTYKU_PX, gestyRozszerzone, progKlikniecia } from './gestyProgi';
import type * as Gesty from './gesty';
import { maMeble, type KluczMebla, type MebelWidoku } from './meble2d';
import type * as ModulMebli from './mebleWidoku';
import { maSchody, type KluczSchodow, type SchodyWidoku } from './schody2d';
import { opisyBokow } from '@/geometria/kierunki';
import type { Punkt } from '@/geometria/odcinki';
import {
  obwiednia,
  polozeniePunktu,
  prostokat,
  type Obwiednia,
  type Wielokat,
} from '@/geometria/wielokat';
import type { SetneStopnia } from '@/wspolne/jednostki';
import {
  dopasuj,
  ekranNaSwiat,
  przesun,
  przybliz,
  swiatNaEkran,
  type Kamera,
  type Rozmiar,
} from './kamera';
import {
  czyWProstokacie,
  prostokatWidoku,
  przytnijLamana,
  przytnijOdcinek,
  przytnijWielokat,
} from './przycinanie';
import { linieSiatki, podzialka } from './siatka';
import type * as Streszczenie from './streszczenie';
import {
  czyOkragly,
  jestBudynkiem,
  maPolozenie,
  srodekObiektu,
  NAZWA_TYPU,
  type ObiektProstokatny,
  type TypObiektu,
} from '@/projekt/obiekty';
import type { Mebel, Obiekt, Operacja, Projekt, WymiarReczny } from '@/projekt/schemat';
import {
  maPodzialPomieszczen,
  pokojPodPunktem,
  tenSamPokoj,
  type KluczPokoju,
  type PokojWidoku,
} from './pomieszczenia2d';
import { kondygnacjaDomu, obiektyKondygnacji, podkladKondygnacji } from './kondygnacje2d';
import { formatujM, formatujPole, parsujDlugosc } from '@/wspolne/jednostki';
import {
  dlugosciOdcinkow,
  obiektPodPunktem,
  rysunekObiektu,
  scianaPodPunktem,
  WYGLAD,
  type OdcinekRysunku,
  type RysunekObiektu,
} from './obiekty2d';
import {
  celePrzyciagania,
  KROK_PRZESUNIECIA_DOKLADNY,
  KROK_PRZESUNIECIA as KROK_SIATKI_PRZESUNIECIA,
  obiektPrzesuniety,
  operacjaPrzesuniecia,
  przyciagnijObrot,
  odcinkiObiektu,
  przesuniecieODlugosc,
  przyciagnijPrzesuniecie,
  type CelePrzyciagania,
  type Przyciagniecie,
} from './przeciaganie';
import { bokPrzycisku, NAKLADKI, nakladkiRzutu, opisyRzutu } from './wymiary';
import type { OcenaProjektu } from '@/reguly/ocena';

import type { Podklad } from '@/ui/podklad';
import type { WlasciwosciWarstwyGotowca } from './WarstwaGotowca';
import type { CzescWarstwyGeoportalu, WlasciwosciGeoportalu } from './WarstwaGeoportalu';

/** Typ MIME elementu palety przeciąganego na rzut (zgodny z src/app/Paleta.tsx). */
export const TYP_PRZECIAGANIA = 'application/x-planer-typ';

export interface WlasciwosciRzutu {
  granica: Wielokat;
  north: SetneStopnia;
  bokDrogi?: number;
  /** Zmiana tej wartości dopasowuje widok na nowo (np. po wczytaniu innego projektu). */
  kluczDopasowania?: number;
  /**
   * Jednorazowe dopasowanie widoku do obwiedni (mm świata), np. do domu po wstawieniu układu (E23-02b):
   * zmiana `klucz` ustawia kamerę; ten sam klucz nie robi nic. Bez marginesu większego niż „Dopasuj”.
   */
  dopasujDo?: { klucz: number; obwiednia: Obwiednia } | null;
  /** Ukryte warstwy rzutu (E22-10a, nazwy `WarstwaRzutu`: `siatka`, `strefy`, `wymiary`); brak — żadna. Meble, podkład i wymiary ręczne chowa wywołujący (props `meble`, `podklad`, `wymiaryReczne`). Preferencję urządzenia czyta wywołujący (leniwie, `warstwyRzutu.ts` jest poza startem). */
  ukryteWarstwy?: ReadonlySet<string>;
  /**
   * Krok asystenta o boku działki (E23-02b): podświetla bok o danym indeksie (`data-testid="bok-podswietlony"`,
   * `data-bok`) i — gdy `numeryWierzcholkow` — pokazuje numery wierzchołków granicy (nie na stałe).
   */
  podswietlBok?: number | null;
  numeryWierzcholkow?: boolean;
  /** Id obiektu, którego narożnik `pos` (ADR-004) ma być podświetlony — przy fokusie pola „x, y” w panelu (E23-13); `data-testid="narozne-podswietlone"`. */
  podswietlNarozne?: string | null;
  /** Tryb rysowania granicy (E1-07): rzut zgłasza kliknięcia i ruch kursora w mm świata. */
  rysowanie?: TrybRysowania;
  /** Obiekty na działce (E2-04) i zaznaczony obiekt. */
  obiekty?: readonly Obiekt[];
  /**
   * Pomieszczenia aktywnej kondygnacji (E13-02c): `projekt` do wyliczenia, zaznaczony pokój
   * i wywołanie po kliknięciu pokoju (null — kliknięcie poza pokojem).
   */
  pomieszczenia?: {
    projekt: Projekt;
    zaznaczony: KluczPokoju | null;
    naWybor: (pokoj: KluczPokoju | null) => void;
  } | null;
  /**
   * Schody aktywnej kondygnacji (E13-03c): rysunek doczytuje się leniwie, gdy projekt ma schody;
   * kliknięcie w schody wywołuje `naWybor` (null — kliknięcie poza schodami).
   */
  schody?: {
    projekt: Projekt;
    zaznaczone: KluczSchodow | null;
    naWybor: (klucz: KluczSchodow | null) => void;
  } | null;
  /**
   * Meble aktywnej kondygnacji (E15-02c): rysunek, katalog i gesty doczytują się leniwie, gdy
   * projekt ma meble; przeciąganie i obrót kończą się jedną operacją `setFurniture`.
   */
  meble?: {
    projekt: Projekt;
    zaznaczony: KluczMebla | null;
    naWybor: (klucz: KluczMebla | null) => void;
  } | null;
  /**
   * Podgląd ustawienia gotowego układu (E14-02c): duch układu, odległości i ocena. Stan podglądu
   * jest w widoku (nie w projekcie); warstwa doczytuje się leniwie i nie wysyła operacji.
   */
  gotowiec?: Omit<
    WlasciwosciWarstwyGotowca,
    'granica' | 'kondygnacja' | 'kamera' | 'rozmiar'
  > | null;
  /**
   * Zdjęcie, warstwice i atrybucja z geoportalu (E11-02b, ADR-045): tylko odczyt, warstwa
   * doczytuje się leniwie. Null / bez mozaiki i warstwic — nic nie jest ładowane.
   */
  geoportal?: WlasciwosciGeoportalu | null;
  /** Aktywna kondygnacja (id; stan widoku, E13-01c) — null: bez filtrowania. */
  kondygnacja?: string | null;
  zaznaczony?: string | null;
  /** Pozostałe zaznaczone obiekty (E2-09) — podświetlone jak zaznaczony. */
  zaznaczoneDodatkowo?: readonly string[];
  /**
   * Kliknięcie w obiekt (jego id) albo w puste miejsce (null) — poza trybem rysowania;
   * `przelacz` — z Shiftem (dodanie do zaznaczenia albo usunięcie z niego).
   */
  naZaznacz?: (id: string | null, przelacz?: boolean) => void;
  /** Upuszczenie elementu palety na rzut (E2-09): typ obiektu i punkt w mm. */
  naUpusc?: (typ: TypObiektu, punkt: Punkt) => void;
  /**
   * Koniec przeciągnięcia lub obrotu obiektu (E2-05): jedna operacja na cały gest. Bez tej
   * funkcji obiektów nie da się przeciągać (widok tylko do oglądania).
   */
  naOperacje?: (op: Operacja) => void;
  /** Bok granicy, od którego pokazać odległość zaznaczonego obiektu (E2-06). */
  wymiarOdBoku?: number | null;
  /** Łańcuch wymiarów zaznaczonego obiektu wzdłuż jego osi (E2-07). */
  lancuch?: boolean;
  /** Wymiary dodane ręcznie (z projektu). */
  wymiaryReczne?: readonly WymiarReczny[];
  /**
   * Tryb dodawania wymiaru: dwa kliknięcia (przyciąganie do narożników obiektów i granicy,
   * inaczej do 1 cm) wywołują `naDodaj` z punktami w mm.
   */
  dodawanieWymiaru?: { naDodaj: (a: Punkt, b: Punkt) => void } | null;
  /**
   * Dodawanie otworu kliknięciem w ścianę zaznaczonego budynku (E2-08): numer boku ściany
   * (null — kliknięcie poza ścianami) i odległość klikniętego miejsca od jej początku (mm).
   */
  dodawanieOtworu?: { naKlik: (bok: number | null, t: number) => void } | null;
  /**
   * Zgodność z przepisami (E4-07): pasy stref (`szerokosci`, mm), ocena zatwierdzonego projektu
   * i funkcja oceny obiektów z podglądem przeciągania (przeliczana co klatkę); `naPodglad`
   * dostaje ocenę na żywo w trakcie gestu, a po nim null.
   */
  zgodnosc?: {
    szerokosci: readonly number[];
    ocena: OcenaProjektu;
    oceniaj: (obiekty: readonly Obiekt[]) => OcenaProjektu;
    naPodglad: (ocena: OcenaProjektu | null) => void;
  };
  /** Podkład: obraz rzutu wnętrza pod granicą i obiektami (E8-02). */
  podklad?: Podklad | null;
  /**
   * Kalibracja skali podkładu: kliknięcia nie zaznaczają obiektów, tylko trafiają do `naKlik`
   * (mm świata); `punkty` to już wskazane punkty.
   */
  kalibracja?: { punkty: readonly Punkt[]; naKlik: (p: Punkt) => void } | null;
  /**
   * Akcje menu kontekstowego obiektu (E20-01c, po przytrzymaniu dotykiem): rzut zaznacza obiekt
   * i pokazuje te akcje; bez tej funkcji przytrzymanie nic nie robi.
   */
  akcjeObiektu?: (id: string) => readonly AkcjaMenu[];
}

/** Promień przyciągania do narożników i krawędzi (px ekranu). */
const TOLERANCJA_PRZYCIAGANIA = 8;
/** Odsunięcie uchwytu obrotu od ściany N obiektu (px) i promień jego trafienia. */
const ODSUNIECIE_UCHWYTU = 28;

/** Gest na obiekcie: przesuwanie albo obrót (podgląd do puszczenia — ADR-015). */
type GestObiektu =
  | { rodzaj: 'przesun'; obiekt: Obiekt; start: Punkt; cele: CelePrzyciagania }
  | { rodzaj: 'obrot'; obiekt: ObiektProstokatny; katStart: number };

export interface Podglad {
  obiekt: Obiekt;
  /** Położenie wskaźnika (px) — m.in. dla wpisu długości przy kursorze. */
  wskaznik: Punkt;
  przyciagniecie: Przyciagniecie | null;
  obrot: { rot: number; doGranicy: boolean } | null;
}

/** Ocena z pomiarem czasu (ms) — do diagnostyki klatki przeciągania. */
function zmierz(
  oceniaj: (o: readonly Obiekt[]) => OcenaProjektu,
  obiekty: readonly Obiekt[],
): [OcenaProjektu, number] {
  const t0 = performance.now();
  const ocena = oceniaj(obiekty);
  return [ocena, performance.now() - t0];
}

/** Schody i meble to nakładki — brak kawałka (offline) nie psuje rzutu. */
const brakKawalka = () => {};

const LeniwyDodatek = lazy(() => import('./DodatkiRzutu'));
/** Rzadki dodatek rzutu (podkład, kalibracja, uchwyt, menu) z własną granicą doczytywania. */
const Dodatek = (p: ComponentProps<typeof LeniwyDodatek>) => (
  <Suspense fallback={null}>
    <LeniwyDodatek {...p} />
  </Suspense>
);
const WarstwaSchodow = lazy(() => import('./WarstwaSchodow'));
const WarstwaMebli = lazy(() => import('./WarstwaMebli'));
const WarstwaGotowca = lazy(() => import('./WarstwaGotowca'));
// E20-03a: linia wymiaru (wymiary ręczne) poza JS startowym — pojawia się dopiero z wymiarem.
const LiniaWymiaru = lazy(() =>
  import('./LiniaWymiaru').then((m) => ({ default: m.LiniaWymiaru })),
);
const WymiaryZaznaczonego = lazy(() => import('./WymiaryZaznaczonego'));
const PodgladRysowania = lazy(() => import('./PodgladRysowania'));
const Nakladki = lazy(() => import('./NakladkiRzutu'));
const ZgodnoscRzutu = lazy(() => import('./ZgodnoscRzutu'));
const NakladkaBoku = lazy(() => import('./NakladkaBoku'));

const BRAK_MEBLI: readonly MebelWidoku[] = [];
const BRAK_SCHODOW: readonly SchodyWidoku[] = [];
const BRAK_POKOI: readonly PokojWidoku[] = [];

/** Rysunki obiektów w pamięci — liczone raz na obiekt (obiekty są niezmienne). */
const pamiecRysunkow = new WeakMap<Obiekt, Map<string, RysunekObiektu>>();
function rysunek(o: Obiekt, aktywna: string | null = null): RysunekObiektu {
  // Dom rysuje otwory pokazywanej kondygnacji — rysunek zależy od niej.
  const k = o.type === 'house' ? kondygnacjaDomu(o, aktywna) : null;
  let wg = pamiecRysunkow.get(o);
  if (!wg) pamiecRysunkow.set(o, (wg = new Map()));
  let r = wg.get(k ?? '');
  if (!r) {
    r = rysunekObiektu(o, k);
    wg.set(k ?? '', r);
  }
  return r;
}

/** Punkt, którego przesunięcie mierzymy: `pos` albo pierwszy punkt ogrodzenia. */
const punktOdniesienia = (o: Obiekt): Punkt => (maPolozenie(o) ? o.pos : (o.points[0] ?? [0, 0]));

/** Uchwyt obrotu zaznaczonego obiektu (px): za środkiem górnego boku obwiedni `size` (dla „L” może
 * wypaść nad wycięciem), na zewnątrz. */
function uchwytObrotu(o: Obiekt, k: Kamera, r: Rozmiar): Punkt | null {
  // Koło obraca się wokół narożnika `size`, więc obrót tylko by je przesunął — bez uchwytu.
  if (!maPolozenie(o) || czyOkragly(o)) return null;
  // Narożniki prostokąta `size` (także dla obiektów okrągłych): (0,0), (w,0), (w,h), (0,h).
  const [, , c2, c3] = prostokat(o.pos, o.size, o.rot).map((p) => swiatNaEkran(k, r, p));
  if (!c2 || !c3) return null;
  const srodek = swiatNaEkran(k, r, srodekObiektu(o));
  const m: Punkt = [(c2[0] + c3[0]) / 2, (c2[1] + c3[1]) / 2];
  const d = Math.hypot(m[0] - srodek[0], m[1] - srodek[1]) || 1;
  return [
    m[0] + ((m[0] - srodek[0]) / d) * ODSUNIECIE_UCHWYTU,
    m[1] + ((m[1] - srodek[1]) / d) * ODSUNIECIE_UCHWYTU,
  ];
}

/** Tolerancja trafienia kliknięciem (px) — m.in. dla cienkiej linii ogrodzenia. */
const TOLERANCJA_KLIKNIECIA = 6;

export interface TrybRysowania {
  /** Dotychczas wskazane narożniki (mm). */
  punkty: readonly Punkt[];
  /** Kursor po przyciągnięciu (mm) albo null, gdy poza rzutem. */
  kursor: Punkt | null;
  /** Kliknięcie bez przesuwania widoku; `dokladnie` — wciśnięty Shift (przyciąganie 1 cm). */
  naKlik: (punkt: Punkt, dokladnie: boolean) => void;
  naKursor: (punkt: Punkt | null, dokladnie: boolean) => void;
}

const KROK_PRZYBLIZENIA = 1.25;
const KROK_PRZESUNIECIA = 50; // px

/** Ścieżka SVG wielokąta w pikselach ekranu, przycięta do widoku (ostrość przy dużych działkach). */
function sciezka(w: Wielokat, k: Kamera, r: Rozmiar): string {
  const punkty = przytnijWielokat(
    w.map((p) => swiatNaEkran(k, r, p)),
    prostokatWidoku(r),
  );
  if (punkty.length === 0) return '';
  return (
    punkty.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ') +
    ' Z'
  );
}

/** Napis na rysunku: „aureola” pod literami w kolorze tła rzutu (biała; w ciemnym motywie ciemna). */
const OBWODKA = 'paint-order-stroke stroke-rzut-etykieta-obwodka';

function Siatka({ kamera, rozmiar }: { kamera: Kamera; rozmiar: Rozmiar }) {
  // Linie siatki w dwóch ścieżkach (zwykłe i główne) zamiast osobnych elementów: po geście
  // przerysowanie to dwa atrybuty `d`, a nie kilkadziesiąt elementów do utworzenia i ułożenia.
  const s = linieSiatki(kamera, rozmiar);
  let zwykle = '';
  let glowne = '';
  const dodaj = (v: number, odcinek: (e: number) => string, os: 0 | 1) => {
    const e = swiatNaEkran(kamera, rozmiar, os === 0 ? [v, 0] : [0, v])[os];
    if (Math.round(v / s.krok) % s.glowneCo === 0) glowne += odcinek(e);
    else zwykle += odcinek(e);
  };
  for (const x of s.pionowe) dodaj(x, (e) => `M${e} 0V${rozmiar.wysokosc}`, 0);
  for (const y of s.poziome) dodaj(y, (e) => `M0 ${e}H${rozmiar.szerokosc}`, 1);
  return (
    <g aria-hidden="true" fill="none" strokeWidth={1} pointerEvents="none">
      <path d={zwykle} className="stroke-rzut-siatka" />
      <path d={glowne} className="stroke-rzut-siatka-glowna" />
    </g>
  );
}

function Wymiary({
  granica,
  obiekty,
  kamera,
  rozmiar,
}: {
  granica: Wielokat;
  obiekty: readonly Obiekt[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  const widok = prostokatWidoku(rozmiar);
  const { wymiary, katy } = opisyRzutu(
    granica,
    kamera,
    rozmiar,
    nakladkiRzutu(rozmiar, podzialka(kamera.skala).px),
    // Etykiety granicy nie wchodzą na linie obiektów (otwarta sprawa z E2-04).
    obiekty.flatMap((o) =>
      odcinkiObiektu(o).map(([a, b]): [Punkt, Punkt] => [
        swiatNaEkran(kamera, rozmiar, a),
        swiatNaEkran(kamera, rozmiar, b),
      ]),
    ),
  );
  return (
    <g data-testid="wymiary" pointerEvents="none">
      {wymiary.flatMap((w) => {
        const linia = w.liniaWidoczna ? przytnijOdcinek(w.od, w.do, widok) : null;
        if (!linia) return [];
        return [
          <g key={w.indeks} data-testid="wymiar" data-indeks={w.indeks}>
            <line
              x1={linia[0][0]}
              y1={linia[0][1]}
              x2={linia[1][0]}
              y2={linia[1][1]}
              className="stroke-rzut-linia-wymiaru"
              strokeWidth={1}
            />
            {czyWProstokacie(w.od, widok) && (
              <circle cx={w.od[0]} cy={w.od[1]} r={2} className="fill-rzut-linia-wymiaru" />
            )}
            {czyWProstokacie(w.do, widok) && (
              <circle cx={w.do[0]} cy={w.do[1]} r={2} className="fill-rzut-linia-wymiaru" />
            )}
            {w.widoczna && czyWProstokacie(w.srodek, widok) && (
              <text
                x={w.srodek[0]}
                y={w.srodek[1]}
                transform={`rotate(${w.obrot} ${w.srodek[0]} ${w.srodek[1]})`}
                textAnchor="middle"
                dominantBaseline="central"
                strokeWidth={3}
                className={`${OBWODKA} fill-rzut-etykieta text-[11px]`}
                data-testid="etykieta-wymiaru"
                data-indeks={w.indeks}
              >
                {w.etykieta}
              </text>
            )}
          </g>,
        ];
      })}
      {katy
        .filter((k) => k.widoczna && czyWProstokacie(k.pozycja, widok))
        .map((k) => (
          <text
            key={k.indeks}
            x={k.pozycja[0]}
            y={k.pozycja[1]}
            textAnchor="middle"
            dominantBaseline="central"
            strokeWidth={3}
            className={`${OBWODKA} fill-rzut-etykieta-slaby text-[10px]`}
            data-testid="kat"
          >
            {k.etykieta}
          </text>
        ))}
    </g>
  );
}

const sciezkaOtwarta = (punkty: readonly Punkt[]) =>
  punkty.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');

function Obiekty({
  obiekty,
  zaznaczony,
  zaznaczoneDodatkowo,
  kamera,
  rozmiar,
  kondygnacja,
  podkladNizej,
  pokoje,
  zaznaczonyPokoj,
}: {
  obiekty: readonly Obiekt[];
  zaznaczony: string | null;
  zaznaczoneDodatkowo: readonly string[];
  kamera: Kamera;
  rozmiar: Rozmiar;
  kondygnacja: string | null;
  podkladNizej: readonly Obiekt[];
  pokoje: readonly PokojWidoku[];
  zaznaczonyPokoj: KluczPokoju | null;
}) {
  const widok = prostokatWidoku(rozmiar);
  const naEkran = (p: Punkt) => swiatNaEkran(kamera, rozmiar, p);
  // Rysunek w mm świata nie zależy od kamery — liczony raz na obiekt (pamiecRysunkow).
  const rysunki = obiekty.map((o) => ({ o, r: rysunek(o, kondygnacja) }));
  const odcinki = (lista: OdcinekRysunku[], klasa: string, szer: number, testid: string) =>
    lista.flatMap((x, i) => {
      const o = przytnijOdcinek(naEkran(x.od), naEkran(x.do), widok);
      return o
        ? [
            <line
              key={`${testid}-${i}`}
              x1={o[0][0]}
              y1={o[0][1]}
              x2={o[1][0]}
              y2={o[1][1]}
              className={klasa}
              strokeWidth={szer}
              strokeLinecap="butt"
              data-testid={testid}
            />,
          ]
        : [];
    });
  return (
    <g data-testid="obiekty">
      {podkladNizej.length > 0 && (
        <g opacity={0.3} pointerEvents="none" aria-hidden="true" data-testid="podklad-kondygnacji">
          {podkladNizej.flatMap((o) =>
            rysunek(o).pasy.map((p, i) => (
              <path
                key={`${o.id}-${i}`}
                d={sciezka(p, kamera, rozmiar)}
                className={`${WYGLAD[o.type].wypelnienie} ${WYGLAD[o.type].obrys}`}
                strokeWidth={1}
                strokeLinejoin="round"
              />
            )),
          )}
        </g>
      )}
      {rysunki.map(({ o, r }) => {
        const w = WYGLAD[o.type];
        const wybrany = o.id === zaznaczony || zaznaczoneDodatkowo.includes(o.id);
        const obrys = r.obrys ? sciezka(r.obrys, kamera, rozmiar) : '';
        const linia = r.linia
          ? przytnijLamana(r.linia.map(naEkran), widok).map(sciezkaOtwarta).join(' ')
          : '';
        const etykieta = naEkran(r.pozycjaEtykiety);
        // Etykieta tylko, gdy mieści się w obiekcie: krótszy bok `size` na ekranie (niezależny
        // od obrotu, w przeciwieństwie do obwiedni rzutu).
        const szerEkranu = maPolozenie(o)
          ? (r.miejsceEtykiety ?? Math.min(...o.size)) * kamera.skala
          : 0;
        const pokojeDomu = pokoje.filter((k) => k.domId === o.id);
        // Dom z pomieszczeniami: napisy niosą pokoje, nazwa „dom” zasłaniałaby pierwszy z nich.
        const pokazEtykiete =
          pokojeDomu.length === 0 &&
          szerEkranu > r.etykieta.length * 6 + 8 &&
          czyWProstokacie(etykieta, widok);
        const symbol = r.symbol ? naEkran(r.symbol.srodek) : null;
        const promienSymbolu = Math.max(4, Math.min(14, szerEkranu / 4));
        return (
          <g
            key={o.id}
            data-testid="obiekt"
            data-id={o.id}
            data-typ={o.type}
            data-zaznaczony={wybrany || undefined}
          >
            <title>{`${r.etykieta} „${o.id}”`}</title>
            {r.okap && (
              <path
                d={sciezka(r.okap, kamera, rozmiar)}
                className={`fill-none ${w.obrys} opacity-70`}
                strokeWidth={1}
                strokeDasharray="5 4"
                data-testid="okap"
              />
            )}
            {obrys && (
              <path
                d={obrys}
                className={`${w.wypelnienie} ${wybrany ? 'stroke-zaznaczenie' : w.obrys}`}
                strokeWidth={wybrany ? 3 : 1.5}
                strokeDasharray={w.kreska}
                strokeLinejoin="round"
                data-testid="obrys-obiektu"
              />
            )}
            {pokojeDomu.length > 0 && (
              <g data-testid="pomieszczenia">
                {pokojeDomu.map((k) => {
                  const zaznaczony = tenSamPokoj(zaznaczonyPokoj, k);
                  const srodek = naEkran(k.srodek);
                  const szer = k.srednica * kamera.skala;
                  const dwaWiersze = szer > k.nazwa.length * 6 + 8 && szer > 36;
                  const pole = formatujPole(k.poleMm2);
                  return (
                    <g
                      key={k.klucz}
                      data-testid="pokoj"
                      data-klucz={k.klucz}
                      data-zaznaczony={zaznaczony || undefined}
                    >
                      <title>{`${k.nazwa}, ${pole}`}</title>
                      <path
                        d={[k.wielokat, ...k.otwory]
                          .map((w) => sciezka(w, kamera, rozmiar))
                          .join(' ')}
                        fillRule="evenodd"
                        className={`${k.wypelnienie} ${zaznaczony ? 'stroke-zaznaczenie' : 'stroke-none'}`}
                        strokeWidth={zaznaczony ? 3 : 0}
                        strokeLinejoin="round"
                      />
                      {(dwaWiersze || szer > pole.length * 6 + 8) &&
                        czyWProstokacie(srodek, widok) && (
                          <text
                            x={srodek[0]}
                            y={srodek[1]}
                            textAnchor="middle"
                            dominantBaseline="central"
                            strokeWidth={3}
                            className={`${OBWODKA} fill-rzut-etykieta text-[11px]`}
                            data-testid="etykieta-pokoju"
                          >
                            {dwaWiersze && (
                              <tspan x={srodek[0]} dy="-0.6em">
                                {k.nazwa}
                              </tspan>
                            )}
                            <tspan x={srodek[0]} dy={dwaWiersze ? '1.2em' : 0}>
                              {pole}
                            </tspan>
                          </text>
                        )}
                    </g>
                  );
                })}
              </g>
            )}
            {r.polacie.map((p, i) => (
              <path
                key={`p-${i}`}
                d={sciezka(p, kamera, rozmiar)}
                className={`fill-none ${w.obrys} opacity-40`}
                strokeWidth={0.75}
              />
            ))}
            {r.pasy.map((p, i) => (
              <path
                key={`pas-${i}`}
                d={sciezka(p, kamera, rozmiar)}
                className={`${w.wypelnienie} ${wybrany ? 'stroke-zaznaczenie' : w.obrys}`}
                strokeWidth={wybrany ? 2 : 1}
                strokeLinejoin="round"
                data-testid="pas-sciany"
              />
            ))}
            {r.luki.map((l, i) => {
              const [a, b, c] = [naEkran(l.srodek), naEkran(l.od), naEkran(l.do)];
              const rEkr = l.promien * kamera.skala;
              return (
                <path
                  key={`luk-${i}`}
                  d={`M${a[0]} ${a[1]} L${b[0]} ${b[1]} A${rEkr} ${rEkr} 0 0 ${l.sweep ?? 1} ${c[0]} ${c[1]} Z`}
                  className={`fill-none ${w.obrys} opacity-60`}
                  strokeWidth={0.75}
                  data-testid="luk-drzwi"
                  data-zawias={l.srodek.map(Math.round).join(',')}
                  data-zamkniete={l.od.map(Math.round).join(',')}
                  data-otwarte={l.do.map(Math.round).join(',')}
                />
              );
            })}
            {wybrany &&
              o.type === 'partition' &&
              dlugosciOdcinkow(o.points).map((d, i) => {
                const c = naEkran(d.srodek);
                // Na ekranie y rośnie w dół: kierunek (x, −y); etykieta obok pasa, czytelnie.
                let kat = (Math.atan2(-d.kierunek[1], d.kierunek[0]) * 180) / Math.PI;
                if (kat > 90) kat -= 180;
                if (kat <= -90) kat += 180;
                const odsuniecie = (o.thickness / 2) * kamera.skala + 10;
                const rad = (kat * Math.PI) / 180;
                const x = c[0] + Math.sin(rad) * odsuniecie;
                const y = c[1] - Math.cos(rad) * odsuniecie;
                return (
                  <text
                    key={`dl-${i}`}
                    x={x}
                    y={y}
                    transform={`rotate(${kat} ${x} ${y})`}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-rzut-etykieta stroke-none text-[11px]"
                    data-testid="dlugosc-odcinka"
                  >
                    {formatujM(d.dlugosc)}
                  </text>
                );
              })}
            {linia && r.pasy.length === 0 && r.luki.length === 0 && (
              <path
                d={linia}
                className={`fill-none ${wybrany ? 'stroke-zaznaczenie' : w.obrys}`}
                strokeWidth={wybrany ? 4 : 2.5}
                strokeDasharray={w.kreska}
                strokeLinejoin="round"
                data-testid="linia-ogrodzenia"
              />
            )}
            {odcinki(r.okna, 'stroke-rzut-okno', 4, 'okno')}
            {odcinki(r.drzwi, 'stroke-rzut-drzwi', 5, 'drzwi')}
            {odcinki(r.bramy, 'stroke-rzut-tlo', 4, 'brama')}
            {symbol && czyWProstokacie(symbol, widok) && (
              <g data-testid={`symbol-${r.symbol?.rodzaj}`} className={w.obrys}>
                {r.symbol?.rodzaj === 'studnia' ? (
                  <>
                    <circle
                      cx={symbol[0]}
                      cy={symbol[1]}
                      r={promienSymbolu}
                      className="fill-none"
                      strokeWidth={1.5}
                    />
                    <path
                      d={`M${symbol[0] - promienSymbolu} ${symbol[1]} H${symbol[0] + promienSymbolu} M${symbol[0]} ${symbol[1] - promienSymbolu} V${symbol[1] + promienSymbolu}`}
                      strokeWidth={1.5}
                    />
                  </>
                ) : (
                  <text
                    x={symbol[0]}
                    y={symbol[1]}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="fill-rzut-szambo-obrys stroke-none text-[11px] font-bold"
                  >
                    {r.symbol?.rodzaj === 'szambo' ? 'S' : 'O'}
                  </text>
                )}
              </g>
            )}
            {r.promienie.length > 0 && (
              <path
                d={r.promienie
                  .map((p) => {
                    const [a, b] = [naEkran(p.od), naEkran(p.do)];
                    return `M${a[0]} ${a[1]} L${b[0]} ${b[1]}`;
                  })
                  .join(' ')}
                className={`fill-none ${w.obrys} opacity-70`}
                strokeWidth={1}
                data-testid="promienie-korony"
              />
            )}
            {r.pien && (
              <circle
                cx={naEkran(r.pien.srodek)[0]}
                cy={naEkran(r.pien.srodek)[1]}
                r={Math.max(1.5, (r.pien.srednica / 2) * kamera.skala)}
                className={`fill-rzut-pien ${w.obrys}`}
                strokeWidth={1}
                data-testid="pien-drzewa"
              />
            )}
            {pokazEtykiete && !r.symbol && (
              <text
                x={etykieta[0]}
                y={etykieta[1]}
                textAnchor="middle"
                dominantBaseline="central"
                strokeWidth={3}
                className={`${OBWODKA} fill-rzut-etykieta text-[11px]`}
                data-testid="etykieta-obiektu"
              >
                {r.etykieta}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
}

/** Wymiary dodane ręcznie (zapisane w projekcie) i podgląd dodawanego. */
function WymiaryReczne({
  wymiary,
  kamera,
  rozmiar,
}: {
  wymiary: readonly { id: string; a: Punkt; b: Punkt }[];
  kamera: Kamera;
  rozmiar: Rozmiar;
}) {
  return (
    <g data-testid="wymiary-reczne">
      <Suspense fallback={null}>
        {wymiary.map((w) => (
          <LiniaWymiaru
            key={w.id}
            od={w.a}
            do={w.b}
            dlugosc={Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1])}
            kamera={kamera}
            rozmiar={rozmiar}
            klasaLinii="stroke-wymiar"
            klasaTekstu="fill-wymiar"
            testid="wymiar-reczny"
            testidEtykiety="etykieta-wymiaru-recznego"
            dane={{ id: w.id }}
            znaczniki
          />
        ))}
      </Suspense>
    </g>
  );
}

function StrzalkaPolnocy({ north, x, y }: { north: SetneStopnia; x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${north / 100})`} data-testid="polnoc">
      <title>Północ</title>
      <circle r={NAKLADKI.polnoc.promien} className="fill-rzut-tlo/90 stroke-rzut-siatka-glowna" />
      <path d="M0 -14 L6 4 L0 0 L-6 4 Z" className="fill-rzut-etykieta" />
      <text y={14} textAnchor="middle" className="fill-rzut-etykieta text-[9px] font-semibold">
        N
      </text>
    </g>
  );
}

function Podzialka({ skala, wysokosc }: { skala: number; wysokosc: number }) {
  const p = podzialka(skala);
  const { x, dol, wysokosc: h, zapasPoziomy } = NAKLADKI.podzialka;
  // Linia podziałki 8 px nad dolną krawędzią tła; tło sięga 18 px nad linię.
  const y = wysokosc - dol - 8;
  return (
    <g
      transform={`translate(${x + zapasPoziomy} ${y})`}
      data-testid="podzialka"
      data-mm={p.dlugosc}
      pointerEvents="none"
    >
      <rect
        x={-zapasPoziomy}
        y={8 - h}
        width={p.px + 2 * zapasPoziomy}
        height={h}
        rx={3}
        className="fill-rzut-tlo/85"
      />
      <path
        d={`M0 -4 V0 H${p.px} V-4`}
        className="fill-none stroke-rzut-etykieta"
        strokeWidth={1.5}
      />
      <text x={p.px / 2} y={-6} textAnchor="middle" className="fill-rzut-etykieta text-[11px]">
        {p.etykieta}
      </text>
    </g>
  );
}

/**
 * Rzut 2D działki (E1-04): siatka, granica, droga, północ, podziałka. Przesuwanie (mysz,
 * jeden palec, strzałki), przybliżanie (kółko, dwa palce, +/−) i „Dopasuj”. Widok tylko
 * czyta dane — niczego nie zmienia w projekcie.
 */
export function Rzut({
  granica,
  north,
  bokDrogi,
  kluczDopasowania = 0,
  dopasujDo = null,
  ukryteWarstwy,
  podswietlBok = null,
  podswietlNarozne,
  numeryWierzcholkow = false,
  rysowanie,
  obiekty: wszystkieObiekty = [],
  kondygnacja = null,
  pomieszczenia = null,
  schody = null,
  meble = null,
  gotowiec = null,
  geoportal,
  zaznaczony = null,
  zaznaczoneDodatkowo = [],
  naZaznacz,
  naUpusc,
  naOperacje,
  wymiarOdBoku = null,
  lancuch = false,
  wymiaryReczne = [],
  dodawanieWymiaru = null,
  dodawanieOtworu = null,
  zgodnosc,
  podklad = null,
  kalibracja = null,
  akcjeObiektu,
}: WlasciwosciRzutu) {
  const kontener = useRef<HTMLDivElement>(null);
  const [rozmiar, ustawRozmiar] = useState<Rozmiar | null>(null);
  const { kamera, ustawKamere, ruchKamery, zatwierdzKamere, svgRzutu } = useKameraZywa(rozmiar);
  const nak = (c: CzescWarstwyGeoportalu | 'pomiar') =>
    geoportal &&
    kamera &&
    rozmiar && (
      <Suspense>
        <Nakladki c={c} g={geoportal} b={granica} k={kamera} r={rozmiar} />
      </Suspense>
    );
  const wskazniki = useRef(new Map<number, Punkt>());

  const zakres = useMemo(() => obwiednia(granica), [granica]);
  // Aktywna kondygnacja (E13-01c): ściany działowe innych kondygnacji znikają z rzutu i z
  // klikania, a kondygnacja niżej jest bladym podkładem.
  const obiekty = useMemo(
    () => obiektyKondygnacji(wszystkieObiekty, kondygnacja),
    [wszystkieObiekty, kondygnacja],
  );
  const projektPokoi = pomieszczenia?.projekt;
  const [wyliczonePokoje, ustawPokoje] = useState<readonly PokojWidoku[]>([]);
  const pokoje = projektPokoi && maPodzialPomieszczen(projektPokoi) ? wyliczonePokoje : BRAK_POKOI;
  const pokojeWarstwy = ukryteWarstwy?.has('strefy') ? BRAK_POKOI : pokoje;
  // Wyliczanie pomieszczeń (Clipper) doczytuje się leniwie — poza JS startowym.
  useEffect(() => {
    if (!projektPokoi || !maPodzialPomieszczen(projektPokoi)) return;
    let zywy = true;
    void import('./pokojeWidoku')
      .then((m) => {
        if (zywy) ustawPokoje(m.pokojeWidoku(projektPokoi, kondygnacja));
      })
      .catch(() => {
        // Pomieszczenia to nakładka — brak kawałka (offline) nie psuje rzutu.
      });
    return () => {
      zywy = false;
    };
  }, [projektPokoi, kondygnacja]);
  const projektSchodow = schody?.projekt;
  const [wyliczoneSchody, ustawSchody] = useState<readonly SchodyWidoku[]>(BRAK_SCHODOW);
  const maSchodyProjekt = projektSchodow !== undefined && maSchody(projektSchodow);
  const listaSchodow = maSchodyProjekt ? wyliczoneSchody : BRAK_SCHODOW;
  // Geometria schodów (Clipper) doczytuje się leniwie — tylko dla projektu ze schodami.
  useEffect(() => {
    if (!projektSchodow || !maSchodyProjekt) return;
    let zywy = true;
    void import('./schodyWidoku')
      .then((m) => {
        if (zywy) ustawSchody(m.schodyWidoku(projektSchodow, kondygnacja));
      })
      .catch(brakKawalka);
    return () => {
      zywy = false;
    };
  }, [projektSchodow, maSchodyProjekt, kondygnacja]);
  const projektMebli = meble?.projekt;
  const maMebleProjekt = projektMebli !== undefined && maMeble(projektMebli);
  // Moduł mebli (geometria, gesty) i katalog: dwa etapy jednego stanu — prostokąty przed katalogiem.
  const [mebliStan, ustawMebliStan] = useState<{
    m: typeof ModulMebli;
    dane: ModulMebli.DaneMebli | null;
  } | null>(null);
  const modulMebli = mebliStan?.m ?? null;
  const daneMebli = mebliStan?.dane ?? null;
  const [podgladMebla, ustawPodgladMebla] = useState<{ klucz: KluczMebla; mebel: Mebel } | null>(
    null,
  );
  const gestMebla = useRef<ModulMebli.GestMebla | null>(null);
  // Meble (katalog, geometria, ostrzeżenia) doczytują się leniwie — tylko dla projektu z meblami.
  useEffect(() => {
    if (!maMebleProjekt) return;
    let zywy = true;
    void import('./mebleWidoku')
      .then(async (m) => {
        if (zywy) ustawMebliStan({ m, dane: null });
        const dane = await m.wczytajDaneMebli();
        if (zywy) ustawMebliStan({ m, dane });
      })
      .catch(brakKawalka);
    return () => {
      zywy = false;
    };
  }, [maMebleProjekt]);
  const listaMebli = useMemo(
    () =>
      modulMebli && projektMebli && maMebleProjekt
        ? modulMebli.mebleWidoku(projektMebli, kondygnacja, daneMebli, podgladMebla)
        : BRAK_MEBLI,
    [modulMebli, projektMebli, maMebleProjekt, kondygnacja, daneMebli, podgladMebla],
  );
  const podkladNizej = useMemo(
    () => podkladKondygnacji(wszystkieObiekty, kondygnacja),
    [wszystkieObiekty, kondygnacja],
  );

  useEffect(() => {
    const el = kontener.current;
    if (!el) return;
    const obserwator = new ResizeObserver(([wpis]) => {
      if (!wpis) return;
      const { width, height } = wpis.contentRect;
      if (width > 0 && height > 0) ustawRozmiar({ szerokosc: width, wysokosc: height });
    });
    obserwator.observe(el);
    return () => obserwator.disconnect();
  }, []);

  const dopasujWidok = useCallback(() => {
    if (rozmiar) ustawKamere(dopasuj(zakres, rozmiar));
  }, [rozmiar, zakres, ustawKamere]);

  // Dopasowanie przy pierwszym pomiarze i po wczytaniu innego projektu — nie przy każdej
  // edycji granicy (obraz skakałby w trakcie pracy).
  const ostatniKlucz = useRef<number | null>(null);
  useEffect(() => {
    if (!rozmiar) return;
    if (ostatniKlucz.current === kluczDopasowania && kamera) return;
    ostatniKlucz.current = kluczDopasowania;
    ustawKamere(dopasuj(zakres, rozmiar));
  }, [rozmiar, kluczDopasowania, zakres, kamera, ustawKamere]);

  // Dopasowanie na żądanie (np. do domu po wstawieniu układu): raz na klucz.
  const ostatniKluczDo = useRef<number | null>(dopasujDo?.klucz ?? null);
  useEffect(() => {
    if (!rozmiar || !dopasujDo || ostatniKluczDo.current === dopasujDo.klucz) return;
    ostatniKluczDo.current = dopasujDo.klucz;
    ustawKamere(dopasuj(dopasujDo.obwiednia, rozmiar));
  }, [rozmiar, dopasujDo, ustawKamere]);

  const przyblizO = useCallback(
    (wspolczynnik: number, wokol?: Punkt) => {
      if (!rozmiar) return;
      const punkt = wokol ?? [rozmiar.szerokosc / 2, rozmiar.wysokosc / 2];
      ustawKamere((k) => (k ? przybliz(k, rozmiar, wspolczynnik, punkt) : k));
    },
    [rozmiar, ustawKamere],
  );

  // Kółko myszy: zdarzenie musi być nie-pasywne, żeby nie przewijać strony.
  useEffect(() => {
    const el = kontener.current;
    if (!el) return;
    const naKolko = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      przyblizO(Math.exp(-e.deltaY * 0.0015), [e.clientX - r.left, e.clientY - r.top]);
    };
    el.addEventListener('wheel', naKolko, { passive: false });
    return () => el.removeEventListener('wheel', naKolko);
  }, [przyblizO]);

  // Ramka kontenera z początku gestu: odczyt `getBoundingClientRect` przy każdym ruchu wymuszałby
  // przeliczenie układu strony po każdej zmianie transformacji (koszt na telefonie).
  const ramkaGestu = useRef<DOMRect | null>(null);
  const pozycja = (e: PointerEvent): Punkt => {
    const r =
      wskazniki.current.size > 0 && ramkaGestu.current
        ? ramkaGestu.current
        : e.currentTarget.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  /** Początek gestu jednym wskaźnikiem — do odróżnienia kliknięcia od przesuwania. */
  const poczatekGestu = useRef<{ id: number; p: Punkt; przesuniety: boolean } | null>(null);

  /** Gest na obiekcie (przesuwanie/obrót) i jego podgląd — operacja dopiero po puszczeniu. */
  const gestObiektu = useRef<GestObiektu | null>(null);
  const [podglad, ustawPodglad] = useState<Podglad | null>(null);
  const zaznaczonyObiekt = obiekty.find((o) => o.id === zaznaczony) ?? null;
  /** Obiekt przesunięty strzałkami, jeszcze niezatwierdzony (E23-09b, `StrzalkiRzutu`). */
  const [podgladStrzalek, ustawPodgladStrzalek] = useState<Obiekt | null>(null);
  /** Obiekty do narysowania: z obiektem z podglądu w miejscu przeciąganego. */
  const obiektyWidoku = useMemo(() => {
    const p = podglad?.obiekt ?? podgladStrzalek;
    return p ? obiekty.map((o) => (o.id === p.id ? p : o)) : obiekty;
  }, [podglad, podgladStrzalek, obiekty]);
  const aktywny = podglad?.obiekt ?? podgladStrzalek ?? zaznaczonyObiekt;
  const ocenaZgodnosci = zgodnosc?.ocena;
  const oceniaj = zgodnosc?.oceniaj;
  const naPodglad = zgodnosc?.naPodglad;
  const trwaPodglad = podglad !== null;
  const [ocenaWidoku, czasOceny] = useMemo((): [OcenaProjektu | null, number] => {
    if (!ocenaZgodnosci || !oceniaj) return [null, 0];
    if (!trwaPodglad) return [ocenaZgodnosci, 0];
    return zmierz(oceniaj, obiektyWidoku);
  }, [ocenaZgodnosci, oceniaj, trwaPodglad, obiektyWidoku]);
  useEffect(() => {
    naPodglad?.(trwaPodglad ? ocenaWidoku : null);
  }, [naPodglad, trwaPodglad, ocenaWidoku]);
  /** Ostatnie położenie wskaźnika (px) — do odświeżenia podglądu po Shift. */
  const ostatniaPozycja = useRef<Punkt | null>(null);
  /** Długość wpisywana z klawiatury w trakcie przeciągania (E2-06), np. „1,5”, i jej błąd. */
  const [wpis, ustawWpis] = useState<string | null>(null);
  const [bladWpisu, ustawBladWpisu] = useState<string | null>(null);
  /** Gest zakończony wpisem (Enter) — do puszczenia przycisku nic się nie przesuwa. */
  const gestZakonczony = useRef(false);
  const trybKlikania = rysowanie || dodawanieWymiaru || dodawanieOtworu || kalibracja;
  /** Automat gestów dotykowych (E20-01c, doczytywany po starcie) i menu kontekstowe. */
  const dotyk = useRef<Gesty.Dotyk | null>(null);
  const modulGestow = useRef<typeof Gesty | null>(null);
  const naPrzytrzymanie = useRef<(p: Punkt) => boolean>(() => false);
  const [menu, ustawMenu] = useState<{ p: Punkt; id: string } | null>(null);
  // Automat gestów doczytywany przy pierwszym dotyku (poza startem). Zdarzenia z czasu doczytywania
  // czekają w kolejce i trafiają do automatu po kolei — także pierwszy gest jest rozpoznany.
  const kolejkaGestow = useRef<Parameters<Gesty.Dotyk['krok']>[] | null>(null);
  const krokDotyku = (e: PointerEvent, typ: Gesty.ZdarzenieGestu['typ']) => {
    if (e.pointerType !== 'touch') return;
    const krok: Parameters<Gesty.Dotyk['krok']> = [typ, e.pointerId, pozycja(e), e.timeStamp];
    if (dotyk.current) return dotyk.current.krok(...krok);
    if (kolejkaGestow.current) kolejkaGestow.current.push(krok);
    else if (typ === 'dol') {
      const kolejka = (kolejkaGestow.current = [krok]);
      import('./gesty')
        .then((m) => {
          modulGestow.current = m;
          const d = m.utworzDotyk((p) => naPrzytrzymanie.current(p));
          for (const k of kolejka) d.krok(...k);
          dotyk.current = d;
        })
        .catch(() => (kolejkaGestow.current = null));
    }
  };
  useEffect(() => () => dotyk.current?.zatrzymaj(), []);
  /** Dodawanie wymiaru: pierwszy punkt (mm) i kursor (mm) do podglądu. */
  const [pierwszyPunktWymiaru, ustawPierwszyPunktWymiaru] = useState<Punkt | null>(null);
  const [kursorWymiaru, ustawKursorWymiaru] = useState<Punkt | null>(null);
  if (!dodawanieWymiaru && (pierwszyPunktWymiaru || kursorWymiaru)) {
    ustawPierwszyPunktWymiaru(null);
    ustawKursorWymiaru(null);
  }

  /** Punkt wymiaru: narożnik obiektu lub granicy w promieniu przyciągania, inaczej 1 cm. */
  const punktWymiaru = (swiat: Punkt): Punkt => {
    const tol = kamera ? TOLERANCJA_PRZYCIAGANIA / kamera.skala : 0;
    let najlepszy: Punkt | null = null;
    let dMin = tol;
    for (const c of celePrzyciagania(obiekty, '', granica).punkty) {
      const d = Math.hypot(c[0] - swiat[0], c[1] - swiat[1]);
      if (d <= dMin) {
        dMin = d;
        najlepszy = c;
      }
    }
    const p = najlepszy ?? swiat;
    const krok = najlepszy ? 1 : KROK_PRZESUNIECIA_DOKLADNY;
    return [Math.round(p[0] / krok) * krok + 0, Math.round(p[1] / krok) * krok + 0];
  };

  const anulujGest = () => {
    gestObiektu.current = null;
    gestMebla.current = null;
    ustawPodgladMebla(null);
    ustawPodglad(null);
    ustawWpis(null);
    ustawBladWpisu(null);
  };

  useEffect(() => {
    naPrzytrzymanie.current = (p) => {
      if (!akcjeObiektu || !kamera || !rozmiar || trybKlikania) return false;
      const id = obiektPodPunktem(
        obiekty,
        ekranNaSwiat(kamera, rozmiar, p),
        TOLERANCJA_KLIKNIECIA / kamera.skala,
      );
      if (!id) return false;
      anulujGest();
      // Puszczenie palca po menu niczego nie zaznacza ani nie przesuwa.
      gestZakonczony.current = true;
      if (id !== zaznaczony && !zaznaczoneDodatkowo.includes(id)) naZaznacz?.(id);
      ustawMenu({ p, id });
      return true;
    };
  });

  const katWskaznika = (o: { pos: [number, number] }, p: Punkt) => {
    if (!kamera || !rozmiar) return 0;
    const w = ekranNaSwiat(kamera, rozmiar, p);
    return (Math.atan2(w[1] - o.pos[1], w[0] - o.pos[0]) * 18_000) / Math.PI;
  };

  /** Mebel z gestu dla wskaźnika w `p` (px): siatka, przyciąganie (Alt je wyłącza), obrót. */
  const mebelGestu = (
    gm: ModulMebli.GestMebla,
    p: Punkt,
    e: { shiftKey: boolean; altKey: boolean },
  ) =>
    (modulMebli as typeof ModulMebli).podgladGestu(
      projektMebli as Projekt,
      gm,
      ekranNaSwiat(kamera as Kamera, rozmiar as Rozmiar, p),
      e.shiftKey,
      e.altKey,
    );

  const naWcisniecie = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as Element).closest('button')) return;
    ustawMenu(null);
    krokDotyku(e, 'dol');
    e.currentTarget.setPointerCapture(e.pointerId);
    if (wskazniki.current.size === 0) ramkaGestu.current = e.currentTarget.getBoundingClientRect();
    const p = pozycja(e);
    wskazniki.current.set(e.pointerId, p);
    // Narożnik dodaje tylko lewy przycisk (dotyk i pióro też mają button 0); środkowy i prawy
    // mogą przesuwać widok, ale nie rysują.
    const pierwszy = wskazniki.current.size === 1 && e.button === 0;
    if (pierwszy) gestZakonczony.current = false;
    poczatekGestu.current = pierwszy ? { id: e.pointerId, p, przesuniety: false } : null;
    // Drugi palec (albo inny przycisk) przerywa gest na obiekcie — podgląd znika od razu.
    anulujGest();
    ostatniaPozycja.current = p;
    if (!pierwszy || trybKlikania || !naOperacje || !kamera || !rozmiar) return;
    // Mebel (E15-02c): uchwyt obrotu zaznaczonego albo mebel — przed obiektami; dotykiem
    // przeciąga się tylko zaznaczony mebel (palec na innym przesuwa widok).
    if (modulMebli && projektMebli && listaMebli.length > 0) {
      const w = ekranNaSwiat(kamera, rozmiar, p);
      const t = modulMebli.trafienie(listaMebli, meble.zaznaczony, w, kamera.skala);
      if (
        t &&
        (t.rodzaj === 'uchwyt' || e.pointerType !== 'touch' || t.klucz.id === meble.zaznaczony?.id)
      ) {
        gestMebla.current = modulMebli.poczatekGestu(projektMebli, listaMebli, t, w);
        if (gestMebla.current) return;
      }
    }
    // Uchwyt obrotu zaznaczonego obiektu — przed trafieniem w obiekt.
    const uchwyt = zaznaczonyObiekt && uchwytObrotu(zaznaczonyObiekt, kamera, rozmiar);
    if (zaznaczonyObiekt && maPolozenie(zaznaczonyObiekt) && uchwyt) {
      if (
        Math.hypot(p[0] - uchwyt[0], p[1] - uchwyt[1]) <=
        (gestyRozszerzone() ? CEL_DOTYKU_PX / 2 : 12)
      ) {
        gestObiektu.current = {
          rodzaj: 'obrot',
          obiekt: zaznaczonyObiekt,
          katStart: katWskaznika(zaznaczonyObiekt, p),
        };
        return;
      }
    }
    const swiat = ekranNaSwiat(kamera, rozmiar, p);
    const id = obiektPodPunktem(obiekty, swiat, TOLERANCJA_KLIKNIECIA / kamera.skala);
    const obiekt = obiekty.find((o) => o.id === id);
    // Dotyk: przeciąga się tylko obiekt już zaznaczony — palec na innym obiekcie przesuwa widok
    // (na telefonie dom zajmuje dużą część ekranu; przypadkowe przesunięcia byłyby uciążliwe).
    if (obiekt && (e.pointerType !== 'touch' || obiekt.id === zaznaczony)) {
      gestObiektu.current = {
        rodzaj: 'przesun',
        obiekt,
        start: swiat,
        cele: celePrzyciagania(obiekty, obiekt.id, granica),
      };
    }
  };

  /** Podgląd gestu na obiekcie dla bieżącego położenia wskaźnika. */
  const podgladGestu = (g: GestObiektu, p: Punkt, dokladnie: boolean): Podglad | null => {
    if (!kamera || !rozmiar) return null;
    if (g.rodzaj === 'przesun') {
      const w = ekranNaSwiat(kamera, rozmiar, p);
      const wynik = przyciagnijPrzesuniecie(
        g.obiekt,
        [w[0] - g.start[0], w[1] - g.start[1]],
        g.cele,
        dokladnie ? KROK_PRZESUNIECIA_DOKLADNY : KROK_SIATKI_PRZESUNIECIA,
        TOLERANCJA_PRZYCIAGANIA / kamera.skala,
      );
      return {
        obiekt: obiektPrzesuniety(g.obiekt, wynik.przesuniecie),
        wskaznik: p,
        przyciagniecie: wynik.przyciagniecie,
        obrot: null,
      };
    }
    const surowy = g.obiekt.rot + katWskaznika(g.obiekt, p) - g.katStart;
    const obrot = przyciagnijObrot(surowy, srodekObiektu(g.obiekt), granica);
    return { obiekt: { ...g.obiekt, rot: obrot.rot }, wskaznik: p, przyciagniecie: null, obrot };
  };

  /**
   * Po gestie na obiekcie zaznacza go — chyba że już był zaznaczony (jedno z wielu): wtedy
   * zaznaczenie wielu zostaje.
   */
  const zaznaczPoGescie = (id: string) => {
    if (id !== zaznaczony && !zaznaczoneDodatkowo.includes(id)) naZaznacz?.(id);
  };

  /** Enter w trakcie przeciągania: przesunięcie dokładnie o wpisaną długość, koniec gestu. */
  const zatwierdzWpis = (g: Extract<GestObiektu, { rodzaj: 'przesun' }>, tekst: string) => {
    const dl = parsujDlugosc(tekst);
    const p = ostatniaPozycja.current;
    if (!p || !kamera || !rozmiar) return;
    // Zły wpis albo nieznany kierunek — gest trwa, a podpowiedź mówi, co poprawić.
    if (!dl.ok || dl.wartosc <= 0) {
      ustawBladWpisu(dl.ok ? 'Długość musi być dodatnia' : dl.blad);
      return;
    }
    const w = ekranNaSwiat(kamera, rozmiar, p);
    const delta = przesuniecieODlugosc([w[0] - g.start[0], w[1] - g.start[1]], dl.wartosc);
    if (!delta) {
      ustawBladWpisu('Najpierw przesuń wskaźnik w kierunku przesunięcia');
      return;
    }
    anulujGest();
    // Do puszczenia przycisku ruch wskaźnika niczego nie przesuwa (ani obiektu, ani widoku).
    gestZakonczony.current = true;
    if (!naOperacje || obiekty.find((o) => o.id === g.obiekt.id) !== g.obiekt) return;
    naOperacje(operacjaPrzesuniecia(g.obiekt, delta));
    zaznaczPoGescie(g.obiekt.id);
  };

  // W trakcie gestu: Escape anuluje (projekt bez zmian), Shift od razu zmienia krok podglądu.
  const trwaGest = podglad !== null;
  useEffect(() => {
    if (!trwaGest) return;
    const naKlawisz = (e: globalThis.KeyboardEvent) => {
      const g = gestObiektu.current;
      if (!g) return;
      if (e.key === 'Escape' && e.type === 'keydown') {
        // Faza przechwytywania na window — App nie odznaczy przy tym obiektu.
        e.stopPropagation();
        e.preventDefault();
        anulujGest();
      } else if (e.key === 'Shift' && ostatniaPozycja.current) {
        ustawPodglad(podgladGestu(g, ostatniaPozycja.current, e.type === 'keydown'));
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !(e.key === 'Backspace' && g.rodzaj === 'przesun' && wpis)
      ) {
        // Przez cały gest Delete/Backspace nie dochodzą do skrótów aplikacji — nie usuną
        // przeciąganego obiektu (Backspace przy wpisanej długości kasuje ostatni znak, niżej).
        e.stopPropagation();
        e.preventDefault();
      } else if (
        g.rodzaj === 'przesun' &&
        e.type === 'keydown' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        // Wpis długości: cyfry, przecinek/kropka, jednostka; Backspace; Enter przesuwa.
        if (/^[\d.,]$|^[cm ]$/.test(e.key) || (e.key === 'Backspace' && wpis)) {
          e.preventDefault();
          e.stopPropagation();
          ustawBladWpisu(null);
          ustawWpis((w) =>
            e.key === 'Backspace' ? (w ?? '').slice(0, -1) || null : (w ?? '') + e.key,
          );
        } else if (e.key === 'Enter' && wpis) {
          e.preventDefault();
          e.stopPropagation();
          zatwierdzWpis(g, wpis);
        }
      }
    };
    window.addEventListener('keydown', naKlawisz, true);
    window.addEventListener('keyup', naKlawisz, true);
    return () => {
      window.removeEventListener('keydown', naKlawisz, true);
      window.removeEventListener('keyup', naKlawisz, true);
    };
  });

  const naRuch = (e: PointerEvent<HTMLDivElement>) => {
    const mapa = wskazniki.current;
    const poprzedni = mapa.get(e.pointerId);
    const teraz = pozycja(e);
    krokDotyku(e, 'ruch');
    if (rysowanie && kamera && rozmiar && mapa.size <= 1) {
      rysowanie.naKursor(ekranNaSwiat(kamera, rozmiar, teraz), e.shiftKey);
    }
    if (dodawanieWymiaru && pierwszyPunktWymiaru && kamera && rozmiar && mapa.size <= 1) {
      ustawKursorWymiaru(punktWymiaru(ekranNaSwiat(kamera, rozmiar, teraz)));
    }
    if (!poprzedni || !rozmiar || gestZakonczony.current) return;
    const gest = poczatekGestu.current;
    if (gest && gest.id === e.pointerId && !gest.przesuniety) {
      if (Math.hypot(teraz[0] - gest.p[0], teraz[1] - gest.p[1]) < progKlikniecia(e.pointerType))
        return;
      gest.przesuniety = true;
    }
    // Przeciąganie mebla: widok stoi, mebel pokazuje podgląd (z przyciąganiem, Alt je wyłącza).
    const gm = gestMebla.current;
    if (gm && modulMebli && projektMebli && kamera && mapa.size === 1 && gest?.id === e.pointerId) {
      ostatniaPozycja.current = teraz;
      ustawPodgladMebla({ klucz: gm.klucz, mebel: mebelGestu(gm, teraz, e) });
      mapa.set(e.pointerId, teraz);
      return;
    }
    // Przeciąganie obiektu: widok stoi, obiekt pokazuje podgląd.
    const g = gestObiektu.current;
    if (g && mapa.size === 1 && gest?.id === e.pointerId) {
      ostatniaPozycja.current = teraz;
      ustawPodglad(podgladGestu(g, teraz, e.shiftKey));
      mapa.set(e.pointerId, teraz);
      return;
    }
    if (mapa.size === 1) {
      ruchKamery((k) => przesun(k, teraz[0] - poprzedni[0], teraz[1] - poprzedni[1]));
    } else if (mapa.size === 2) {
      // Dwa palce: przybliżenie i przesunięcie wokół środka gestu (obliczenia w module gestów).
      const drugi = [...mapa.entries()].find(([id]) => id !== e.pointerId)?.[1];
      const szczypanie = modulGestow.current?.szczypanie;
      if (drugi && szczypanie) ruchKamery((k) => szczypanie(k, rozmiar, poprzedni, teraz, drugi));
    }
    mapa.set(e.pointerId, teraz);
  };

  const naPuszczenie = (e: PointerEvent<HTMLDivElement>) => {
    zatwierdzKamere();
    const efektDotyku = krokDotyku(e, 'gora');
    wskazniki.current.delete(e.pointerId);
    if (gestZakonczony.current) {
      if (wskazniki.current.size === 0) gestZakonczony.current = false;
      poczatekGestu.current = null;
      return;
    }
    const gest = poczatekGestu.current;
    poczatekGestu.current = null;
    const g = gestObiektu.current;
    const gm = gestMebla.current;
    anulujGest();
    if (!kamera || !rozmiar || gest?.id !== e.pointerId) return;
    if (gm && modulMebli && projektMebli) {
      if (gest.przesuniety) {
        // Koniec przeciągnięcia mebla: jedna operacja (ADR-015), tylko gdy coś się zmieniło.
        const op = modulMebli.operacjaGestu(projektMebli, gm, mebelGestu(gm, pozycja(e), e));
        if (op) naOperacje?.(op);
        meble?.naWybor(gm.klucz);
        return;
      }
      // Dotknięcie uchwytu bez ruchu nie zmienia zaznaczenia.
      if (gm.rodzaj === 'obrot') return;
    }
    if (gest.przesuniety) {
      // Koniec przeciągnięcia obiektu: jedna operacja (ADR-015), tylko gdy coś się zmieniło.
      // Projekt zmienił się w trakcie gestu (np. Ctrl+Z) — podgląd jest nieaktualny, porzucamy.
      if (!g || obiekty.find((o) => o.id === g.obiekt.id) !== g.obiekt) return;
      const wynik = podgladGestu(g, pozycja(e), e.shiftKey);
      if (!wynik || !naOperacje) return;
      if (g.rodzaj === 'przesun') {
        const p = punktOdniesienia(wynik.obiekt);
        const q = punktOdniesienia(g.obiekt);
        if (p[0] !== q[0] || p[1] !== q[1]) {
          naOperacje(operacjaPrzesuniecia(g.obiekt, [p[0] - q[0], p[1] - q[1]]));
        }
      } else if (wynik.obrot && wynik.obrot.rot !== g.obiekt.rot) {
        naOperacje({ type: 'rotate', id: g.obiekt.id, rot: wynik.obrot.rot });
      }
      zaznaczPoGescie(g.obiekt.id);
      return;
    }
    const swiat = ekranNaSwiat(kamera, rozmiar, gest.p);
    if (kalibracja) {
      kalibracja.naKlik([Math.round(swiat[0]), Math.round(swiat[1])]);
      return;
    }
    if (dodawanieOtworu) {
      if (zaznaczonyObiekt && jestBudynkiem(zaznaczonyObiekt)) {
        const trafiona = scianaPodPunktem(
          zaznaczonyObiekt,
          swiat,
          TOLERANCJA_PRZYCIAGANIA / kamera.skala,
        );
        dodawanieOtworu.naKlik(trafiona?.bok ?? null, trafiona?.t ?? 0);
      }
      return;
    }
    if (dodawanieWymiaru) {
      const p = punktWymiaru(swiat);
      if (!pierwszyPunktWymiaru) ustawPierwszyPunktWymiaru(p);
      else if (p[0] !== pierwszyPunktWymiaru[0] || p[1] !== pierwszyPunktWymiaru[1]) {
        dodawanieWymiaru.naDodaj(pierwszyPunktWymiaru, p);
        ustawPierwszyPunktWymiaru(null);
        ustawKursorWymiaru(null);
      }
      return;
    }
    if (rysowanie) rysowanie.naKlik(swiat, e.shiftKey);
    else if (g?.rodzaj !== 'obrot') {
      const id = obiektPodPunktem(obiekty, swiat, TOLERANCJA_KLIKNIECIA / kamera.skala);
      // Podwójne stuknięcie w puste miejsce przybliża ×2 (E20-01c).
      if (efektDotyku === 'podwojne' && !id) {
        ustawKamere((k) => (k ? przybliz(k, rozmiar, 2, gest.p) : k));
        return;
      }
      // Schody aktywnej kondygnacji wygrywają z domem (ściana działowa czy drzewo — nie).
      const wSchodach = listaSchodow.find(
        (x) =>
          x.aktywne && x.klucz.domId === id && polozeniePunktu(swiat, x.obrys) !== 'na-zewnatrz',
      );
      schody?.naWybor(wSchodach?.klucz ?? null);
      // Mebel wygrywa z pokojem, ale nie ze schodami; tylko w klikniętym domu.
      const wMeblu =
        !wSchodach && modulMebli && listaMebli.length > 0
          ? modulMebli.trafienie(
              listaMebli.filter((x) => x.klucz.domId === id),
              null,
              swiat,
              kamera.skala,
            )
          : null;
      meble?.naWybor(wMeblu?.klucz ?? null);
      if (pomieszczenia) {
        // Pokój zaznacza się tylko, gdy trafiono w jego dom (ściana działowa czy drzewo wygrywa).
        const pokoj =
          wSchodach || wMeblu
            ? null
            : pokojPodPunktem(
                pokoje.filter((k) => k.domId === id),
                swiat,
              );
        pomieszczenia.naWybor(pokoj);
      }
      naZaznacz?.(id, e.shiftKey);
    }
  };

  const naWyjscie = () => rysowanie?.naKursor(null, false);

  const naKlawisz = (e: KeyboardEvent<HTMLDivElement>) => {
    const przesuniecia: Record<string, [number, number]> = {
      ArrowLeft: [KROK_PRZESUNIECIA, 0],
      ArrowRight: [-KROK_PRZESUNIECIA, 0],
      ArrowUp: [0, KROK_PRZESUNIECIA],
      ArrowDown: [0, -KROK_PRZESUNIECIA],
    };
    const p = przesuniecia[e.key];
    if (p) ustawKamere((k) => (k ? przesun(k, p[0], p[1]) : k));
    else if (e.key === '+' || e.key === '=') przyblizO(KROK_PRZYBLIZENIA);
    else if (e.key === '-') przyblizO(1 / KROK_PRZYBLIZENIA);
    else if (e.key === '0') dopasujWidok();
    else return;
    e.preventDefault();
  };

  const opisy = useMemo(() => opisyBokow(granica, north, bokDrogi), [granica, north, bokDrogi]);
  const idStreszczenia = `${useId()}-streszczenie`;
  // Streszczenie dla czytnika ekranu doczytuje się leniwie (poza JS startowym).
  const [modulStreszczenia, ustawModulStreszczenia] = useState<typeof Streszczenie | null>(null);
  useEffect(() => {
    void import('./streszczenie').then(ustawModulStreszczenia);
  }, []);
  const streszczenie = useMemo(
    () =>
      modulStreszczenia?.streszczenieRzutu(granica, obiekty, zaznaczony, zgodnosc?.ocena ?? null) ??
      '',
    [modulStreszczenia, granica, obiekty, zaznaczony, zgodnosc?.ocena],
  );

  const droga = bokDrogi === undefined ? undefined : opisy[bokDrogi];
  const liniaDrogi =
    droga && kamera && rozmiar
      ? przytnijOdcinek(
          swiatNaEkran(kamera, rozmiar, granica[droga.indeks] as Punkt),
          swiatNaEkran(kamera, rozmiar, granica[(droga.indeks + 1) % granica.length] as Punkt),
          prostokatWidoku(rozmiar),
        )
      : null;

  return (
    <div
      ref={kontener}
      role="application"
      aria-label="Rzut działki. Strzałki przesuwają, plus i minus przybliżają, zero dopasowuje widok."
      aria-describedby={idStreszczenia}
      tabIndex={0}
      data-testid="rzut"
      data-skala={kamera?.skala}
      className="relative h-full w-full touch-none overflow-hidden bg-rzut-tlo outline-none select-none focus-visible:ring-2 focus-visible:ring-fokus"
      onPointerDown={naWcisniecie}
      onPointerMove={naRuch}
      onPointerUp={naPuszczenie}
      onPointerCancel={(e) => {
        krokDotyku(e, 'anuluj');
        zatwierdzKamere();
        wskazniki.current.delete(e.pointerId);
        poczatekGestu.current = null;
        if (wskazniki.current.size === 0) gestZakonczony.current = false;
        anulujGest();
      }}
      onPointerLeave={naWyjscie}
      onContextMenu={(e) => {
        // Prawy przycisk na obiekcie: menu jak po przytrzymaniu palcem (E23-09b).
        const r = e.currentTarget.getBoundingClientRect();
        if (
          naPrzytrzymanie.current([e.clientX - r.left, e.clientY - r.top]) ||
          gestyRozszerzone()
        ) {
          e.preventDefault();
        }
      }}
      onKeyDown={naKlawisz}
      // Upuszczenie elementu palety (E2-09) — obiekt w miejscu upuszczenia.
      onDragOver={(e) => {
        if (naUpusc && e.dataTransfer.types.includes(TYP_PRZECIAGANIA)) e.preventDefault();
      }}
      onDrop={(e) => {
        const typ = e.dataTransfer.getData(TYP_PRZECIAGANIA);
        if (!naUpusc || !kamera || !rozmiar || !(typ in NAZWA_TYPU)) return;
        e.preventDefault();
        const r = e.currentTarget.getBoundingClientRect();
        naUpusc(
          typ as TypObiektu,
          ekranNaSwiat(kamera, rozmiar, [e.clientX - r.left, e.clientY - r.top]),
        );
      }}
    >
      <p id={idStreszczenia} className="sr-only" data-testid="streszczenie-rzutu">
        {streszczenie}
      </p>
      {rozmiar && kamera && (
        <svg
          ref={svgRzutu}
          width={rozmiar.szerokosc}
          height={rozmiar.wysokosc}
          className="absolute inset-0"
          role="img"
          aria-label="Rzut działki"
        >
          {!ukryteWarstwy?.has('siatka') && <Siatka kamera={kamera} rozmiar={rozmiar} />}
          {nak('zdjecie')}
          <path
            d={sciezka(granica, kamera, rozmiar)}
            className={`${geoportal?.mozaika ? 'fill-rzut-dzialka/15' : 'fill-rzut-dzialka/70'} stroke-rzut-granica`}
            strokeWidth={2}
            strokeLinejoin="round"
            data-testid="dzialka"
          />
          {podklad?.widoczny && (
            <Dodatek c="podklad" podklad={podklad} kamera={kamera} rozmiar={rozmiar} />
          )}
          {nak('warstwice')}
          {kalibracja && (
            <Dodatek c="kalibracja" punkty={kalibracja.punkty} kamera={kamera} rozmiar={rozmiar} />
          )}
          {liniaDrogi && (
            <line
              x1={liniaDrogi[0]?.[0]}
              y1={liniaDrogi[0]?.[1]}
              x2={liniaDrogi[1]?.[0]}
              y2={liniaDrogi[1]?.[1]}
              className="stroke-rzut-droga"
              strokeWidth={6}
              strokeDasharray="10 6"
              data-testid="droga"
            >
              <title>Droga</title>
            </line>
          )}
          {(podswietlBok !== null || numeryWierzcholkow) && (
            <Suspense>
              <NakladkaBoku
                granica={granica}
                bok={podswietlBok}
                numery={numeryWierzcholkow}
                kamera={kamera}
                rozmiar={rozmiar}
              />
            </Suspense>
          )}
          {zgodnosc && (
            <Suspense>
              <ZgodnoscRzutu
                granica={granica}
                szerokosci={zgodnosc.szerokosci}
                wyniki={ocenaWidoku?.wyniki ?? []}
                obiekty={obiektyWidoku}
                kamera={kamera}
                rozmiar={rozmiar}
                pasyDane={{ 'data-czas-oceny-ms': czasOceny.toFixed(2) }}
              />
            </Suspense>
          )}
          <Obiekty
            obiekty={obiektyWidoku}
            zaznaczony={zaznaczony}
            zaznaczoneDodatkowo={zaznaczoneDodatkowo}
            kamera={kamera}
            rozmiar={rozmiar}
            kondygnacja={kondygnacja}
            podkladNizej={podkladNizej}
            pokoje={pokojeWarstwy}
            zaznaczonyPokoj={pomieszczenia?.zaznaczony ?? null}
          />
          {(podswietlNarozne || pokojeWarstwy.length > 0) && (
            <Dodatek
              c="pokoje"
              id={podswietlNarozne}
              obiekty={obiektyWidoku}
              pokoje={pokojeWarstwy}
              kamera={kamera}
              rozmiar={rozmiar}
            />
          )}
          {(listaSchodow.length > 0 || listaMebli.length > 0) && (
            <Suspense fallback={null}>
              {listaSchodow.length > 0 && (
                <WarstwaSchodow
                  schody={listaSchodow}
                  zaznaczone={schody?.zaznaczone ?? null}
                  kamera={kamera}
                  rozmiar={rozmiar}
                />
              )}
              {listaMebli.length > 0 && (
                <WarstwaMebli
                  meble={listaMebli}
                  zaznaczony={meble?.zaznaczony ?? null}
                  kamera={kamera}
                  rozmiar={rozmiar}
                />
              )}
            </Suspense>
          )}
          {gotowiec && (
            <Suspense fallback={null}>
              <WarstwaGotowca
                {...gotowiec}
                granica={granica}
                kondygnacja={kondygnacja ?? null}
                kamera={kamera}
                rozmiar={rozmiar}
              />
            </Suspense>
          )}
          <WymiaryReczne wymiary={wymiaryReczne} kamera={kamera} rozmiar={rozmiar} />
          {dodawanieWymiaru && pierwszyPunktWymiaru && (
            <Suspense fallback={null}>
              <LiniaWymiaru
                od={pierwszyPunktWymiaru}
                do={kursorWymiaru ?? pierwszyPunktWymiaru}
                dlugosc={
                  kursorWymiaru
                    ? Math.hypot(
                        kursorWymiaru[0] - pierwszyPunktWymiaru[0],
                        kursorWymiaru[1] - pierwszyPunktWymiaru[1],
                      )
                    : 0
                }
                kamera={kamera}
                rozmiar={rozmiar}
                klasaLinii="stroke-wymiar/60"
                klasaTekstu="fill-wymiar"
                testid="podglad-wymiaru"
                znaczniki
              />
            </Suspense>
          )}
          {!rysowanie && aktywny && (
            <Suspense>
              <WymiaryZaznaczonego
                obiekt={aktywny as Obiekt}
                obiekty={obiektyWidoku}
                granica={granica}
                bok={wymiarOdBoku}
                lancuch={lancuch}
                kamera={kamera}
                rozmiar={rozmiar}
              />
            </Suspense>
          )}
          {wpis !== null && podglad && (
            <text
              x={podglad.wskaznik[0] + 14}
              y={podglad.wskaznik[1] - 14}
              strokeWidth={3}
              className={`${OBWODKA} fill-rzut-zaznaczenie-tekst text-[12px] font-semibold`}
              data-testid="wpis-dlugosci"
              data-blad={bladWpisu ?? undefined}
            >
              {bladWpisu ? `${wpis} — ${bladWpisu}` : `${wpis} ↵`}
            </text>
          )}
          {!rysowanie && naOperacje && (aktywny || podglad?.przyciagniecie) && (
            <Dodatek
              c="uchwyt"
              obiekt={aktywny}
              uchwyt={aktywny && uchwytObrotu(aktywny as Obiekt, kamera, rozmiar)}
              podglad={podglad}
              kamera={kamera}
              rozmiar={rozmiar}
            />
          )}
          {rysowanie ? (
            <Suspense>
              <PodgladRysowania tryb={rysowanie} kamera={kamera} rozmiar={rozmiar} />
            </Suspense>
          ) : (
            !ukryteWarstwy?.has('wymiary') && (
              <Wymiary
                granica={granica}
                obiekty={obiektyWidoku}
                kamera={kamera}
                rozmiar={rozmiar}
              />
            )
          )}
          <StrzalkaPolnocy
            north={north}
            x={rozmiar.szerokosc - NAKLADKI.polnoc.odsuniecie}
            y={NAKLADKI.polnoc.odsuniecie}
          />
          <Podzialka skala={kamera.skala} wysokosc={rozmiar.wysokosc} />
          {nak('pomiar')}
          {nak('atrybucja')}
        </svg>
      )}
      {/* Położenie i rozmiar zgodne z NAKLADKI.przyciski (kolizje etykiet). */}
      <div
        className="absolute flex flex-col"
        style={{
          right: NAKLADKI.przyciski.margines,
          bottom: NAKLADKI.przyciski.margines,
          gap: NAKLADKI.przyciski.odstep,
        }}
        data-testid="przyciski-rzutu"
      >
        {[
          { etykieta: 'Przybliż', znak: '+', akcja: () => przyblizO(KROK_PRZYBLIZENIA) },
          { etykieta: 'Oddal', znak: '−', akcja: () => przyblizO(1 / KROK_PRZYBLIZENIA) },
          { etykieta: 'Dopasuj widok', znak: '⤢', akcja: dopasujWidok },
        ].map(({ etykieta, znak, akcja }) => (
          <button
            key={etykieta}
            type="button"
            aria-label={etykieta}
            title={etykieta}
            onClick={akcja}
            style={{ width: bokPrzycisku(), height: bokPrzycisku() }}
            className="rounded border border-obramowanie-mocne bg-powierzchnia/95 text-lg leading-none shadow-sm hover:bg-powierzchnia-2"
          >
            {znak}
          </button>
        ))}
      </div>
      {zaznaczonyObiekt && naOperacje && (
        <Dodatek
          c="strzalki"
          key={zaznaczonyObiekt.id}
          obiekt={zaznaczonyObiekt}
          obiekty={obiekty}
          granica={granica}
          aktywna={!trybKlikania && !podglad && !menu}
          naOperacje={naOperacje}
          naPodglad={ustawPodgladStrzalek}
          naMenu={(w) =>
            kamera && rozmiar && naPrzytrzymanie.current(swiatNaEkran(kamera, rozmiar, w))
          }
        />
      )}
      {menu && akcjeObiektu && (
        <Dodatek
          c="menu"
          p={menu.p}
          akcje={akcjeObiektu(menu.id)}
          naZamknij={() => ustawMenu(null)}
        />
      )}
    </div>
  );
}
