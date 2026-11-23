import {
  najblizszePunktyOdcinkow,
  najblizszyPunktNaOdcinku,
  odlegloscPunktow,
  type Punkt,
} from '@/geometria/odcinki';
import { boki, polozeniePunktu } from '@/geometria/wielokat';
import { obrysOkapu, wysokoscCalkowita } from '@/projekt/dach';
import {
  czyOkragly,
  jestBudynkiem,
  maDach,
  maPolozenie,
  rzutObiektu,
  srodekObiektu,
  type Budynek,
  type ObiektProstokatny,
} from '@/projekt/obiekty';
import { normalnaDoWnetrza, odlegloscDoPokazania, odlegloscOdBoku } from '@/projekt/odleglosci';
import type { Obiekt, Projekt } from '@/projekt/schemat';
import { scianyDomu, ukladDomu, type ScianaDomu } from '@/projekt/sciany';
import { TOLERANCJA_OBLICZEN, type Mm } from '@/wspolne/jednostki';
import { KIERUNEK_PROGU, type RodzajReguly } from './rodzaje';
import type { Akt, Regula, Zestaw } from './schemat';
import { opisZrodla } from './wskazniki';
import {
  informacjaOZestawie,
  opisPodstawy,
  regulyNaDzien,
  type InformacjaOZestawie,
} from './zestaw';

/**
 * Silnik reguł (E4-05, E4-06, ADR-031): ocena projektu według reguł zestawu obowiązujących
 * w danym dniu. Progi i cytaty wyłącznie z danych reguły (ADR-029); nadpisania progów
 * z `site.rules.overrides` (klucz „<klucz reguły>/<nazwa progu>” → mm) działają tylko
 * w ocenianym projekcie.
 */

/** Tolerancja wielkości bezwymiarowych (iloczyny skalarne wektorów jednostkowych). */
const TOLERANCJA_KIERUNKU = 1e-9;
/** Tolerancja kątów w setnych stopnia (wynik `acos` jest rzeczywisty). */
const TOLERANCJA_KATA = 1e-6;

export type StatusOceny = 'spelnia' | 'nie-spelnia' | 'wymaga-sprawdzenia' | 'brak-danych';

export interface PodstawaPrawna {
  /** Np. „§ 1 ust. 2 (Dz.U. 2000 poz. 1)”. */
  opis: string;
  cytat: string;
  akt: Akt;
  nazwaReguly: string;
}

/** Najbliższa para punktów (mm, układ działki) — do narysowania wymiaru (E4-07). */
export interface PunktyPomiaru {
  od: Punkt;
  do: Punkt;
}

export interface WynikOceny {
  regulaId: string;
  rodzaj: RodzajReguly;
  obiektId: string | null;
  /** Drugi obiekt (reguły „obiekt od obiektu”). */
  obiektDrugiId?: string;
  /** Np. „dom-1/2” (ściana), „dom-1/okno-dachowe/o1”, „dom-1/okap”. */
  element: string | null;
  status: StatusOceny;
  waga: 'blad' | 'ostrzezenie';
  /** Co mierzono; „min” — wartość ma być ≥ wymaganej, „max” — ≤. */
  miara: 'odleglosc' | 'dlugosc' | 'wysokosc' | 'szerokosc';
  porownanie: 'min' | 'max';
  /** Wartość projektu w mm (odległość w dół, długość/wysokość w górę do pełnego mm). */
  wartosc: Mm | null;
  wymagane: Mm | null;
  /** Bok granicy (reguły „od granicy”). */
  bok?: number;
  /** Od obiektu (`od`) do granicy / drugiego obiektu (`do`); brak — nie ma czego rysować. */
  punkty?: PunktyPomiaru;
  podstawa: PodstawaPrawna;
  /** Próg tego wyniku nadpisany w projekcie: źródło i wartość z reguły. */
  nadpisanie?: { zrodlo: string; pierwotna: Mm };
  zestaw: { id: string; wersja: string; stanPrawnyNa: string | null };
}

