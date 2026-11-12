import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { wczytajUslugi, type MacierzKafli } from '@/gis/uslugi';

const KORZEN = fileURLToPath(new URL('../../../', import.meta.url));

/** Odczyt pliku JSON z repozytorium (ścieżka od korzenia). */
export function jsonZRepo(sciezka: string): unknown {
  return JSON.parse(readFileSync(KORZEN + sciezka, 'utf8')) as unknown;
}

export function surowaUsluga(): {
  wersja: number;
  zweryfikowane: boolean;
  orto: { poziomy: Record<string, unknown>[] } & Record<string, unknown>;
} {
  return jsonZRepo('dane/gis/uslugi.json') as ReturnType<typeof surowaUsluga>;
}

/** Macierz kafli z `dane/gis/uslugi.json` (po walidacji). */
export function macierzZDanych(): MacierzKafli {
  const w = wczytajUslugi(surowaUsluga());
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
}

/** Jednopoziomowa macierz z niecałkowitym rozmiarem kafla (skala 1234.5678) — do rachunku ułamkowego. */
export function macierzUlamkowa(): MacierzKafli {
  const surowa = surowaUsluga();
  const w = wczytajUslugi({
    ...surowa,
    orto: {
      ...surowa.orto,
      poziomy: [
        {
          id: 'EPSG:2180:0',
          skalaMianownik: '1234.5678',
          lewyGornyRogPolnocWschod: ['950000.0', '50000.0'],
          kafelPx: [256, 256],
          szerokoscMacierzy: 20000,
          wysokoscMacierzy: 20000,
        },
      ],
    },
  });
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
}

export const ORIGIN: readonly [number, number] = [637928125, 487123456];
