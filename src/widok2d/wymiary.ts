import { czyOdcinkiSiePrzecinaja, type Punkt } from '@/geometria/odcinki';
import {
  boki,
  katyWewnetrzne,
  orientacja,
  polozeniePunktu,
  type Wielokat,
} from '@/geometria/wielokat';
import { formatujKat, formatujM, stopnieNaSetne } from '@/wspolne/jednostki';
import { ekranNaSwiat, swiatNaEkran, type Kamera, type Rozmiar } from './kamera';
import { przytnijOdcinek } from './przycinanie';

/**
 * Wymiary i kąty na rzucie (E1-05), w pikselach ekranu. Zasada: **tekst nie nachodzi na
 * linie ani na inne teksty** — każda etykieta ma obrócony prostokąt; etykieta, która przecina
 * bok granicy, linię wymiarową, inną etykietę albo nakładkę rzutu (strzałkę północy,
 * podziałkę, przyciski), albo nie mieści się w całości w widoku, jest ukrywana.
 */

/** Położenie nakładek rzutu (px) — wspólne dla rysowania (Rzut.tsx) i kolizji etykiet. */
export const NAKLADKI = {
  /** Strzałka północy: środek (szerokość − odsunięcie, odsunięcie), promień. */
  polnoc: { odsuniecie: 32, promien: 18 },
  /** Podziałka: lewy dolny róg tła (x od lewej, y od dołu) i wysokość tła. */
  podzialka: { x: 12, dol: 8, wysokosc: 26, zapasPoziomy: 4 },
  /** Przyciski przybliżania: odsunięcie od prawego dolnego rogu, bok przycisku, odstęp. */
  przyciski: { margines: 8, bok: 36, odstep: 4, liczba: 3 },
} as const;

/**
 * Bok przycisku przybliżania (px): 44 na ekranie dotykowym (E20-01a, `pointer: coarse`), inaczej
 * `NAKLADKI.przyciski.bok`. Jedno źródło dla rysowania i kolizji etykiet.
 */
export function bokPrzycisku(): number {
  const dotyk =
    typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches === true;
  return dotyk ? Math.max(44, NAKLADKI.przyciski.bok) : NAKLADKI.przyciski.bok;
}

