import { dataPobrania } from '@/gis/pamiec';
import type { BladKlienta, KlientGis, PobranieGis } from '@/gis/klient';
import {
  BLAD_ZA_DUZA,
  planZapytan,
  ustalSiatke,
  utworzSiatke,
  wstawBlok,
  type SiatkaWysokosci,
} from '@/gis/nmt';
import { planMozaiki, type PlanMozaiki } from '@/gis/ortofoto';
import {
  posadowienie,
  roznicaWysokosci,
  spadek,
  type DzialkaTerenu,
  type Poligon,
} from '@/gis/spadki';
import type { MacierzKafli } from '@/gis/uslugi';
import { warstwice, type Warstwica } from '@/gis/warstwice';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Pobranie zdjęcia i terenu dla działki (E11-02c, ADR-045): kafle ortofotomapy i bloki NMT
 * przez klienta `src/gis`, plan mozaiki z lukami, warstwice i liczby terenu. Bez Reacta i DOM —
 * składanie obrazu (płótno) wstrzykiwane. Nic nie trafia do projektu.
 */

/** Różnica wysokości pod obrysem domu, od której panel ostrzega (podpowiedź interfejsu, nie przepis). */
export const PROG_OSTRZEZENIA_POD_DOMEM_MM = 1000;

export const OSTRZEZENIE_SPADEK_POD_DOMEM =
  'Teren pod domem jest wyraźnie pochylony — wysokość budynku według przepisów mierzy się od terenu, sprawdź z projektantem.';

export interface InfoTerenu {
  readonly minMm: number;
  readonly maxMm: number;
  readonly roznicaMm: number;
  /** Spadek w setnych procenta (5 % = 500); `null`, gdy nie da się policzyć. */
  readonly sredniSetne: number | null;
  readonly najwiekszySetne: number | null;
  /** Kierunek „w dół stoku” względem północy geograficznej (setne stopnia), `null` — teren płaski. */
  readonly kierunekSetne: number | null;
  /** Najwyższy teren pod obrysem domu (mm n.p.m.); `null` bez domu albo bez danych. */
  readonly posadowienieMm: number | null;
  /** Pod obrysem domu brakuje danych NMT — rzędna posadowienia niepewna (dom jest, rzędnej nie ma). */
  readonly posadowienieNiepewne: boolean;
  readonly ostrzezeniePodDomem: boolean;
  /** Liczba próbek granicy bez danych terenu. */
  readonly brakujacychProbek: number;
}

export interface DaneGeoportalu {
  readonly plan: PlanMozaiki | null;
  /** Złożony obraz mozaiki (adres blob); `null` — brak zdjęcia. */
  readonly obraz: string | null;
  readonly linie: readonly Warstwica[] | null;
  readonly teren: InfoTerenu | null;
  /** Siatka wysokości (dla sceny 3D); `null` bez danych terenu. */
  readonly siatka: SiatkaWysokosci | null;
  /** Najstarsza data pobrania użytych danych (ms od epoki). */
  readonly pobrano: number;
  /** Wszystko z pamięci (bez zapytania do usługi). */
  readonly zPamieci: boolean;
  readonly nieaktualne: boolean;
  readonly bezZapisu: boolean;
  /** Komunikat klienta o danych z pamięci po awarii („… pokazuję zapisane dane z dnia …”). */
  readonly komunikatPamieci: string | null;
  /** Dodatkowe komunikaty: luki w zdjęciu, braki terenu, ograniczenia. */
  readonly komunikaty: readonly string[];
}

export interface WejscieGeoportalu {
  readonly site: DzialkaTerenu;
  /** Obrys pierwszego budynku (mm lokalne) do posadowienia; `null` bez budynku. */
  readonly obrys: Poligon | null;
  readonly klient: KlientGis;
  readonly macierz: MacierzKafli;
  /** Składa mozaikę z kafli (klucz `wiersz/kolumna`); `null` — nie udało się. */
  readonly zlozObraz: (
    plan: PlanMozaiki,
    bufory: ReadonlyMap<string, ArrayBuffer>,
  ) => Promise<string | null>;
  readonly sygnal: AbortSignal;
  readonly postep: (zrobione: number, razem: number) => void;
}

const kluczKafla = (k: { wiersz: number; kolumna: number }): string => `${k.wiersz}/${k.kolumna}`;

