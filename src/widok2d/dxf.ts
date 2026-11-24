import type { Punkt } from '@/geometria/odcinki';
import { kondygnacjaSciany } from '@/projekt/kondygnacje';
import { jestBudynkiem, type Budynek } from '@/projekt/obiekty';
import { scianyDomu, ukladDomu } from '@/projekt/sciany';
import type { Dom, Obiekt, Projekt } from '@/projekt/schemat';
import { pomieszczeniaKondygnacji } from '@/wnetrza/pomieszczenia';
import { formatujM, formatujPole } from '@/wspolne/jednostki';
import { miejsceEtykiety } from './etykieta';
import { fragmentNazwyPliku } from './nazwaPlikuPdf';
import type { MebelWidoku } from './meble2d';
import { kreski, obszaryScian, WZORY_KRESKOWANIA } from './kreskowanie';
import { lancuchyWewnetrzne, otworyKondygnacji } from './lancuchyWewnetrzne';
import { znacznikiLancucha } from './lancuchWymiarow';
import { rysunekObiektu, type LukDrzwi, type RysunekObiektu } from './obiekty2d';
import type { WarstwaRzutu } from './warstwyRzutu';

/**
 * Eksport rzutu do DXF R12 (AC1009, ASCII) — E22-09a, ADR-051 p. 13. Czysty moduł (bez DOM i Reacta),
 * ładowany leniwie z okna „Eksport”.
 *
 * - Jednostka: mm. Współrzędne to liczby całkowite (zaokrąglone mm z projektu); R12 nie ma
 *   `$INSUNITS`, więc jednostkę opisuje tekst „Jednostki: mm” w warstwie `OPISY`.
 * - Układ: oś y świata rośnie w górę (jak w rzucie 2D), tak samo jak w DXF — rzut nie jest lustrzany.
 *   Całe przejście świat → DXF to jedna funkcja `doDxf`.
 * - Tekst w `ANSI_1250` (`$DWGCODEPAGE`): bajty CP1250; znak spoza strony kodowej → `?`
 *   (`²` i `³` przechodzą jako `2` i `3`).
 * - Warstwy: `DZIALKA`, `BUDYNKI`, `OPISY`, `WYMIARY` oraz `SCIANY_K<n>`, `OTWORY_K<n>`, `MEBLE_K<n>`
 *   (n — numer kondygnacji od 0 w domu, nie id; kondygnacje różnych domów o tym samym numerze
 *   dzielą warstwę). Warstwa powstaje tylko wtedy, gdy ma encje.
 * - Encje: `LINE`, `POLYLINE` (+ `VERTEX`, `SEQEND`), `ARC`, `TEXT`.
 */

export type WarstwaDxf =
  | 'DZIALKA'
  | 'BUDYNKI'
  | 'SCIANY'
  | 'OTWORY'
  | 'WYMIARY'
  | 'OPISY'
  | 'MEBLE'
  | 'WYMIARY_WEW'
  | 'KRESKOWANIE';

export const WARSTWY_DXF: readonly WarstwaDxf[] = [
  'DZIALKA',
  'BUDYNKI',
  'SCIANY',
  'OTWORY',
  'WYMIARY',
  'OPISY',
  'MEBLE',
];

/**
 * Warstwy „dla profesjonalisty” (E22-10a): poza domyślnym zestawem — powstają tylko na żądanie
 * (`opcje.warstwy`), więc plik bez opcji jest taki sam jak przed E22-10a.
 * `WYMIARY_WEW_K<n>` — łańcuchy wymiarów wewnętrznych pomieszczeń, `KRESKOWANIE_K<n>` — kreski
 * ścian zewnętrznych (45°) i działowych (135°).
 */
export const WARSTWY_DXF_PRO: readonly WarstwaDxf[] = ['WYMIARY_WEW', 'KRESKOWANIE'];

/**
 * Warstwy DXF dla wyboru warstw rzutu: zawsze `DZIALKA`, `BUDYNKI`, `SCIANY`, `OTWORY`; `meble`,
 * `wymiary`, `opisy` → `MEBLE`, `WYMIARY`, `OPISY`; `wymiary-wewnetrzne` → `WYMIARY_WEW`;
 * `kreskowanie` dodaje `KRESKOWANIE`. `siatka`, `strefy`, `podklad` nie mają odpowiednika w DXF.
 */