export interface OcenaProjektu {
  zestaw: InformacjaOZestawie;
  dzien: string;
  /** Ile reguł obowiązuje w dniu oceny; 0 — brak reguł (interfejs to pokazuje). */
  liczbaRegul: number;
  wyniki: WynikOceny[];
  /** Nadpisania, których nie dało się zastosować (nieznany próg, inna jednostka). */
  bledyNadpisan: string[];
}

interface Surowy {
  obiektId: string | null;
  obiektDrugiId?: string;
  element: string | null;
  status: StatusOceny;
  miara: WynikOceny['miara'];
  porownanie: WynikOceny['porownanie'];
  /** Rzeczywista wartość (przed zaokrągleniem). */
  wartosc: number | null;
  wymagane: Mm | null;
  bok?: number;
  punkty?: PunktyPomiaru;
  /** Progi, od których zależy wynik; pierwszy — próg porównania (`wymagane`). */
  progi: string[];
  /** Reguła, z której pochodzi wynik (wyjątki zastępują regułę ogólną). */
  regula: RegulaOceniana;
}

interface RegulaOceniana {
  regula: Regula;
  progi: Map<string, Mm>;
  /** Progi nadpisane: nazwa → wartość z reguły. */
  nadpisane: Map<string, Mm>;
}

const prog = (r: RegulaOceniana, nazwa: string): Mm | undefined => r.progi.get(nazwa);
const wymaganyProg = (r: RegulaOceniana, nazwa: string): Mm => {
  const w = r.progi.get(nazwa);
  /* v8 ignore next -- schemat reguły gwarantuje wymagane progi (rodzaje.ts) */
  if (w === undefined) throw new Error(`Reguła ${r.regula.id} bez progu ${nazwa}`);
  return w;
};

const warunekTypy = (r: Regula, nazwa = 'typy'): readonly string[] | undefined => {
  const v = r.warunki[nazwa];
  return Array.isArray(v) ? v : undefined;
};
const pasujeTyp = (r: Regula, o: Obiekt, nazwa = 'typy') => {
  const typy = warunekTypy(r, nazwa);
  return typy === undefined || typy.includes(o.type);
};
const pasujeRodzaj = (r: Regula, o: Obiekt, nazwa = 'rodzaje') => {
  const rodzaje = warunekTypy(r, nazwa);
  return rodzaje === undefined || ('kind' in o && rodzaje.includes(o.kind));
};
const pasujeOtwory = (r: Regula, s: ScianaDomu) => {
  const w = r.warunki.otwory;
  return w === undefined || (w === 'z-otworami') === s.zOtworami;
};

const ocenMin = (d: number, wymagane: number): StatusOceny =>
  d >= wymagane - TOLERANCJA_OBLICZEN ? 'spelnia' : 'nie-spelnia';
const ocenMax = (d: number, limit: number): StatusOceny =>
  d <= limit + TOLERANCJA_OBLICZEN ? 'spelnia' : 'nie-spelnia';

const WAGA_STATUSU: Record<StatusOceny, number> = {
  'nie-spelnia': 3,
  'wymaga-sprawdzenia': 2,
  'brak-danych': 1,
  spelnia: 0,
};

/** Zapas względem progu (ujemny — próg przekroczony), zgodnie z kierunkiem porównania. */
const zapas = (s: Surowy) => {
  const w = s.wartosc ?? 0;
  const p = s.wymagane ?? 0;
  return s.porownanie === 'min' ? w - p : p - w;
};

/**
 * Gorszy z dwóch wyników tego samego elementu: wyższy status; przy remisie i tej samej mierze
 * — mniejszy zapas; przy remisie i różnych miarach zostaje pierwszy.
 */
