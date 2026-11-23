import { iloscCsv } from '@/koszty/csv';
import type { Budzet, StanBudzetuEtapu } from '@/koszty/budzet';
import type { JednostkaCennika } from '@/koszty/jednostki';
import type { Kosztorys, PozycjaKosztorysu, PochodzenieCeny } from '@/koszty/kosztorys';
import { formatujKwote } from '@/koszty/kwoty';
import { MARGINES, zawin, type OpisRysunku, type Prymityw } from './eksportPdf';
import { fragmentNazwyPliku } from './nazwaPlikuPdf';
import { odmien, POZYCJE, zLiczba } from '@/wspolne/liczebniki';
import { zbudujPdf, type Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF kosztorysu (E17-05b, ADR-042, decyzja tymczasowa: osobny plik, nie sekcja raportu
 * zgodności). Ładowany leniwie razem z `pdf.ts` (pdf-lib, fontkit, Roboto). Moduł buduje strony
 * jako prymitywy w mm papieru (A4 poziomo, y w dół) — to samo, co raport zgodności — a
 * `zbudujPdf` zamienia je na PDF. Wszystkie kwoty i sumy pochodzą z `src/koszty`; tu tylko układ.
 */

/** Zastrzeżenie na stronie tytułowej i w stopce. */
export const ZASTRZEZENIE =
  'Szacunek poglądowy — pomoc w planowaniu, nie oferta, nie kosztorys inwestorski ani opinia ' +
  'wykonawcy. Ceny i stawki VAT należy zweryfikować przed decyzją.';

export interface DaneKosztorysuPdf {
  kosztorys: Kosztorys;
  /** Budżet vs wydatki; `null` albo bez etapów — sekcja pomijana. */
  budzet?: Budzet | null;
  /** Nazwy etapów wg id (z `proces.json`); bez nich w tabeli jest id etapu. */
  nazwyEtapow?: Readonly<Record<string, string>>;
  /** Nazwa projektu lub numer działki (tytuł i nazwa pliku). */
  nazwaProjektu?: string | null;
  /** Data wydruku, RRRR-MM-DD. */
  data: string;
}

export const A4_SZER = 297;
export const A4_WYS = 210;
export const LEWY = MARGINES + 5;
export const PRAWY = A4_SZER - MARGINES - 5;
export const T_TYTUL = 6;
export const T_NAGLOWEK = 3.4;
export const T_TEKST = 2.6;
export const T_MALY = 2.1;
export const WIERSZ = 4.2;
const DOL = A4_WYS - MARGINES - 8;
const GORA = MARGINES + 6;
const GR = 0.15;

/** Prawe krawędzie kolumn liczbowych tabeli pozycji (mm papieru). */
const KOL = {
  nazwa: LEWY,
  nazwaSzer: 92,
  ilosc: 135,
  cena: 167,
  netto: 201,
  vat: 232,
  brutto: 264,
};

const JEDNOSTKI: Readonly<Record<JednostkaCennika, string>> = {
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  szt: 'szt.',
  kpl: 'kpl.',
};

const POCHODZENIE: Readonly<Record<PochodzenieCeny, string>> = {
  uzytkownik: 'cena użytkownika',
  'cennik-region': 'cennik, region',
  'cennik-pl': 'cennik, cała Polska',
};

export const BEZ_NBSP = (t: string) => t.replaceAll(' ', ' ');
/** Kwota do wydruku: spacje zwykłe (pewne w czcionce i w wyszukiwaniu tekstu). */
export const kwotaPdf = (gr: number | bigint): string => BEZ_NBSP(formatujKwote(gr));

/** Odchylenie w punktach bazowych → „+1,23 %” / „-0,50 %”. */
const procent = (bp: number): string =>
  `${bp < 0 ? '-' : '+'}${Math.floor(Math.abs(bp) / 100)},${String(Math.abs(bp) % 100).padStart(2, '0')} %`;

const NAZWY_STAWEK = (bp: number | null): string =>
  bp === null
    ? 'brak'
    : `${Math.floor(bp / 100)}${bp % 100 ? `,${String(bp % 100).padStart(2, '0')}` : ''} %`;

/** Szerokość liczby/kwoty (mm papieru) z zapasem — do wyrównania do prawej. */
function szerokoscLiczby(t: string, rozmiar: number): number {
  let w = 0;
  for (const z of t) {
    w += /\d/.test(z)
      ? 0.58
      : z === ' '
        ? 0.28
        : z === ',' || z === '.'
          ? 0.27
          : z === 'z'
            ? 0.5
            : z === 'ł'
              ? 0.3
              : 0.6;
  }
  return w * rozmiar;
}

const szerokoscTekstu = (t: string, rozmiar: number): number =>
  [...t].reduce((s, z) => s + (/[MWmw@%]/.test(z) ? 0.95 : z !== z.toLowerCase() ? 0.75 : 0.6), 0) *
  rozmiar;

/** Układacz stron: bieżąca strona, pozycja pionowa, nagłówek strony (powtarzany) i przenoszenie. */
export class Uklad {
  readonly strony: StronaRaportu[] = [];
  private biezaca: Prymityw[] = [];
  y = 0;
  constructor(
    private readonly naglowekStrony: string,
    private readonly tekstStopki = 'Szacunek poglądowy — nie oferta ani kosztorys inwestorski',
  ) {}

  nowaStrona(): void {
    this.biezaca = [];
    this.strony.push({ szerokosc: A4_SZER, wysokosc: A4_WYS, prymitywy: this.biezaca });
    this.y = GORA;
    this.tekst(this.naglowekStrony, LEWY, MARGINES + 1, T_MALY);
    this.linia(LEWY, MARGINES + 3, PRAWY, MARGINES + 3);
  }

  /** Zapewnia `h` mm wolnego miejsca; inaczej nowa strona. Zwraca true, gdy przeniesiono. */
  zapewnij(h: number): boolean {
    if (this.strony.length === 0 || this.y + h > DOL) {
      this.nowaStrona();
      return true;
    }
    return false;
  }

  /** Wolne miejsce pionowe (mm) na bieżącej stronie; bez strony — 0. */
  wolne(): number {
    return this.strony.length === 0 ? 0 : Math.max(0, DOL - this.y);
  }

  tekst(t: string, x: number, y: number, rozmiar = T_TEKST): void {
    this.biezaca.push({
      rodzaj: 'tekst',
      tekst: BEZ_NBSP(t),
      pozycja: [x, y],
      rozmiar,
      kat: 0,
      kotwica: 'lewo',
    });
  }

  /** Dowolny prymityw na bieżącej stronie (np. obraz). */
  dodaj(p: Prymityw): void {
    this.biezaca.push(p);
  }

  /** Liczba wyrównana do prawej krawędzi `xPrawa`. */
  prawy(t: string, xPrawa: number, y: number, rozmiar = T_TEKST): void {
    const tt = BEZ_NBSP(t);
    this.tekst(tt, xPrawa - szerokoscLiczby(tt, rozmiar), y, rozmiar);
  }

  linia(x0: number, y0: number, x1: number, y1: number, grubosc = GR): void {
    this.biezaca.push({ rodzaj: 'linia', od: [x0, y0], do: [x1, y1], grubosc, kreska: null });
  }

  prostokat(x0: number, y0: number, x1: number, y1: number, wypelnienie: number | null): void {
    this.biezaca.push({
      rodzaj: 'wielokat',
      punkty: [
        [x0, y0],
        [x1, y0],
        [x1, y1],
        [x0, y1],
      ],
      grubosc: GR,
      wypelnienie,
    });
  }

  /** Stopki z numeracją „Strona i z n” (po zbudowaniu wszystkich stron). */
  stopki(): void {
    const n = this.strony.length;
    this.strony.forEach((s, i) => {
      s.prymitywy.push({
        rodzaj: 'tekst',
        tekst: `Strona ${i + 1} z ${n}`,
        pozycja: [PRAWY - 24, A4_WYS - MARGINES + 1],
        rozmiar: T_MALY,
        kat: 0,
        kotwica: 'lewo',
      });
      s.prymitywy.push({
        rodzaj: 'tekst',
        tekst: this.tekstStopki,
        pozycja: [LEWY, A4_WYS - MARGINES + 1],
        rozmiar: T_MALY,
        kat: 0,
        kotwica: 'lewo',
      });
    });
  }
}

/** Plakietka „przykładowa” obok tekstu (ramka + napis); zwraca x za plakietką. */
export function plakietka(u: Uklad, x: number, y: number, napis: string): number {
  const szer = szerokoscTekstu(napis, T_MALY) + 2;
  u.prostokat(x, y - 1.6, x + szer, y + 1.6, 0.85);
  u.tekst(napis, x + 1, y, T_MALY);
  return x + szer + 1.5;
}

const etap = (id: string, d: DaneKosztorysuPdf) => d.nazwyEtapow?.[id] ?? id;

/** Jedna pozycja: wiersz główny (nazwa zawinięta, kwoty) i wiersz źródła ceny z plakietką. */
function wierszPozycji(u: Uklad, p: PozycjaKosztorysu, naglowekTabeli: () => void): void {
  const linie = zawin(p.nazwa, KOL.nazwaSzer, T_TEKST);
  const maZrodlo = p.cena !== null;
  const wysokosc = Math.max(linie.length, 1) * WIERSZ + (maZrodlo ? 3.6 : 0) + 1;
  if (u.zapewnij(wysokosc)) naglowekTabeli();
  const y0 = u.y + WIERSZ / 2;
  linie.forEach((l, i) => u.tekst(l, KOL.nazwa, y0 + i * WIERSZ));
  u.prawy(`${iloscCsv(p.ilosc, p.jednostka)} ${JEDNOSTKI[p.jednostka]}`, KOL.ilosc, y0);
  u.prawy(p.cena === null ? 'brak ceny' : kwotaPdf(p.cena.kwotaGr), KOL.cena, y0);
  u.prawy(kwotaPdf(p.nettoGr), KOL.netto, y0);
  u.prawy(kwotaPdf(p.vatGr), KOL.vat, y0);
  u.prawy(kwotaPdf(p.bruttoGr), KOL.brutto, y0);
  u.prawy(NAZWY_STAWEK(p.stawka.bp), PRAWY, y0);
  let y = u.y + Math.max(linie.length, 1) * WIERSZ;
  if (p.cena !== null) {
    const c = p.cena;
    let x = KOL.nazwa;
    if (c.rodzajZrodla === 'poglądowa') x = plakietka(u, x, y + 0.6, 'cena przykładowa');
    const opis = [
      POCHODZENIE[c.pochodzenie],
      c.data === '' ? null : c.data,
      c.zawieraVat ? 'cena z VAT' : 'cena netto',
      c.zrodlo,
    ]
      .filter((t): t is string => t !== null && t !== '')
      .join(' · ');
    u.tekst(opis, x, y + 0.6, T_MALY);
    y += 3.6;
  }
  u.y = y + 1;
  u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5);
}

