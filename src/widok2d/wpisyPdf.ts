import type { InformacjaODzienniku, RodzajWpisu, WpisZestawienia } from '@/budowa/wpisyDziennika';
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
  pdfZeStron,
} from './kosztorysPdf';
import type { Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF „Wpisy dla kierownika budowy” (E22-05b, ADR-051 p. 9). Ładowany leniwie razem z `pdf.ts`
 * (pdf-lib, Roboto); nie wchodzi do JS startowego. To zestawienie pomocnicze — NIE dziennik budowy
 * i nie eksport do żadnego formatu urzędowego (nazwa „EDB” nie pada). Zestawienie i obowiązek
 * dziennika liczy `src/budowa/wpisyDziennika`; tu tylko układ. Wiersz mieszczący się na stronie nie
 * jest dzielony; dłuższa treść jest dzielona liniami między strony bez utraty tekstu.
 */

export const ZASTRZEZENIE_WPISOW = 'Zestawienie pomocnicze — nie zastępuje dziennika budowy';

export interface DaneWpisowPdf {
  wpisy: readonly WpisZestawienia[];
  /** `info.name` i adres — w nagłówku i nazwie pliku tylko przy `zgodaNaDane` z okna eksportu. */
  nazwaProjektu?: string | null;
  adres?: string | null;
  zgodaNaDane?: boolean;
  /** Informacja o obowiązku dziennika (z `reguly/`) albo `null`. */
  informacja?: InformacjaODzienniku | null;
  /** Opis zakresu (np. „od 2027-01-01 do 2027-03-31”); opcjonalny. */
  zakres?: string | null;
  /** Data wydruku, RRRR-MM-DD. */
  data: string;
}

const RODZAJE: Readonly<Record<RodzajWpisu, string>> = {
  notatnik: 'notatnik',
  odbior: 'odbiór',
  protokol: 'protokół',
};

const WYNIKI = {
  pass: 'wynik: pozytywny (wpisał podpisujący)',
  fail: 'wynik: negatywny (wpisał podpisujący)',
};

/** Najwięcej linii treści, które jeszcze traktujemy jako jeden nie dzielony wiersz. */
const MAKS_LINII_BLOKU = 25;
const MIN_LINII_PORCJI = 3;

const X = {
  data: LEWY,
  etap: LEWY + 22,
  krok: LEWY + 60,
  rodzaj: LEWY + 98,
  tresc: LEWY + 118,
  zdjecia: LEWY + 212,
  kto: LEWY + 238,
};
const SZER = {
  data: 20,
  etap: 36,
  krok: 36,
  rodzaj: 18,
  tresc: 90,
  zdjecia: 24,
  kto: PRAWY - X.kto,
};

/** Id bez rodzaju, skrócony do 8 znaków (np. `notatnik:abcdef012345` → `abcdef01`). */
export function skrocId(id: string): string {
  const i = id.indexOf(':');
  return [...(i >= 0 ? id.slice(i + 1) : id)].slice(0, 8).join('');
}

function naglowekTabeli(u: Uklad): void {
  const y = u.y + WIERSZ / 2;
  u.tekst('Data', X.data, y, T_NAGLOWEK);
  u.tekst('Etap', X.etap, y, T_NAGLOWEK);
  u.tekst('Krok', X.krok, y, T_NAGLOWEK);
  u.tekst('Rodzaj', X.rodzaj, y, T_NAGLOWEK);
  u.tekst('Treść', X.tresc, y, T_NAGLOWEK);
  u.tekst('Zdjęcia', X.zdjecia, y, T_NAGLOWEK);
  u.tekst('Kto', X.kto, y, T_NAGLOWEK);
  u.y += WIERSZ + 0.5;
  u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5, 0.3);
}

const kolumna = (t: string, szer: number, rozmiar = T_MALY): string[] =>
  t === '' ? [] : zawin(t, szer, rozmiar);