function gorszy(a: Surowy | null, b: Surowy): Surowy {
  if (!a) return b;
  if (WAGA_STATUSU[b.status] !== WAGA_STATUSU[a.status]) {
    return WAGA_STATUSU[b.status] > WAGA_STATUSU[a.status] ? b : a;
  }
  if (a.miara !== b.miara) return a;
  return zapas(b) < zapas(a) ? b : a;
}

interface BokGranicy {
  bok: number;
  a: Punkt;
  b: Punkt;
}

/** Boki granicy do oceny reguły (z pominięciem boku przy drodze, gdy reguła tak mówi). */
function bokiGranicy(projekt: Projekt, r: Regula): BokGranicy[] {
  const pomin = r.warunki['pomin-bok-drogi'] === true ? projekt.site.road?.edge : undefined;
  return boki(projekt.site.boundary)
    .map(([a, b], bok) => ({ bok, a, b }))
    .filter((k) => k.bok !== pomin);
}

interface Para {
  d: number;
  punkty: PunktyPomiaru;
}

function paraOdcinkow(p: Punkt, q: Punkt, a: Punkt, b: Punkt): Para {
  const [od, do_] = najblizszePunktyOdcinkow(p, q, a, b);
  return { d: odlegloscPunktow(od, do_), punkty: { od, do: do_ } };
}

/** Najbliższa para brzeg wielokąta – bok granicy; z numerem boku. */
function wielokatOdGranicy(w: readonly Punkt[], boki_: BokGranicy[]) {
  let najlepszy: (Para & { bok: number }) | null = null;
  for (const k of boki_) {
    for (const [p, q] of boki(w)) {
      const para = paraOdcinkow(p, q, k.a, k.b);
      if (!najlepszy || para.d < najlepszy.d) najlepszy = { ...para, bok: k.bok };
    }
  }
  return najlepszy;
}

/** Najbliższa para brzegów wielokątów (bez sprawdzania zawierania). */
function paraWielokatow(a: readonly Punkt[], b: readonly Punkt[]): Para {
  let najlepsza: Para | null = null;
  for (const [p, q] of boki(a)) {
    for (const [r, s] of boki(b)) {
      const para = paraOdcinkow(p, q, r, s);
      if (!najlepsza || para.d < najlepsza.d) najlepsza = para;
    }
  }
  return najlepsza as Para;
}

/** Najbliższy punkt brzegu wielokąta. */
function punktNaBrzegu(p: Punkt, w: readonly Punkt[]): Punkt {
  let najlepszy: Punkt = p;
  let min = Infinity;
  for (const [a, b] of boki(w)) {
    const q = najblizszyPunktNaOdcinku(p, a, b);
    const d = odlegloscPunktow(p, q);
    if (d < min) [min, najlepszy] = [d, q];
  }
  return najlepszy;
}

/**
 * Odległość między obiektami (mm) i najbliższa para punktów: koło dokładnie (środek
 * i promień). Obiekty nachodzące na siebie — 0 i brak pary.
 */
