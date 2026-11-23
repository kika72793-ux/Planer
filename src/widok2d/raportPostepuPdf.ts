import type { GaleriaEtapu, Zdjecie } from '@/budowa/model3dWCzasie';
import { postepCalosci, postepEtapu, type Postep, type WidokList } from '@/budowa/postepList';
import type { Budzet } from '@/koszty/budzet';
import type { KompletnoscTranszy, WierszHRF } from '@/koszty/finanse';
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
  kwotaPdf,
  naglowekSekcji,
  pdfZeStron,
} from './kosztorysPdf';
import type { Czcionki } from './pdf';
import type { StronaRaportu } from './raportZgodnosci';

/**
 * PDF „Raport postępu” (E22-08c, ADR-051). Ładowany leniwie razem z `pdf.ts`; nie wchodzi do JS
 * startowego. Moduł jest czysty: zdjęcia to bajty JPEG podane przez wywołującego (zmniejszone
 * miniatury) — niczego nie pobiera ani nie przeskalowuje. Postęp liczy `src/budowa/postepList`,
 * kwoty i transze `src/koszty`; tu tylko układ. Wersja „dla rodziny” nie zawiera żadnych kwot.
 */

/** Własna kopia (nie import z `listyPdf`) — raport nie ciągnie reszty listy do startu. */
const procentPostepu = (p: Postep): string =>
  `${p.zrobione} z ${p.obowiazujace} zrobione${p.procent === null ? '' : ` (${p.procent} %)`}${
    p.pominiete > 0 ? `, nie dotyczy: ${p.pominiete}` : ''
  }`;

export const ZASTRZEZENIE_RAPORTU_POSTEPU =
  'Raport informacyjny — nie jest protokołem odbioru i nie zastępuje dokumentów wymaganych przez bank';

/** Najwięcej zdjęć w raporcie; dalsze są pomijane (z adnotacją). */
export const MAKS_ZDJEC_RAPORTU = 24;
/** Największa miniatura (bajty); większa zastępowana jest ramką — raport pozostaje lekki. */
export const MAKS_BAJTOW_ZDJECIA = 100_000;

export type WersjaRaportuPostepu = 'dla-rodziny' | 'dla-banku';

export interface EtapRaportu {
  id: string;
  nazwa: string;
}

export interface DaneRaportuPostepuPdf {
  wersja: WersjaRaportuPostepu;
  /** Etapy w kolejności indeksu. */
  etapy: readonly EtapRaportu[];
  widok: WidokList;
  /** Etapy, których zdjęcia „przed/po” trafiają do raportu (w tej kolejności). */
  etapyZeZdjeciami?: readonly string[];
  /** Galeria etapu (`galeriaEtapu`), po id etapu. */
  galerie?: Readonly<Record<string, GaleriaEtapu>>;
  /** Bajty JPEG miniatur po id zdjęcia; brak wpisu — ramka „zdjęcie na innym urządzeniu”. */
  zdjecia?: ReadonlyMap<string, Uint8Array>;
  /** Tylko „dla banku”: budżet (plan i wydatki wg etapów). */
  budzet?: Budzet | null;
  /** Tylko „dla banku”: transze z `harmonogramRzeczowoFinansowy` i ich kompletność (gdy są). */
  transze?: readonly { wiersz: WierszHRF; kompletnosc?: KompletnoscTranszy | null }[];
  /** Nazwa projektu i adres — w raporcie i nazwie pliku tylko przy `zgodaNaDane`. */
  nazwaProjektu?: string | null;
  adres?: string | null;
  zgodaNaDane?: boolean;
  /** Data wydruku, RRRR-MM-DD. */
  data: string;
}

const NAZWY_WERSJI: Readonly<Record<WersjaRaportuPostepu, string>> = {
  'dla-rodziny': 'dla rodziny',
  'dla-banku': 'dla banku',
};

/** Wymiary JPEG (px) z nagłówka SOF; `null` — to nie jest czytelny JPEG. */
export function wymiaryJpeg(b: Uint8Array): { szer: number; wys: number } | null {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1] as number;
    if (m === 0xff) {
      i++;
      continue;
    }
    const dl = ((b[i + 2] as number) << 8) | (b[i + 3] as number);
    const sof = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (sof) {
      if (i + 9 > b.length) return null;
      const wys = ((b[i + 5] as number) << 8) | (b[i + 6] as number);
      const szer = ((b[i + 7] as number) << 8) | (b[i + 8] as number);
      return szer > 0 && wys > 0 ? { szer, wys } : null;
    }
    if (m === 0xd9 || m === 0xda || dl < 2) return null;
    i += 2 + dl;
  }
  return null;
}

