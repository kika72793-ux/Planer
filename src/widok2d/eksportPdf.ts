import { odlegloscPunktow, type Punkt } from '@/geometria/odcinki';
import { obwiednia, orientacja, pole, type Obwiednia } from '@/geometria/wielokat';
import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Warstwica } from '@/gis/warstwice';
import type { Projekt } from '@/projekt/schemat';
import type { InformacjaOZestawie } from '@/reguly/zestaw';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { rysunekObiektu } from './obiekty2d';

/**
 * Eksport rzutu do PDF w skali (E5-01, ADR-034). Ten moduł jest czysty: buduje listę
 * prymitywów w **milimetrach papieru** (początek w lewym górnym rogu strony, y w dół).
 * Zamiana na PDF jest w `pdf.ts` (leniwie), wszystkie przeliczenia — tutaj.
 */

export type Skala = 100 | 200;
export type Arkusz = 'A4' | 'A3';
export type OrientacjaStrony = 'pionowa' | 'pozioma';

/** Arkusze w mm papieru (pion). */
export const ARKUSZE: Readonly<Record<Arkusz, { szerokosc: number; wysokosc: number }>> = {
  A4: { szerokosc: 210, wysokosc: 297 },
  A3: { szerokosc: 297, wysokosc: 420 },
};

/** Punktów PDF na 1 mm papieru (1 pt = 25,4/72 mm). */
export const PUNKTOW_NA_MM = 72 / 25.4;

/** Milimetry papieru → punkty PDF. */
export const mmPapieruNaPunkty = (mm: number): number => mm * PUNKTOW_NA_MM;

/** Milimetry świata (długość w terenie) → milimetry papieru w skali 1:`skala`. */
export const mmSwiataNaMmPapieru = (mm: number, skala: Skala): number => mm / skala;

/** Milimetry świata → punkty PDF w skali 1:`skala` (1000 mm przy 1:100 = 10 mm papieru). */
export const mmNaPunktyPdf = (mm: number, skala: Skala): number =>
  mmPapieruNaPunkty(mmSwiataNaMmPapieru(mm, skala));

export const MARGINES = 10;
/** Wysokość pasa z tabelką u dołu strony i odstęp od rysunku (mm papieru). */
export const WYSOKOSC_TABELKI = 34;
/**
 * Wysokość tabliczki rysunkowej (mm papieru) u dołu **każdego** arkusza (E23-09a): numer
 * arkusza, działka, skala, data, wersja aplikacji. Leży pod resztą stopki, w obrębie marginesów.
 */
export const TABLICZKA_WYS = 10;

/**
 * Wersja aplikacji w tabliczce. Import `package.json` zabrania reguła warstw (ADR-003), więc stała
 * jest tu, a test (`tabliczkaPdf.test.ts`) pilnuje zgodności z `package.json`. Docelowo wstrzykuje
 * ją `define` w konfiguracji Vite (poza `src/widok2d`) — wtedy `DaneEksportu.wersjaAplikacji`.
 */
export const WERSJA_APLIKACJI = '0.1.0';

/**
 * Tekst o działce do tabliczki: numer ewidencyjny albo opis, skąd jest obrys (zamiast „—”).
 * Nazwa projektu (E21-06c, pole `info`) jest osobnym polem tabliczki.
 */
export function tekstDzialki(site: Pick<Projekt['site'], 'parcelId' | 'source'>): string {
  if (site.parcelId) return site.parcelId;
  return site.source === 'demo'
    ? 'demonstracyjna, bez numeru ewidencyjnego'
    : 'bez numeru ewidencyjnego';
}
const ODSTEP_TABELKI = 3;
/** Zapas wokół obwiedni rysunku na linie wymiarowe i ich opisy (mm papieru). */
export const ZAPAS_WYMIAROW = 14;

export interface Uklad {
  skala: Skala;
  arkusz: Arkusz;
  orientacja: OrientacjaStrony;
  /** Wymiary strony po obrocie (mm papieru). */
  szerokosc: number;
  wysokosc: number;
}