export function paraObiektow(
  a: ObiektProstokatny,
  b: ObiektProstokatny,
): { d: number; punkty?: PunktyPomiaru } {
  const r = (o: ObiektProstokatny) => o.size[0] / 2;
  const naOkregu = (s: Punkt, ku: Punkt, promien: number): Punkt => {
    const d = odlegloscPunktow(s, ku);
    return [s[0] + ((ku[0] - s[0]) / d) * promien, s[1] + ((ku[1] - s[1]) / d) * promien];
  };
  if (czyOkragly(a) && czyOkragly(b)) {
    const [s, t] = [srodekObiektu(a), srodekObiektu(b)];
    const d = odlegloscPunktow(s, t) - r(a) - r(b);
    if (d <= 0) return { d: 0 };
    return { d, punkty: { od: naOkregu(s, t, r(a)), do: naOkregu(t, s, r(b)) } };
  }
  const kolo = (k: ObiektProstokatny, w: ObiektProstokatny, odKola: boolean) => {
    const srodek = srodekObiektu(k);
    const rzut = rzutObiektu(w);
    if (polozeniePunktu(srodek, rzut) !== 'na-zewnatrz') return { d: 0 };
    const q = punktNaBrzegu(srodek, rzut);
    const d = odlegloscPunktow(srodek, q) - r(k);
    if (d <= 0) return { d: 0 };
    const p = naOkregu(srodek, q, r(k));
    return { d, punkty: odKola ? { od: p, do: q } : { od: q, do: p } };
  };
  if (czyOkragly(a)) return kolo(a, b, true);
  if (czyOkragly(b)) return kolo(b, a, false);
  const [ra, rb] = [rzutObiektu(a), rzutObiektu(b)];
  const pa = ra[0] as Punkt;
  const pb = rb[0] as Punkt;
  if (polozeniePunktu(pa, rb) !== 'na-zewnatrz' || polozeniePunktu(pb, ra) !== 'na-zewnatrz') {
    return { d: 0 };
  }
  const para = paraWielokatow(ra, rb);
  return para.d <= 0 ? { d: 0 } : para;
}

/** Odległość między obiektami (mm) — {@link paraObiektow} bez punktów. */
export const odlegloscObiektow = (a: ObiektProstokatny, b: ObiektProstokatny): number =>
  paraObiektow(a, b).d;

/**
 * Ściana zwrócona do boku: normalna zewnętrzna ściany przeciwna do normalnej boku (do
 * wnętrza działki) **i** bok leży przed ścianą — wektor od najbliższego punktu ściany do
 * najbliższego punktu boku ma dodatni iloczyn z normalną ściany (ściana dotykająca boku —
 * zawsze). Zwraca kąt ściany do boku (setne stopnia) i najbliższą parę, albo null.
 */
function scianaPrzedBokiem(
  s: ScianaDomu,
  granica: Projekt['site']['boundary'],
  odc: [Punkt, Punkt],
): (Para & { kat: number }) | null {
  const [nx, ny] = normalnaDoWnetrza(granica, odc);
  const iloczyn = s.normalna[0] * nx + s.normalna[1] * ny;
  if (iloczyn > -TOLERANCJA_KIERUNKU) return null;
  const para = paraOdcinkow(s.od, s.do, odc[0], odc[1]);
  if (para.d > TOLERANCJA_OBLICZEN) {
    const vx = para.punkty.do[0] - para.punkty.od[0];
    const vy = para.punkty.do[1] - para.punkty.od[1];
    const przed = (vx * s.normalna[0] + vy * s.normalna[1]) / para.d;
    if (przed <= TOLERANCJA_KIERUNKU) return null;
  }
  return { ...para, kat: (Math.acos(Math.min(1, -iloczyn)) * 18_000) / Math.PI };
}

/**
 * Ściany budynków: dla każdej pary (ściana, bok granicy), w której ściana jest zwrócona do
 * boku, wybieramy regułę — najpierw „budynek przy granicy”, potem „ściana nierównoległa”,
 * na końcu ogólną — i bierzemy najgorszy wynik ściany.
 */
