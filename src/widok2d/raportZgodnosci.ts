import type { PostepListy } from '@/reguly/listaKontrolna';
import type { OcenaProjektu, StatusOceny, WynikOceny } from '@/reguly/ocena';
import type { KreatorProcedury, OstrzezenieProcedury } from '@/reguly/procedury';
import type { Procedura } from '@/reguly/rodzaje';
import { formatujIntensywnosc, formatujProcent, type WynikPorownania } from '@/reguly/wskazniki';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { formatujM } from '@/wspolne/jednostki';
import { nazwaElementu, nazwaObiektu } from './zgodnosc';
import { ARKUSZE, MARGINES, TABLICZKA_WYS, zawin, type Prymityw } from './eksportPdf';

/**
 * Raport zgodności (E5-02, ADR-034): kolejne strony A4 pionowe tego samego PDF co rysunek.
 * Czysta funkcja — tylko prymitywy (mm papieru, y w dół); render przez `pdf.ts`. Gdy zestaw
 * przepisów jest niekompletny, raport mówi to na górze i niczego nie potwierdza.
 */

export interface DaneRaportu {
  projekt: Projekt;
  dataWydruku: string;
  ocena: OcenaProjektu;
  wskazniki: readonly WynikPorownania[];
  procedury: KreatorProcedury | null;
  lista: PostepListy | null;
}

export interface StronaRaportu {
  szerokosc: number;
  wysokosc: number;
  prymitywy: Prymityw[];
  /** Tytuł do tabliczki arkusza (E23-09a); brak — „Raport zgodności”. */
  tytul?: string;
  /** Skala rysunku do tabliczki; brak albo null — arkusz bez skali. */
  skala?: number | null;
}

const { szerokosc: SZER, wysokosc: WYS } = ARKUSZE.A4;
const LEWY = MARGINES + 5;
const PRAWY = SZER - MARGINES - 5;
const DOL = WYS - MARGINES - TABLICZKA_WYS - 3;
const T_NAGLOWEK = 4.2;
const T_SEKCJA = 3.2;
const T_TEKST = 2.4;
const WIERSZ = 3.6;

export const STATUS_SLOWNIE: Readonly<Record<StatusOceny, string>> = {
  spelnia: 'spełnia',
  'nie-spelnia': 'nie spełnia',
  'wymaga-sprawdzenia': 'wymaga sprawdzenia',
  'brak-danych': 'brak danych',
};

const PROCEDURA_SLOWNIE: Readonly<Record<Procedura, string>> = {
  'bez-formalnosci': 'bez formalności',
  zgloszenie: 'zgłoszenie',
  pozwolenie: 'pozwolenie na budowę',
};

const OSTRZEZENIE_SLOWNIE: Readonly<Record<OstrzezenieProcedury, string>> = {
  'nie-ustalono': 'nie ustalono — sprawdź z urzędem',
  'brak-wyboru': 'nie wybrano procedury',
  'wybor-lagodniejszy': 'wybór łagodniejszy niż proponowany',
};

const ZASTRZEZENIE =
  'Pomoc w planowaniu, nie projekt budowlany ani opinia projektanta. Wyniki zależą od ' +
  'kompletności zestawu przepisów i danych w projekcie; ostateczna ocena należy do ' +
  'projektanta i organu administracji.';

const m = (mm: number | null) => (mm === null ? '—' : `${formatujM(mm)} m`);

/** Wartość wskaźnika MPZP/WZ w jednostce wyniku. */
function wartoscWskaznika(w: WynikPorownania, v: number | undefined | null): string {
  if (v === undefined || v === null) return '—';
  switch (w.jednostka) {
    case 'setne-procenta':
      return w.klucz === 'intensywnosc' ? formatujIntensywnosc(v) : formatujProcent(v);
    case 'mm':
      return m(v);
    case 'setne-stopnia':
      return `${(v / 100).toLocaleString('pl-PL', { maximumFractionDigits: 2 })}°`;
  }
}