const KB = { etap: LEWY, plan: 150, wydatki: 185, odch: 220 };
const KT = { nazwa: LEWY, kwota: 130, wydano: 165, roznica: 200, data: 205, braki: 205 };
const PASEK = { x: 130, szer: 80 };

const KOM_SZER = 44;
const KOM_WYS = 37;
const MINI_SZER = 40;
const MINI_WYS = 30;

function pasek(u: Uklad, y: number, zrobione: number, obowiazujace: number): void {
  const x1 = PASEK.x + PASEK.szer;
  u.prostokat(PASEK.x, y - 1.4, x1, y + 1.4, null);
  if (obowiazujace > 0 && zrobione > 0) {
    const w = (PASEK.szer * Math.min(zrobione, obowiazujace)) / obowiazujace;
    u.prostokat(PASEK.x, y - 1.4, PASEK.x + w, y + 1.4, 0.45);
  }
}

function stronaTytulowa(u: Uklad, d: DaneRaportuPostepuPdf, nazwa: string | null): void {
  u.nowaStrona();
  u.tekst('Raport postępu budowy', LEWY, u.y + 4, T_TYTUL);
  u.y += 10;
  if (nazwa) {
    u.tekst(`Projekt: ${nazwa}`, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
  }
  if (d.zgodaNaDane === true && d.adres) {
    u.tekst(`Adres: ${d.adres}`, LEWY, u.y + 2);
    u.y += 6;
  }
  u.tekst(`Data wydruku: ${d.data} · wersja: ${NAZWY_WERSJI[d.wersja]}`, LEWY, u.y + 2);
  u.y += 7;
  akapit(u, `${ZASTRZEZENIE_RAPORTU_POSTEPU}.`);
  u.y += 2;
  u.tekst(`Postęp całości: ${procentPostepu(postepCalosci(d.widok))}`, LEWY, u.y + 2, T_NAGLOWEK);
  u.y += 8;
}

function sekcjaEtapow(u: Uklad, d: DaneRaportuPostepuPdf): void {
  naglowekSekcji(u, 'Postęp etapów', 30);
  for (const e of d.etapy) {
    const p = postepEtapu(d.widok, e.id);
    if (p.obowiazujace === 0 && p.pominiete === 0) continue;
    u.zapewnij(WIERSZ + 2);
    const y = u.y + WIERSZ / 2;
    u.tekst(e.nazwa, LEWY, y);
    pasek(u, y, p.zrobione, p.obowiazujace);
    u.tekst(procentPostepu(p), PASEK.x + PASEK.szer + 3, y, T_MALY);
    u.y += WIERSZ + 0.5;
  }
}

/** Zdjęcia przypisane do kolejnych komórek: w ramach limitu `MAKS_ZDJEC_RAPORTU`. */
interface KomorkaZdjecia {
  zdjecie: Zdjecie;
  bajty: Uint8Array | null;
}

function rzadZdjec(u: Uklad, tytul: string, komorki: readonly KomorkaZdjecia[]): void {
  u.zapewnij(KOM_WYS + 8);
  u.tekst(tytul, LEWY, u.y + 2, T_TEKST);
  u.y += WIERSZ + 0.5;
  const wRzedzie = Math.max(1, Math.floor((PRAWY - LEWY) / KOM_SZER));
  for (let i = 0; i < komorki.length; i += wRzedzie) {
    u.zapewnij(KOM_WYS + 1);
    komorki.slice(i, i + wRzedzie).forEach((k, j) => {
      const x = LEWY + j * KOM_SZER;
      const y = u.y;
      const wym = k.bajty && k.bajty.length <= MAKS_BAJTOW_ZDJECIA ? wymiaryJpeg(k.bajty) : null;
      if (k.bajty && wym) {
        // Wpisanie w ramkę miniatury z zachowaniem proporcji, wyśrodkowane.
        const skala = Math.min(MINI_SZER / wym.szer, MINI_WYS / wym.wys);
        const sz = wym.szer * skala;
        const wy = wym.wys * skala;
        const xo = x + (MINI_SZER - sz) / 2;
        const yo = y + (MINI_WYS - wy) / 2;
        u.dodaj({
          rodzaj: 'obraz',
          jpeg: k.bajty,
          x: xo,
          y: yo,
          szerokosc: sz,
          wysokosc: wy,
          przytnij: { x: xo, y: yo, szerokosc: sz, wysokosc: wy },
        });
      } else {
        u.prostokat(x, y, x + MINI_SZER, y + MINI_WYS, null);
        const opis = k.bajty ? 'zdjęcie za duże lub nieczytelne' : 'zdjęcie na innym urządzeniu';
        zawin(opis, MINI_SZER - 4, T_MALY).forEach((l, n) =>
          u.tekst(l, x + 2, y + 6 + n * 3.2, T_MALY),
        );
      }
      u.tekst(k.zdjecie.data ?? 'bez daty', x, y + MINI_WYS + 3, T_MALY);
    });
    u.y += KOM_WYS;
  }
}

function sekcjaZdjec(u: Uklad, d: DaneRaportuPostepuPdf): void {
  const galerie = d.galerie ?? {};
  const wybrane = (d.etapyZeZdjeciami ?? []).filter((id) => galerie[id] !== undefined);
  let zostalo = MAKS_ZDJEC_RAPORTU;
  let pominiete = 0;
  const bloki: { nazwa: string; przed: KomorkaZdjecia[]; po: KomorkaZdjecia[] }[] = [];
  for (const id of wybrane) {
    const g = galerie[id] as GaleriaEtapu;
    const wez = (lista: readonly Zdjecie[]): KomorkaZdjecia[] => {
      const wynik: KomorkaZdjecia[] = [];
      for (const z of lista) {
        if (zostalo === 0) {
          pominiete++;
          continue;
        }
        zostalo--;
        wynik.push({ zdjecie: z, bajty: d.zdjecia?.get(z.id) ?? null });
      }
      return wynik;
    };
    const przed = wez(g.przed);
    const po = wez(g.po);
    bloki.push({ nazwa: d.etapy.find((e) => e.id === id)?.nazwa ?? id, przed, po });
  }
  if (bloki.length === 0) return;
  naglowekSekcji(u, 'Zdjęcia przed i po', KOM_WYS + 20);
  for (const b of bloki) {
    u.zapewnij(KOM_WYS + 16);
    u.tekst(b.nazwa, LEWY, u.y + 2, T_NAGLOWEK);
    u.y += 6;
    if (b.przed.length === 0 && b.po.length === 0) {
      akapit(u, 'Brak zdjęć dla tego etapu.', T_MALY);
      continue;
    }
    if (b.przed.length > 0) rzadZdjec(u, 'Przed zakryciem / odbiorem', b.przed);
    if (b.po.length > 0) rzadZdjec(u, 'Po', b.po);
  }
  if (pominiete > 0) {
    akapit(u, `Pominięto ${pominiete} zdjęć ponad limit ${MAKS_ZDJEC_RAPORTU} na raport.`, T_MALY);
  }
}

function sekcjaBudzetu(u: Uklad, d: DaneRaportuPostepuPdf): void {
  const b = d.budzet;
  if (!b || b.etapy.length === 0) return;
  naglowekSekcji(u, 'Wydatki i plan wg etapów', 30);
  const naglowek = () => {
    const y = u.y + WIERSZ / 2;
    u.tekst('Etap', KB.etap, y, T_MALY);
    u.prawy('Plan', KB.plan, y, T_MALY);
    u.prawy('Wydatki', KB.wydatki, y, T_MALY);
    u.prawy('Odchylenie', KB.odch, y, T_MALY);
    u.y += WIERSZ;
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
  };
  naglowek();
  for (const e of b.etapy) {
    if (u.zapewnij(WIERSZ + 1)) naglowek();
    const y = u.y + WIERSZ / 2;
    u.tekst(d.etapy.find((x) => x.id === e.etap)?.nazwa ?? e.etap, KB.etap, y);
    u.prawy(e.plan === null ? 'brak planu' : kwotaPdf(e.plan.kwotaGr), KB.plan, y);
    u.prawy(kwotaPdf(e.wydatkiGr), KB.wydatki, y);
    u.prawy(e.odchylenieGr === null ? '—' : kwotaPdf(e.odchylenieGr), KB.odch, y);
    u.y += WIERSZ;
  }
  u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
  u.y += 1;
  u.zapewnij(WIERSZ + 2);
  const y = u.y + WIERSZ / 2;
  u.tekst('RAZEM', KB.etap, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.planGr), KB.plan, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.wydatkiGr), KB.wydatki, y, T_NAGLOWEK);
  u.prawy(kwotaPdf(b.razem.odchylenieGr), KB.odch, y, T_NAGLOWEK);
  u.y += WIERSZ + 2;
  akapit(
    u,
    'Odchylenie = wydatki − plan; wartość dodatnia oznacza przekroczenie planu. Wydatki w brutto, zwroty odejmowane.',
    T_MALY,
  );
}