function ocenSciany(projekt: Projekt, reguly: RegulaOceniana[]): Surowy[] {
  const zRodzaju = (r: RodzajReguly) => reguly.filter((x) => x.regula.rodzaj === r);
  const ogolne = zRodzaju('sciana-od-granicy');
  const nierownolegle = zRodzaju('sciana-nierownolegla-od-granicy');
  const przyGranicy = zRodzaju('budynek-przy-granicy');
  if (ogolne.length + nierownolegle.length + przyGranicy.length === 0) return [];
  const granica = projekt.site.boundary;
  const wynik: Surowy[] = [];
  for (const b of projekt.objects.filter(jestBudynkiem)) {
    for (const s of scianyDomu(b)) {
      let najgorszy: Surowy | null = null;
      for (const [bok, odc] of boki(granica).entries()) {
        const przed = scianaPrzedBokiem(s, granica, odc);
        if (!przed) continue;
        const { d, kat, punkty } = przed;
        const dotyczy = (r: RegulaOceniana) =>
          pasujeTyp(r.regula, b) &&
          pasujeOtwory(r.regula, s) &&
          !(r.regula.warunki['pomin-bok-drogi'] === true && projekt.site.road?.edge === bok);
        const wspolne = { obiektId: b.id, element: s.id, bok, punkty };
        const przy = przyGranicy.find(
          (r) => dotyczy(r) && d <= wymaganyProg(r, 'odleglosc-maks') + TOLERANCJA_OBLICZEN,
        );
        let kandydat: Surowy | null = null;
        if (przy) {
          kandydat = ocenPrzyGranicy(przy, s, b, d, wspolne);
        } else {
          const wyjatek = nierownolegle.find((r) => {
            const maks = prog(r, 'kat-max');
            return (
              dotyczy(r) &&
              kat >= wymaganyProg(r, 'kat-min') - TOLERANCJA_KATA &&
              (maks === undefined || kat <= maks + TOLERANCJA_KATA)
            );
          });
          const regula = wyjatek ?? ogolne.find(dotyczy);
          if (regula) {
            const wymagane = wymaganyProg(regula, 'odleglosc');
            kandydat = {
              ...wspolne,
              status: ocenMin(d, wymagane),
              miara: 'odleglosc',
              porownanie: 'min',
              wartosc: d,
              wymagane,
              progi: wyjatek ? ['odleglosc', 'kat-min', 'kat-max'] : ['odleglosc'],
              regula,
            };
          }
        }
        if (kandydat) najgorszy = gorszy(najgorszy, kandydat);
      }
      if (najgorszy) wynik.push(najgorszy);
    }
  }
  return wynik;
}

/**
 * Budynek przy granicy: limit długości ściany i wysokości. Ściana nie stoi bezpośrednio przy
 * granicy (0 < d ≤ `odleglosc-maks`) — „spełnia” zamieniamy na „wymaga sprawdzenia”
 * (założenie do potwierdzenia z tekstem jednolitym, ADR-031).
 */
function ocenPrzyGranicy(
  r: RegulaOceniana,
  s: ScianaDomu,
  b: Budynek,
  d: number,
  wspolne: Pick<Surowy, 'obiektId' | 'element' | 'bok' | 'punkty'>,
): Surowy {
  const limitH = prog(r, 'wysokosc-maks');
  const dl = wymaganyProg(r, 'dlugosc-maks');
  const zaDluga = ocenMax(s.dlugosc, dl) === 'nie-spelnia';
  const wysokosc = limitH === undefined ? 0 : wysokoscCalkowita(b);
  const zaWysoki = limitH !== undefined && ocenMax(wysokosc, limitH) === 'nie-spelnia';
  const odsunieta = d > TOLERANCJA_OBLICZEN;
  const status = (zle: boolean): StatusOceny =>
    zle ? 'nie-spelnia' : odsunieta ? 'wymaga-sprawdzenia' : 'spelnia';
  if (!zaDluga && zaWysoki) {
    return {
      ...wspolne,
      status: status(true),
      miara: 'wysokosc',
      porownanie: 'max',
      wartosc: wysokosc,
      wymagane: limitH as Mm,
      progi: ['wysokosc-maks', 'odleglosc-maks'],
      regula: r,
    };
  }
  return {
    ...wspolne,
    status: status(zaDluga),
    miara: 'dlugosc',
    porownanie: 'max',
    wartosc: s.dlugosc,
    wymagane: dl,
    progi: ['dlugosc-maks', 'odleglosc-maks'],
    regula: r,
  };
}