export interface WyborUkladu {
  skala?: Skala;
  arkusz?: Arkusz;
}

const rozmiarStrony = (a: Arkusz, o: OrientacjaStrony) => {
  const { szerokosc, wysokosc } = ARKUSZE[a];
  return o === 'pionowa' ? { szerokosc, wysokosc } : { szerokosc: wysokosc, wysokosc: szerokosc };
};

/** Pole na rysunek: strona bez marginesów i pasa tabelki. */
export function poleRysunku(u: Pick<Uklad, 'szerokosc' | 'wysokosc'>) {
  return {
    x: MARGINES,
    y: MARGINES,
    szerokosc: u.szerokosc - 2 * MARGINES,
    wysokosc: u.wysokosc - 2 * MARGINES - TABLICZKA_WYS - WYSOKOSC_TABELKI - ODSTEP_TABELKI,
  };
}

const nazwaSkali = (s: Skala) => `1:${s}`;

/**
 * Dobór skali, arkusza i orientacji: najpierw większa skala (1:100), potem mniejszy arkusz (A4),
 * orientacja zgodna z kształtem rzutu. Bez wyboru — pierwszy układ, w którym rzut się mieści;
 * z wyborem — tylko ten (komunikat podpowiada najmniejszy pasujący).
 */
export function dobierzUklad(obw: Obwiednia, wybor: WyborUkladu = {}): Wynik<Uklad, string> {
  const szer = obw.max[0] - obw.min[0];
  const wys = obw.max[1] - obw.min[1];
  const skale: Skala[] = wybor.skala ? [wybor.skala] : [100, 200];
  const arkusze: Arkusz[] = wybor.arkusz ? [wybor.arkusz] : ['A4', 'A3'];
  const kolejnosc: OrientacjaStrony[] =
    szer > wys ? ['pozioma', 'pionowa'] : ['pionowa', 'pozioma'];
  for (const skala of skale) {
    for (const arkusz of arkusze) {
      for (const orientacja of kolejnosc) {
        const strona = rozmiarStrony(arkusz, orientacja);
        const pole = poleRysunku(strona);
        if (
          szer / skala + 2 * ZAPAS_WYMIAROW <= pole.szerokosc &&
          wys / skala + 2 * ZAPAS_WYMIAROW <= pole.wysokosc
        ) {
          return sukces({ skala, arkusz, orientacja, ...strona });
        }
      }
    }
  }
  const rozmiar = `${formatujM(szer)} × ${formatujM(wys)}`;
  const inny = wybor.skala || wybor.arkusz ? dobierzUklad(obw) : null;
  if (inny?.ok) {
    const u = inny.wartosc;
    return porazka(
      `Rzut (${rozmiar}) nie mieści się w wybranym układzie. ` +
        `Wybierz skalę ${nazwaSkali(u.skala)} na arkuszu ${u.arkusz}.`,
    );
  }
  return porazka(
    `Rzut (${rozmiar}) nie mieści się nawet w skali 1:200 na arkuszu A3. ` +
      'Zmniejsz zakres rzutu (granicę działki lub rozmieszczenie obiektów).',
  );
}

/** Podziałka: długość w terenie, liczba przedziałów i długość na papierze. */
export function podzialkaPdf(skala: Skala): {
  dlugoscMm: number;
  przedzialy: number;
  dlugoscPapieru: number;
} {
  const dlugoscMm = skala === 100 ? 5000 : 10_000;
  return { dlugoscMm, przedzialy: 5, dlugoscPapieru: mmSwiataNaMmPapieru(dlugoscMm, skala) };
}

// --- Prymitywy --------------------------------------------------------------------------------

