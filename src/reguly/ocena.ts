import { odlegloscOdcinkow, type Punkt } from '@/geometria/odcinki';
import {
  boki,
  odlegloscOdBrzegu,
  odlegloscWielokatow,
  polozeniePunktu,
} from '@/geometria/wielokat';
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
import type { RodzajReguly } from './rodzaje';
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

export type StatusOceny = 'spelnia' | 'nie-spelnia' | 'wymaga-sprawdzenia' | 'brak-danych';

export interface PodstawaPrawna {
  /** Np. „§ 1 ust. 2 (Dz.U. 2000 poz. 1)”. */
  opis: string;
  cytat: string;
  akt: Akt;
  nazwaReguly: string;
}

export interface WynikOceny {
  regulaId: string;
  rodzaj: RodzajReguly;
  obiektId: string | null;
  /** Np. „dom-1/2” (ściana), „dom-1/okno-dachowe/o1”, „dom-1/okap”, „od szambo-1”. */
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
  podstawa: PodstawaPrawna;
  /** Próg nadpisany w projekcie: źródło i wartość z reguły. */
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
  element: string | null;
  status: StatusOceny;
  miara: WynikOceny['miara'];
  porownanie: WynikOceny['porownanie'];
  /** Rzeczywista wartość (przed zaokrągleniem). */
  wartosc: number | null;
  wymagane: Mm | null;
  bok?: number;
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

/** Gorszy z dwóch wyników; przy równym statusie — mniejszy zapas. */
function gorszy(a: Surowy | null, b: Surowy): Surowy {
  if (!a) return b;
  if (WAGA_STATUSU[b.status] !== WAGA_STATUSU[a.status]) {
    return WAGA_STATUSU[b.status] > WAGA_STATUSU[a.status] ? b : a;
  }
  const zapas = (s: Surowy) => (s.wartosc ?? 0) - (s.wymagane ?? 0);
  return zapas(b) < zapas(a) ? b : a;
}

/** Boki granicy do oceny reguły (z pominięciem boku przy drodze, gdy reguła tak mówi). */
function bokiGranicy(projekt: Projekt, r: Regula): { bok: number; a: Punkt; b: Punkt }[] {
  const pomin = r.warunki['pomin-bok-drogi'] === true ? projekt.site.road?.edge : undefined;
  return boki(projekt.site.boundary)
    .map(([a, b], bok) => ({ bok, a, b }))
    .filter((k) => k.bok !== pomin);
}

/** Najmniejsza odległość wielokąta (obrysu okapu, okna) od boków; z numerem boku. */
function wielokatOdGranicy(w: readonly Punkt[], boki_: { bok: number; a: Punkt; b: Punkt }[]) {
  let najlepszy: { d: number; bok: number } | null = null;
  for (const k of boki_) {
    for (const [p, q] of boki(w)) {
      const d = odlegloscOdcinkow(p, q, k.a, k.b);
      if (!najlepszy || d < najlepszy.d) najlepszy = { d, bok: k.bok };
    }
  }
  return najlepszy;
}

/** Odległość między obiektami (mm): koło dokładnie (środek i promień). */
export function odlegloscObiektow(a: ObiektProstokatny, b: ObiektProstokatny): number {
  const r = (o: ObiektProstokatny) => o.size[0] / 2;
  if (czyOkragly(a) && czyOkragly(b)) {
    const [s, t] = [srodekObiektu(a), srodekObiektu(b)];
    return Math.max(0, Math.hypot(s[0] - t[0], s[1] - t[1]) - r(a) - r(b));
  }
  const kolo = (k: ObiektProstokatny, w: ObiektProstokatny) => {
    const srodek = srodekObiektu(k);
    const rzut = rzutObiektu(w);
    if (polozeniePunktu(srodek, rzut) !== 'na-zewnatrz') return 0;
    return Math.max(0, odlegloscOdBrzegu(srodek, rzut) - r(k));
  };
  if (czyOkragly(a)) return kolo(a, b);
  if (czyOkragly(b)) return kolo(b, a);
  return odlegloscWielokatow(rzutObiektu(a), rzutObiektu(b));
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
    const wysokosc = () => wysokoscCalkowita(b);
    for (const s of scianyDomu(b)) {
      let najgorszy: Surowy | null = null;
      for (const [bok, odc] of boki(granica).entries()) {
        const [nx, ny] = normalnaDoWnetrza(granica, odc);
        const iloczyn = s.normalna[0] * nx + s.normalna[1] * ny;
        // Ściana zwrócona do boku: normalna zewnętrzna ściany przeciwna do normalnej boku.
        if (iloczyn > -TOLERANCJA_OBLICZEN) continue;
        const kat = (Math.acos(Math.min(1, -iloczyn)) * 18_000) / Math.PI;
        const d = odlegloscOdcinkow(s.od, s.do, odc[0], odc[1]);
        const dotyczy = (r: RegulaOceniana) =>
          pasujeTyp(r.regula, b) &&
          pasujeOtwory(r.regula, s) &&
          !(r.regula.warunki['pomin-bok-drogi'] === true && projekt.site.road?.edge === bok);
        const element = s.id;
        const przy = przyGranicy.find(
          (r) => dotyczy(r) && d <= wymaganyProg(r, 'odleglosc-maks') + TOLERANCJA_OBLICZEN,
        );
        let kandydat: Surowy | null = null;
        if (przy) {
          const limitH = prog(przy, 'wysokosc-maks');
          const dl = wymaganyProg(przy, 'dlugosc-maks');
          const zaDluga = ocenMax(s.dlugosc, dl) === 'nie-spelnia';
          const zaWysoki = limitH !== undefined && ocenMax(wysokosc(), limitH) === 'nie-spelnia';
          kandydat =
            !zaDluga && zaWysoki
              ? {
                  obiektId: b.id,
                  element,
                  status: 'nie-spelnia',
                  miara: 'wysokosc',
                  porownanie: 'max',
                  wartosc: wysokosc(),
                  wymagane: limitH ?? null,
                  bok,
                  regula: przy,
                }
              : {
                  obiektId: b.id,
                  element,
                  status: zaDluga ? 'nie-spelnia' : 'spelnia',
                  miara: 'dlugosc',
                  porownanie: 'max',
                  wartosc: s.dlugosc,
                  wymagane: dl,
                  bok,
                  regula: przy,
                };
        } else {
          const wyjatek = nierownolegle.find((r) => {
            const maks = prog(r, 'kat-max');
            return (
              dotyczy(r) &&
              kat >= wymaganyProg(r, 'kat-min') - TOLERANCJA_OBLICZEN &&
              (maks === undefined || kat <= maks + TOLERANCJA_OBLICZEN)
            );
          });
          const regula = wyjatek ?? ogolne.find(dotyczy);
          if (regula) {
            const wymagane = wymaganyProg(regula, 'odleglosc');
            kandydat = {
              obiektId: b.id,
              element,
              status: ocenMin(d, wymagane),
              miara: 'odleglosc',
              porownanie: 'min',
              wartosc: d,
              wymagane,
              bok,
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
      let najblizszy: { d: number; bok: number } | null = null;
      for (const { bok } of boki_) {
        const d = odlegloscOdBoku(o, granica, bok)?.odleglosc ?? Infinity;
        if (!najblizszy || d < najblizszy.d) najblizszy = { d, bok };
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
          regula: r,
        },
      ];
    });
}

function ocenObiektyOdObiektow(projekt: Projekt, r: RegulaOceniana): Surowy[] {
  const wymagane = wymaganyProg(r, 'odleglosc');
  const a = projekt.objects.filter((o) => pasujeObiekt(r.regula, o, 'typy-a', 'rodzaje-a'));
  const b = projekt.objects.filter((o) => pasujeObiekt(r.regula, o, 'typy-b', 'rodzaje-b'));
  const wynik: Surowy[] = [];
  for (const oa of a) {
    for (const ob of b) {
      if (oa.id === ob.id) continue;
      const d = odlegloscObiektow(oa, ob);
      wynik.push({
        obiektId: oa.id,
        element: `od ${ob.id}`,
        status: ocenMin(d, wymagane),
        miara: 'odleglosc',
        porownanie: 'min',
        wartosc: d,
        wymagane,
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
    regula: r,
  } as const;
  if (podjazdy.length === 0) return [{ ...bez, status: 'brak-danych', wartosc: null }];
  // Model nie wie, którędy biegnie dojazd — podajemy szerokość podjazdu do sprawdzenia.
  return podjazdy.map((o) => ({
    ...bez,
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
    'sciana-od-granicy' | 'sciana-nierownolegla-od-granicy' | 'budynek-przy-granicy'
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

/** Próg, który nadpisanie złagodziło (odległość mniejsza / limit „-maks” większy). */
function zlagodzony(r: RegulaOceniana): boolean {
  for (const [nazwa, pierwotna] of r.nadpisane) {
    const nowa = r.progi.get(nazwa) as Mm;
    if (nazwa.endsWith('-maks') ? nowa > pierwotna : nowa < pierwotna) return true;
  }
  return false;
}

/**
 * Ocena projektu według reguł zestawu obowiązujących w dniu `dzien` (RRRR-MM-DD).
 * Reguła niezweryfikowana z tekstem jednolitym daje co najwyżej „wymaga sprawdzenia”;
 * tak samo próg złagodzony nadpisaniem z projektu.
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
    const ograniczony = regula.weryfikacja.status === 'niezweryfikowana' || zlagodzony(s.regula);
    const status: StatusOceny =
      ograniczony && (s.status === 'spelnia' || s.status === 'nie-spelnia')
        ? 'wymaga-sprawdzenia'
        : s.status;
    const nazwaProgu =
      s.miara === 'odleglosc'
        ? 'odleglosc'
        : s.miara === 'szerokosc'
          ? 'szerokosc'
          : `${s.miara}-maks`;
    const pierwotna = s.regula.nadpisane.get(nazwaProgu);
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
      element: s.element,
      status,
      waga: regula.waga,
      miara: s.miara,
      porownanie: s.porownanie,
      wartosc,
      wymagane: s.wymagane,
      ...(s.bok !== undefined && { bok: s.bok }),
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