function odGranicyWielokata(
  projekt: Projekt,
  r: RegulaOceniana,
  obiektId: string,
  element: string,
  w: readonly Punkt[],
): Surowy | null {
  const najblizszy = wielokatOdGranicy(w, bokiGranicy(projekt, r.regula));
  if (!najblizszy) return null;
  const wymagane = wymaganyProg(r, 'odleglosc');
  return {
    obiektId,
    element,
    status: ocenMin(najblizszy.d, wymagane),
    miara: 'odleglosc',
    porownanie: 'min',
    wartosc: najblizszy.d,
    wymagane,
    bok: najblizszy.bok,
    punkty: najblizszy.punkty,
    progi: ['odleglosc'],
    regula: r,
  };
}

function ocenOknaDachowe(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const wynik: Surowy[] = [];
  for (const b of projekt.objects.filter(
    (o): o is Budynek => jestBudynkiem(o) && pasujeTyp(r.regula, o),
  )) {
    const { naDzialke } = ukladDomu(b);
    for (const o of b.roof.windows) {
      const [x, y] = o.pos;
      const [w, h] = o.size;
      const lokalnie: Punkt[] = [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ];
      const rog = lokalnie.map(naDzialke);
      const s = odGranicyWielokata(projekt, r, b.id, `${b.id}/okno-dachowe/${o.id}`, rog);
      if (s) wynik.push(s);
    }
  }
  return wynik;
}

function ocenOkapy(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const wynik: Surowy[] = [];
  for (const o of projekt.objects) {
    if (!maDach(o) || o.roof.overhang === 0 || !pasujeTyp(r.regula, o)) continue;
    const s = odGranicyWielokata(projekt, r, o.id, `${o.id}/okap`, obrysOkapu(o));
    if (s) wynik.push(s);
  }
  return wynik;
}

/** Obiekt pasuje do warunków typu, rodzaju i „z samochodem”. */
function pasujeObiekt(r: Regula, o: Obiekt, typy: string, rodzaje: string): o is ObiektProstokatny {
  if (!maPolozenie(o) || !pasujeTyp(r, o, typy) || !pasujeRodzaj(r, o, rodzaje)) return false;
  return r.warunki['z-samochodem'] !== true || !('parking' in o) || o.parking;
}

function ocenObiektyOdGranicy(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const granica = projekt.site.boundary;
  const boki_ = bokiGranicy(projekt, r.regula);
  const wymagane = wymaganyProg(r, 'odleglosc');
  return projekt.objects
    .filter((o) => pasujeObiekt(r.regula, o, 'typy', 'rodzaje'))
    .flatMap((o): Surowy[] => {
      let najblizszy: (Para & { bok: number }) | null = null;
      for (const { bok } of boki_) {
        const p = odlegloscOdBoku(o, granica, bok);
        if (p && (!najblizszy || p.odleglosc < najblizszy.d)) {
          najblizszy = { d: p.odleglosc, bok, punkty: { od: p.naObiekcie, do: p.naBoku } };
        }
      }
      if (!najblizszy) return [];
      return [
        {
          obiektId: o.id,
          element: null,
          status: ocenMin(najblizszy.d, wymagane),
          miara: 'odleglosc',
          porownanie: 'min',
          wartosc: najblizszy.d,
          wymagane,
          bok: najblizszy.bok,
          punkty: najblizszy.punkty,
          progi: ['odleglosc'],
          regula: r,
        },
      ];
    });
}

function ocenObiektyOdObiektow(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const wymagane = wymaganyProg(r, 'odleglosc');
  const a = projekt.objects.filter((o) => pasujeObiekt(r.regula, o, 'typy-a', 'rodzaje-a'));
  const b = projekt.objects.filter((o) => pasujeObiekt(r.regula, o, 'typy-b', 'rodzaje-b'));
  const ocenione = new Set<string>();
  const wynik: Surowy[] = [];
  for (const oa of a) {
    for (const ob of b) {
      // Para liczona raz, także gdy typy A i B się pokrywają.
      const klucz = oa.id < ob.id ? `${oa.id}\n${ob.id}` : `${ob.id}\n${oa.id}`;
      if (oa.id === ob.id || ocenione.has(klucz)) continue;
      ocenione.add(klucz);
      const para = paraObiektow(oa, ob);
      wynik.push({
        obiektId: oa.id,
        obiektDrugiId: ob.id,
        element: null,
        status: ocenMin(para.d, wymagane),
        miara: 'odleglosc',
        porownanie: 'min',
        wartosc: para.d,
        wymagane,
        ...(para.punkty && { punkty: para.punkty }),
        progi: ['odleglosc'],
        regula: r,
      });
    }
  }
  return wynik;
}