function opisBrakow(k: KompletnoscTranszy): string {
  if (k.komplet) return 'komplet dowodów';
  const b = k.brakuje;
  const czesci = [
    b.faktury > 0 ? `faktur: ${b.faktury}` : null,
    b.zdjecia > 0 ? `zdjęć: ${b.zdjecia}` : null,
    b.wpisy > 0 ? `wpisów: ${b.wpisy}` : null,
    b.punkty.length > 0 ? `punktów list: ${b.punkty.length}` : null,
    k.usuniete.length > 0 ? `usuniętych dowodów: ${k.usuniete.length}` : null,
  ].filter((t): t is string => t !== null);
  return `brakuje — ${czesci.join(', ')}`;
}

function sekcjaTransz(u: Uklad, d: DaneRaportuPostepuPdf): void {
  const t = d.transze ?? [];
  if (t.length === 0) return;
  naglowekSekcji(u, 'Transze i braki', 30);
  const naglowek = () => {
    const y = u.y + WIERSZ / 2;
    u.tekst('Transza', KT.nazwa, y, T_MALY);
    u.prawy('Kwota', KT.kwota, y, T_MALY);
    u.prawy('Wydano do dnia', KT.wydano, y, T_MALY);
    u.prawy('Różnica', KT.roznica, y, T_MALY);
    u.tekst('Termin planu / braki', KT.data, y, T_MALY);
    u.y += WIERSZ;
    u.linia(LEWY, u.y, PRAWY, u.y, 0.3);
    u.y += 1;
  };
  naglowek();
  for (const { wiersz: w, kompletnosc } of t) {
    const nazwa = zawin(w.nazwa, KT.kwota - LEWY - 30, T_TEKST);
    const opis = zawin(
      [w.dataPlanu ?? 'bez daty', kompletnosc ? opisBrakow(kompletnosc) : null]
        .filter((x): x is string => x !== null)
        .join(' · '),
      PRAWY - KT.braki,
      T_MALY,
    );
    const linii = Math.max(nazwa.length, opis.length, 1);
    if (u.zapewnij(linii * WIERSZ + 1)) naglowek();
    const y = u.y + WIERSZ / 2;
    nazwa.forEach((l, i) => u.tekst(l, KT.nazwa, y + i * WIERSZ));
    u.prawy(kwotaPdf(w.kwotaGr), KT.kwota, y);
    u.prawy(kwotaPdf(w.wydatkiDoDniaGr), KT.wydano, y);
    u.prawy(kwotaPdf(w.roznicaGr), KT.roznica, y);
    opis.forEach((l, i) => u.tekst(l, KT.braki, y + i * WIERSZ, T_MALY));
    u.y += linii * WIERSZ + 1;
    u.linia(LEWY, u.y - 0.5, PRAWY, u.y - 0.5);
  }
}

