import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import {
  BLAD_ZA_DUZO_KAFLI,
  kafleObszaru,
  polozenieKafla,
  poziomDlaRozdzielczosci,
  type Kafel,
  type PolozenieKafla,
} from './kafle';
import { obszarPobrania, type DzialkaGis, type Obszar2180Mm } from './uklad';
import type { MacierzKafli, PoziomKafli } from './uslugi';

/**
 * Mozaika zdjęcia (E11-02a, ADR-045): plan złożenia kafli ortofotomapy w jeden obraz pod rzutem
 * działki — sama geometria. Rysowanie robi widok (przez wstrzyknięte „płótno”); warstwa nie zna DOM.
 * Brakujący kafel to luka w planie, nie błąd całości. Wyniki w pikselach i mm lokalnych to liczby
 * widoku, nie dane projektu.
 */

export type CelMozaiki = 'roboczy' | 'przeglad';

/** Poziom roboczy: ≤ 250 mm/px dla obszaru + 20 m; przeglądowy: ≈ 1 m/px dla obszaru + 100 m. */
export const CELE_MOZAIKI: Readonly<
  Record<CelMozaiki, { maksMmNaPx: number; marginesMm: number }>
> = {
  roboczy: { maksMmNaPx: 250, marginesMm: 20_000 },
  przeglad: { maksMmNaPx: 1000, marginesMm: 100_000 },
};
export const MAKS_BOK_MOZAIKI_PX = 4096;

export interface KafelMozaiki {
  readonly kafel: Kafel;
  /** Lewy górny róg kafla w pikselach mozaiki. */
  readonly xPx: number;
  readonly yPx: number;
  /** Kafla nie ma (nie pobrano) — luka. */
  readonly luka: boolean;
}

export interface PlanMozaiki {
  readonly cel: CelMozaiki;
  readonly poziom: number;
  readonly mmNaPx: number;
  /** Rozmiar kafla w pikselach. */
  readonly kafelPx: readonly [number, number];
  readonly obszar: Obszar2180Mm;
  readonly kafle: readonly KafelMozaiki[];
  readonly szerokoscPx: number;
  readonly wysokoscPx: number;
  /** Prostokąt mozaiki w mm lokalnych działki: lewy górny róg (`yMm` = północna krawędź) i rozmiar. */
  readonly prostokat: {
    readonly xMm: number;
    readonly yMm: number;
    readonly szerokoscMm: number;
    readonly wysokoscMm: number;
  };
  readonly liczbaLuk: number;
  readonly ostrzezenia: readonly string[];
}

const klucz = (k: Pick<Kafel, 'wiersz' | 'kolumna'>): string => `${k.wiersz}/${k.kolumna}`;

/**
 * Plan mozaiki dla działki. Poziom: najgrubszy spełniający rozdzielczość celu; gdy mozaika
 * przekroczyłaby 4096 px na bok albo limit kafli — poziom niżej, z ostrzeżeniem. `brakujace` —
 * kafle, których nie udało się pobrać (luki).
 */