function ocenDojazd(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const wymagane = wymaganyProg(r, 'szerokosc');
  const podjazdy = projekt.objects.filter((o) => o.type === 'driveway');
  const bez = {
    obiektId: null,
    element: null,
    miara: 'szerokosc',
    porownanie: 'min',
    wymagane,
    progi: ['szerokosc'],
    regula: r,
  } as const;
  if (podjazdy.length === 0)
    return [{ ...bez, progi: [...bez.progi], status: 'brak-danych', wartosc: null }];
  // Model nie wie, którędy biegnie dojazd — podajemy szerokość podjazdu do sprawdzenia.
  return podjazdy.map((o) => ({
    ...bez,
    progi: [...bez.progi],
    obiektId: o.id,
    status: 'wymaga-sprawdzenia',
    wartosc: Math.min(...o.size),
  }));
}

function ocenLas(r: RegulaOceniana): Surowy[] {
  // Warstwy lasu (wpisywanej ręcznie) model jeszcze nie ma.
  return [
    {
      obiektId: null,
      element: null,
      status: 'brak-danych',
      miara: 'odleglosc',
      porownanie: 'min',
      wartosc: null,
      wymagane: wymaganyProg(r, 'odleglosc'),
      progi: ['odleglosc'],
      regula: r,
    },
  ];
}

/** Reguły z progami po nadpisaniach projektu; błędy nadpisań do pokazania. */
function przygotujReguly(
  projekt: Projekt,
  reguly: Regula[],
): { oceniane: RegulaOceniana[]; bledy: string[] } {
  const oceniane = reguly.map((regula) => ({
    regula,
    progi: new Map(regula.progi.map((p) => [p.nazwa, p.wartosc])),
    nadpisane: new Map<string, Mm>(),
  }));
  const bledy: string[] = [];
  for (const [klucz, wartosc] of Object.entries(projekt.site.rules.overrides)) {
    const [kluczReguly, nazwa] = klucz.split('/');
    const r = oceniane.find((x) => x.regula.klucz === kluczReguly);
    const p = r?.regula.progi.find((x) => x.nazwa === nazwa);
    if (!r || !p) {
      bledy.push(
        `Nadpisanie „${klucz}”: brak takiego progu w regułach obowiązujących w dniu oceny.`,
      );
    } else if (p.jednostka !== 'mm') {
      bledy.push(`Nadpisanie „${klucz}”: próg jest w ${p.jednostka}, a nadpisania są w mm.`);
    } else {
      r.progi.set(p.nazwa, wartosc);
      r.nadpisane.set(p.nazwa, p.wartosc);
    }
  }
  return { oceniane, bledy };
}

const OCENIACZE: Record<
  Exclude<
    RodzajReguly,
    | 'sciana-od-granicy'
    | 'sciana-nierownolegla-od-granicy'
    | 'budynek-przy-granicy'
    | 'procedura-obiektu'
    | 'termin-ustawowy'
    | 'stawka-vat'
    | 'okres-prawny'
    | 'przenikanie-przegrody'
  >,
  (projekt: Projekt, r: RegulaOceniana) => Surowy[]
