import type { Koszyk, PozycjaZakupu, TrybKoszyka, WynikKoszykow } from '@/koszty/zakupy';
import type { JednostkaZakupu } from '@/koszty/materialy';
import type { Notowanie, Projekt } from '@/projekt/schemat';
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
  kwotaPdf,
  naglowekSekcji,
  pdfZeStron,
} from './kosztorysPdf';
import { fragmentNazwyPliku } from './nazwaPlikuPdf';
import { zawin } from './eksportPdf';
import type { Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF listy zakupów (E18-02e, ADR-047). Ładowany leniwie razem z `pdf.ts` (pdf-lib, Roboto) —
 * tak samo jak PDF kosztorysu, którego układacz stron i funkcje pomocnicze współdzieli. Strona
 * zestawienia (koszyki, materiały bez ceny, zastrzeżenie), potem jedna strona na koszyk sklepu
 * (dłuższy koszyk przechodzi na kolejne strony z powtórzonym nagłówkiem; wiersz nigdy nie jest
 * dzielony). Wszystkie kwoty pochodzą z `src/koszty/zakupy`; tu tylko układ.
 */

export const ZASTRZEZENIE_ZAKUPOW =
  'Ceny wpisane przez Ciebie — sprawdź w sklepie przed zakupem. Aplikacja niczego nie pobiera ' +
  'ze sklepów, a ceny mogą być nieaktualne.';

export interface DaneListyZakupowPdf {
  lista: readonly PozycjaZakupu[];
  wynik: WynikKoszykow;
  projekt: Pick<Projekt, 'costs'>;
  nazwaProjektu?: string | null;
  /** Data wydruku, RRRR-MM-DD. */
  data: string;
}

const JEDNOSTKI: Readonly<Record<JednostkaZakupu, string>> = {
  szt: 'szt.',
  opak: 'opak.',
  kg: 'kg',
  t: 't',
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  l: 'l',
  kpl: 'kpl.',
};

const ZRODLA: Readonly<Record<Notowanie['source']['kind'], string>> = {
  receipt: 'paragon',
  shelf: 'cena z półki',
  website: 'strona sklepu',
  offer: 'oferta',
  phone: 'telefon',
  other: 'inne źródło',
};

const TRYBY: Readonly<Record<TrybKoszyka, string>> = {
  'jeden-sklep': 'wszystko w jednym sklepie',
  najtaniej: 'najtaniej (podział na sklepy)',
  reczny: 'ręczny wybór sklepu',
};

const KOL = {
  pole: LEWY,
  nazwa: LEWY + 7,
  nazwaSzer: 105,
  ilosc: 160,
  cena: 205,
  wartosc: PRAWY,
};
const WYS_ZRODLA = 3.6;

/** Prawe krawędzie kolumn zestawienia koszyków. */
const SKLEP_KOL = { sklep: LEWY, pozycji: 150, dostawa: 215, razem: PRAWY };

function kontekst(d: DaneListyZakupowPdf) {
  const costs = d.projekt.costs;
  const nazwa = (mid: string) => d.lista.find((p) => p.materialId === mid)?.nazwa ?? mid;
  const jednostka = (mid: string) => {
    const p = d.lista.find((x) => x.materialId === mid);
    return p ? JEDNOSTKI[p.jednostka] : '';
  };
  const sklep = (sid: string) => costs?.shops?.find((s) => s.id === sid)?.name ?? sid;
  const notowanie = (id: string) => costs?.quotes?.find((n) => n.id === id);
  return { nazwa, jednostka, sklep, notowanie };
}

type Kontekst = ReturnType<typeof kontekst>;

/** Linia „skąd cena”: data, źródło, notatka, VAT; „może być nieaktualna”. */
function opisZrodla(n: Notowanie | undefined, nieaktualne: boolean): string {
  if (!n) return 'brak notowania';
  return [
    `notowanie z dnia ${n.date}`,
    ZRODLA[n.source.kind],
    n.source.note,
    n.includesVat ? 'cena z VAT' : 'cena netto, VAT doliczony',
    nieaktualne ? 'może być nieaktualna' : null,
  ]
    .filter((t): t is string => t !== null && t !== '')
    .join(' · ');
}

function zestawienie(u: Uklad, d: DaneListyZakupowPdf, k: Kontekst, tryb: TrybKoszyka): void {
  const w = d.wynik;
  u.nowaStrona();
  u.tekst('Lista zakupów', LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (d.nazwaProjektu) {
    u.tekst(`Projekt: ${d.nazwaProjektu}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  u.tekst(`Data wydruku: ${d.data} · tryb koszyka: ${TRYBY[tryb]}`, LEWY, u.y + 2);
  u.y += 7;
  akapit(u, ZASTRZEZENIE_ZAKUPOW);
  u.y += 2;

  naglowekSekcji(u, 'Zestawienie koszyków', 30);
  const naglowek = () => {
    const y = u.y + WIERSZ / 2;
    u.tekst('Sklep', SKLEP_KOL.sklep, y, T_MALY);
    u.prawy('Pozycji', SKLEP_KOL.pozycji, y, T_MALY);
    u.prawy('Dostawa', SKLEP_KOL.dostawa, y, T_MALY);
    u.prawy('Razem', SKLEP_KOL.razem, y, T_MALY);
    u.y += WIERSZ;
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
  };
  if (w.koszyki.length === 0) {
    akapit(u, 'Brak koszyków — dodaj ceny w sklepach i uzupełnij ilości.');
  } else {
    naglowek();
    for (const kosz of w.koszyki) {
      if (u.zapewnij(WIERSZ + 1)) naglowek();
      const y = u.y + WIERSZ / 2;
      u.tekst(k.sklep(kosz.sklepId) + (kosz.komplet ? '' : ' (niekompletny)'), LEWY, y);
      u.prawy(String(kosz.pozycje.length), SKLEP_KOL.pozycji, y);
      u.prawy(
        kosz.dostawaGr === null ? 'nieznana' : kwotaPdf(kosz.dostawaGr),
        SKLEP_KOL.dostawa,
        y,
      );
      u.prawy(kosz.suma === null ? 'nieznane' : kwotaPdf(kosz.suma), SKLEP_KOL.razem, y);
      u.y += WIERSZ;
    }
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
    if (w.sumaDoKupieniaGr !== null) {
      u.zapewnij(WIERSZ + 2);
      const y = u.y + WIERSZ / 2;
      u.tekst('Do kupienia razem', LEWY, y, T_NAGLOWEK);
      u.prawy(kwotaPdf(w.sumaDoKupieniaGr), SKLEP_KOL.razem, y, T_NAGLOWEK);
      u.y += WIERSZ + 1;
    } else if (tryb === 'jeden-sklep') {
      akapit(u, 'Każdy koszyk to cały zakup w jednym sklepie — wybierz jeden z nich.', T_MALY);
    }
  }

  const wykaz = (tytul: string, ids: readonly string[]) => {
    if (ids.length === 0) return;
    naglowekSekcji(u, tytul, 20);
    for (const id of ids) akapit(u, `• ${k.nazwa(id)}`, T_TEKST, 2);
  };
  wykaz('Materiały bez ceny — wpisz notowanie w sklepie', w.bezCeny);
  wykaz('Materiały bez wybranego sklepu', w.nieprzypisane);
  wykaz('Do uzupełnienia — brak ilości (wpisz zużycie albo ilość)', w.bezIlosci);
  wykaz('Kupione (poza koszykami)', w.kupione);
  if (w.ostrzezenia.length > 0) {
    naglowekSekcji(u, 'Uwagi', 20);
    for (const o of w.ostrzezenia) akapit(u, `• ${o}`, T_TEKST, 2);
  }
}

function stronaKoszyka(u: Uklad, kosz: Koszyk, k: Kontekst): void {
  const sklep = k.sklep(kosz.sklepId);
  const naglowek = (dalej: boolean) => {
    u.tekst(`Sklep: ${sklep}${dalej ? ' (ciąg dalszy)' : ''}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
    const y = u.y + WIERSZ / 2;
    u.tekst('Kupione', KOL.pole, y, T_MALY);
    u.tekst('Materiał', KOL.nazwa + 8, y, T_MALY);
    u.prawy('Ilość', KOL.ilosc, y, T_MALY);
    u.prawy('Cena brutto', KOL.cena, y, T_MALY);
    u.prawy('Wartość', KOL.wartosc, y, T_MALY);
    u.y += WIERSZ;
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
  };
  u.nowaStrona();
  naglowek(false);
  if (!kosz.komplet) {
    akapit(u, 'Koszyk niekompletny — część materiałów nie ma tu ceny (lista poniżej).', T_MALY);
  }
  for (const p of kosz.pozycje) {
    const nazwa = k.nazwa(p.materialId);
    const linie = zawin(nazwa, KOL.nazwaSzer, T_TEKST);
    const wys = Math.max(linie.length, 1) * WIERSZ + WYS_ZRODLA + 1;
    if (u.zapewnij(wys)) naglowek(true);
    const y0 = u.y + WIERSZ / 2;
    // Pole do odhaczenia na papierze.
    u.prostokat(KOL.pole + 1, y0 - 1.6, KOL.pole + 4.2, y0 + 1.6, null);
    linie.forEach((l, i) => u.tekst(l, KOL.nazwa + 8, y0 + i * WIERSZ));
    u.prawy(`${p.ilosc} ${k.jednostka(p.materialId)}`, KOL.ilosc, y0);
    u.prawy(kwotaPdf(p.cenaGr), KOL.cena, y0);
    u.prawy(kwotaPdf(p.wartoscGr), KOL.wartosc, y0);
    const y = u.y + Math.max(linie.length, 1) * WIERSZ;
    u.tekst(opisZrodla(k.notowanie(p.notowanieId), p.nieaktualne), KOL.nazwa + 8, y + 0.6, T_MALY);
    u.y = y + WYS_ZRODLA + 1;
    u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5);
  }
  if (kosz.brakujace.length > 0) {
    akapit(u, `Bez ceny w tym sklepie: ${kosz.brakujace.map(k.nazwa).join(', ')}.`, T_MALY);
  }
  // Podsumowanie koszyka trzymane razem (3 wiersze).
  if (u.zapewnij(3 * WIERSZ + 4)) naglowek(true);
  u.y += 1;
  const wiersz = (opis: string, wartosc: string, rozmiar = T_TEKST) => {
    const y = u.y + WIERSZ / 2;
    u.tekst(opis, KOL.cena - 40, y, rozmiar);
    u.prawy(wartosc, KOL.wartosc, y, rozmiar);
    u.y += WIERSZ;
  };
  wiersz('Pozycje', kwotaPdf(kosz.sumaPozycjiGr));
  wiersz('Dostawa', kosz.dostawaGr === null ? 'nieznana' : kwotaPdf(kosz.dostawaGr));
  u.linia(KOL.cena - 40, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
  wiersz('Razem', kosz.suma === null ? 'nieznane' : kwotaPdf(kosz.suma), T_NAGLOWEK);
}

/** Strony PDF listy zakupów (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyListyZakupow(d: DaneListyZakupowPdf): StronaRaportu[] {
  const u = new Uklad(
    `Lista zakupów${d.nazwaProjektu ? ` — ${d.nazwaProjektu}` : ''} · ${d.data}`,
    'Ceny wpisane przez użytkownika — sprawdź w sklepie przed zakupem',
  );
  const k = kontekst(d);
  zestawienie(u, d, k, d.wynik.tryb);
  for (const kosz of d.wynik.koszyki) stronaKoszyka(u, kosz, k);
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `lista-zakupow-<projekt>-RRRR-MM-DD.pdf`. */
export function nazwaPlikuListyZakupow(d: Pick<DaneListyZakupowPdf, 'nazwaProjektu' | 'data'>) {
  const nazwa = fragmentNazwyPliku(d.nazwaProjektu);
  return `lista-zakupow-${nazwa}-${d.data}.pdf`;
}

export async function zbudujPdfListyZakupow(
  d: DaneListyZakupowPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuListyZakupow(d);
  return { bajty: await pdfZeStron(stronyListyZakupow(d), nazwaPliku, czcionki), nazwaPliku };
}
