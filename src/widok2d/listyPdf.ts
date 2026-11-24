import type { EtapIndeksu, ListaEtapu } from '@/budowa/listy';
import {
  filtruj,
  postepCalosci,
  postepEtapu,
  type FiltrList,
  type Postep,
  type PoziomSzczegolow,
  type PunktWidoku,
  type WidokList,
} from '@/budowa/postepList';
import type { Projekt } from '@/projekt/schemat';
import { zawin } from './eksportPdf';
import { fragmentNazwyPliku } from './nazwaPlikuPdf';
import {
  LEWY,
  PRAWY,
  T_MALY,
  T_NAGLOWEK,
  T_TEKST,
  T_TYTUL,
  Uklad,
  WIERSZ,
  akapit,
  naglowekSekcji,
  pdfZeStron,
  plakietka,
} from './kosztorysPdf';
import type { Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF list kontrolnych budowy (E21-06a, ADR-049 p. 15). Ładowany leniwie razem z `pdf.ts`
 * (pdf-lib, Roboto); nie wchodzi do JS startowego (test budżetu). Układ i funkcje pomocnicze
 * jak w PDF kosztorysu i listy zakupów. Postęp, filtry i statusy liczy `src/budowa/postepList`
 * — tu tylko układ. Wiersz punktu nigdy nie jest dzielony między strony.
 */

export const ZASTRZEZENIE_LIST =
  'Lista pomocnicza — nie zastępuje odbiorów, dziennika budowy ani nadzoru kierownika budowy.';
export const NAPIS_WERSJI_ROBOCZEJ = 'wersja robocza';
export const NAPIS_ROBOCZEJ_WYJASNIENIE =
  'Treść list nie przeszła jeszcze recenzji osoby z uprawnieniami budowlanymi — traktuj ją jako wskazówkę.';

/** Wersja wydruku: „z wyjaśnieniami” (poziom prosty: po co) albo „ze szczegółami” (+ jak sprawdzić). */
export type WersjaListyPdf = 'z-wyjasnieniami' | 'ze-szczegolami';

export interface DaneListyPdf {
  /** Etapy w kolejności indeksu (nazwy). */
  etapy: readonly EtapIndeksu[];
  /** Listy z danych (szczegóły, status recenzji). */
  listy: readonly ListaEtapu[];
  widok: WidokList;
  projekt: Pick<Projekt, 'checks'>;
  /** Id etapu albo `null` = całość. */
  etap: string | null;
  filtr: FiltrList;
  wersja: WersjaListyPdf;
  /** Poziom szczegółów list (preferencja urządzenia) — jak w panelu. */
  poziom?: PoziomSzczegolow;
  nazwaProjektu?: string | null;
  /** Data wydruku, RRRR-MM-DD. */
  data: string;
}

const RODZAJE: Readonly<Record<PunktWidoku['rodzaj'], string>> = {
  zadanie: 'zadanie',
  odbior: 'odbiór',
  decyzja: 'decyzja',
  dokument: 'dokument',
  usterka: 'usterka',
};

const ODPOWIADA: Readonly<Record<string, string>> = {
  inwestor: 'inwestor',
  'kierownik-budowy': 'kierownik budowy',
  projektant: 'projektant',
  wykonawca: 'wykonawca',
  geodeta: 'geodeta',
  urzad: 'urząd',
  bank: 'bank',
};

const FILTRY: Readonly<Record<FiltrList, string>> = {
  wszystkie: 'wszystkie punkty',
  'do-zrobienia': 'tylko do zrobienia',
  moje: 'tylko moje do zrobienia',
  krytyczne: 'tylko krytyczne do zrobienia',
  'przed-zakryciem': 'tylko odbiory przed zakryciem do zrobienia',
};

const STATUSY: Readonly<Record<PunktWidoku['status'], string>> = {
  todo: 'do zrobienia',
  done: 'zrobione',
  na: 'nie dotyczy',
};

/** Najdłuższa notatka na wydruku (znaki); dłuższa jest skracana. */
export const MAKS_NOTATKI_PDF = 160;
const SZER_TEKSTU = PRAWY - LEWY - 9;
const X_TEKSTU = LEWY + 8;
const WYS_MALA = 3.4;

/** Notatka w jednej „akapitowej” linii, skrócona do `MAKS_NOTATKI_PDF` znaków. */
export function skrocNotatke(t: string): string {
  const czysta = [...t]
    .map((z) => ((z.codePointAt(0) ?? 32) < 32 || z === '\u007f' ? ' ' : z))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const znaki = [...czysta];
  return znaki.length <= MAKS_NOTATKI_PDF
    ? czysta
    : `${znaki
        .slice(0, MAKS_NOTATKI_PDF - 1)
        .join('')
        .trimEnd()}…`;
}

export function procentPostepu(p: Postep): string {
  return `${p.zrobione} z ${p.obowiazujace} zrobione${p.procent === null ? '' : ` (${p.procent} %)`}${
    p.pominiete > 0 ? `, nie dotyczy: ${p.pominiete}` : ''
  }`;
}

interface TrescPunktu {
  tytul: string[];
  meta: string;
  wyjasnienie: string[];
  szczegol: string[];
  notatka: string[];
}

function tresc(
  p: PunktWidoku,
  d: DaneListyPdf,
  szczegoly: ReadonlyMap<string, string | undefined>,
): TrescPunktu {
  const stan = d.projekt.checks?.state?.[p.id];
  const meta = [
    `Status: ${STATUSY[p.status]}${p.status !== 'todo' && stan?.on ? ` (${stan.on})` : ''}`,
    stan?.who ? `kto: ${stan.who}` : null,
    p.due !== null && p.status === 'todo' ? `termin: ${p.due}` : null,
    `${RODZAJE[p.rodzaj]}, odpowiada: ${ODPOWIADA[p.odpowiada] ?? p.odpowiada}`,
    p.krytyczny ? 'krytyczny' : null,
    p.przedZakryciem ? 'przed zakryciem' : null,
    p.wlasny ? 'punkt własny' : null,
  ]
    .filter((t): t is string => t !== null)
    .join(' · ');
  const szczegol = szczegoly.get(p.id);
  return {
    tytul: zawin(p.tytul, SZER_TEKSTU, T_TEKST),
    meta,
    wyjasnienie: p.poCo ? zawin(`Po co: ${p.poCo}`, SZER_TEKSTU, T_MALY) : [],
    szczegol:
      d.wersja === 'ze-szczegolami' && szczegol
        ? zawin(`Jak sprawdzić: ${szczegol}`, SZER_TEKSTU, T_MALY)
        : [],
    notatka: stan?.notes ? zawin(`Notatka: ${skrocNotatke(stan.notes)}`, SZER_TEKSTU, T_MALY) : [],
  };
}

function wiersz(u: Uklad, p: PunktWidoku, t: TrescPunktu): void {
  const linieMale = t.wyjasnienie.length + t.szczegol.length + t.notatka.length;
  const wys = Math.max(t.tytul.length, 1) * WIERSZ + WYS_MALA + linieMale * WYS_MALA + 2;
  u.zapewnij(wys);
  const y0 = u.y + WIERSZ / 2;
  // Kratka do odhaczenia na papierze; zrobione — wypełniona.
  u.prostokat(LEWY + 1, y0 - 1.6, LEWY + 4.2, y0 + 1.6, p.status === 'done' ? 0.4 : null);
  t.tytul.forEach((l, i) => u.tekst(l, X_TEKSTU, y0 + i * WIERSZ));
  let y = u.y + Math.max(t.tytul.length, 1) * WIERSZ + 0.6;
  u.tekst(t.meta, X_TEKSTU, y, T_MALY);
  for (const l of [...t.wyjasnienie, ...t.szczegol, ...t.notatka]) {
    y += WYS_MALA;
    u.tekst(l, X_TEKSTU, y, T_MALY);
  }
  u.y += wys;
  u.linia(LEWY, u.y - 0.8, PRAWY, u.y - 0.8);
}

function etapSekcja(
  u: Uklad,
  etap: EtapIndeksu,
  d: DaneListyPdf,
  punkty: readonly PunktWidoku[],
  szczegoly: ReadonlyMap<string, string | undefined>,
  robocza: boolean,
): void {
  naglowekSekcji(u, `${etap.nazwa} — ${procentPostepu(postepEtapu(d.widok, etap.id))}`, 40);
  if (robocza) plakietka(u, LEWY, u.y - 1, NAPIS_WERSJI_ROBOCZEJ);
  if (robocza) u.y += 4;
  if (punkty.length === 0) {
    akapit(u, 'Brak punktów spełniających wybrany filtr.', T_MALY);
    return;
  }
  for (const p of punkty) wiersz(u, p, tresc(p, d, szczegoly));
}

/** Strony PDF list kontrolnych (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyListyKontrolnej(d: DaneListyPdf): StronaRaportu[] {
  const u = new Uklad(
    `Listy kontrolne budowy${d.nazwaProjektu ? ` — ${d.nazwaProjektu}` : ''} · ${d.data}`,
    'Nie zastępuje odbiorów, dziennika budowy ani nadzoru kierownika budowy',
  );
  const wybrane = d.etap === null ? d.etapy : d.etapy.filter((e) => e.id === d.etap);
  const szczegoly = new Map<string, string | undefined>(
    d.listy.flatMap((l) => l.punkty.map((p) => [p.id, p.szczegol] as const)),
  );
  const robocze = new Set(d.listy.filter((l) => l.status === 'do-recenzji').map((l) => l.etap));
  const widoczne = filtruj(d.widok.punkty, d.filtr, d.poziom);
  const naEtap = (id: string) => widoczne.filter((p) => p.etapId === id);

  u.nowaStrona();
  u.tekst('Lista kontrolna budowy', LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (d.nazwaProjektu) {
    u.tekst(`Projekt: ${d.nazwaProjektu}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  const zakres = d.etap === null ? 'wszystkie etapy' : (wybrane[0]?.nazwa ?? d.etap);
  const wersja = d.wersja === 'ze-szczegolami' ? 'ze szczegółami' : 'z wyjaśnieniami';
  u.tekst(
    `Data wydruku: ${d.data} · zakres: ${zakres} · filtr: ${FILTRY[d.filtr]} · wersja: ${wersja}`,
    LEWY,
    u.y + 2,
  );
  u.y += 7;
  const postep = d.etap === null ? postepCalosci(d.widok) : postepEtapu(d.widok, d.etap);
  u.tekst(
    `Postęp ${d.etap === null ? 'całości' : 'etapu'}: ${procentPostepu(postep)}`,
    LEWY,
    u.y + 2,
    T_NAGLOWEK,
  );
  u.y += 7;
  if (wybrane.some((e) => robocze.has(e.id))) {
    plakietka(u, LEWY, u.y + 2, NAPIS_WERSJI_ROBOCZEJ);
    u.y += 5;
    akapit(u, NAPIS_ROBOCZEJ_WYJASNIENIE, T_MALY);
  }
  akapit(u, ZASTRZEZENIE_LIST);
  u.y += 2;

  for (const e of wybrane) {
    const punkty = naEtap(e.id);
    // W „całości” etap bez punktów po filtrze jest pomijany; wybrany etap zawsze ma sekcję.
    if (d.etap === null && punkty.length === 0) continue;
    etapSekcja(u, e, d, punkty, szczegoly, robocze.has(e.id));
  }
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `listy-<projekt>-RRRR-MM-DD.pdf`. */
export function nazwaPlikuListy(d: Pick<DaneListyPdf, 'nazwaProjektu' | 'data'>): string {
  const nazwa = fragmentNazwyPliku(d.nazwaProjektu);
  return `listy-${nazwa}-${d.data}.pdf`;
}

export async function zbudujPdfListy(
  d: DaneListyPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuListy(d);
  return { bajty: await pdfZeStron(stronyListyKontrolnej(d), nazwaPliku, czcionki), nazwaPliku };
}