export function planMozaiki(
  site: DzialkaGis,
  cel: CelMozaiki,
  macierz: MacierzKafli,
  brakujace: readonly Pick<Kafel, 'wiersz' | 'kolumna'>[] = [],
): Wynik<PlanMozaiki> {
  const { maksMmNaPx, marginesMm } = CELE_MOZAIKI[cel];
  const obszar = obszarPobrania(site, marginesMm);
  if (!obszar.ok) return obszar;
  // rozdzielczości celów to stałe dodatnie — `poziomDlaRozdzielczosci` nie zwraca błędu
  const docelowy = poziomDlaRozdzielczosci(maksMmNaPx, macierz) as { ok: true; wartosc: number };
  const braki = new Set(brakujace.map(klucz));
  const ostrzezenia: string[] = [];

  for (let poziom = docelowy.wartosc; poziom >= 0; poziom--) {
    const kafle = kafleObszaru(obszar.wartosc, poziom, macierz);
    const p = macierz.poziomy[poziom] as PoziomKafli; // poziom ≤ liczba poziomów − 1
    if (!kafle.ok) {
      if (kafle.blad.startsWith(BLAD_ZA_DUZO_KAFLI)) {
        ostrzezenia.push(zaDuze(p.mmNaPx));
        continue;
      }
      return kafle;
    }
    const lista = kafle.wartosc;
    const kolumny = lista.map((k) => k.kolumna);
    const wiersze = lista.map((k) => k.wiersz);
    const minK = Math.min(...kolumny);
    const minW = Math.min(...wiersze);
    const ileK = Math.max(...kolumny) - minK + 1;
    const ileW = Math.max(...wiersze) - minW + 1;
    const szerPx = ileK * p.kafelPx[0];
    const wysPx = ileW * p.kafelPx[1];
    if (szerPx > MAKS_BOK_MOZAIKI_PX || wysPx > MAKS_BOK_MOZAIKI_PX) {
      ostrzezenia.push(zaDuze(p.mmNaPx));
      continue;
    }
    // origin istnieje (obszarPobrania się powiodło), kafel z listy leży w macierzy
    const pierwszy = polozenieKafla({ poziom, wiersz: minW, kolumna: minK }, site, macierz) as {
      ok: true;
      wartosc: PolozenieKafla;
    };
    const kaflaMozaiki = lista.map((kafel): KafelMozaiki => ({
      kafel,
      xPx: (kafel.kolumna - minK) * p.kafelPx[0],
      yPx: (kafel.wiersz - minW) * p.kafelPx[1],
      luka: braki.has(klucz(kafel)),
    }));
    return sukces({
      cel,
      poziom,
      mmNaPx: p.mmNaPx,
      kafelPx: p.kafelPx,
      obszar: obszar.wartosc,
      kafle: kaflaMozaiki,
      szerokoscPx: szerPx,
      wysokoscPx: wysPx,
      prostokat: {
        xMm: pierwszy.wartosc.xMm,
        yMm: pierwszy.wartosc.yMm,
        szerokoscMm: ileK * pierwszy.wartosc.szerokoscMm,
        wysokoscMm: ileW * pierwszy.wartosc.wysokoscMm,
      },
      liczbaLuk: kaflaMozaiki.filter((k) => k.luka).length,
      ostrzezenia,
    });
  }
  return porazka('Działka jest za duża na zdjęcie nawet w najgrubszej rozdzielczości.');
}

function zaDuze(mmNaPx: number): string {
  return `Obszar za duży na zdjęcie w rozdzielczości ${Math.round(mmNaPx)} mm/px — użyto mniejszej rozdzielczości.`;
}

/** Z mm lokalnych na piksele mozaiki (liczby widoku). */
export function pikselMozaiki(
  plan: PlanMozaiki,
  lokalneMm: readonly [number, number],
): readonly [number, number] {
  const r = plan.prostokat;
  return [
    ((lokalneMm[0] - r.xMm) * plan.szerokoscPx) / r.szerokoscMm,
    ((r.yMm - lokalneMm[1]) * plan.wysokoscPx) / r.wysokoscMm,
  ];
}

/** Odwrotność `pikselMozaiki`: piksel mozaiki → mm lokalne. */
export function lokalneZPiksela(
  plan: PlanMozaiki,
  piksel: readonly [number, number],
): readonly [number, number] {
  const r = plan.prostokat;
  return [
    r.xMm + (piksel[0] * r.szerokoscMm) / plan.szerokoscPx,
    r.yMm - (piksel[1] * r.wysokoscMm) / plan.wysokoscPx,
  ];
}

/** „Płótno” wstrzykiwane przez widok (np. Canvas 2D); warstwa nie zna jego typu. */
export interface PlotnoMozaiki<O> {
  rozmiar(szerokoscPx: number, wysokoscPx: number): void;
  rysuj(obraz: O, xPx: number, yPx: number, szerokoscPx: number, wysokoscPx: number): void;
  luka(xPx: number, yPx: number, szerokoscPx: number, wysokoscPx: number): void;
}

/**
 * Składa mozaikę według planu: kafle z obrazem rysowane na swoich miejscach, kafle bez obrazu
 * (albo oznaczone jako luki) — pole luki. Zwraca liczby narysowanych kafli i luk.
 */
export function zlozMozaike<O>(
  plan: PlanMozaiki,
  plotno: PlotnoMozaiki<O>,
  obraz: (kafel: Kafel) => O | undefined,
): { narysowane: number; luki: number } {
  plotno.rozmiar(plan.szerokoscPx, plan.wysokoscPx);
  const [sz, wy] = plan.kafelPx;
  let narysowane = 0;
  let luki = 0;
  for (const k of plan.kafle) {
    const o = k.luka ? undefined : obraz(k.kafel);
    if (o === undefined) {
      plotno.luka(k.xPx, k.yPx, sz, wy);
      luki++;
    } else {
      plotno.rysuj(o, k.xPx, k.yPx, sz, wy);
      narysowane++;
    }
  }
  return { narysowane, luki };
}