export type Prymityw =
  | {
      rodzaj: 'linia';
      od: Punkt;
      do: Punkt;
      grubosc: number;
      /** Kreska i przerwa (mm papieru) albo null — linia ciągła. */
      kreska: readonly [number, number] | null;
    }
  | {
      rodzaj: 'wielokat';
      punkty: readonly Punkt[];
      grubosc: number;
      /** Szarość wypełnienia 0 (czarny) – 1 (biały) albo null — bez wypełnienia. */
      wypelnienie: number | null;
    }
  | {
      rodzaj: 'okrag';
      srodek: Punkt;
      promien: number;
      grubosc: number;
      wypelnienie: number | null;
    }
  | {
      rodzaj: 'tekst';
      tekst: string;
      /** Środek tekstu (lub początek przy `kotwica: 'lewo'`). */
      pozycja: Punkt;
      /** Wysokość czcionki (mm papieru). */
      rozmiar: number;
      /** Kąt obrotu w stopniach zgodnie z ruchem wskazówek zegara (y w dół). */
      kat: number;
      kotwica: 'srodek' | 'lewo';
    }
  | {
      /** Obraz JPEG (E11-06a): prostokąt w mm papieru, przycięty do `przytnij`. */
      rodzaj: 'obraz';
      jpeg: Uint8Array;
      x: number;
      y: number;
      szerokosc: number;
      wysokosc: number;
      przytnij: { x: number; y: number; szerokosc: number; wysokosc: number };
    };

/** Dane tabliczki rysunkowej wspólne dla wszystkich arkuszy PDF (E23-09a). */
export interface DaneTabliczki {
  /** Nazwa projektu (`info.name`, E21-06c); null — pole pominięte. */
  nazwaProjektu: string | null;
  /** Numer działki albo opis zastępczy (`tekstDzialki`). */
  dzialka: string;
  /** Data wydruku RRRR-MM-DD. */
  data: string;
  wersja: string;
}

export interface OpisRysunku {
  uklad: Uklad;
  /** Tabliczka na każdym arkuszu; brak (kosztorys, listy) — arkusze bez tabliczki. */
  tabliczka?: DaneTabliczki;
  prymitywy: Prymityw[];
  /** Nazwa pliku PDF (bez ścieżki). */
  nazwaPliku: string;
  /** Komunikaty o pominiętych elementach (np. za krótki bok na opis). */
  uwagi: string[];
}

/**
 * Zdjęcie i warstwice w PDF (E11-06a, ADR-045). Opcja domyślnie wyłączona — bez `geoportal`
 * opis rysunku jest taki jak dotąd. Teksty (atrybucja z datą, zastrzeżenia) dostarcza wywołujący
 * (`przygotujGeoportalPdf` w `geoportalPdf.ts`), więc ten moduł nie czyta danych geoportalu.
 */
export interface GeoportalPdf {
  /** Mozaika (plan w mm lokalnych działki) i jej obraz JPEG; null — bez zdjęcia. */
  mozaika?: { plan: PlanMozaiki; jpeg: Uint8Array } | null;
  /** Warstwice w mm lokalnych; puste/brak — bez warstwic. */
  warstwice?: readonly Warstwica[] | null;
  /** Gotowe teksty atrybucji widocznych warstw (z datą pobrania). */
  atrybucje: readonly string[];
  zastrzezenia: { rysunek: string; granicaUldk: string; terenOrientacyjny: string };
}

export interface DaneEksportu {
  /** Zdjęcie i warstwice z geoportalu (opcjonalne, domyślnie brak). */
  geoportal?: GeoportalPdf | null;
  projekt: Projekt;
  zestaw: InformacjaOZestawie | null;
  /** Data wydruku, RRRR-MM-DD. */
  dataWydruku: string;
  /** Nazwa projektu do tabliczki (po E21-06c z `info.name`); brak — pole pominięte. */
  nazwaProjektu?: string | null;
  /** Wersja aplikacji do tabliczki; brak — `WERSJA_APLIKACJI`. */
  wersjaAplikacji?: string;
}