export function warstwyDxfZRzutu(
  widoczne: ReadonlySet<WarstwaRzutu>,
  kreskowanie = false,
): WarstwaDxf[] {
  const wynik: WarstwaDxf[] = ['DZIALKA', 'BUDYNKI', 'SCIANY', 'OTWORY'];
  if (widoczne.has('meble')) wynik.push('MEBLE');
  if (widoczne.has('wymiary')) wynik.push('WYMIARY');
  if (widoczne.has('wymiary-wewnetrzne')) wynik.push('WYMIARY_WEW');
  if (widoczne.has('opisy')) wynik.push('OPISY');
  if (kreskowanie) wynik.push('KRESKOWANIE');
  return wynik;
}

/** Odstęp kresek kreskowania (mm) i odsunięcie łańcucha wymiarów wewnętrznych od lica (mm). */
const ODSTEP_KRESEK: Readonly<Record<'nosna' | 'dzialowa', number>> = { nosna: 100, dzialowa: 60 };
const ODSUNIECIE_WEWNETRZNE = 300;

/** Meble kondygnacji — tak samo jak w PDF rzutu (katalog doczytuje wywołujący). */
export type MebleDxf = (dom: Dom, floorId: string) => readonly MebelWidoku[];

export interface OpcjeDxf {
  /** Numery kondygnacji (od 0) do wyeksportowania; brak — wszystkie. */
  kondygnacje?: readonly number[];
  /** Warstwy do wyeksportowania; brak — wszystkie z `WARSTWY_DXF` (bez `WARSTWY_DXF_PRO`). */
  warstwy?: readonly WarstwaDxf[];
  /** Meble (warstwa `MEBLE_K<n>`); brak — bez mebli. */
  meble?: MebleDxf;
}

/** Tekst jednostek w `OPISY` (zawsze obecny). */
export const OPIS_JEDNOSTEK = 'Jednostki: mm';

const WYSOKOSC_TEKSTU = 200;
const WYSOKOSC_POKOJU = 150;
const WYSOKOSC_JEDNOSTEK = 250;
/** Odsunięcie linii i opisu wymiaru ściany od lica (mm). */
const ODSUNIECIE_WYMIARU = 500;

const KOLOR: Readonly<Record<WarstwaDxf, number>> = {
  DZIALKA: 3,
  BUDYNKI: 5,
  SCIANY: 7,
  OTWORY: 4,
  WYMIARY: 2,
  OPISY: 8,
  MEBLE: 6,
  WYMIARY_WEW: 2,
  KRESKOWANIE: 9,
};

// --- CP1250 -------------------------------------------------------------------------------------

/** Znaki bajtów 0x80–0xFF strony kodowej Windows-1250; `\uFFFF` — bajt niezdefiniowany. */
export const CP1250_GORNA =
  '€\uFFFF‚\uFFFF„…†‡\uFFFF‰Š‹ŚŤŽŹ' +
  '\uFFFF‘’“”•–—\uFFFF™š›śťžź' +
  ' ˇ˘Ł¤Ą¦§¨©Ş«¬­®Ż' +
  '°±˛ł´µ¶·¸ąş»Ľ˝ľż' +
  'ŔÁÂĂÄĹĆÇČÉĘËĚÍÎĎ' +
  'ĐŃŇÓÔŐÖ×ŘŮÚŰÜÝŢß' +
  'ŕáâăäĺćçčéęëěíîď' +
  'đńňóôőö÷řůúűüýţ˙';

const BAJT_CP1250: ReadonlyMap<string, number> = new Map(
  [...CP1250_GORNA].flatMap((z, i) => (z === '\uFFFF' ? [] : [[z, 0x80 + i] as const])),
);

/** Zamienniki znaków spoza CP1250, które mają czytelny odpowiednik. */
const ZAMIENNIK: Readonly<Record<string, number>> = { '²': 0x32, '³': 0x33 };

