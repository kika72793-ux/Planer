import { z } from 'zod';
import { opiszBledy } from '@/projekt/schemat';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { mmZTekstu } from './uklad';

/**
 * Dane usług GUGiK (E11-01a, ADR-045): macierz kafli WMTS EPSG:2180 (`dane/gis/uslugi.json`)
 * i teksty źródeł (`dane/gis/zrodla.json`). Capabilities nie są czytane w działaniu aplikacji —
 * macierz to dane sprawdzane testem względem fikstury (skrypt `kafle-licz.py`), a po E11-08
 * względem prawdziwej. Dane wstrzykuje `src/app` (JSON ładowany leniwie); tu tylko walidacja.
 *
 * Oś: `TopLeftCorner` w WMTS dla EPSG:2180 to **północ, wschód** — pole `lewyGornyRogPolnocWschod`.
 */

/**
 * Obwiednia Polski w PL-1992 (mm) z zapasem (północ 130–800 km, wschód 140–860 km; prawdziwa macierz sięga E ≈ 867 km, N ≥ 128 km) — macierz musi ją
 * pokrywać (wykrywa zamianę osi `TopLeftCorner`; prawdziwa macierz GUGiK: północ 850 000, wschód 100 000 m).
 */
export const OBWIEDNIA_POLSKI_MM = {
  minWschod: 140_000_000,
  maxWschod: 860_000_000,
  minPolnoc: 130_000_000,
  maxPolnoc: 800_000_000,
} as const;

/** Rozmiar piksela wg OGC WMTS: 0,28 mm (`ScaleDenominator` × 0,28 mm = mm terenu na piksel). */
const PIKSEL_OGC_SETNE_MM = 28n; // 0,28 mm = 28/100

const dziesietny = (maksUlamek: number) =>
  z
    .string()
    .regex(new RegExp(`^\\d{1,9}(\\.\\d{1,${maksUlamek}})?$`), 'Oczekiwano liczby dziesiętnej.');
const wspolrzedna = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,3})?$/, 'Oczekiwano liczby dziesiętnej (≤ 3 miejsca).');
const rozmiarPx = z.int().min(64).max(2048);

export const PoziomSchemat = z.strictObject({
  id: z.string().regex(/^EPSG:2180:\d{1,2}$/),
  skalaMianownik: dziesietny(8),
  /** Kolejność jak w capabilities: **północ, wschód** (EPSG:2180, oś 1 = północ). */
  lewyGornyRogPolnocWschod: z.tuple([wspolrzedna, wspolrzedna]),
  kafelPx: z.tuple([rozmiarPx, rozmiarPx]),
  szerokoscMacierzy: z.int().min(1).max(10_000_000),
  wysokoscMacierzy: z.int().min(1).max(10_000_000),
});

/** Proweniencja danych: kiedy i z jakiego adresu (https) pobrano capabilities. */
const ProwenienciaSchemat = z.strictObject({
  dostep: z.iso.date(),
  url: z.url({ protocol: /^https$/ }),
});

export const UslugiSchemat = z
  .strictObject({
    wersja: z.literal(1),
    /** `true` tylko po porównaniu z prawdziwymi capabilities (E11-08) — wymaga `zrodlo`. */
    zweryfikowane: z.boolean(),
    zrodlo: ProwenienciaSchemat.optional(),
    orto: z.strictObject({
      warstwa: z.string().min(1),
      format: z.enum(['image/jpeg', 'image/png']),
      macierz: z.literal('EPSG:2180'),
      poziomy: z.array(PoziomSchemat).min(1).max(30),
    }),
  })
  .refine((u) => !u.zweryfikowane || u.zrodlo !== undefined, {
    message: 'Dane zweryfikowane muszą mieć proweniencję (zrodlo: data dostępu i adres https).',
    path: ['zrodlo'],
  });

const adresHttps = z.url({ protocol: /^https$/ });
const dataIso = z.iso.date();

