import type { PoleProtokolu, RodzajProtokolu } from '@/budowa/protokoly';
import type { Protokol } from '@/projekt/schemat';
import { zawin } from './eksportPdf';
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
} from './kosztorysPdf';
import type { Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF protokołu próby (E22-04b, ADR-051 p. 8). Ładowany leniwie razem z `pdf.ts` (pdf-lib, Roboto);
 * nie wchodzi do JS startowego. Dane NIE zawierają wymaganych wartości z norm — wynik wpisuje
 * podpisujący, a dokument jawnie nie zastępuje protokołu wymaganego przepisami. Wiersz pola
 * nigdy nie jest dzielony między strony; nagłówek tabeli powtarza się na kolejnej stronie.
 */

export const ZASTRZEZENIE_PROTOKOLU =
  'Formularz pomocniczy — nie zastępuje protokołu wymaganego przepisami ani projektem; wymagane wartości wg projektu i norm.';

export interface DaneProtokoluPdf {
  rodzaj: RodzajProtokolu;
  protokol: Pick<Protokol, 'kind' | 'on' | 'values' | 'result' | 'signedBy' | 'notes'>;
  /** Punkt listy kontrolnej, przy którym zapisano protokół (tytuł), oraz nazwa jego etapu. */
  punkt?: { tytul: string; etap?: string } | null;
  /** `info.name` projektu. */
  nazwaProjektu?: string | null;
}

const JEDNOSTKI: Readonly<Record<string, string>> = {
  stC: '°C',
  mOhm: 'mOhm',
  kOhm: 'kOhm',
};

/** Jednostka do wyświetlenia (stC → °C; pole „tak-nie” bez jednostki). */
export function jednostkaPola(p: PoleProtokolu): string {
  return p.rodzaj === 'tak-nie' ? '' : (JEDNOSTKI[p.jednostka] ?? p.jednostka);
}

/** Wartość pola w tabeli: liczba całkowita, „tak”/„nie” albo „—” przy braku wpisu. */
export function wartoscPola(p: PoleProtokolu, v: number | undefined): string {
  if (v === undefined) return '—';
  if (p.rodzaj === 'tak-nie') return v === 1 ? 'tak' : v === 0 ? 'nie' : String(v);
  return String(v);
}

const KOL_WARTOSC = PRAWY - 70;
const KOL_JEDN = PRAWY - 62;

function naglowekTabeli(u: Uklad): void {
  u.tekst('Pole', LEWY, u.y + WIERSZ / 2, T_NAGLOWEK);
  u.tekst('Wartość', KOL_WARTOSC, u.y + WIERSZ / 2, T_NAGLOWEK);
  u.tekst('Jednostka', KOL_JEDN, u.y + WIERSZ / 2, T_NAGLOWEK);
  u.y += WIERSZ + 0.5;
  u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5);
}

function wierszPola(u: Uklad, p: PoleProtokolu, v: number | undefined): void {
  const nazwa = zawin(p.nazwa, KOL_WARTOSC - LEWY - 4, T_TEKST);
  const wys = nazwa.length * WIERSZ + 1;
  if (u.zapewnij(wys)) naglowekTabeli(u);
  const y0 = u.y + WIERSZ / 2;
  nazwa.forEach((l, i) => u.tekst(l, LEWY, y0 + i * WIERSZ));
  u.tekst(wartoscPola(p, v), KOL_WARTOSC, y0);
  u.tekst(jednostkaPola(p), KOL_JEDN, y0);
  u.y += wys;
  u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5, 0.15);
}

/** Strony PDF protokołu (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyProtokolu(d: DaneProtokoluPdf): StronaRaportu[] {
  const { rodzaj, protokol: pr } = d;
  const u = new Uklad(
    `Protokół próby — ${rodzaj.nazwa}${d.nazwaProjektu ? ` — ${d.nazwaProjektu}` : ''} · ${pr.on}`,
    'Formularz pomocniczy — nie zastępuje protokołu wymaganego przepisami',
  );
  u.nowaStrona();
  u.tekst(`Protokół: ${rodzaj.nazwa}`, LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (d.nazwaProjektu) {
    u.tekst(`Projekt: ${d.nazwaProjektu}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  u.tekst(`Data: ${pr.on} · rodzaj: ${rodzaj.nazwa}`, LEWY, u.y + 2);
  u.y += 6;
  if (d.punkt) {
    const etap = d.punkt.etap ? ` · etap: ${d.punkt.etap}` : '';
    akapit(u, `Punkt listy: ${d.punkt.tytul}${etap}`);
  }
  akapit(u, ZASTRZEZENIE_PROTOKOLU);
  u.y += 2;

  naglowekSekcji(u, 'Wyniki pomiarów', 24);
  naglowekTabeli(u);
  for (const p of rodzaj.pola) wierszPola(u, p, pr.values[p.id]);
  // Wpisy o polach spoza rodzaju (np. po zmianie danych) nie giną.
  const znane = new Set(rodzaj.pola.map((p) => p.id));
  for (const [k, v] of Object.entries(pr.values)) {
    if (!znane.has(k)) {
      wierszPola(
        u,
        { id: k, nazwa: `Nieznane pole „${k}”`, jednostka: 'szt', rodzaj: 'liczba' },
        v,
      );
    }
  }

  u.zapewnij(40);
  u.y += 3;
  u.tekst(
    `Wynik wpisany przez podpisującego: ${pr.result === 'pass' ? 'pozytywny' : 'negatywny'}`,
    LEWY,
    u.y + 2,
    T_NAGLOWEK,
  );
  u.y += 7;
  u.tekst(`Podpisujący: ${pr.signedBy ?? '—'}`, LEWY, u.y + 2);
  u.y += 6;
  if (pr.notes) akapit(u, `Notatka: ${pr.notes}`);
  u.y += 10;
  u.zapewnij(20);
  const sr = (LEWY + PRAWY) / 2;
  u.linia(LEWY, u.y, sr - 10, u.y, 0.3);
  u.linia(sr + 10, u.y, PRAWY, u.y, 0.3);
  u.tekst('Podpis osoby wykonującej próbę', LEWY, u.y + 4, T_MALY);
  u.tekst('Podpis osoby odbierającej / inwestora', sr + 10, u.y + 4, T_MALY);
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `protokol-<rodzaj>-RRRR-MM-DD.pdf`. */
export function nazwaPlikuProtokolu(d: Pick<DaneProtokoluPdf, 'rodzaj' | 'protokol'>): string {
  return `protokol-${d.rodzaj.id}-${d.protokol.on}.pdf`;
}

export async function zbudujPdfProtokolu(
  d: DaneProtokoluPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuProtokolu(d);
  return { bajty: await pdfZeStron(stronyProtokolu(d), nazwaPliku, czcionki), nazwaPliku };
}