/** Strony PDF raportu postępu (A4 poziomo) — czysty opis, bez pdf-lib. */
export function stronyRaportuPostepu(d: DaneRaportuPostepuPdf): StronaRaportu[] {
  const nazwa = d.zgodaNaDane === true && d.nazwaProjektu ? d.nazwaProjektu : null;
  const u = new Uklad(
    `Raport postępu budowy${nazwa ? ` — ${nazwa}` : ''} · ${d.data}`,
    'Raport informacyjny — nie jest protokołem odbioru i nie zastępuje dokumentów wymaganych przez bank',
  );
  stronaTytulowa(u, d, nazwa);
  sekcjaEtapow(u, d);
  sekcjaZdjec(u, d);
  if (d.wersja === 'dla-banku') {
    sekcjaBudzetu(u, d);
    sekcjaTransz(u, d);
  }
  u.stopki();
  return u.strony;
}

/** Nazwa pliku: `raport-postepu-<wersja>-<projekt>-RRRR-MM-DD.pdf` (nazwa tylko przy zgodzie). */
export function nazwaPlikuRaportuPostepu(
  d: Pick<DaneRaportuPostepuPdf, 'wersja' | 'nazwaProjektu' | 'data' | 'zgodaNaDane'>,
): string {
  const nazwa = fragmentNazwyPliku(d.zgodaNaDane === true ? d.nazwaProjektu : null);
  return `raport-postepu-${d.wersja}-${nazwa}-${d.data}.pdf`;
}

export async function zbudujPdfRaportuPostepu(
  d: DaneRaportuPostepuPdf,
  czcionki: Czcionki,
): Promise<{ bajty: Uint8Array; nazwaPliku: string }> {
  const nazwaPliku = nazwaPlikuRaportuPostepu(d);
  return { bajty: await pdfZeStron(stronyRaportuPostepu(d), nazwaPliku, czcionki), nazwaPliku };
}