function wiersz(u: Uklad, w: WpisZestawienia): void {
  const tresc = [
    ...zawin(w.tytul, SZER.tresc, T_TEKST),
    ...(w.wynik === null ? [] : [WYNIKI[w.wynik]]),
    ...(w.tresc === '' ? [] : zawin(w.tresc, SZER.tresc, T_TEKST)),
  ];
  const boczne = {
    data: [w.data],
    etap: kolumna(w.etapNazwa, SZER.etap),
    krok: kolumna(w.krokNazwa ?? '', SZER.krok),
    rodzaj: [RODZAJE[w.rodzaj]],
    zdjecia: [`${w.zdjec} zdj.`, `id: ${skrocId(w.id)}`],
    kto: kolumna(w.podpisal ?? '', SZER.kto),
  };
  const liniiBocznych = Math.max(...Object.values(boczne).map((l) => l.length));
  let od = 0;
  let pierwsza = true;
  do {
    let porcja = tresc.length - od;
    if (pierwsza && tresc.length > MAKS_LINII_BLOKU) {
      // Długa treść: wypełnij resztę strony (min. kilka linii), potem kolejne strony.
      const miesci = Math.floor((u.wolne() - 1) / WIERSZ);
      porcja = Math.min(porcja, miesci >= MIN_LINII_PORCJI ? miesci : MAKS_LINII_BLOKU);
    } else if (!pierwsza) {
      porcja = Math.min(porcja, MAKS_LINII_BLOKU);
    }
    const linii = pierwsza ? Math.max(porcja, liniiBocznych) : porcja;
    if (u.zapewnij(linii * WIERSZ + 1)) naglowekTabeli(u);
    const y0 = u.y + WIERSZ / 2;
    if (pierwsza) {
      boczne.data.forEach((l, i) => u.tekst(l, X.data, y0 + i * WIERSZ, T_MALY));
      boczne.etap.forEach((l, i) => u.tekst(l, X.etap, y0 + i * WIERSZ, T_MALY));
      boczne.krok.forEach((l, i) => u.tekst(l, X.krok, y0 + i * WIERSZ, T_MALY));
      boczne.rodzaj.forEach((l, i) => u.tekst(l, X.rodzaj, y0 + i * WIERSZ, T_MALY));
      boczne.zdjecia.forEach((l, i) => u.tekst(l, X.zdjecia, y0 + i * WIERSZ, T_MALY));
      boczne.kto.forEach((l, i) => u.tekst(l, X.kto, y0 + i * WIERSZ, T_MALY));
    }
    tresc.slice(od, od + porcja).forEach((l, i) => u.tekst(l, X.tresc, y0 + i * WIERSZ, T_TEKST));
    od += porcja;
    u.y += linii * WIERSZ + 1;
    u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5, 0.15);
    pierwsza = false;
  } while (od < tresc.length);
}

/** Strony PDF wpisów (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyWpisow(d: DaneWpisowPdf): StronaRaportu[] {
  const nazwa = d.zgodaNaDane === true && d.nazwaProjektu ? d.nazwaProjektu : null;
  const adres = d.zgodaNaDane === true && d.adres ? d.adres : null;
  const u = new Uklad(
    `Wpisy dla kierownika budowy${nazwa ? ` — ${nazwa}` : ''} · ${d.data}`,
    ZASTRZEZENIE_WPISOW,
  );
  u.nowaStrona();
  u.tekst('Wpisy dla kierownika budowy', LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (nazwa) {
    u.tekst(`Projekt: ${nazwa}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  if (adres) {
    u.tekst(`Adres: ${adres}`, LEWY, u.y + 2);
    u.y += 6;
  }
  u.tekst(
    `Data wydruku: ${d.data} · liczba wpisów: ${d.wpisy.length}${d.zakres ? ` · zakres: ${d.zakres}` : ''}`,
    LEWY,
    u.y + 2,
  );
  u.y += 6;
  akapit(u, `${ZASTRZEZENIE_WPISOW}.`);
  if (d.informacja) {
    if (d.informacja.plakietka !== null) akapit(u, d.informacja.plakietka, T_MALY);
    for (const r of d.informacja.reguly) akapit(u, `${r.nazwa}: ${r.cytat}`, T_MALY);
  }
  u.y += 2;

  if (d.wpisy.length === 0) {
    akapit(u, 'Brak wpisów w wybranym zakresie.');
  } else {
    u.zapewnij(24);
    naglowekTabeli(u);
    for (const w of d.wpisy) wiersz(u, w);
  }
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `wpisy-<projekt>-RRRR-MM-DD.pdf` (nazwa projektu tylko przy zgodzie). */
export function nazwaPlikuWpisow(
  d: Pick<DaneWpisowPdf, 'nazwaProjektu' | 'data' | 'zgodaNaDane'>,
): string {
  const nazwa = fragmentNazwyPliku(d.zgodaNaDane === true ? d.nazwaProjektu : null);
  return `wpisy-${nazwa}-${d.data}.pdf`;
}

export async function zbudujPdfWpisow(
  d: DaneWpisowPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuWpisow(d);
  return { bajty: await pdfZeStron(stronyWpisow(d), nazwaPliku, czcionki), nazwaPliku };
}
