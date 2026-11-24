import fontkit from '@pdf-lib/fontkit';
import {
  PDFDocument,
  clip,
  degrees,
  endPath,
  grayscale,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib';
import { mmPapieruNaPunkty, type OpisRysunku, type Prymityw } from './eksportPdf';
import type { StronaRaportu } from './raportZgodnosci';
import { prymitywyTabliczki } from './tabliczka';

/**
 * Zamiana opisu rysunku (mm papieru) na PDF — wektorowo, bez rasteryzacji (E5-01, ADR-034).
 * Ładowany leniwie (pdf-lib + fontkit nie wchodzą do JS startowego). Czcionka Roboto (OFL)
 * w dwóch podzbiorach: łacińskim i łacińskim rozszerzonym (polskie ą ć ę ł ń ś ź ż).
 */
export interface Czcionki {
  lacinska: Uint8Array;
  rozszerzona: Uint8Array;
}

const POLSKIE = /[ąćęłńśźżĄĆĘŁŃŚŹŻ]/;

interface Odcinek {
  tekst: string;
  czcionka: PDFFont;
}

function odcinki(tekst: string, lac: PDFFont, ext: PDFFont): Odcinek[] {
  const wynik: Odcinek[] = [];
  for (const znak of tekst) {
    const czcionka = POLSKIE.test(znak) ? ext : lac;
    const ostatni = wynik[wynik.length - 1];
    if (ostatni && ostatni.czcionka === czcionka) ostatni.tekst += znak;
    else wynik.push({ tekst: znak, czcionka });
  }
  return wynik;
}

/** Rysunek na pierwszej stronie, potem opcjonalne strony raportu zgodności (E5-02). */
export async function zbudujPdf(
  opis: OpisRysunku,
  czcionki: Czcionki,
  raport: readonly StronaRaportu[] = [],
): Promise<Uint8Array> {
  // Bez dat utworzenia/modyfikacji (`updateMetadata: false`): ten sam rysunek = te same bajty — „Udostępnij”
  // daje plik identyczny z „Pobierz”, a PDF nie zdradza godziny eksportu.
  const dok = await PDFDocument.create({ updateMetadata: false });
  dok.registerFontkit(fontkit);
  dok.setTitle(opis.nazwaPliku);
  dok.setCreator('Planer Działki');
  const lac = await dok.embedFont(czcionki.lacinska, { subset: true });
  const ext = await dok.embedFont(czcionki.rozszerzona, { subset: true });
  const czarny = grayscale(0);
  // Obrazy (E11-06a): każdy JPEG osadzany raz, nawet gdy występuje w kilku prymitywach.
  const obrazy = new Map<Uint8Array, PDFImage>();
  for (const p of [...opis.prymitywy, ...raport.flatMap((s) => s.prymitywy)]) {
    if (p.rodzaj === 'obraz' && !obrazy.has(p.jpeg)) obrazy.set(p.jpeg, await dok.embedJpg(p.jpeg));
  }
  const liczba = 1 + raport.length;
  const rysujStrone = (
    szerokosc: number,
    wysokosc: number,
    prymitywy: readonly Prymityw[],
    tytul: string,
    skala: number | null,
  ) => {
    const strona: PDFPage = dok.addPage([
      mmPapieruNaPunkty(szerokosc),
      mmPapieruNaPunkty(wysokosc),
    ]);
    const wys = mmPapieruNaPunkty(wysokosc);
    /** Punkt papieru (mm, y w dół) → punkt PDF (pt, y w górę). */
    const pt = ([x, y]: readonly [number, number]) => ({
      x: mmPapieruNaPunkty(x),
      y: wys - mmPapieruNaPunkty(y),
    });

    const rysuj = (p: Prymityw) => {
      switch (p.rodzaj) {
        case 'linia':
          strona.drawLine({
            start: pt(p.od),
            end: pt(p.do),
            thickness: mmPapieruNaPunkty(p.grubosc),
            color: czarny,
            ...(p.kreska ? { dashArray: p.kreska.map(mmPapieruNaPunkty) } : {}),
          });
          return;
        case 'wielokat': {
          const [pierwszy, ...reszta] = p.punkty.map(pt);
          if (!pierwszy) return;
          // Ścieżka zamknięta: M x y L ... Z (pozycje w układzie strony, bez przesunięcia SVG).
          const sciezka = `M ${pierwszy.x} ${-pierwszy.y} ${reszta
            .map((q) => `L ${q.x} ${-q.y}`)
            .join(' ')} Z`;
          strona.drawSvgPath(sciezka, {
            x: 0,
            y: 0,
            borderWidth: mmPapieruNaPunkty(p.grubosc),
            borderColor: czarny,
            ...(p.wypelnienie === null ? {} : { color: grayscale(p.wypelnienie) }),
          });
          return;
        }
        case 'obraz': {
          const obraz = obrazy.get(p.jpeg);
          if (!obraz) return;
          const lg = pt([p.x, p.y + p.wysokosc]);
          const r = pt([p.przytnij.x, p.przytnij.y + p.przytnij.wysokosc]);
          strona.pushOperators(
            pushGraphicsState(),
            rectangle(
              r.x,
              r.y,
              mmPapieruNaPunkty(p.przytnij.szerokosc),
              mmPapieruNaPunkty(p.przytnij.wysokosc),
            ),
            clip(),
            endPath(),
          );
          strona.drawImage(obraz, {
            ...lg,
            width: mmPapieruNaPunkty(p.szerokosc),
            height: mmPapieruNaPunkty(p.wysokosc),
          });
          strona.pushOperators(popGraphicsState());
          return;
        }
        case 'okrag':
          strona.drawCircle({
            ...pt(p.srodek),
            size: mmPapieruNaPunkty(p.promien),
            borderWidth: mmPapieruNaPunkty(p.grubosc),
            borderColor: czarny,
            ...(p.wypelnienie === null ? {} : { color: grayscale(p.wypelnienie) }),
          });
          return;
        case 'tekst': {
          const rozmiar = mmPapieruNaPunkty(p.rozmiar);
          const czesci = odcinki(p.tekst, lac, ext);
          const szer = czesci.reduce(
            (s, c) => s + c.czcionka.widthOfTextAtSize(c.tekst, rozmiar),
            0,
          );
          const f = (p.kat * Math.PI) / 180;
          const [cos, sin] = [Math.cos(f), Math.sin(f)];
          // Początek linii bazowej na papierze (y w dół): kotwica, a w pionie środek wysokości liter.
          const wstecz = p.kotwica === 'srodek' ? szer / 2 : 0;
          const pionowo = (0.35 * rozmiar) / mmPapieruNaPunkty(1);
          const baza: [number, number] = [
            p.pozycja[0] - (wstecz / mmPapieruNaPunkty(1)) * cos - pionowo * sin,
            p.pozycja[1] - (wstecz / mmPapieruNaPunkty(1)) * sin + pionowo * cos,
          ];
          let przesuniecie = 0;
          for (const c of czesci) {
            const s = pt([
              baza[0] + (przesuniecie / mmPapieruNaPunkty(1)) * cos,
              baza[1] + (przesuniecie / mmPapieruNaPunkty(1)) * sin,
            ]);
            strona.drawText(c.tekst, {
              ...s,
              size: rozmiar,
              font: c.czcionka,
              color: czarny,
              rotate: degrees(-p.kat),
            });
            przesuniecie += c.czcionka.widthOfTextAtSize(c.tekst, rozmiar);
          }
          return;
        }
      }
    };
    prymitywy.forEach(rysuj);
    // Tabliczka rysunkowa na każdym arkuszu (E23-09a): numer wynika z kolejności stron w pliku.
    if (opis.tabliczka) {
      prymitywyTabliczki(szerokosc, wysokosc, opis.tabliczka, {
        tytul,
        skala,
        numer: dok.getPageCount(),
        liczba,
      }).forEach(rysuj);
    }
  };
  rysujStrone(
    opis.uklad.szerokosc,
    opis.uklad.wysokosc,
    opis.prymitywy,
    'Rzut działki',
    opis.uklad.skala,
  );
  for (const r of raport) {
    rysujStrone(
      r.szerokosc,
      r.wysokosc,
      r.prymitywy,
      r.tytul ?? 'Raport zgodności',
      r.skala ?? null,
    );
  }
  return dok.save();
}