/** Bajty CP1250 tekstu; znak spoza strony kodowej albo sterujący (poza `\n`) → `?`. */
export function kodujCp1250(tekst: string): Uint8Array {
  // Jeden bajt na jednostkę UTF-16 wystarcza. Odcinki ASCII (prawie cały plik) koduje natywny
  // `TextEncoder`; ręcznie tylko pojedyncze znaki spoza `\n` i ASCII drukowalnego.
  const bajty = new Uint8Array(tekst.length);
  const koder = new TextEncoder();
  let n = 0;
  let od = 0;
  for (const m of tekst.matchAll(/[^\n\x20-\x7e]/gu)) {
    const i = m.index;
    if (i > od) n += koder.encodeInto(tekst.slice(od, i), bajty.subarray(n)).written;
    const znak = m[0];
    bajty[n++] = znak === '\n' ? 0x0a : (ZAMIENNIK[znak] ?? BAJT_CP1250.get(znak) ?? 0x3f);
    od = i + znak.length;
  }
  if (od < tekst.length) n += koder.encodeInto(tekst.slice(od), bajty.subarray(n)).written;
  return bajty.slice(0, n);
}

// --- Zapis grup -----------------------------------------------------------------------------------

/**
 * Jedyne przejście świat → DXF: oś y rośnie w górę w obu układach, więc bez odbicia; mm
 * zaokrąglone do liczby całkowitej (obroty domu dają ułamki).
 */
export function doDxf(p: Punkt): [number, number] {
  return [Math.round(p[0]) + 0, Math.round(p[1]) + 0];
}

const liczba = (v: number): string => String(Math.round(v) + 0);
/** Kąt w stopniach z dokładnością do 0,01° (setne stopnia), bez „-0”. */
const kat = (stopnie: number): string => {
  const s = (Math.round(stopnie * 100) / 100 + 0).toFixed(2);
  return s === '-0.00' ? '0.00' : s;
};
const KOD: string[] = [];
/** Wiersz kodu grupy wyrównany do 3 znaków (z pamięcią podręczną — plik ma ich setki tysięcy). */
const kodGrupy = (kod: number): string => (KOD[kod] ??= `${String(kod).padStart(3, ' ')}\n`);
const grupa = (kod: number, wartosc: string | number): string => `${kodGrupy(kod)}${wartosc}\n`;

/** Znak, który nie przechodzi bajt w bajt przez UTF-8 (CP1250 i sterujące — tylko w tekstach). */
const NIE_ASCII = /[^\x20-\x7e]/;

class Zapis {
  readonly warstwy = new Map<string, WarstwaDxf>();
  private czesci: string[] = [];
  /**
   * Gotowe fragmenty pliku przed bieżącym przebiegiem `czesci`: ASCII jako tekst albo bajty
   * encji z tekstem spoza ASCII (CP1250). Dzięki temu regex kodowania skanuje tylko takie encje,
   * a nie cały plik (setki kB czystego ASCII).
   */
  private segmenty: (string | Uint8Array)[] = [];
  /** Początek encji (`0`/rodzaj, `8`/warstwa) policzony raz na parę rodzaj–warstwa. */
  private poczatki = new Map<string, Map<string, string>>();

  private poczatek(rodzaj: string, warstwa: string, baza: WarstwaDxf): string {
    this.warstwy.set(warstwa, baza);
    let wg = this.poczatki.get(warstwa);
    if (wg === undefined) this.poczatki.set(warstwa, (wg = new Map()));
    let p = wg.get(rodzaj);
    if (p === undefined) wg.set(rodzaj, (p = grupa(0, rodzaj) + grupa(8, warstwa)));
    return p;
  }

  private encja(rodzaj: string, warstwa: string, baza: WarstwaDxf, reszta: string): void {
    this.czesci.push(this.poczatek(rodzaj, warstwa, baza) + reszta);
  }

  /** Trzy grupy współrzędnych (`k`, `k + 10`, `k + 20`; z = 0). Gorąca ścieżka — jeden szablon. */
  private punkt(p: Punkt, k = 10): string {
    return `${kodGrupy(k)}${Math.round(p[0]) + 0}\n${kodGrupy(k + 10)}${Math.round(p[1]) + 0}\n${kodGrupy(k + 20)}0\n`;
  }

  linia(w: string, baza: WarstwaDxf, a: Punkt, b: Punkt): void {
    this.czesci.push(this.poczatek('LINE', w, baza) + this.punkt(a) + this.punkt(b, 11));
  }

