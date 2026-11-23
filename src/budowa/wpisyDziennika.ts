import type { Projekt } from '@/projekt/schemat';
import { regulyNaDzien } from '@/reguly/naDzien';
import type { Zestaw } from '@/reguly/schemat';
import type { ListaEtapu, PunktListy } from './listy';
import type { Odwolanie, Proces } from './proces';
import type { DaneProtokolow, RodzajProtokolu } from './protokoly';

/**
 * Wpisy dla kierownika budowy (E22-05a, ADR-051 p. 9): zestawienie wpisów notatnika, odbiorów
 * z list kontrolnych i protokołów prób, do przekazania kierownikowi budowy (CSV, PDF w E22-05b).
 * To NIE jest formalny dziennik budowy ani eksport do żadnego formatu urzędowego — nazwa „EDB”
 * nie pada, dopóki układ wpisów nie jest potwierdzony źródłem. Warstwa czysta; progi i terminy
 * prawne tylko przez odwołania do `reguly/` (żadnych liczb prawnych w tym pliku).
 */

export type RodzajWpisu = 'notatnik' | 'odbior' | 'protokol';

/** Kolejność rodzajów przy równej dacie (stała, nie alfabetyczna z przypadku). */
const KOLEJNOSC_RODZAJU: Readonly<Record<RodzajWpisu, number>> = {
  notatnik: 0,
  odbior: 1,
  protokol: 2,
};

export interface WpisZestawienia {
  /** Unikalny: `notatnik:<id>`, `odbior:<id punktu>`, `protokol:<id>`. */
  id: string;
  /** Dzień ISO. */
  data: string;
  rodzaj: RodzajWpisu;
  /** Id etapu; pusty, gdy punkt nie jest znany (np. dane list zmieniły się od zapisu). */
  etap: string;
  etapNazwa: string;
  krok: string | null;
  krokNazwa: string | null;
  /** Notatnik: typ wpisu; odbiór: tytuł punktu; protokół: nazwa rodzaju. */
  tytul: string;
  tresc: string;
  /** Tylko protokół: wynik wpisany przez podpisującego (aplikacja go nie ocenia). */
  wynik: 'pass' | 'fail' | null;
  podpisal: string | null;
  zdjec: number;
}

export interface FiltrWpisow {
  /** Dolna granica dnia (włącznie). */
  od?: string;
  /** Górna granica dnia (włącznie). */
  do?: string;
  /** Tylko te etapy; brak pola = wszystkie, pusta tablica = żaden. */
  etapy?: readonly string[];
}

const TYPY_NOTATKI = {
  note: 'Notatka',
  decision: 'Decyzja',
  problem: 'Problem',
  acceptance: 'Odbiór',
} as const;

const porownaj = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function tresProtokolu(
  values: Readonly<Record<string, number>>,
  rodzaj: RodzajProtokolu | undefined,
): string {
  const czesci: string[] = [];
  const uzyte = new Set<string>();
  for (const p of rodzaj?.pola ?? []) {
    const w = values[p.id];
    if (w === undefined) continue;
    uzyte.add(p.id);
    czesci.push(
      `${p.nazwa}: ${p.rodzaj === 'tak-nie' ? (w === 1 ? 'tak' : 'nie') : `${w} ${p.jednostka}`}`,
    );
  }
  for (const k of Object.keys(values).sort(porownaj)) {
    if (!uzyte.has(k)) czesci.push(`${k}: ${values[k]}`);
  }
  return czesci.join('; ');
}

/**
 * Zestawienie wpisów w kolejności: data, rodzaj (notatnik, odbiór, protokół), id — stabilnej.
 * Odbiór = punkt listy ze statusem „zrobione” i datą, który jest odbiorem w danych list albo ma
 * znacznik „wpis w dzienniku”; punkt własny — tylko ze znacznikiem. `listy` / `protokoly` = `null`
 * (jeszcze niewczytane lub funkcja wyłączona): odbiory i protokoły bez nazw z danych.
 */