const ZrodloSchemat = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
    usluga: z.string().min(1),
    /** Tekst do wyświetlenia; `{dataPobrania}` — miejsce na datę pobrania. */
    atrybucja: z.string().includes('{dataPobrania}'),
    urlWarunkow: z.array(adresHttps).min(1),
    /** Data, kiedy sprawdzono warunki (ADR-044). */
    dostep: dataIso,
    zweryfikowane: z.boolean(),
    cytaty: z.array(z.string().min(1)).optional(),
    uwagi: z.string().min(1).optional(),
    wymagaAtrybucji: z.boolean().nullable(),
    doUzupelnienia: z.array(z.string().min(1)),
  })
  .refine((z) => !z.zweryfikowane || (z.cytaty?.length ?? 0) > 0, {
    message: 'Źródło zweryfikowane musi mieć cytat ze źródła.',
    path: ['cytaty'],
  });

/** Teksty `dane/gis/zrodla.json` (E11-07; schemat formalny: E11-01a). */
export const ZrodlaSchemat = z
  .strictObject({
    wersja: z.string().min(1),
    opis: z.string().min(1),
    dostep: dataIso,
    zrodla: z.array(ZrodloSchemat).min(1),
    zastrzezeniaPdf: z.strictObject({
      rysunek: z.string().min(1),
      granicaUldk: z.string().min(1),
      terenOrientacyjny: z.string().min(1),
    }),
  })
  .refine((d) => new Set(d.zrodla.map((x) => x.id)).size === d.zrodla.length, {
    message: 'Identyfikatory źródeł muszą być unikalne.',
    path: ['zrodla'],
  });

export type ZrodloGis = z.infer<typeof ZrodloSchemat>;
export type ZrodlaGis = z.infer<typeof ZrodlaSchemat>;

/** Poziom macierzy po walidacji: wszystko do rachunku na liczbach całkowitych (BigInt). */
export interface PoziomKafli {
  readonly id: string;
  /** Mm terenu na piksel (liczba widoku — do wyboru poziomu, nie do danych). */
  readonly mmNaPx: number;
  /** Lewy górny róg macierzy w mm: wschód. */
  readonly lewyWschodMm: number;
  /** Lewy górny róg macierzy w mm: północ. */
  readonly gornyPolnocMm: number;
  readonly kafelPx: readonly [number, number];
  readonly szerokoscMacierzy: number;
  readonly wysokoscMacierzy: number;
  /** Szerokość i wysokość kafla w mm jako ułamek `licznik / mianownik` (dokładnie). */
  readonly szerokoscKaflaMm: { readonly licznik: bigint; readonly mianownik: bigint };
  readonly wysokoscKaflaMm: { readonly licznik: bigint; readonly mianownik: bigint };
}

export interface MacierzKafli {
  readonly warstwa: string;
  readonly format: 'image/jpeg' | 'image/png';
  readonly zweryfikowane: boolean;
  /** Proweniencja (data dostępu, adres capabilities). */
  readonly zrodlo?: { readonly dostep: string; readonly url: string };
  /** Od najgrubszego (0) do najdokładniejszego; indeks = numer poziomu. */
  readonly poziomy: readonly PoziomKafli[];
}

/** Zamiana ułamka BigInt na liczbę widoku: część całkowita dokładnie, reszta zmiennoprzecinkowo. */
export function naLiczbe(licznik: bigint, mianownik: bigint): number {
  return Number(licznik / mianownik) + Number(licznik % mianownik) / Number(mianownik);
}