const blad = (kod: BladKlienta['kod'], komunikat: string): BladKlienta => ({ kod, komunikat });

/** Kierunek „w dół stoku” słowami (setne stopnia od północy, 8 sektorów). */
export function nazwaKierunku(setne: number): string {
  const nazwy = [
    'północ',
    'północny wschód',
    'wschód',
    'południowy wschód',
    'południe',
    'południowy zachód',
    'zachód',
    'północny zachód',
  ] as const;
  const sektor = Math.floor((((setne % 36_000) + 36_000) % 36_000) / 4500 + 0.5) % 8;
  return nazwy[sektor] as string;
}

/** Procent z setnych: 1050 → „10,50 %”. */
export const formatujProcent = (setne: number): string =>
  `${(setne / 100).toFixed(2).replace('.', ',')} %`;

function infoTerenu(
  siatka: SiatkaWysokosci,
  site: DzialkaTerenu,
  obrys: Poligon | null,
): InfoTerenu | null {
  const roznica = roznicaWysokosci(siatka, site);
  if (!roznica.ok) return null;
  const s = spadek(siatka, site);
  let pos: number | null = null;
  let niepewne = false;
  let pod = false;
  if (obrys !== null && obrys.length >= 3) {
    const o = obrys.map(([x, y]) => [Math.round(x), Math.round(y)] as const);
    const p = posadowienie(siatka, site, o);
    if (p.ok) pos = p.wartosc;
    else niepewne = true;
    const r = roznicaWysokosci(siatka, { boundary: o, origin2180: site.origin2180 });
    pod = r.ok && r.wartosc.roznicaMm >= PROG_OSTRZEZENIA_POD_DOMEM_MM;
  }
  return {
    minMm: roznica.wartosc.minMm,
    maxMm: roznica.wartosc.maxMm,
    roznicaMm: roznica.wartosc.roznicaMm,
    sredniSetne: s.ok ? s.wartosc.sredniSetne : null,
    najwiekszySetne: s.ok ? s.wartosc.najwiekszySetne : null,
    kierunekSetne: s.ok ? s.wartosc.kierunekGeograficznySetne : null,
    posadowienieMm: pos,
    posadowienieNiepewne: niepewne,
    ostrzezeniePodDomem: pod,
    brakujacychProbek: roznica.wartosc.brakujacych,
  };
}

/**
 * Pobiera zdjęcie i teren. Porażka (`BladKlienta`) tylko wtedy, gdy nie udało się nic: częściowa
 * awaria daje dane z lukami i komunikatami. Przerwanie → `przerwano`.
 */