export function zestawienieWpisow(
  projekt: Pick<Projekt, 'construction' | 'checks'>,
  proces: Proces,
  listy: readonly ListaEtapu[] | null,
  protokoly: DaneProtokolow | null,
  filtr: FiltrWpisow = {},
): WpisZestawienia[] {
  const etapy = new Map(proces.etapy.map((e) => [e.id, e.nazwa]));
  const kroki = new Map(proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, k.nazwa] as const)));
  const punkty = new Map<string, { etap: string; punkt: PunktListy }>();
  for (const l of listy ?? [])
    for (const p of l.punkty) punkty.set(p.id, { etap: l.etap, punkt: p });
  const wlasne = new Map((projekt.checks?.custom ?? []).map((p) => [p.id, p]));
  const rodzaje = new Map((protokoly?.rodzaje ?? []).map((r) => [r.id, r]));
  const dozwoloneEtapy = filtr.etapy === undefined ? null : new Set(filtr.etapy);

  const wynik = new Map<string, WpisZestawienia>();
  const dodaj = (w: Omit<WpisZestawienia, 'etapNazwa' | 'krokNazwa'>): void => {
    if (filtr.od !== undefined && w.data < filtr.od) return;
    if (filtr.do !== undefined && w.data > filtr.do) return;
    if (dozwoloneEtapy !== null && !dozwoloneEtapy.has(w.etap)) return;
    wynik.set(w.id, {
      ...w,
      etapNazwa: etapy.get(w.etap) ?? w.etap,
      krokNazwa: w.krok === null ? null : (kroki.get(w.krok) ?? w.krok),
    });
  };

  for (const w of projekt.construction?.journal ?? []) {
    dodaj({
      id: `notatnik:${w.id}`,
      data: w.date,
      rodzaj: 'notatnik',
      etap: w.stageId,
      krok: w.stepId ?? null,
      tytul: TYPY_NOTATKI[w.kind],
      tresc: w.text,
      wynik: null,
      podpisal: null,
      zdjec: w.photos.length,
    });
  }

  for (const [punktId, stan] of Object.entries(projekt.checks?.state ?? {})) {
    const znany = punkty.get(punktId);
    const wlasny = wlasne.get(punktId);
    const etap = znany?.etap ?? wlasny?.stageId ?? '';
    const krok = znany?.punkt.krok ?? wlasny?.stepId ?? null;
    if (stan.status === 'done' && stan.on !== undefined) {
      const odbior = stan.logbook === true || znany?.punkt.rodzaj === 'odbior';
      if (odbior) {
        dodaj({
          id: `odbior:${punktId}`,
          data: stan.on,
          rodzaj: 'odbior',
          etap,
          krok,
          tytul: znany?.punkt.tytul ?? wlasny?.title ?? punktId,
          tresc: stan.notes ?? '',
          wynik: null,
          podpisal: stan.who ?? null,
          zdjec: stan.coveredPhotos?.length ?? 0,
        });
      }
    }
    for (const p of stan.protocols ?? []) {
      const rodzaj = rodzaje.get(p.kind);
      dodaj({
        id: `protokol:${p.id}`,
        data: p.on,
        rodzaj: 'protokol',
        etap,
        krok,
        tytul: rodzaj?.nazwa ?? p.kind,
        tresc: tresProtokolu(p.values, rodzaj),
        wynik: p.result,
        podpisal: p.signedBy ?? null,
        zdjec: 0,
      });
    }
  }

  return [...wynik.values()].sort(
    (a, b) =>
      porownaj(a.data, b.data) ||
      KOLEJNOSC_RODZAJU[a.rodzaj] - KOLEJNOSC_RODZAJU[b.rodzaj] ||
      porownaj(a.id, b.id),
  );
}

/* ---- CSV (UTF-8 z BOM jak CSV kosztorysu; `src/koszty` importuje `budowa`, więc kopia helpera) ---- */

export const BOM_WPISOW = '﻿';
const POCZATKI_FORMUL = /^[=+\-@\t\r＝＋－＠]/;