  lamana(w: string, baza: WarstwaDxf, punkty: readonly Punkt[], zamknieta: boolean): void {
    if (punkty.length < 2) return;
    this.encja(
      'POLYLINE',
      w,
      baza,
      grupa(66, 1) + this.punkt([0, 0]) + grupa(70, zamknieta ? 1 : 0),
    );
    const vertex = this.poczatek('VERTEX', w, baza);
    // Wierzchołki i SEQEND jako jeden kawałek (mniej elementów w tablicy i w `join`).
    let reszta = '';
    for (const p of punkty) reszta += vertex + this.punkt(p);
    this.czesci.push(reszta + grupa(0, 'SEQEND') + grupa(8, w));
  }

  /** Łuk przeciwnie do ruchu wskazówek od `od` do `do` (stopnie). */
  luk(
    w: string,
    baza: WarstwaDxf,
    srodek: Punkt,
    promien: number,
    od: number,
    doKata: number,
  ): void {
    this.encja(
      'ARC',
      w,
      baza,
      this.punkt(srodek) + grupa(40, liczba(promien)) + grupa(50, kat(od)) + grupa(51, kat(doKata)),
    );
  }

  tekst(w: string, baza: WarstwaDxf, p: Punkt, wysokosc: number, tekst: string, obrot = 0): void {
    const czysty = tekst.replace(/[\r\n\t]+/g, ' ');
    const encja =
      this.poczatek('TEXT', w, baza) +
      this.punkt(p) +
      grupa(40, liczba(wysokosc)) +
      grupa(1, czysty) +
      (obrot === 0 ? '' : grupa(50, kat(obrot)));
    if (NIE_ASCII.test(czysty)) {
      this.zamknijPrzebieg();
      this.segmenty.push(kodujCp1250(encja));
    } else {
      this.czesci.push(encja);
    }
  }

  private zamknijPrzebieg(): void {
    if (this.czesci.length === 0) return;
    this.segmenty.push(this.czesci.join(''));
    this.czesci = [];
  }

  /** Treść sekcji ENTITIES jako fragmenty (tekst ASCII albo gotowe bajty CP1250). */
  tresc(): (string | Uint8Array)[] {
    this.zamknijPrzebieg();
    return this.segmenty;
  }
}

/** Skleja fragmenty (tekst ASCII → UTF-8 = ASCII, bajty bez zmian) w jeden plik. */
function sklej(fragmenty: readonly (string | Uint8Array)[]): Uint8Array {
  const koder = new TextEncoder();
  const bajty = fragmenty.map((f) => (typeof f === 'string' ? koder.encode(f) : f));
  const wynik = new Uint8Array(bajty.reduce((suma, b) => suma + b.length, 0));
  let n = 0;
  for (const b of bajty) {
    wynik.set(b, n);
    n += b.length;
  }
  return wynik;
}

// --- Rysunek --------------------------------------------------------------------------------------

/** Łuk drzwi jako kąty (CCW od `od` do `do`); zwrot wynika z położenia punktów, nie z `sweep`. */
function katyLuku(l: LukDrzwi): { od: number; do: number } {
  const stopnie = (p: Punkt) =>
    (Math.atan2(p[1] - l.srodek[1], p[0] - l.srodek[0]) * 180) / Math.PI;
  const a = stopnie(l.od);
  const b = stopnie(l.do);
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  const norm = (x: number) => ((x % 360) + 360) % 360;
  return d > 0 ? { od: norm(a), do: norm(b) } : { od: norm(b), do: norm(a) };
}

