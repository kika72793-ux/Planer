import type { Punkt } from '@/geometria/odcinki';
import {
  MARGINES,
  TABLICZKA_WYS,
  szerokoscTekstu,
  type DaneTabliczki,
  type Prymityw,
} from './eksportPdf';

/**
 * Tabliczka rysunkowa arkusza (E23-09a, UX p. 26): pas u dołu **każdej** strony PDF — projekt,
 * działka, tytuł rysunku, skala, data, „Arkusz n z m” i wersja aplikacji. Funkcja czysta:
 * prymitywy w mm papieru (y w dół), rysowane w `pdf.ts` jak reszta strony.
 */

export interface OpisArkusza {
  /** Co jest na arkuszu: „Rzut działki”, „Rzut: Parter”, „Raport zgodności”. */
  tytul: string;
  /** Skala rysunku (np. 100 → „1:100”); null — arkusz bez skali (raport). */
  skala: number | null;
  /** Numer arkusza (od 1) i liczba arkuszy w pliku. */
  numer: number;
  liczba: number;
}

const GR_RAMKA = 0.5;
const GR_PODZIAL = 0.15;
const T_POLE = 2.2;

/** Skraca tekst do szerokości `szer` (mm papieru), dopisując „…”. */
export function przytnijTekst(tekst: string, szer: number, rozmiar: number): string {
  if (szerokoscTekstu(tekst, rozmiar) <= szer) return tekst;
  let w = Array.from(tekst);
  while (w.length > 1 && szerokoscTekstu(`${w.join('')}…`, rozmiar) > szer) w = w.slice(0, -1);
  return `${w.join('').trimEnd()}…`;
}

/** Teksty sześciu pól tabliczki: wiersz 1 (projekt, działka, arkusz), wiersz 2 (rysunek, skala i data, wersja). */
export function poleTabliczki(dane: DaneTabliczki, arkusz: OpisArkusza): string[][] {
  return [
    [
      dane.nazwaProjektu ? `Projekt: ${dane.nazwaProjektu}` : 'Planer Działki',
      `Działka: ${dane.dzialka}`,
      `Arkusz ${arkusz.numer} z ${arkusz.liczba}`,
    ],
    [
      arkusz.tytul,
      `${arkusz.skala ? `Skala 1:${arkusz.skala}` : 'Bez skali'} · ${dane.data}`,
      `Wersja ${dane.wersja}`,
    ],
  ];
}

/** Prymitywy tabliczki dla strony `szerokosc` × `wysokosc` (mm papieru). */
export function prymitywyTabliczki(
  szerokosc: number,
  wysokosc: number,
  dane: DaneTabliczki,
  arkusz: OpisArkusza,
): Prymityw[] {
  const xl = MARGINES;
  const xp = szerokosc - MARGINES;
  const y0 = wysokosc - MARGINES - TABLICZKA_WYS;
  const y1 = wysokosc - MARGINES;
  const ym = (y0 + y1) / 2;
  const szer = xp - xl;
  // Kolumny: 40 % / 40 % / 20 %.
  const granice = [xl, xl + 0.4 * szer, xl + 0.8 * szer, xp];
  const wynik: Prymityw[] = [];
  const linia = (od: Punkt, d: Punkt, grubosc: number) =>
    wynik.push({ rodzaj: 'linia', od, do: d, grubosc, kreska: null });
  linia([xl, y0], [xp, y0], GR_RAMKA);
  linia([xp, y0], [xp, y1], GR_RAMKA);
  linia([xp, y1], [xl, y1], GR_RAMKA);
  linia([xl, y1], [xl, y0], GR_RAMKA);
  linia([xl, ym], [xp, ym], GR_PODZIAL);
  for (const x of [granice[1], granice[2]] as number[]) linia([x, y0], [x, y1], GR_PODZIAL);
  poleTabliczki(dane, arkusz).forEach((wiersz, w) => {
    wiersz.forEach((t, k) => {
      const x = granice[k] as number;
      const szerPola = (granice[k + 1] as number) - x - 3;
      wynik.push({
        rodzaj: 'tekst',
        tekst: przytnijTekst(t, szerPola, T_POLE),
        pozycja: [x + 1.5, y0 + (w + 0.5) * (TABLICZKA_WYS / 2)],
        rozmiar: T_POLE,
        kat: 0,
        kotwica: 'lewo',
      });
    });
  });
  return wynik;
}