> = {
  'okno-dachowe-od-granicy': ocenOknaDachowe,
  'okap-od-granicy': ocenOkapy,
  'obiekt-od-granicy': ocenObiektyOdGranicy,
  'obiekt-od-obiektu': ocenObiektyOdObiektow,
  'szerokosc-dojazdu': ocenDojazd,
  'odleglosc-od-lasu': (_, r) => ocenLas(r),
};

/**
 * Czy któryś z progów wyniku został nadpisany łagodniej niż w regule (kierunek z
 * `KIERUNEK_PROGU`). Zaostrzenie nie ogranicza wyniku.
 */
function zlagodzony(s: Surowy): boolean {
  return s.progi.some((nazwa) => {
    const pierwotna = s.regula.nadpisane.get(nazwa);
    if (pierwotna === undefined) return false;
    const nowa = s.regula.progi.get(nazwa) as Mm;
    return KIERUNEK_PROGU[nazwa] === 'max' ? nowa > pierwotna : nowa < pierwotna;
  });
}

/**
 * Ocena projektu według reguł zestawu obowiązujących w dniu `dzien` (RRRR-MM-DD).
 * Reguła niezweryfikowana z tekstem jednolitym daje co najwyżej „wymaga sprawdzenia”;
 * tak samo wynik, którego próg złagodzono nadpisaniem z projektu.
 */
export function ocenProjekt(projekt: Projekt, zestaw: Zestaw, dzien: string): OcenaProjektu {
  const obowiazujace = regulyNaDzien(zestaw, dzien);
  const { oceniane, bledy } = przygotujReguly(projekt, obowiazujace);
  const surowe = [
    ...ocenSciany(projekt, oceniane),
    ...oceniane.flatMap((r) => {
      const oceniacz = OCENIACZE[r.regula.rodzaj as keyof typeof OCENIACZE] as
        ((p: Projekt, r: RegulaOceniana) => Surowy[]) | undefined;
      return oceniacz ? oceniacz(projekt, r) : [];
    }),
  ];
  const info = informacjaOZestawie(zestaw);
  const zestawWyniku = { id: zestaw.id, wersja: zestaw.wersja, stanPrawnyNa: zestaw.stanPrawnyNa };
  const zrodloNadpisan = projekt.site.rules.local
    ? opisZrodla(projekt.site.rules.local)
    : 'nadpisanie w projekcie';
  const wyniki = surowe.map((s): WynikOceny => {
    const { regula } = s.regula;
    const ograniczony = regula.weryfikacja.status === 'niezweryfikowana' || zlagodzony(s);
    const status: StatusOceny =
      ograniczony && (s.status === 'spelnia' || s.status === 'nie-spelnia')
        ? 'wymaga-sprawdzenia'
        : s.status;
    const pierwotna = s.regula.nadpisane.get(s.progi[0] as string);
    const wartosc =
      s.wartosc === null
        ? null
        : s.porownanie === 'min'
          ? odlegloscDoPokazania(s.wartosc)
          : Math.ceil(s.wartosc - TOLERANCJA_OBLICZEN);
    return {
      regulaId: regula.id,
      rodzaj: regula.rodzaj,
      obiektId: s.obiektId,
      ...(s.obiektDrugiId !== undefined && { obiektDrugiId: s.obiektDrugiId }),
      element: s.element,
      status,
      waga: regula.waga,
      miara: s.miara,
      porownanie: s.porownanie,
      wartosc,
      wymagane: s.wymagane,
      ...(s.bok !== undefined && { bok: s.bok }),
      ...(s.punkty && { punkty: s.punkty }),
      podstawa: {
        opis: opisPodstawy(regula),
        cytat: regula.cytat,
        akt: regula.akt,
        nazwaReguly: regula.nazwa,
      },
      ...(pierwotna !== undefined && { nadpisanie: { zrodlo: zrodloNadpisan, pierwotna } }),
      zestaw: zestawWyniku,
    };
  });
  return { zestaw: info, dzien, liczbaRegul: obowiazujace.length, wyniki, bledyNadpisan: bledy };
}