const prostokatOsiowy = (x0: number, y0: number, x1: number, y1: number): Punkt[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

/** Prostokąty nakładek rzutu na ekranie; `szerokoscPodzialki` — długość podziałki w px. */
export function nakladkiRzutu(r: Rozmiar, szerokoscPodzialki: number): Punkt[][] {
  const { polnoc, podzialka, przyciski } = NAKLADKI;
  const cx = r.szerokosc - polnoc.odsuniecie;
  const cy = polnoc.odsuniecie;
  const bok = bokPrzycisku();
  const wysokoscPrzyciskow = przyciski.liczba * bok + (przyciski.liczba - 1) * przyciski.odstep;
  return [
    prostokatOsiowy(
      cx - polnoc.promien,
      cy - polnoc.promien,
      cx + polnoc.promien,
      cy + polnoc.promien,
    ),
    prostokatOsiowy(
      podzialka.x,
      r.wysokosc - podzialka.dol - podzialka.wysokosc,
      podzialka.x + szerokoscPodzialki + 2 * podzialka.zapasPoziomy,
      r.wysokosc - podzialka.dol,
    ),
    prostokatOsiowy(
      r.szerokosc - przyciski.margines - bok,
      r.wysokosc - przyciski.margines - wysokoscPrzyciskow,
      r.szerokosc - przyciski.margines,
      r.wysokosc - przyciski.margines,
    ),
  ];
}

/** Czy prostokąt etykiety mieści się w całości w widoku (5. recenzja, D2). */
const wWidoku = (p: Punkt[], r: Rozmiar) =>
  p.every(([x, y]) => x >= 0 && y >= 0 && x <= r.szerokosc && y <= r.wysokosc);

/** Odsunięcie linii wymiarowej od boku (px) — na zewnątrz działki. */
export const ODSUNIECIE_WYMIARU = 22;
/** Odsunięcie środka etykiety od linii wymiarowej (px) — tekst stoi „nad” linią, nie na niej. */
export const ODSUNIECIE_ETYKIETY = 9;
/** Najmniejsze odsunięcie opisu kąta od wierzchołka (px) — do wnętrza działki. */
export const ODSUNIECIE_KATA = 26;
/** Największe odsunięcie opisu kąta (px) — przy bardzo ostrym kącie opis jest ukrywany. */
export const MAKS_ODSUNIECIE_KATA = 90;
/** Przybliżona szerokość znaku i wysokość tekstu (px) przy czcionce 11 px. */
export const SZEROKOSC_ZNAKU = 6.5;
export const WYSOKOSC_TEKSTU = 13;
/** Zapas wokół tekstu (px), żeby „prawie styk” też liczył się jako kolizja. */
const ZAPAS = 2;

export interface WymiarBoku {
  indeks: number;
  /** Długość boku w mm (dokładna) i etykieta („20,80 m”). */
  dlugosc: number;
  etykieta: string;
  /** Linia wymiarowa na ekranie (px), nieprzycięta. */
  od: Punkt;
  do: Punkt;
  /** Czy linia wymiarowa jest rysowana (nie przecina innych boków granicy). */
  liniaWidoczna: boolean;
  /** Środek etykiety (nad widoczną częścią linii) i kąt obrotu (stopnie, w (−90°, 90°]). */
  srodek: Punkt;
  obrot: number;
  /** Narożniki prostokąta etykiety na ekranie. */
  prostokat: Punkt[];
  widoczna: boolean;
}

export interface KatNaroznika {
  indeks: number;
  stopnie: number;
  etykieta: string;
  pozycja: Punkt;
  prostokat: Punkt[];
  widoczna: boolean;
}

const dlugoscEkranowa = (a: Punkt, b: Punkt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const szerokoscTekstu = (tekst: string) => tekst.length * SZEROKOSC_ZNAKU;

function jednostkowy([x, y]: Punkt): Punkt {
  const d = Math.hypot(x, y);
  return d === 0 ? [0, 0] : [x / d, y / d];
}

/** Narożniki prostokąta o środku c, wymiarach w × h (plus zapas), obróconego o `obrot` stopni. */
export function prostokatTekstu(c: Punkt, w: number, h: number, obrot: number): Punkt[] {
  const rad = (obrot * Math.PI) / 180;
  const ux: Punkt = [Math.cos(rad), Math.sin(rad)];
  const uy: Punkt = [-Math.sin(rad), Math.cos(rad)];
  const pw = w / 2 + ZAPAS;
  const ph = h / 2 + ZAPAS;
  const narozniki: Punkt[] = [
    [-pw, -ph],
    [pw, -ph],
    [pw, ph],
    [-pw, ph],
  ];
  return narozniki.map(([a, b]) => [c[0] + a * ux[0] + b * uy[0], c[1] + a * ux[1] + b * uy[1]]);
}

const MARGINES_OBWIEDNI = 1e-6;

function rozlaczneZObwiednia(a: Punkt, b: Punkt, p: Punkt[]): boolean {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of p) {
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const m = MARGINES_OBWIEDNI;
  return (
    Math.max(a[0], b[0]) < x0 - m ||
    Math.min(a[0], b[0]) > x1 + m ||
    Math.max(a[1], b[1]) < y0 - m ||
    Math.min(a[1], b[1]) > y1 + m
  );
}

/** Czy odcinek ab ma punkt wspólny z wypukłym prostokątem p (przecina bok albo leży w środku). */
export function odcinekPrzecinaProstokat(a: Punkt, b: Punkt, p: Punkt[]): boolean {
  // Szybkie odrzucenie: odcinek w całości poza obwiednią prostokąta (z zapasem na błąd
  // zmiennoprzecinkowy) nie ma z nim punktu wspólnego — wynik taki sam, bez pętli po bokach.
  if (rozlaczneZObwiednia(a, b, p)) return false;
  if (polozeniePunktu(a, p) !== 'na-zewnatrz') return true;
  return boki(p).some(([c, d]) => czyOdcinkiSiePrzecinaja(a, b, c, d));
}

/** Czy dwa wypukłe prostokąty nachodzą na siebie (przecięcie boków albo zawieranie). */
export function prostokatyNachodza(p: Punkt[], q: Punkt[]): boolean {
  return (
    boki(p).some(([a, b]) => odcinekPrzecinaProstokat(a, b, q)) ||
    q.some((x) => polozeniePunktu(x, p) !== 'na-zewnatrz')
  );
}

type Boki = [Punkt, Punkt][];

/** Prostokąt w całości wewnątrz wielokąta: narożniki w środku i żaden bok go nie przecina. */
function calyWewnatrz(p: Punkt[], w: Punkt[], b: Boki): boolean {
  return (
    p.every((x) => polozeniePunktu(x, w) === 'wewnatrz') &&
    !b.some(([c, d]) => odcinekPrzecinaProstokat(c, d, p))
  );
}

/** Prostokąt w całości poza wielokątem: narożniki na zewnątrz i żaden bok go nie przecina. */
function calyPoza(p: Punkt[], w: Punkt[], b: Boki): boolean {
  return (
    p.every((x) => polozeniePunktu(x, w) === 'na-zewnatrz') &&
    !b.some(([c, d]) => odcinekPrzecinaProstokat(c, d, p))
  );
}

/**
 * Wymiary boków i kąty narożników z rozstrzygniętą widocznością etykiet. `przeszkody` to
 * prostokąty ekranu zakryte przez nakładki (nakladkiRzutu) — etykieta na nich jest ukrywana.
 */
export function opisyRzutu(
  w: Wielokat,
  k: Kamera,
  r: Rozmiar,
  przeszkody: readonly Punkt[][] = [],
  /** Odcinki ekranu (np. obrysy obiektów), na które etykieta nie może wejść (E2-07). */
  odcinkiPrzeszkod: readonly [Punkt, Punkt][] = [],
): { wymiary: WymiarBoku[]; katy: KatNaroznika[] } {
  const ekran = w.map((p) => swiatNaEkran(k, r, p));
  const bokiEkranu = boki(ekran);
  const widok = { x0: 0, y0: 0, x1: r.szerokosc, y1: r.wysokosc };
  const znak = orientacja(w) === 'zgodnie' ? -1 : 1;

  const wymiary: WymiarBoku[] = bokiEkranu.map(([ea, eb], indeks) => {
    const a = w[indeks] as Punkt;
    const b = w[(indeks + 1) % w.length] as Punkt;
    const dlugosc = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Normalna zewnętrzna w świecie: (znak·dy, −znak·dx); na ekranie oś y jest odwrócona.
    const n = jednostkowy([znak * (b[1] - a[1]), znak * (b[0] - a[0])]);
    const od: Punkt = [ea[0] + n[0] * ODSUNIECIE_WYMIARU, ea[1] + n[1] * ODSUNIECIE_WYMIARU];
    const doP: Punkt = [eb[0] + n[0] * ODSUNIECIE_WYMIARU, eb[1] + n[1] * ODSUNIECIE_WYMIARU];
    let obrot = (Math.atan2(eb[1] - ea[1], eb[0] - ea[0]) * 180) / Math.PI;
    if (obrot > 90) obrot -= 180;
    if (obrot <= -90) obrot += 180;
    // Jedno zaokrąglenie — formatujM zaokrągla do 1 cm (recenzja 4, uwaga 5).
    const etykieta = formatujM(dlugosc);
    // Etykieta na środku widocznej części linii wymiarowej (recenzja 4, uwaga 6).
    const [p0, p1] = przytnijOdcinek(od, doP, widok) ?? [od, doP];
    const srodek: Punkt = [
      (p0[0] + p1[0]) / 2 + n[0] * ODSUNIECIE_ETYKIETY,
      (p0[1] + p1[1]) / 2 + n[1] * ODSUNIECIE_ETYKIETY,
    ];
    const szer = szerokoscTekstu(etykieta);
    // Linia wymiarowa nie może przecinać innych boków (np. w wąskim wcięciu działki).
    const liniaWidoczna = !bokiEkranu.some(
      ([c, d], j) => j !== indeks && czyOdcinkiSiePrzecinaja(od, doP, c, d),
    );
    const prostokat = prostokatTekstu(srodek, szer, WYSOKOSC_TEKSTU, obrot);
    return {
      indeks,
      dlugosc,
      etykieta,
      od,
      do: doP,
      liniaWidoczna,
      srodek,
      obrot,
      prostokat,
      widoczna:
        liniaWidoczna &&
        dlugoscEkranowa(p0, p1) >= szer + 16 &&
        calyPoza(prostokat, ekran, bokiEkranu),
    };
  });

  const katyStopnie = katyWewnetrzne(w);
  const katy: KatNaroznika[] = ekran.map((ep, indeks) => {
    const poprzedni = ekran[(indeks - 1 + ekran.length) % ekran.length] as Punkt;
    const nastepny = ekran[(indeks + 1) % ekran.length] as Punkt;
    const u1 = jednostkowy([poprzedni[0] - ep[0], poprzedni[1] - ep[1]]);
    const u2 = jednostkowy([nastepny[0] - ep[0], nastepny[1] - ep[1]]);
    let kierunek = jednostkowy([u1[0] + u2[0], u1[1] + u2[1]]);
    // Kąt półpełny (wierzchołek współliniowy): wektory się znoszą — prostopadle do boku.
    if (kierunek[0] === 0 && kierunek[1] === 0) kierunek = [-u2[1], u2[0]];
    // Opis ma leżeć wewnątrz działki (przy kącie wklęsłym dwusieczna wskazuje na zewnątrz).
    const wewnatrz = (d: Punkt) =>
      polozeniePunktu(
        ekranNaSwiat(k, r, [ep[0] + d[0] * ODSUNIECIE_KATA, ep[1] + d[1] * ODSUNIECIE_KATA]),
        w,
      ) === 'wewnatrz';
    if (!wewnatrz(kierunek)) kierunek = [-kierunek[0], -kierunek[1]];
    const stopnie = katyStopnie[indeks] ?? 0;
    const etykieta = formatujKat(stopnieNaSetne(stopnie));
    // Przy kącie ostrym opis odsuwa się wzdłuż dwusiecznej tak, żeby jego półprzekątna
    // zmieściła się między ramionami: odległość ≥ półprzekątna / sin(α/2) (recenzja 4, uwaga 2).
    const polPrzekatnej = Math.hypot(szerokoscTekstu(etykieta), WYSOKOSC_TEKSTU) / 2 + ZAPAS;
    const polKata = (Math.min(stopnie, 360 - stopnie) * Math.PI) / 360;
    const odsuniecie = Math.max(ODSUNIECIE_KATA, polPrzekatnej / Math.max(Math.sin(polKata), 1e-9));
    const pozycja: Punkt = [ep[0] + kierunek[0] * odsuniecie, ep[1] + kierunek[1] * odsuniecie];
    const prostokat = prostokatTekstu(pozycja, szerokoscTekstu(etykieta), WYSOKOSC_TEKSTU, 0);
    return {
      indeks,
      stopnie,
      etykieta,
      pozycja,
      prostokat,
      widoczna: odsuniecie <= MAKS_ODSUNIECIE_KATA && calyWewnatrz(prostokat, ekran, bokiEkranu),
    };
  });

  // Etykiety nie mogą nachodzić na siebie ani na linie wymiarowe: od najdłuższego boku;
  // każda kolejna, która koliduje z już postawionymi, jest ukrywana.
  const linie = wymiary.filter((x) => x.liniaWidoczna);
  const postawione: Punkt[][] = [...przeszkody];
  const postaw = (prostokat: Punkt[], wlasnaLinia?: number) => {
    const kolizja =
      !wWidoku(prostokat, r) ||
      postawione.some((p) => prostokatyNachodza(p, prostokat)) ||
      linie.some(
        (l) => l.indeks !== wlasnaLinia && odcinekPrzecinaProstokat(l.od, l.do, prostokat),
      ) ||
      odcinkiPrzeszkod.some(([a, b]) => odcinekPrzecinaProstokat(a, b, prostokat));
    if (!kolizja) postawione.push(prostokat);
    return !kolizja;
  };
  for (const x of [...wymiary].sort((a, b) => b.dlugosc - a.dlugosc)) {
    if (x.widoczna) x.widoczna = postaw(x.prostokat, x.indeks);
  }
  for (const x of katy) {
    if (x.widoczna) x.widoczna = postaw(x.prostokat);
  }
  return { wymiary, katy };
}

/** Same wymiary boków z opisyRzutu (dla wygody testów i widoku). */
export function wymiaryBokow(w: Wielokat, k: Kamera, r: Rozmiar): WymiarBoku[] {
  return opisyRzutu(w, k, r).wymiary;
}

/** Same kąty narożników z opisyRzutu. */
export function katyNaroznikow(w: Wielokat, k: Kamera, r: Rozmiar): KatNaroznika[] {
  return opisyRzutu(w, k, r).katy;
}