const GR_GRANICA = 0.5;
const GR_OBIEKT = 0.3;
const GR_CIENKA = 0.15;
const TEKST_ETYKIETA = 2.2;
const TEKST_TABELKA = 2.4;
/** Pismo i interlinia tabelki oraz pasa atrybucji przy zdjęciu (mm papieru). */
const TEKST_GEO = 1.9;
const INTERLINIA_GEO = 3;
const TEKST_WARSTWICY = 1.8;
/**
 * Przybliżona szerokość znaku jako ułamek wysokości czcionki (Roboto z zapasem): szerokie
 * M W m w @ %, wielkie litery szerzej, reszta 0,6 — górne ograniczenie metryk (recenzja E5-02).
 */
const szerokoscZnaku = (z: string): number =>
  /[MWmw@%]/.test(z) ? 0.95 : z !== z.toLowerCase() ? 0.75 : 0.6;

export const szerokoscTekstu = (tekst: string, rozmiar: number) => {
  let w = 0;
  for (const z of tekst) w += szerokoscZnaku(z);
  return w * rozmiar;
};

/** Tnie słowo dłuższe niż wiersz (identyfikator, adres w cytacie) na kawałki po znakach. */
function potnij(slowo: string, szerokosc: number, rozmiar: number): string[] {
  const kawalki: string[] = [];
  let biezacy = '';
  for (const z of slowo) {
    if (biezacy && szerokoscTekstu(biezacy + z, rozmiar) > szerokosc) {
      kawalki.push(biezacy);
      biezacy = z;
    } else biezacy += z;
  }
  if (biezacy) kawalki.push(biezacy);
  return kawalki;
}

/** Łamie tekst na wiersze nieprzekraczające `szerokosc` (przybliżenie z zapasem, po słowach). */
export function zawin(tekst: string, szerokosc: number, rozmiar: number): string[] {
  const wiersze: string[] = [];
  let biezacy = '';
  const slowa = tekst
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((s) => potnij(s, szerokosc, rozmiar));
  for (const slowo of slowa) {
    const probny = biezacy ? `${biezacy} ${slowo}` : slowo;
    if (biezacy && szerokoscTekstu(probny, rozmiar) > szerokosc) {
      wiersze.push(biezacy);
      biezacy = slowo;
    } else biezacy = probny;
  }
  if (biezacy) wiersze.push(biezacy);
  return wiersze;
}