function naglowekKolumn(u: Uklad): void {
  const y = u.y + WIERSZ / 2;
  u.tekst('Pozycja', KOL.nazwa, y, T_MALY);
  u.prawy('Ilość', KOL.ilosc, y, T_MALY);
  u.prawy('Cena jedn.', KOL.cena, y, T_MALY);
  u.prawy('Netto', KOL.netto, y, T_MALY);
  u.prawy('VAT', KOL.vat, y, T_MALY);
  u.prawy('Brutto', KOL.brutto, y, T_MALY);
  u.prawy('Stawka', PRAWY, y, T_MALY);
  u.y += WIERSZ;
  u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
}

function wierszSum(
  u: Uklad,
  opis: string,
  s: { nettoGr: number; vatGr: number; bruttoGr: number },
  rozmiar = T_TEKST,
): void {
  u.zapewnij(WIERSZ + 2);
  const y = u.y + WIERSZ / 2;
  u.tekst(opis, KOL.nazwa, y, rozmiar);
  u.prawy(kwotaPdf(s.nettoGr), KOL.netto, y, rozmiar);
  u.prawy(kwotaPdf(s.vatGr), KOL.vat, y, rozmiar);
  u.prawy(kwotaPdf(s.bruttoGr), KOL.brutto, y, rozmiar);
  u.y += WIERSZ + 1;
  u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5, 0.3);
}