const NAZWA_WSKAZNIKA: Readonly<Record<WynikPorownania['klucz'], string>> = {
  zabudowa: 'Powierzchnia zabudowy',
  'biologicznie-czynna': 'Powierzchnia biologicznie czynna',
  intensywnosc: 'Intensywność zabudowy',
  wysokosc: 'Wysokość budynku',
  'kat-dachu': 'Kąt nachylenia dachu',
  'linia-zabudowy': 'Linia zabudowy',
};

/** Opis jednego wyniku reguły w jednym zdaniu (status słowem — kolor nie jest nośnikiem). */
export function opisWyniku(w: WynikOceny, obiekty?: readonly Obiekt[]): string {
  const nazwa = (id: string) => (obiekty ? nazwaObiektu(obiekty, id) : id);
  const czego = [
    w.obiektId === null ? null : nazwa(w.obiektId),
    w.obiektDrugiId ? `od ${nazwa(w.obiektDrugiId)}` : null,
    w.element !== null && obiekty ? nazwaElementu(w.obiektId, w.element) : w.element,
  ]
    .filter(Boolean)
    .join(', ');
  const wymog =
    w.wymagane === null ? '' : `; wymagane ${w.porownanie === 'min' ? '≥' : '≤'} ${m(w.wymagane)}`;
  return `[${STATUS_SLOWNIE[w.status]}] ${w.podstawa.nazwaReguly}${czego ? ` — ${czego}` : ''}: ${m(
    w.wartosc,
  )}${wymog}. Podstawa: ${w.podstawa.opis}.`;
}