/** Odcinek przycięty do prostokąta (Liang–Barsky) albo null, gdy leży poza nim. */
export function przytnijOdcinek(
  a: Punkt,
  b: Punkt,
  r: { x: number; y: number; szerokosc: number; wysokosc: number },
): [Punkt, Punkt] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const krawedzie: [number, number][] = [
    [-dx, a[0] - r.x],
    [dx, r.x + r.szerokosc - a[0]],
    [-dy, a[1] - r.y],
    [dy, r.y + r.wysokosc - a[1]],
  ];
  for (const [p, q] of krawedzie) {
    if (p === 0) {
      if (q < 0) return null;
    } else {
      const t = q / p;
      if (p < 0) {
        if (t > t1) return null;
        t0 = Math.max(t0, t);
      } else {
        if (t < t0) return null;
        t1 = Math.min(t1, t);
      }
    }
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

/** Wszystkie punkty rzutu (mm świata), z których liczymy obwiednię. */
function punktyRzutu(projekt: Projekt): Punkt[] {
  const punkty: Punkt[] = [...projekt.site.boundary];
  for (const o of projekt.objects) {
    const r = rysunekObiektu(o);
    punkty.push(...(r.obrys ?? []), ...(r.linia ?? []), ...(r.okap ?? []));
  }
  for (const w of projekt.dimensions) punkty.push(w.a, w.b);
  return punkty;
}

export function obwiedniaRzutu(projekt: Projekt): Obwiednia {
  return obwiednia(punktyRzutu(projekt));
}

/** Nazwa pliku: `dzialka-<numer>-1-100.pdf`. */
export function nazwaPlikuPdf(projekt: Projekt, skala: Skala): string {
  const dzialka = (projekt.site.parcelId ?? 'projekt').replace(/[^\w.-]+/g, '_');
  return `dzialka-${dzialka}-1-${skala}.pdf`;
}

/** Opis rysunku (prymitywy w mm papieru) dla wybranego układu. */
export function opisRysunku(dane: DaneEksportu, uklad: Uklad): OpisRysunku {
  const { projekt, zestaw, dataWydruku } = dane;
  const { skala } = uklad;
  const prymitywy: Prymityw[] = [];
  const uwagi: string[] = [];
  const obw = obwiedniaRzutu(projekt);
  const pole0 = poleRysunku(uklad);
  // Środek obwiedni w środku pola rysunku; oś y odwrócona (papier rośnie w dół).
  const sx = (obw.min[0] + obw.max[0]) / 2;
  const sy = (obw.min[1] + obw.max[1]) / 2;
  const cx = pole0.x + pole0.szerokosc / 2;
  const cy = pole0.y + pole0.wysokosc / 2;
  const naPapier = (p: Punkt): Punkt => [
    cx + mmSwiataNaMmPapieru(p[0] - sx, skala),
    cy - mmSwiataNaMmPapieru(p[1] - sy, skala),
  ];
  const linia = (
    od: Punkt,
    d: Punkt,
    grubosc: number,
    kreska: readonly [number, number] | null = null,
  ) => prymitywy.push({ rodzaj: 'linia', od, do: d, grubosc, kreska });
  const lamana = (
    punkty: readonly Punkt[],
    zamknieta: boolean,
    grubosc: number,
    kreska: readonly [number, number] | null = null,
  ) => {
    const n = zamknieta ? punkty.length : punkty.length - 1;
    for (let i = 0; i < n; i++) {
      linia(
        naPapier(punkty[i] as Punkt),
        naPapier(punkty[(i + 1) % punkty.length] as Punkt),
        grubosc,
        kreska,
      );
    }
  };
  const tekst = (
    t: string,
    pozycja: Punkt,
    rozmiar: number,
    kat = 0,
    kotwica: 'srodek' | 'lewo' = 'srodek',
  ) => prymitywy.push({ rodzaj: 'tekst', tekst: t, pozycja, rozmiar, kat, kotwica });

  // Zdjęcie i warstwice (E11-06a): pod obiektami, przycięte do pola rysunku.
  const geo = dane.geoportal ?? null;
  const widoczneWarstwice = geo?.warstwice && geo.warstwice.length > 0 ? geo.warstwice : null;
  const wierszeAtrybucji = geo
    ? geo.atrybucje.flatMap((t) => zawin(t, pole0.szerokosc - 2, TEKST_GEO))
    : [];
  const wysPasa = wierszeAtrybucji.length > 0 ? wierszeAtrybucji.length * INTERLINIA_GEO + 1 : 0;
  const dolPola = pole0.y + pole0.wysokosc;
  if (geo?.mozaika) {
    const r = geo.mozaika.plan.prostokat;
    const lg = naPapier([r.xMm, r.yMm]);
    prymitywy.push({
      rodzaj: 'obraz',
      jpeg: geo.mozaika.jpeg,
      x: lg[0],
      y: lg[1],
      szerokosc: mmSwiataNaMmPapieru(r.szerokoscMm, skala),
      wysokosc: mmSwiataNaMmPapieru(r.wysokoscMm, skala),
      przytnij: pole0,
    });
  }
  if (widoczneWarstwice) {
    for (const w of widoczneWarstwice) {
      const p = w.punkty.map(naPapier);
      const n = w.zamknieta ? p.length : p.length - 1;
      for (let i = 0; i < n; i++) {
        const c = przytnijOdcinek(p[i] as Punkt, p[(i + 1) % p.length] as Punkt, pole0);
        if (c) linia(c[0], c[1], w.pogrubiona ? GR_OBIEKT : GR_CIENKA);
      }
      const sr = p[Math.floor(p.length / 2)];
      if (w.pogrubiona && sr) {
        const wewnatrz =
          sr[0] >= pole0.x + 6 &&
          sr[0] <= pole0.x + pole0.szerokosc - 6 &&
          sr[1] >= pole0.y + 2 &&
          sr[1] <= dolPola - wysPasa - 2;
        if (wewnatrz) tekst(formatujM(w.poziomMm, 2), sr, TEKST_WARSTWICY);
      }
    }
  }

  // Obiekty (pod granicą, żeby jej linia była na wierzchu).
  for (const o of projekt.objects) {
    const r = rysunekObiektu(o);
    if (r.obrys) {
      prymitywy.push({
        rodzaj: 'wielokat',
        punkty: r.obrys.map(naPapier),
        grubosc: GR_OBIEKT,
        wypelnienie: 0.9,
      });
    }
    if (r.linia) lamana(r.linia, false, GR_OBIEKT, [1.2, 0.8]);
    if (r.okap) lamana(r.okap, true, GR_CIENKA, [1.5, 1]);
    for (const p of r.polacie) lamana(p, false, GR_CIENKA);
    for (const x of r.okna) linia(naPapier(x.od), naPapier(x.do), 0.6);
    for (const x of r.drzwi) linia(naPapier(x.od), naPapier(x.do), 0.6, [0.8, 0.5]);
    for (const x of r.bramy) linia(naPapier(x.od), naPapier(x.do), 0.6, [0.8, 0.5]);
    for (const x of r.promienie) linia(naPapier(x.od), naPapier(x.do), GR_CIENKA);
    if (r.symbol) {
      prymitywy.push({
        rodzaj: 'okrag',
        srodek: naPapier(r.symbol.srodek),
        promien: 1.2,
        grubosc: GR_OBIEKT,
        wypelnienie: null,
      });
    }
    if (r.pien) {
      prymitywy.push({
        rodzaj: 'okrag',
        srodek: naPapier(r.pien.srodek),
        promien: Math.max(mmSwiataNaMmPapieru(r.pien.srednica, skala) / 2, 0.3),
        grubosc: GR_OBIEKT,
        wypelnienie: 0.5,
      });
    }
    // Etykieta tylko wtedy, gdy mieści się w obiekcie (obiekty małe w tej skali są bez opisu).
    const pasuje = r.obrys
      ? (() => {
          const ob = obwiednia(r.obrys);
          return (
            mmSwiataNaMmPapieru(ob.max[0] - ob.min[0], skala) >=
            szerokoscTekstu(r.etykieta, TEKST_ETYKIETA) + 1
          );
        })()
      : false;
    if (pasuje) tekst(r.etykieta, naPapier(r.pozycjaEtykiety), TEKST_ETYKIETA);
  }

  // Granica z wymiarami boków (wymiar na zewnątrz działki).
  const granica = projekt.site.boundary;
  lamana(granica, true, GR_GRANICA);
  const znak = orientacja(granica) === 'zgodnie' ? -1 : 1;
  const ODSUNIECIE = 7;
  granica.forEach((a, i) => {
    const b = granica[(i + 1) % granica.length] as Punkt;
    const dlugosc = odlegloscPunktow(a, b);
    const pa = naPapier(a);
    const pb = naPapier(b);
    const dl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    if (dl === 0) return;
    // Normalna zewnętrzna na papierze (jak w opisyRzutu: y odwrócone).
    const n: Punkt = [(znak * (b[1] - a[1])) / dlugosc, (znak * (b[0] - a[0])) / dlugosc];
    const oa: Punkt = [pa[0] + n[0] * ODSUNIECIE, pa[1] + n[1] * ODSUNIECIE];
    const ob: Punkt = [pb[0] + n[0] * ODSUNIECIE, pb[1] + n[1] * ODSUNIECIE];
    const etykieta = formatujM(dlugosc);
    if (dl < szerokoscTekstu(etykieta, TEKST_ETYKIETA) + 2) {
      uwagi.push(`Bok ${i + 1} (${etykieta}) jest za krótki na opis w tej skali.`);
      return;
    }
    linia(pa, [pa[0] + n[0] * (ODSUNIECIE + 1.5), pa[1] + n[1] * (ODSUNIECIE + 1.5)], GR_CIENKA);
    linia(pb, [pb[0] + n[0] * (ODSUNIECIE + 1.5), pb[1] + n[1] * (ODSUNIECIE + 1.5)], GR_CIENKA);
    linia(oa, ob, GR_CIENKA);
    let kat = (Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI;
    if (kat > 90) kat -= 180;
    if (kat <= -90) kat += 180;
    const sr: Punkt = [(oa[0] + ob[0]) / 2 + n[0] * 1.8, (oa[1] + ob[1]) / 2 + n[1] * 1.8];
    tekst(etykieta, sr, TEKST_ETYKIETA, kat);
  });

  // Wymiary ręczne.
  for (const w of projekt.dimensions) {
    const pa = naPapier(w.a);
    const pb = naPapier(w.b);
    const dl = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    linia(pa, pb, GR_CIENKA);
    for (const p of [pa, pb]) linia([p[0] - 0.8, p[1] - 0.8], [p[0] + 0.8, p[1] + 0.8], GR_OBIEKT);
    const etykieta = formatujM(odlegloscPunktow(w.a, w.b));
    if (dl < szerokoscTekstu(etykieta, TEKST_ETYKIETA) + 2) {
      uwagi.push(`Wymiar ręczny (${etykieta}) jest za krótki na opis w tej skali.`);
      continue;
    }
    let kat = (Math.atan2(pb[1] - pa[1], pb[0] - pa[0]) * 180) / Math.PI;
    if (kat > 90) kat -= 180;
    if (kat <= -90) kat += 180;
    const r = (kat * Math.PI) / 180;
    // Opis nad linią (po stronie „w górę” tekstu).
    tekst(
      etykieta,
      [(pa[0] + pb[0]) / 2 + Math.sin(r) * 1.8, (pa[1] + pb[1]) / 2 - Math.cos(r) * 1.8],
      TEKST_ETYKIETA,
      kat,
    );
  }

  // Pas atrybucji pod rysunkiem (E11-06a): białe tło, opis źródła z datą pobrania.
  if (wysPasa > 0) {
    const y0 = dolPola - wysPasa;
    prymitywy.push({
      rodzaj: 'wielokat',
      punkty: [
        [pole0.x, y0],
        [pole0.x + pole0.szerokosc, y0],
        [pole0.x + pole0.szerokosc, dolPola],
        [pole0.x, dolPola],
      ],
      grubosc: GR_CIENKA,
      wypelnienie: 1,
    });
    wierszeAtrybucji.forEach((w, i) =>
      tekst(w, [pole0.x + 1, y0 + 0.5 + (i + 0.5) * INTERLINIA_GEO + 0.4], TEKST_GEO, 0, 'lewo'),
    );
  }

  // Pas z tabelką: podziałka i północ po lewej, opisy po prawej.
  const yTab = uklad.wysokosc - MARGINES - TABLICZKA_WYS - WYSOKOSC_TABELKI;
  const xl = MARGINES;
  const xp = uklad.szerokosc - MARGINES;
  for (const [a, b] of [
    [
      [xl, yTab],
      [xp, yTab],
    ],
    [
      [xp, yTab],
      [xp, yTab + WYSOKOSC_TABELKI],
    ],
    [
      [xp, yTab + WYSOKOSC_TABELKI],
      [xl, yTab + WYSOKOSC_TABELKI],
    ],
    [
      [xl, yTab + WYSOKOSC_TABELKI],
      [xl, yTab],
    ],
  ] as [Punkt, Punkt][]) {
    linia(a, b, GR_GRANICA);
  }
  const KOLUMNA = 64;
  linia([xl + KOLUMNA, yTab], [xl + KOLUMNA, yTab + WYSOKOSC_TABELKI], GR_CIENKA);

  const pod = podzialkaPdf(skala);
  const x0 = xl + 6;
  const yp = yTab + 29;
  linia([x0, yp], [x0 + pod.dlugoscPapieru, yp], GR_OBIEKT);
  for (let i = 0; i <= pod.przedzialy; i++) {
    const x = x0 + (pod.dlugoscPapieru * i) / pod.przedzialy;
    linia([x, yp - 1.2], [x, yp + 1.2], GR_OBIEKT);
    const m = (pod.dlugoscMm * i) / pod.przedzialy;
    tekst(String(m / 1000), [x, yp + 3.2], 2, 0);
  }
  tekst('m', [x0 + pod.dlugoscPapieru + 3, yp + 3.2], 2, 0);
  tekst(`Podziałka 1:${skala}`, [x0, yTab + 25], 2.2, 0, 'lewo');

  // Strzałka północy: kąt od osi +y zgodnie z ruchem wskazówek zegara (site.north, setne stopnia).
  const kN = (projekt.site.north / 100) * (Math.PI / 180);
  const c: Punkt = [xl + KOLUMNA / 2, yTab + 14.5];
  const obroc = ([x, y]: Punkt): Punkt => [
    c[0] + (x * Math.cos(kN) - y * Math.sin(kN)),
    c[1] + (x * Math.sin(kN) + y * Math.cos(kN)),
  ];
  prymitywy.push({
    rodzaj: 'okrag',
    srodek: c,
    promien: 7,
    grubosc: GR_CIENKA,
    wypelnienie: null,
  });
  prymitywy.push({
    rodzaj: 'wielokat',
    punkty: (
      [
        [0, -5.5],
        [2.4, 1.6],
        [0, 0],
        [-2.4, 1.6],
      ] as Punkt[]
    ).map(obroc),
    grubosc: GR_CIENKA,
    wypelnienie: 0,
  });
  tekst('N', obroc([0, -9.6]), 2.6, 0);

  const xt = xl + KOLUMNA + 4;
  const szerKolumny = xp - 3 - xt;
  const zastrzezenia: string[] = [];
  if (geo && (geo.mozaika || widoczneWarstwice)) {
    zastrzezenia.push(geo.zastrzezenia.rysunek);
    if (projekt.site.source === 'uldk') zastrzezenia.push(geo.zastrzezenia.granicaUldk);
    if (widoczneWarstwice) zastrzezenia.push(geo.zastrzezenia.terenOrientacyjny);
  }
  const rozmiarTabeli = zastrzezenia.length > 0 ? TEKST_GEO : TEKST_TABELKA;
  const wiersze = [
    `Działka: ${tekstDzialki(projekt.site)} · Pole działki: ${formatujPole(pole(granica))}`,
    `Data wydruku: ${dataWydruku}`,
    zestaw
      ? `Zestaw reguł: ${zestaw.id}, wersja ${zestaw.wersja}` +
        (zestaw.stanPrawnyNa ? `; stan prawny na ${zestaw.stanPrawnyNa}` : '')
      : null,
    !zestaw || !zestaw.kompletny ? 'Zestaw niekompletny' : null,
    `Skala 1:${skala} — drukować w 100%, bez dopasowania do strony`,
    'Pomoc w planowaniu, nie projekt budowlany ani opinia projektanta',
    ...zastrzezenia,
  ]
    .filter((w): w is string => w !== null)
    .flatMap((w) => zawin(w, szerKolumny, rozmiarTabeli));
  const odstep = zastrzezenia.length > 0 ? INTERLINIA_GEO : 4.2;
  wiersze.forEach((w, i) =>
    tekst(w, [xt, yTab + (zastrzezenia.length > 0 ? 4 : 5) + i * odstep], rozmiarTabeli, 0, 'lewo'),
  );

  const tabliczka: DaneTabliczki = {
    nazwaProjektu: dane.nazwaProjektu ?? null,
    dzialka: tekstDzialki(projekt.site),
    data: dataWydruku,
    wersja: dane.wersjaAplikacji ?? WERSJA_APLIKACJI,
  };
  return { uklad, tabliczka, prymitywy, nazwaPliku: nazwaPlikuPdf(projekt, skala), uwagi };
}