/** Poziom z danych po schemacie → liczby do rachunku (BigInt). */
export function poziomZDanych(p: z.infer<typeof PoziomSchemat>): Wynik<PoziomKafli, string> {
  const kropka = p.skalaMianownik.indexOf('.');
  const miejsca = kropka === -1 ? 0 : p.skalaMianownik.length - kropka - 1;
  const mianownik = 100n * 10n ** BigInt(miejsca);
  const skala = BigInt(p.skalaMianownik.replace('.', ''));
  const polnoc = mmZTekstu(p.lewyGornyRogPolnocWschod[0]);
  const wschod = mmZTekstu(p.lewyGornyRogPolnocWschod[1]);
  if (!polnoc.ok || !wschod.ok) return porazka(`Poziom ${p.id}: niepoprawny róg macierzy.`);
  return sukces({
    id: p.id,
    mmNaPx: naLiczbe(skala * PIKSEL_OGC_SETNE_MM, mianownik),
    lewyWschodMm: wschod.wartosc,
    gornyPolnocMm: polnoc.wartosc,
    kafelPx: p.kafelPx,
    szerokoscMacierzy: p.szerokoscMacierzy,
    wysokoscMacierzy: p.wysokoscMacierzy,
    szerokoscKaflaMm: { licznik: skala * PIKSEL_OGC_SETNE_MM * BigInt(p.kafelPx[0]), mianownik },
    wysokoscKaflaMm: { licznik: skala * PIKSEL_OGC_SETNE_MM * BigInt(p.kafelPx[1]), mianownik },
  });
}

/** Sprawdza spójność macierzy: numeracja, malejąca skala, pokrycie Polski (pułapka osi). */
function sprawdzPoziomy(poziomy: readonly PoziomKafli[]): string[] {
  const bledy: string[] = [];
  let poprzedni = Number.POSITIVE_INFINITY;
  poziomy.forEach((p, i) => {
    if (p.id !== `EPSG:2180:${i}`)
      bledy.push(`Poziom ${i}: oczekiwano identyfikatora EPSG:2180:${i}, jest ${p.id}.`);
    if (!(poprzedni > p.mmNaPx)) {
      bledy.push(`Poziom ${i}: skala musi maleć (od najgrubszego do najdokładniejszego).`);
    }
    poprzedni = p.mmNaPx;
    const ob = OBWIEDNIA_POLSKI_MM;
    const wschodDo =
      p.lewyWschodMm +
      naLiczbe(
        p.szerokoscKaflaMm.licznik * BigInt(p.szerokoscMacierzy),
        p.szerokoscKaflaMm.mianownik,
      );
    const polnocOd =
      p.gornyPolnocMm -
      naLiczbe(p.wysokoscKaflaMm.licznik * BigInt(p.wysokoscMacierzy), p.wysokoscKaflaMm.mianownik);
    if (
      p.lewyWschodMm > ob.minWschod ||
      wschodDo < ob.maxWschod ||
      p.gornyPolnocMm < ob.maxPolnoc ||
      polnocOd > ob.minPolnoc
    ) {
      bledy.push(
        `Poziom ${i}: macierz nie pokrywa Polski — sprawdź kolejność TopLeftCorner (północ, wschód).`,
      );
    }
  });
  return bledy;
}

/** Waliduje `dane/gis/uslugi.json` i zamienia na macierz kafli do rachunku. */
export function wczytajUslugi(dane: unknown): Wynik<MacierzKafli, string[]> {
  const p = UslugiSchemat.safeParse(dane);
  if (!p.success) return porazka(opiszBledy(p.error));
  const poziomy: PoziomKafli[] = [];
  for (const poziom of p.data.orto.poziomy) {
    const w = poziomZDanych(poziom);
    if (!w.ok) return porazka([w.blad]);
    poziomy.push(w.wartosc);
  }
  const bledy = sprawdzPoziomy(poziomy);
  if (bledy.length > 0) return porazka(bledy);
  return sukces({
    warstwa: p.data.orto.warstwa,
    format: p.data.orto.format,
    zweryfikowane: p.data.zweryfikowane,
    ...(p.data.zrodlo ? { zrodlo: p.data.zrodlo } : {}),
    poziomy,
  });
}

/** Waliduje `dane/gis/zrodla.json`. */
export function wczytajZrodla(dane: unknown): Wynik<ZrodlaGis, string[]> {
  const p = ZrodlaSchemat.safeParse(dane);
  return p.success ? sukces(p.data) : porazka(opiszBledy(p.error));
}

/** Źródło po `id` (przez `Map` — klucze z danych nie sięgają do prototypu). */
export function zrodloPoId(zrodla: ZrodlaGis, id: string): ZrodloGis | undefined {
  return new Map(zrodla.zrodla.map((z) => [z.id, z] as const)).get(id);
}