export async function pobierzGeoportal(
  w: WejscieGeoportalu,
): Promise<Wynik<DaneGeoportalu, BladKlienta>> {
  const komunikaty: string[] = [];
  const bledy: BladKlienta[] = [];
  const wyniki: PobranieGis<unknown>[] = [];

  const wstepny = planMozaiki(w.site, 'roboczy', w.macierz);
  const parametry = ustalSiatke(w.site);
  if (!wstepny.ok && !parametry.ok) return porazka(blad('niepoprawne-dane', wstepny.blad));
  if (!wstepny.ok) komunikaty.push(wstepny.blad);
  if (!parametry.ok) {
    komunikaty.push(parametry.blad.startsWith(BLAD_ZA_DUZA) ? `${BLAD_ZA_DUZA}.` : parametry.blad);
  }

  const kafle = wstepny.ok
    ? wstepny.wartosc.kafle.map((k) => ({
        poziom: k.kafel.poziom,
        wiersz: k.kafel.wiersz,
        kolumna: k.kafel.kolumna,
      }))
    : [];
  const bloki = parametry.ok ? planZapytan(parametry.wartosc) : [];
  const razem = kafle.length + bloki.length;
  let zrobione = 0;
  const tyk = (): void => w.postep(++zrobione, razem);
  w.postep(0, razem);

  const [wynikiKafli, wynikiBlokow] = await Promise.all([
    w.klient.pobierzKafle(kafle, { sygnal: w.sygnal, postep: tyk }),
    Promise.all(
      bloki.map(async (b) => {
        const r = await w.klient.pobierzSiatke(b, { sygnal: w.sygnal });
        tyk();
        return r;
      }),
    ),
  ]);
  if (w.sygnal.aborted) return porazka(blad('przerwano', 'Pobieranie przerwane.'));

  // Zdjęcie: kafle bez wyniku to luki.
  const bufory = new Map<string, ArrayBuffer>();
  const brakujace: { wiersz: number; kolumna: number }[] = [];
  wynikiKafli.forEach((r, i) => {
    const k = kafle[i] as { wiersz: number; kolumna: number };
    if (r.ok) {
      bufory.set(kluczKafla(k), r.wartosc.dane);
      wyniki.push(r.wartosc);
    } else {
      brakujace.push(k);
      bledy.push(r.blad);
    }
  });
  let plan: PlanMozaiki | null = null;
  let obraz: string | null = null;
  if (wstepny.ok && bufory.size > 0) {
    const p = planMozaiki(w.site, 'roboczy', w.macierz, brakujace);
    if (p.ok) {
      plan = p.wartosc;
      obraz = await w.zlozObraz(plan, bufory);
      if (w.sygnal.aborted) return porazka(blad('przerwano', 'Pobieranie przerwane.'));
      for (const o of plan.ostrzezenia) komunikaty.push(o);
      if (brakujace.length > 0) {
        komunikaty.push(
          `Brakuje ${brakujace.length} z ${kafle.length} kafli zdjęcia — luki oznaczone na rzucie.`,
        );
      }
      if (obraz === null) komunikaty.push('Nie udało się złożyć zdjęcia z pobranych kafli.');
    }
  } else if (wstepny.ok) {
    komunikaty.push('Nie pobrano zdjęcia.');
  }

  // Teren: bloki wstawiane do jednej siatki, brak bloku = braki danych w tych węzłach.
  let siatka: SiatkaWysokosci | null = null;
  let linie: readonly Warstwica[] | null = null;
  let teren: InfoTerenu | null = null;
  if (parametry.ok) {
    const s = utworzSiatke(parametry.wartosc);
    let wstawiono = 0;
    let nieudane = 0;
    for (const r of wynikiBlokow) {
      if (!r.ok) {
        nieudane++;
        bledy.push(r.blad);
        continue;
      }
      const dane = r.wartosc.dane;
      const ok = wstawBlok(s, dane);
      if (ok.ok) {
        wstawiono++;
        wyniki.push(r.wartosc);
      } else nieudane++;
    }
    if (wstawiono > 0) {
      siatka = s;
      if (nieudane > 0) {
        komunikaty.push(
          `Brakuje ${nieudane} z ${bloki.length} bloków terenu — w tych miejscach nie ma danych o wysokości.`,
        );
      }
    } else {
      komunikaty.push('Nie pobrano danych o terenie.');
    }
  }
  if (siatka !== null) {
    const o = w.site.origin2180 as readonly [number, number]; // ustalSiatke wymaga origin2180
    const l = warstwice(siatka, o);
    linie = l.length > 0 ? l : null;
    teren = infoTerenu(siatka, w.site, w.obrys);
    if (teren === null) komunikaty.push('Brak danych terenu w granicy działki.');
  }

  if (plan === null && siatka === null) {
    const pierwszy = bledy[0];
    return porazka(pierwszy ?? blad('usluga-niedostepna', 'Nie pobrano zdjęcia ani terenu.'));
  }

  const zPamieci = wyniki.length > 0 && wyniki.every((r) => r.zrodlo === 'pamiec');
  return sukces({
    plan,
    obraz,
    linie,
    teren,
    siatka,
    pobrano: Math.min(...wyniki.map((r) => r.pobrano)),
    zPamieci,
    nieaktualne: wyniki.some((r) => r.nieaktualne),
    bezZapisu: wyniki.some((r) => r.bezZapisu),
    komunikatPamieci: wyniki.find((r) => r.komunikat !== undefined)?.komunikat ?? null,
    komunikaty,
  });
}

/** Wiersz stanu pełnym tekstem (data, pamięć, offline). */
export function opisStanu(d: DaneGeoportalu, czyOnline: boolean): string {
  const data = dataPobrania(d.pobrano);
  if (d.nieaktualne && d.komunikatPamieci !== null) return d.komunikatPamieci;
  if (d.zPamieci && !czyOnline) return `Offline — pokazuję zapisane dane z dnia ${data}`;
  if (d.zPamieci) return `Pobrano dnia ${data} (dane z pamięci tej przeglądarki)`;
  return `Pobrano dnia ${data}`;
}