/** Strony raportu (A4 pion), z łamaniem tekstu do szerokości i stron przy długich listach. */
export function stronyRaportu(d: DaneRaportu): StronaRaportu[] {
  const strony: StronaRaportu[] = [];
  let biezaca: Prymityw[] = [];
  let y = 0;
  const nowaStrona = () => {
    biezaca = [];
    strony.push({ szerokosc: SZER, wysokosc: WYS, prymitywy: biezaca });
    y = MARGINES + 8;
  };
  const tekst = (t: string, rozmiar = T_TEKST, wciecie = 0) => {
    for (const wiersz of zawin(t, PRAWY - LEWY - wciecie, rozmiar)) {
      if (y + WIERSZ > DOL) nowaStrona();
      biezaca.push({
        rodzaj: 'tekst',
        tekst: wiersz,
        pozycja: [LEWY + wciecie, y],
        rozmiar,
        kat: 0,
        kotwica: 'lewo',
      });
      y += rozmiar >= T_SEKCJA ? rozmiar * 1.6 : WIERSZ;
    }
  };
  const sekcja = (t: string) => {
    if (y + 3 * WIERSZ > DOL) nowaStrona();
    y += 2;
    tekst(t, T_SEKCJA);
    biezaca.push({
      rodzaj: 'linia',
      od: [LEWY, y - 1.5],
      do: [PRAWY, y - 1.5],
      grubosc: 0.15,
      kreska: null,
    });
    y += 1;
  };

  nowaStrona();
  const z = d.ocena.zestaw;
  tekst('Raport zgodności z przepisami', T_NAGLOWEK);
  tekst(
    `Działka: ${d.projekt.site.parcelId ?? 'numer nie podany'}. Data raportu: ${d.dataWydruku}. Dzień oceny: ${d.ocena.dzien}.`,
  );
  tekst(
    `Zestaw przepisów: ${z.id}, wersja ${z.wersja}; stan prawny na: ${z.stanPrawnyNa ?? 'nie ustalono'}.`,
  );
  if (!z.kompletny) {
    y += 1;
    tekst(
      'UWAGA: zestaw przepisów jest niekompletny — raport NIE potwierdza zgodności projektu ' +
        'z przepisami. Brakujące reguły nie zostały sprawdzone.',
      T_SEKCJA,
    );
  } else if (d.ocena.liczbaRegul === 0) {
    y += 1;
    tekst(
      `UWAGA: w dniu oceny (${d.ocena.dzien}) nie obowiązuje żadna reguła zestawu — raport NIE ` +
        'potwierdza zgodności projektu z przepisami.',
      T_SEKCJA,
    );
  }
  tekst(ZASTRZEZENIE);

  sekcja('Wyniki reguł');
  if (d.ocena.wyniki.length === 0)
    tekst(
      d.ocena.liczbaRegul === 0
        ? 'Brak wyników — żadna reguła nie została sprawdzona.'
        : 'Brak wyników — żadna z obowiązujących reguł nie dotyczy obiektów projektu.',
    );
  for (const w of d.ocena.wyniki) {
    tekst(opisWyniku(w, d.projekt.objects));
    if (w.nadpisanie)
      tekst(
        `Próg nadpisany: ${w.nadpisanie.zrodlo} (z reguły ${m(w.nadpisanie.pierwotna)}).`,
        T_TEKST,
        4,
      );
    tekst(`„${w.podstawa.cytat}”`, T_TEKST, 4);
  }
  for (const b of d.ocena.bledyNadpisan) tekst(`Nie zastosowano nadpisania: ${b}`);

  sekcja('Wskaźniki z planu miejscowego / decyzji WZ');
  const zPlanem = d.wskazniki.filter((w) => w.min !== undefined || w.max !== undefined);
  if (zPlanem.length === 0) tekst('Brak wartości z MPZP / WZ w projekcie.');
  for (const w of d.wskazniki) {
    const prog = [
      w.min !== undefined ? `min ${wartoscWskaznika(w, w.min)}` : null,
      w.max !== undefined ? `max ${wartoscWskaznika(w, w.max)}` : null,
    ]
      .filter(Boolean)
      .join(', ');
    const bok = w.klucz === 'linia-zabudowy' && w.bok !== undefined ? ` (bok ${w.bok + 1})` : '';
    tekst(
      `[${STATUS_SLOWNIE[w.status]}] ${NAZWA_WSKAZNIKA[w.klucz]}${bok}: ${wartoscWskaznika(
        w,
        w.wartosc,
      )}${prog ? `; plan: ${prog}` : ''}.`,
    );
  }

  sekcja('Procedury obiektów');
  if (!d.procedury || d.procedury.obiekty.length === 0)
    tekst('Brak obiektów wymagających procedury.');
  else {
    if (d.procedury.liczbaRegul === 0)
      tekst('Zestaw reguł procedur jest pusty — procedury nie zostały ustalone.');
    for (const p of d.procedury.obiekty) {
      const prop = p.proponowana ? PROCEDURA_SLOWNIE[p.proponowana] : 'nie ustalono';
      const wyb = p.wybrana ? PROCEDURA_SLOWNIE[p.wybrana] : '—';
      const ostr = p.ostrzezenia.map((o) => OSTRZEZENIE_SLOWNIE[o]).join('; ');
      tekst(
        `${nazwaObiektu(d.projekt.objects, p.obiektId)}: proponowana ${prop}${p.wymagaSprawdzenia ? ' (wymaga sprawdzenia)' : ''}; wybrana ${wyb}${
          ostr ? `. Uwagi: ${ostr}` : ''
        }${p.podstawa ? `. Podstawa: ${p.podstawa.opis}` : ''}.`,
      );
    }
    for (const l of d.procedury.liczniki)
      tekst(
        `Liczba obiektów (${l.typy.join(', ')}): ${l.liczba} z dopuszczalnych ${l.limit}${l.spelnia ? '' : ' — przekroczona'}.`,
      );
  }

  sekcja('Lista kontrolna');
  if (!d.lista) tekst('Brak listy kontrolnej.');
  else {
    tekst(`Postęp: ${d.lista.zrobione} z ${d.lista.wszystkie}.`);
    for (const k of d.lista.kroki) tekst(`${k.zrobiony ? '[x]' : '[ ]'} ${k.nazwa}`, T_TEKST, 2);
  }

  strony.forEach((s, i) =>
    s.prymitywy.push({
      rodzaj: 'tekst',
      tekst: `Raport zgodności — strona ${i + 1} z ${strony.length}`,
      pozycja: [SZER / 2, WYS - MARGINES],
      rozmiar: 2,
      kat: 0,
      kotwica: 'srodek',
    }),
  );
  return strony;
}