/** Obrót tekstu wzdłuż odcinka, czytelny (−90°, 90°]. */
function obrotWzdluz(a: Punkt, b: Punkt): number {
  let k = (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
  if (k > 90) k -= 180;
  if (k <= -90) k += 180;
  return k;
}

const jestDomem = (o: Obiekt): o is Dom => o.type === 'house';

/** Kondygnacje budynku do eksportu: dom — wszystkie (numer od 0), inny budynek — jedna (0). */
const kondygnacjeBudynku = (b: Budynek): { id: string | null; n: number }[] =>
  b.type === 'house' ? b.floors.map((f, n) => ({ id: f.id, n })) : [{ id: null, n: 0 }];

/** Nazwa warstwy kondygnacji: `SCIANY_K0`. */
const warstwaK = (baza: WarstwaDxf, n: number) => `${baza}_K${n}`;

/**
 * DXF R12 rzutu: działka, budynki, ściany, otwory, wymiary, opisy i (opcjonalnie) meble — w mm.
 * Zwraca bajty (ASCII z polskimi literami w CP1250), kończy się grupą `0` / `EOF`.
 */
export function zbudujDxf(projekt: Projekt, opcje: OpcjeDxf = {}): Uint8Array {
  const warstwy = new Set<WarstwaDxf>(opcje.warstwy ?? WARSTWY_DXF);
  const kondygnacje = opcje.kondygnacje ? new Set(opcje.kondygnacje) : null;
  const wybrana = (n: number) => kondygnacje === null || kondygnacje.has(n);
  const z = new Zapis();
  // Te same długości powtarzają się tysiące razy (ściany podobnych budynków) — formatujemy raz.
  const opisyDlugosci = new Map<number, string>();
  const opisDlugosci = (mm: number): string => {
    let t = opisyDlugosci.get(mm);
    if (t === undefined) opisyDlugosci.set(mm, (t = formatujM(mm)));
    return t;
  };
  const domy = projekt.objects.filter(jestDomem);
  const budynki = projekt.objects.filter(jestBudynkiem);

  // Numer kondygnacji (od 0) po id — do ścian działowych.
  const numerKondygnacji = (floorId: string | null): number => {
    if (floorId === null) return 0;
    for (const d of domy) {
      const i = d.floors.findIndex((f) => f.id === floorId);
      if (i >= 0) return i;
    }
    return 0;
  };

  // DZIALKA: granica i ogrodzenia (z bramami i furtkami jako odcinkami).
  if (warstwy.has('DZIALKA')) {
    z.lamana('DZIALKA', 'DZIALKA', projekt.site.boundary, true);
    for (const o of projekt.objects) {
      if (o.type !== 'fence') continue;
      const r = rysunekObiektu(o);
      if (r.linia) z.lamana('DZIALKA', 'DZIALKA', r.linia, false);
      for (const b of r.bramy) z.linia('DZIALKA', 'DZIALKA', b.od, b.do);
    }
  }

  // BUDYNKI: obrysy obiektów z położeniem (budynki, tarasy, nawierzchnie, zieleń, instalacje).
  const rysunki = new Map(projekt.objects.map((o) => [o, rysunekObiektu(o)] as const));
  if (warstwy.has('BUDYNKI')) {
    for (const r of rysunki.values()) {
      if (r.obrys) z.lamana('BUDYNKI', 'BUDYNKI', r.obrys, true);
    }
  }

  // SCIANY_K<n> i OTWORY_K<n>: obrys ścian zewnętrznych i otwory — dom po kondygnacjach, inny
  // budynek (garaż, gospodarczy…) jako kondygnacja 0.
  for (const b of budynki) {
    for (const { id, n } of kondygnacjeBudynku(b)) {
      if (!wybrana(n)) continue;
      const r = id === null ? (rysunki.get(b) as RysunekObiektu) : rysunekObiektu(b, id);
      if (warstwy.has('SCIANY') && r.obrys) {
        z.lamana(warstwaK('SCIANY', n), 'SCIANY', r.obrys, true);
      }
      if (warstwy.has('OTWORY')) {
        const w = warstwaK('OTWORY', n);
        for (const x of [...r.okna, ...r.drzwi]) z.linia(w, 'OTWORY', x.od, x.do);
        for (const l of r.luki) {
          const k = katyLuku(l);
          z.luk(w, 'OTWORY', l.srodek, l.promien, k.od, k.do);
        }
      }
    }
  }

  // Ściany działowe: pasy (SCIANY_K<n>) i drzwi z łukami (OTWORY_K<n>) kondygnacji ściany.
  for (const [o, r] of rysunki) {
    if (o.type !== 'partition') continue;
    const n = numerKondygnacji(kondygnacjaSciany(o, projekt.objects));
    if (!wybrana(n)) continue;
    if (warstwy.has('SCIANY')) {
      for (const p of r.pasy) z.lamana(warstwaK('SCIANY', n), 'SCIANY', p, true);
    }
    if (warstwy.has('OTWORY')) {
      const w = warstwaK('OTWORY', n);
      for (const x of r.drzwi) z.linia(w, 'OTWORY', x.od, x.do);
      for (const l of r.luki) {
        const k = katyLuku(l);
        z.luk(w, 'OTWORY', l.srodek, l.promien, k.od, k.do);
      }
    }
  }

  // MEBLE_K<n>: obrys i przód mebla.
  if (warstwy.has('MEBLE') && opcje.meble) {
    for (const dom of domy) {
      dom.floors.forEach((f, n) => {
        if (!wybrana(n)) return;
        const w = warstwaK('MEBLE', n);
        for (const m of opcje.meble?.(dom, f.id) ?? []) {
          z.lamana(w, 'MEBLE', m.obrys, true);
          z.linia(w, 'MEBLE', m.front[0], m.front[1]);
        }
      });
    }
  }

  // WYMIARY: wymiary ręczne oraz długości ścian zewnętrznych domów (linia odsunięta i opis).
  if (warstwy.has('WYMIARY')) {
    for (const w of projekt.dimensions) {
      z.linia('WYMIARY', 'WYMIARY', w.a, w.b);
      const sr: Punkt = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
      const dl = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
      z.tekst('WYMIARY', 'WYMIARY', sr, WYSOKOSC_TEKSTU, formatujM(dl), obrotWzdluz(w.a, w.b));
    }
    for (const dom of budynki) {
      for (const s of scianyDomu(dom)) {
        const przesun = (p: Punkt): Punkt => [
          p[0] + s.normalna[0] * ODSUNIECIE_WYMIARU,
          p[1] + s.normalna[1] * ODSUNIECIE_WYMIARU,
        ];
        const a = przesun(s.od);
        const b = przesun(s.do);
        z.linia('WYMIARY', 'WYMIARY', a, b);
        z.tekst(
          'WYMIARY',
          'WYMIARY',
          [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          WYSOKOSC_TEKSTU,
          opisDlugosci(s.dlugosc),
          obrotWzdluz(a, b),
        );
      }
    }
  }

  // KRESKOWANIE_K<n>: kreski ścian zewnętrznych (nośnych) i działowych domów — bez otworów.
  if (warstwy.has('KRESKOWANIE')) {
    for (const dom of domy) {
      dom.floors.forEach((f, n) => {
        if (!wybrana(n)) return;
        for (const obszar of obszaryScian(projekt, dom, f.id)) {
          const wzor = WZORY_KRESKOWANIA[obszar.rodzaj];
          for (const [a, b] of kreski(obszar.pierscienie, wzor.kat, ODSTEP_KRESEK[obszar.rodzaj])) {
            z.linia(warstwaK('KRESKOWANIE', n), 'KRESKOWANIE', a, b);
          }
        }
      });
    }
  }

  // WYMIARY_WEW_K<n>: łańcuchy wymiarów wewnętrznych pomieszczeń (od lica do lica).
  if (warstwy.has('WYMIARY_WEW')) {
    for (const dom of domy) {
      dom.floors.forEach((f, n) => {
        if (!wybrana(n)) return;
        const w = warstwaK('WYMIARY_WEW', n);
        const { naDzialke } = ukladDomu(dom);
        const pom = pomieszczeniaKondygnacji(projekt, dom.id, f.id).pomieszczenia;
        const lancuchy = lancuchyWewnetrzne(
          pom.map((p) => ({ klucz: p.klucz, wielokat: p.wielokat.map(naDzialke) })),
          otworyKondygnacji(projekt, dom, f.id),
        );
        for (const l of lancuchy) {
          const przesun = (p: Punkt, d: number): Punkt => [
            p[0] + l.normalna[0] * d,
            p[1] + l.normalna[1] * d,
          ];
          const wzdluz = (t: number): Punkt => [
            l.od[0] + ((l.do[0] - l.od[0]) * t) / l.dlugosc,
            l.od[1] + ((l.do[1] - l.od[1]) * t) / l.dlugosc,
          ];
          const t = znacznikiLancucha(l.odcinki);
          z.linia(
            w,
            'WYMIARY_WEW',
            przesun(l.od, ODSUNIECIE_WEWNETRZNE),
            przesun(l.do, ODSUNIECIE_WEWNETRZNE),
          );
          for (const x of t) {
            z.linia(w, 'WYMIARY_WEW', wzdluz(x), przesun(wzdluz(x), ODSUNIECIE_WEWNETRZNE + 50));
          }
          l.odcinki.forEach((odcinek, j) => {
            const sr = wzdluz(((t[j] as number) + (t[j + 1] as number)) / 2);
            z.tekst(
              w,
              'WYMIARY_WEW',
              przesun(sr, ODSUNIECIE_WEWNETRZNE + 80),
              WYSOKOSC_POKOJU,
              formatujM(odcinek),
              obrotWzdluz(l.od, l.do),
            );
          });
        }
      });
    }
  }

  // OPISY: nazwy obiektów, pomieszczenia (z numerem kondygnacji) i jednostki.
  if (warstwy.has('OPISY')) {
    for (const r of rysunki.values()) {
      if (r.typ === 'partition') continue;
      z.tekst('OPISY', 'OPISY', r.pozycjaEtykiety, WYSOKOSC_TEKSTU, r.etykieta);
    }
    for (const dom of domy) {
      dom.floors.forEach((f, n) => {
        if (!wybrana(n)) return;
        const { naDzialke } = ukladDomu(dom);
        for (const p of pomieszczeniaKondygnacji(projekt, dom.id, f.id).pomieszczenia) {
          const wk = p.wielokat.map(naDzialke);
          z.tekst(
            'OPISY',
            'OPISY',
            miejsceEtykiety(wk).punkt,
            WYSOKOSC_POKOJU,
            `K${n} ${p.nazwa} ${formatujPole(p.poleMm2)}`,
          );
        }
      });
    }
  }
  // Jednostki są zawsze: bez nich plik R12 nie mówi, w czym są liczby.
  const xs = projekt.site.boundary.map((p) => p[0]);
  const ys = projekt.site.boundary.map((p) => p[1]);
  z.tekst(
    'OPISY',
    'OPISY',
    [Math.min(...xs), Math.min(...ys) - 2 * WYSOKOSC_JEDNOSTEK],
    WYSOKOSC_JEDNOSTEK,
    OPIS_JEDNOSTEK,
  );

  const naglowek =
    grupa(0, 'SECTION') +
    grupa(2, 'HEADER') +
    grupa(9, '$ACADVER') +
    grupa(1, 'AC1009') +
    grupa(9, '$DWGCODEPAGE') +
    grupa(3, 'ANSI_1250') +
    grupa(0, 'ENDSEC');
  const nazwyWarstw = [...z.warstwy.keys()];
  const tabele =
    grupa(0, 'SECTION') +
    grupa(2, 'TABLES') +
    grupa(0, 'TABLE') +
    grupa(2, 'LTYPE') +
    grupa(70, 1) +
    grupa(0, 'LTYPE') +
    grupa(2, 'CONTINUOUS') +
    grupa(70, 0) +
    grupa(3, 'Solid line') +
    grupa(72, 65) +
    grupa(73, 0) +
    grupa(40, '0.0') +
    grupa(0, 'ENDTAB') +
    grupa(0, 'TABLE') +
    grupa(2, 'LAYER') +
    grupa(70, nazwyWarstw.length) +
    nazwyWarstw
      .map(
        (n) =>
          grupa(0, 'LAYER') +
          grupa(2, n) +
          grupa(70, 0) +
          grupa(62, KOLOR[z.warstwy.get(n) as WarstwaDxf]) +
          grupa(6, 'CONTINUOUS'),
      )
      .join('') +
    grupa(0, 'ENDTAB') +
    grupa(0, 'ENDSEC');
  const poczatekEncji = grupa(0, 'SECTION') + grupa(2, 'ENTITIES');
  const koniec = grupa(0, 'ENDSEC') + '  0\nEOF';
  return sklej([naglowek + tabele + poczatekEncji, ...z.tresc(), koniec]);
}

/** Nazwa pliku: `dzialka-<numer>.dxf` (numer działki z projektu, jak w nazwie PDF rzutu). */
export function nazwaPlikuDxf(projekt: Projekt): string {
  const dzialka = fragmentNazwyPliku(projekt.site.parcelId);
  return `dzialka-${dzialka}.dxf`;
}
