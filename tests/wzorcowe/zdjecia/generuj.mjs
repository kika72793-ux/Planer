// Generator syntetycznych zdjęć do testów aparatu (E20-04a). Bez bibliotek i bez prawdziwych danych:
// szary JPEG (baseline, jeden składnik, same współczynniki DC) o dowolnych wymiarach, z segmentem
// APP1 „Exif” — orientacja EXIF i FIKCYJNE współrzędne GPS (11°11'11" N, 22°22'22" E) oraz opis
// z ciągiem „GPS”. Zdjęcie ma jasny pas po lewej i ciemny po prawej; górny lewy róg (po obrocie
// zgodnym z EXIF) jest czarny. Uruchomienie: `node tests/wzorcowe/zdjecia/generuj.mjs [katalog]`.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const OPIS_GPS = 'FIKCYJNE GPS 11.1864 N 22.3728 E';

// Standardowa tablica Huffmana DC (luminancja): kody kategorii 0–11.
const DC_DLUGOSCI = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_KODY = [
  [0b00, 2],
  [0b010, 3],
  [0b011, 3],
  [0b100, 3],
  [0b101, 3],
  [0b110, 3],
  [0b1110, 4],
  [0b11110, 5],
  [0b111110, 6],
  [0b1111110, 7],
  [0b11111110, 8],
  [0b111111110, 9],
];

const u16 = (n) => [(n >> 8) & 255, n & 255];
const segment = (znacznik, dane) => [0xff, znacznik, ...u16(dane.length + 2), ...dane];

/** Segment APP1 z TIFF-em (little endian): orientacja, opis i podkatalog GPS. */
function exif(orientacja) {
  const bajty = [];
  const l16 = (n) => bajty.push(n & 255, (n >> 8) & 255);
  const l32 = (n) => bajty.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255);
  const opis = [...Buffer.from(`${OPIS_GPS}\0`, 'latin1')];
  const ifd0 = 8;
  const opisPrzesuniecie = ifd0 + 2 + 3 * 12 + 4;
  const gpsPrzesuniecie = opisPrzesuniecie + opis.length + (opis.length % 2);
  const wymiaryGps = gpsPrzesuniecie + 2 + 4 * 12 + 4;
  bajty.push(0x49, 0x49, 42, 0);
  l32(ifd0);
  l16(3);
  // Wpis IFD: znacznik, typ, liczba wartości i cztery bajty wartości (albo przesunięcie).
  const wpis = (tag, typ, ile, wartosc) => {
    l16(tag);
    l16(typ);
    l32(ile);
    bajty.push(...wartosc);
  };
  const w32 = (n) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255];
  // 0x010E ImageDescription (ASCII), 0x0112 Orientation (SHORT), 0x8825 GPSInfo (LONG).
  wpis(0x010e, 2, opis.length, w32(opisPrzesuniecie));
  wpis(0x0112, 3, 1, [orientacja, 0, 0, 0]);
  wpis(0x8825, 4, 1, w32(gpsPrzesuniecie));
  l32(0);
  bajty.push(...opis);
  if (opis.length % 2) bajty.push(0);
  l16(4);
  wpis(1, 2, 2, [78, 0, 0, 0]); // GPSLatitudeRef „N”
  wpis(2, 5, 3, w32(wymiaryGps));
  wpis(3, 2, 2, [69, 0, 0, 0]); // GPSLongitudeRef „E”
  wpis(4, 5, 3, w32(wymiaryGps + 24));
  l32(0);
  // Szerokość 11°11'11", długość 22°22'22" — trzy ułamki (licznik, mianownik 1) na współrzędną.
  for (const x of [11, 11, 11, 22, 22, 22]) {
    l32(x);
    l32(1);
  }
  return segment(0xe1, [...Buffer.from('Exif\0\0', 'latin1'), ...bajty]);
}

/** Zapisuje bity z wypychaniem bajtów 0xFF (0xFF 0x00), jak wymaga JPEG. */
function zapisBitow() {
  const dane = [];
  let bufor = 0;
  let ile = 0;
  return {
    bity(wartosc, dlugosc) {
      for (let i = dlugosc - 1; i >= 0; i--) {
        bufor = (bufor << 1) | ((wartosc >> i) & 1);
        if (++ile === 8) {
          dane.push(bufor);
          if (bufor === 0xff) dane.push(0);
          bufor = 0;
          ile = 0;
        }
      }
    },
    koniec() {
      while (ile !== 0) this.bity(1, 1);
      return dane;
    },
  };
}

/**
 * Szary JPEG `szerokosc` × `wysokosc` px (wymiary zapisane w SOF, bez obrotu) z orientacją EXIF
 * `orientacja` (1–8) i fikcyjnym GPS-em; `Buffer`.
 */
export function zrobJpeg({ szerokosc, wysokosc, orientacja = 1 }) {
  const kolumny = Math.ceil(szerokosc / 8);
  const wiersze = Math.ceil(wysokosc / 8);
  const wyjscie = zapisBitow();
  let poprzedni = 0;
  for (let r = 0; r < wiersze; r++) {
    for (let k = 0; k < kolumny; k++) {
      // Poziom DC (średnia − 128): lewa połowa jasna, prawa ciemna, lewy górny róg czarny.
      let poziom = k < kolumny / 2 ? 100 : -60;
      if (r < wiersze / 10 && k < kolumny / 10) poziom = -128;
      const roznica = poziom - poprzedni;
      poprzedni = poziom;
      const kategoria = roznica === 0 ? 0 : Math.floor(Math.log2(Math.abs(roznica))) + 1;
      const [kod, dlugosc] = DC_KODY[kategoria];
      wyjscie.bity(kod, dlugosc);
      if (kategoria > 0)
        wyjscie.bity(roznica >= 0 ? roznica : roznica + (1 << kategoria) - 1, kategoria);
      wyjscie.bity(0, 1); // koniec bloku (jedyny kod tablicy AC)
    }
  }
  return Buffer.from([
    0xff,
    0xd8,
    ...exif(orientacja),
    ...segment(0xdb, [0, ...new Array(64).fill(8)]),
    ...segment(0xc0, [8, ...u16(wysokosc), ...u16(szerokosc), 1, 1, 0x11, 0]),
    ...segment(0xc4, [0x00, ...DC_DLUGOSCI, ...Array.from({ length: 12 }, (_, i) => i)]),
    ...segment(0xc4, [0x10, 1, ...new Array(15).fill(0), 0x00]),
    ...segment(0xda, [1, 1, 0x00, 0, 63, 0]),
    ...wyjscie.koniec(),
    0xff,
    0xd9,
  ]);
}

/** Plik z nagłówkiem HEIC, którego przeglądarka nie zdekoduje (bez żadnych danych obrazu). */
export function zrobHeic() {
  return Buffer.concat([
    Buffer.from([0, 0, 0, 24]),
    Buffer.from('ftypheic', 'latin1'),
    Buffer.alloc(12),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const katalog = process.argv[2] ?? fileURLToPath(new URL('./wyniki/', import.meta.url));
  mkdirSync(katalog, { recursive: true });
  writeFileSync(
    `${katalog}/orientacja6-4000x3000.jpg`,
    zrobJpeg({ szerokosc: 4000, wysokosc: 3000, orientacja: 6 }),
  );
  writeFileSync(
    `${katalog}/duze-8000x6000.jpg`,
    zrobJpeg({ szerokosc: 8000, wysokosc: 6000, orientacja: 1 }),
  );
  writeFileSync(`${katalog}/niedekodowalne.heic`, zrobHeic());
}