function komorka(tekst: string): string {
  const t = POCZATKI_FORMUL.test(tekst) ? `'${tekst}` : tekst;
  return /[;"\r\n]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
}

const RODZAJE_CSV: Readonly<Record<RodzajWpisu, string>> = {
  notatnik: 'notatnik',
  odbior: 'odbiór',
  protokol: 'protokół',
};

const WYNIKI_CSV = {
  pass: 'pozytywny (wpisał podpisujący)',
  fail: 'negatywny (wpisał podpisujący)',
};

/** CSV: BOM, `;`, CRLF po każdym wierszu, komórki tekstowe zabezpieczone przed formułami. */
export function csvWpisow(wpisy: readonly WpisZestawienia[]): string {
  const naglowek = [
    'Data',
    'Rodzaj',
    'Etap',
    'Krok',
    'Tytuł',
    'Treść',
    'Wynik',
    'Podpisał',
    'Liczba zdjęć',
  ];
  const wiersze = wpisy.map((w) => [
    w.data,
    RODZAJE_CSV[w.rodzaj],
    w.etapNazwa,
    w.krokNazwa ?? '',
    w.tytul,
    w.tresc,
    w.wynik === null ? '' : WYNIKI_CSV[w.wynik],
    w.podpisal ?? '',
    String(w.zdjec),
  ]);
  return BOM_WPISOW + [naglowek, ...wiersze].map((r) => r.map(komorka).join(';') + '\r\n').join('');
}

/* ---- Informacja o obowiązku dziennika (z istniejących odwołań do `reguly/`) ---- */

export const PLAKIETKA_DZIENNIKA =
  'Sprawdź u kierownika budowy, czy obowiązuje dziennik elektroniczny.';

const KLUCZ_DZIENNIKA = /dziennik|edb/;

export interface InformacjaODzienniku {
  /** Odwołania do reguł o dzienniku znalezione w procesie (kroki, terminy, dokumenty). */
  odwolania: Odwolanie[];
  /** Reguły z tych odwołań obowiązujące w danym dniu (z aktem i brzmieniem do pokazania). */
  reguly: { zestaw: string; klucz: string; nazwa: string; cytat: string }[];
  /** Plakietka, gdy żadna reguła nie obowiązuje (puste zestawy) — inaczej `null`. */
  plakietka: string | null;
}

/**
 * Obowiązek dziennika wyłącznie z reguł wskazanych w procesie (`reguly`, `terminy`, dokumenty).
 * Bez aktywnej reguły — plakietka; progów i dat nie wpisujemy.
 */
export function informacjaODzienniku(
  proces: Proces,
  zestawy: ReadonlyMap<string, Zestaw>,
  dzien: string,
): InformacjaODzienniku {
  const widziane = new Set<string>();
  const odwolania: Odwolanie[] = [];
  for (const e of proces.etapy) {
    for (const k of e.kroki) {
      const kandydaci = [
        ...(k.reguly ?? []),
        ...(k.terminy ?? []),
        ...k.dokumenty.flatMap((d) => d.reguly ?? []),
      ];
      for (const o of kandydaci) {
        const klucz = `${o.zestaw}/${o.klucz}`;
        if (!KLUCZ_DZIENNIKA.test(o.klucz) || widziane.has(klucz)) continue;
        widziane.add(klucz);
        odwolania.push(o);
      }
    }
  }
  const reguly: InformacjaODzienniku['reguly'] = [];
  for (const o of odwolania) {
    const zestaw = zestawy.get(o.zestaw);
    if (zestaw === undefined) continue;
    for (const r of regulyNaDzien(zestaw, dzien)) {
      if (r.klucz === o.klucz) {
        reguly.push({ zestaw: o.zestaw, klucz: r.klucz, nazwa: r.nazwa, cytat: r.cytat });
      }
    }
  }
  return { odwolania, reguly, plakietka: reguly.length === 0 ? PLAKIETKA_DZIENNIKA : null };
}