export function akapit(u: Uklad, t: string, rozmiar = T_TEKST, wciecie = 0): void {
  for (const l of zawin(t, PRAWY - LEWY - wciecie, rozmiar)) {
    u.zapewnij(WIERSZ);
    u.tekst(l, LEWY + wciecie, u.y + WIERSZ / 2, rozmiar);
    u.y += WIERSZ;
  }
}

export function naglowekSekcji(u: Uklad, t: string, wymagane = 20): void {
  u.zapewnij(wymagane);
  u.y += 2;
  u.tekst(t, LEWY, u.y + 2, T_NAGLOWEK);
  u.y += 7;
}

function stronaTytulowa(u: Uklad, d: DaneKosztorysuPdf): void {
  const k = d.kosztorys;
  u.nowaStrona();
  u.tekst('Kosztorys uproszczony', LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (d.nazwaProjektu) {
    u.tekst(`Projekt: ${d.nazwaProjektu}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  u.tekst(`Data wydruku: ${d.data}`, LEWY, u.y + 2);
  u.y += 7;
  akapit(u, ZASTRZEZENIE);
  u.y += 2;

  const przykladowe = k.pozycje.filter((p) => p.cena?.rodzajZrodla === 'poglądowa').length;
  if (przykladowe > 0) {
    const x = plakietka(u, LEWY, u.y + 2, 'ceny przykładowe');
    u.tekst(
      `${zLiczba(przykladowe, POZYCJE)} ${odmien(przykladowe, ['ma', 'mają', 'ma'])} cenę przykładową — sprawdź ją lub wpisz własną.`,
      x,
      u.y + 2,
    );
    u.y += 6;
  }
  if (k.niepelny) {
    const x = plakietka(u, LEWY, u.y + 2, 'niepełny');
    const brak = [
      k.bezCeny.length > 0 ? `${zLiczba(k.bezCeny.length, POZYCJE)} bez ceny` : null,
      k.bezStawki.length > 0
        ? `${zLiczba(k.bezStawki.length, POZYCJE)} bez stawki VAT (w netto)`
        : null,
    ].filter((t): t is string => t !== null);
    u.tekst(`Kosztorys niepełny: ${brak.join(', ')}. Sumy są zaniżone.`, x, u.y + 2);
    u.y += 6;
  }

  naglowekSekcji(u, 'Podsumowanie według etapów', 30);
  const y = u.y + WIERSZ / 2;
  u.tekst('Etap', KOL.nazwa, y, T_MALY);
  u.prawy('Pozycji', KOL.ilosc, y, T_MALY);
  u.prawy('Netto', KOL.netto, y, T_MALY);
  u.prawy('VAT', KOL.vat, y, T_MALY);
  u.prawy('Brutto', KOL.brutto, y, T_MALY);
  u.y += WIERSZ;
  u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
  for (const e of k.etapy) {
    u.zapewnij(WIERSZ + 1);
    const yy = u.y + WIERSZ / 2;
    u.tekst(etap(e.etap, d), KOL.nazwa, yy);
    u.prawy(String(e.pozycji), KOL.ilosc, yy);
    u.prawy(kwotaPdf(e.nettoGr), KOL.netto, yy);
    u.prawy(kwotaPdf(e.vatGr), KOL.vat, yy);
    u.prawy(kwotaPdf(e.bruttoGr), KOL.brutto, yy);
    u.y += WIERSZ;
  }
  u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
  wierszSum(u, 'RAZEM', k.razem, T_NAGLOWEK);
}

function tabeleEtapow(u: Uklad, d: DaneKosztorysuPdf): void {
  const k = d.kosztorys;
  for (const e of k.etapy) {
    const pozycje = k.pozycje.filter((p) => p.etap === e.etap);
    if (pozycje.length === 0) continue;
    const tytul = `Etap: ${etap(e.etap, d)}`;
    const naglowek = () => {
      // Nagłówek sekcji i kolumn (po przeniesieniu: „ciąg dalszy”).
      u.tekst(`${tytul} (ciąg dalszy)`, LEWY, u.y + 2, T_NAGLOWEK);
      u.y += 6;
      naglowekKolumn(u);
    };
    u.zapewnij(6 + WIERSZ + 1 + 12);
    u.y += 2;
    u.tekst(tytul, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
    naglowekKolumn(u);
    for (const p of pozycje) wierszPozycji(u, p, naglowek);
    wierszSum(u, `Razem — ${etap(e.etap, d)}`, e);
  }
  u.zapewnij(WIERSZ + 12);
  u.y += 2;
  wierszSum(u, 'RAZEM (wszystkie etapy)', k.razem, T_NAGLOWEK);
}

const KB = { etap: LEWY, plan: 150, wydatki: 185, odch: 220, proc: 250 };

function sekcjaBudzetu(u: Uklad, d: DaneKosztorysuPdf): void {
  const b = d.budzet;
  if (!b || b.etapy.length === 0) return;
  naglowekSekcji(u, 'Budżet i wydatki', 30);
  const naglowek = () => {
    const y = u.y + WIERSZ / 2;
    u.tekst('Etap', KB.etap, y, T_MALY);
    u.prawy('Plan', KB.plan, y, T_MALY);
    u.prawy('Wydatki', KB.wydatki, y, T_MALY);
    u.prawy('Odchylenie', KB.odch, y, T_MALY);
    u.prawy('% planu', KB.proc, y, T_MALY);
    u.y += WIERSZ;
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
  };
  naglowek();
  const wiersz = (e: StanBudzetuEtapu) => {
    if (u.zapewnij(WIERSZ + 1)) naglowek();
    const y = u.y + WIERSZ / 2;
    u.tekst(etap(e.etap, d) + (e.plan?.zrodlo === 'reczny' ? ' (plan ręczny)' : ''), KB.etap, y);
    u.prawy(e.plan === null ? 'brak planu' : kwotaPdf(e.plan.kwotaGr), KB.plan, y);
    u.prawy(kwotaPdf(e.wydatkiGr), KB.wydatki, y);
    u.prawy(e.odchylenieGr === null ? '—' : kwotaPdf(e.odchylenieGr), KB.odch, y);
    u.prawy(e.odchylenieBp === null ? '—' : procent(e.odchylenieBp), KB.proc, y);
    u.y += WIERSZ;
  };
  b.etapy.forEach(wiersz);
  u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
  u.zapewnij(WIERSZ + 2);
  const y = u.y + WIERSZ / 2;
  u.tekst('RAZEM', KB.etap, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.planGr), KB.plan, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.wydatkiGr), KB.wydatki, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.odchylenieGr), KB.odch, y, T_NAGLOWEK);
  u.prawy(
    b.razem.odchylenieBp === null ? '—' : procent(b.razem.odchylenieBp),
    KB.proc,
    y,
    T_NAGLOWEK,
  );
  u.y += WIERSZ + 2;
  akapit(
    u,
    'Odchylenie = wydatki − plan; wartość dodatnia oznacza przekroczenie planu. Wydatki w brutto, zwroty odejmowane.' +
      (b.razem.niepelny ? ' Część wydatków netto bez znanej stawki VAT liczono jak brutto.' : ''),
    T_MALY,
  );
}

function sekcjaBrakow(u: Uklad, d: DaneKosztorysuPdf): void {
  const k = d.kosztorys;
  const nazwa = (klucz: string) => k.pozycje.find((p) => p.klucz === klucz)?.nazwa ?? klucz;
  const lista = (tytul: string, klucze: readonly string[]) => {
    if (klucze.length === 0) return;
    naglowekSekcji(u, tytul, 20);
    for (const klucz of klucze) {
      const p = k.pozycje.find((x) => x.klucz === klucz);
      akapit(u, `• ${nazwa(klucz)}${p ? ` (${etap(p.etap, d)})` : ''}`, T_TEKST, 2);
    }
  };
  lista('Pozycje bez ceny — wpisz swoją cenę', k.bezCeny);
  lista('Pozycje bez stawki VAT — liczone w netto', k.bezStawki);
}

function sekcjaZrodel(u: Uklad, d: DaneKosztorysuPdf): void {
  const grupy = new Map<string, { opis: string; przykladowa: boolean; ile: number }>();
  for (const p of d.kosztorys.pozycje) {
    const c = p.cena;
    if (!c) continue;
    const opis = [POCHODZENIE[c.pochodzenie], c.zrodlo, c.data === '' ? null : `z dnia ${c.data}`]
      .filter((t): t is string => t !== null && t !== '')
      .join(', ');
    const przykladowa = c.rodzajZrodla === 'poglądowa';
    const klucz = `${opis}|${przykladowa}`;
    const g = grupy.get(klucz) ?? { opis, przykladowa, ile: 0 };
    g.ile++;
    grupy.set(klucz, g);
  }
  if (grupy.size === 0) return;
  naglowekSekcji(u, 'Źródła cen', 20);
  for (const g of grupy.values()) {
    akapit(
      u,
      `• ${g.opis} — ${g.ile} poz.${g.przykladowa ? ' (cena przykładowa)' : ''}`,
      T_TEKST,
      2,
    );
  }
  if (d.kosztorys.ostrzezenia.length > 0) {
    naglowekSekcji(u, 'Uwagi', 20);
    for (const o of d.kosztorys.ostrzezenia) akapit(u, `• ${o}`, T_TEKST, 2);
  }
}

/** Strony PDF kosztorysu (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyKosztorysu(d: DaneKosztorysuPdf): StronaRaportu[] {
  const u = new Uklad(
    `Kosztorys uproszczony${d.nazwaProjektu ? ` — ${d.nazwaProjektu}` : ''} · ${d.data}`,
  );
  stronaTytulowa(u, d);
  u.nowaStrona();
  tabeleEtapow(u, d);
  sekcjaBudzetu(u, d);
  sekcjaBrakow(u, d);
  sekcjaZrodel(u, d);
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `kosztorys-<projekt>-RRRR-MM-DD.pdf`. */
export function nazwaPlikuKosztorysu(d: Pick<DaneKosztorysuPdf, 'nazwaProjektu' | 'data'>): string {
  const nazwa = fragmentNazwyPliku(d.nazwaProjektu);
  return `kosztorys-${nazwa}-${d.data}.pdf`;
}

/** PDF z gotowych stron (A4 poziomo): pierwsza strona jako „rysunek”, reszta jak strony raportu. */
export async function pdfZeStron(
  strony: readonly StronaRaportu[],
  nazwaPliku: string,
  czcionki: Czcionki,
): Promise<Uint8Array> {
  const [pierwsza, ...reszta] = strony;
  const opis: OpisRysunku = {
    uklad: {
      skala: 100,
      arkusz: 'A4',
      orientacja: 'pozioma',
      szerokosc: A4_SZER,
      wysokosc: A4_WYS,
    },
    prymitywy: pierwsza?.prymitywy ?? [],
    nazwaPliku,
    uwagi: [],
  };
  return zbudujPdf(opis, czcionki, reszta);
}

/** PDF kosztorysu. */
export async function zbudujPdfKosztorysu(
  d: DaneKosztorysuPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuKosztorysu(d);
  return { bajty: await pdfZeStron(stronyKosztorysu(d), nazwaPliku, czcionki), nazwaPliku };
}
