import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { utworzSiatke, type KrokSiatki, type SiatkaWysokosci } from '@/gis/nmt';
import { mmZTekstu } from '@/gis/uklad';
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

function macierzJednopoziomowa(skala: string): MacierzKafli {
  const surowa = surowaUsluga();
  const w = wczytajUslugi({
    ...surowa,
    orto: {
      ...surowa.orto,
      poziomy: [
        {
          id: 'EPSG:2180:0',
          skalaMianownik: skala,
          lewyGornyRogPolnocWschod: ['850000.0', '100000.0'],
          kafelPx: [512, 512],
          szerokoscMacierzy: 6000,
          wysokoscMacierzy: 6000,
        },
      ],
    },
  });
  if (!w.ok) throw new Error(w.blad.join('; '));
  return w.wartosc;
}

/** Jednopoziomowa macierz z niecałkowitym rozmiarem kafla (skala 1234.5678) — do rachunku ułamkowego. */
export function macierzUlamkowa(): MacierzKafli {
  return macierzJednopoziomowa('1234.5678');
}

/** Jednopoziomowa macierz z kaflem 140 000 mm × 140 000 mm (skala 976.5625 × 0,28 mm × 512 px). */
export function macierzKratowa(): MacierzKafli {
  return macierzJednopoziomowa('976.5625');
}

export const ORIGIN: readonly [number, number] = [637928125, 487123456];

// ---- teren (E11-03a) ----
export interface PrzypadekTerenu {
  nazwa: string;
  e0Mm: number;
  n0Mm: number;
  krokMm: KrokSiatki;
  kolumny: number;
  wiersze: number;
  h: (number | null)[];
  origin2180: [number, number];
  boundary: [number, number][];
  obrys: [number, number][];
  north: number;
  interwalMm: number;
  interwalWymuszony: boolean;
  zakres: { minMm: number; maxMm: number };
  sondy: { e: number; n: number; h: number | null }[];
  warstwice: {
    poziomMm: number;
    pogrubiona: boolean;
    punkty: [number, number][];
    dlugosc: number;
    otwarte: number;
    zamkniete: number;
  }[];
  roznica: {
    blad?: true;
    minMm: number;
    maxMm: number;
    roznicaMm: number;
    probek: number;
    brakujacych: number;
  };
  spadek: {
    blad?: true;
    sredniSetne: number;
    najwiekszySetne: number;
    kierunekSiatkiSetne: number | null;
    kierunekGeograficznySetne: number | null;
    kierunekNajwiekszegoSetne: number | null;
    komorek: number;
  };
  posadowienie: { blad?: true; mm: number };
}

export function przypadkiTerenu(): PrzypadekTerenu[] {
  return (jsonZRepo('tests/wzorcowe/gis.teren.json') as { przypadki: PrzypadekTerenu[] }).przypadki;
}

/** Siatka z listy wysokości (wiersze od południa; `null` = brak). */
export function siatkaZListy(
  e0Mm: number,
  n0Mm: number,
  krokMm: KrokSiatki,
  kolumny: number,
  wiersze: number,
  h: readonly (number | null)[],
): SiatkaWysokosci {
  const s = utworzSiatke({ e0Mm, n0Mm, krokMm, kolumny, wiersze });
  h.forEach((v, i) => {
    if (v !== null) {
      s.h[i] = v;
      s.brak[i] = 0;
    }
  });
  return s;
}

export function siatkaZPrzypadku(p: PrzypadekTerenu): SiatkaWysokosci {
  return siatkaZListy(p.e0Mm, p.n0Mm, p.krokMm, p.kolumny, p.wiersze, p.h);
}

/**
 * Fikstura tekstowa `nmt-*.txt` (format usługi: „x y h”, x = północ, y = wschód, −9999 = brak)
 * → siatka; wysokości z tekstu przez `mmZTekstu`.
 */
export function siatkaZTekstu(tekst: string, krokMm: KrokSiatki): SiatkaWysokosci {
  const wpisy = tekst
    .trim()
    .split(',')
    .map((t) => {
      const [x, y, h] = t.trim().split(/\s+/) as [string, string, string];
      const w = h === '-9999' ? null : mmZTekstu(h);
      if (w !== null && !w.ok) throw new Error(`zły tekst ${h}`);
      return { n: Number(x) * 1000, e: Number(y) * 1000, h: w === null ? null : w.wartosc };
    });
  const ns = [...new Set(wpisy.map((w) => w.n))].sort((a, b) => a - b);
  const es = [...new Set(wpisy.map((w) => w.e))].sort((a, b) => a - b);
  const mapa = new Map(wpisy.map((w) => [`${w.n}/${w.e}`, w.h] as const));
  const h = ns.flatMap((n) => es.map((e) => mapa.get(`${n}/${e}`) ?? null));
  return siatkaZListy(es[0] as number, ns[0] as number, krokMm, es.length, ns.length, h);
}
