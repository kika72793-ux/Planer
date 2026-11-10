import type { Punkt } from '@/geometria/odcinki';
import { czyProsty, liniaWewnetrzna, odsunWielokat } from '@/geometria/wielokat';
import type { WidokBudowy } from '@/budowa/model3dWCzasie';
import type { Budynek } from '@/projekt/obiekty';
import { obrysLokalny } from '@/projekt/obrys';
import type { Mm } from '@/wspolne/jednostki';
import { powierzchniaKoloru } from './grafika/powierzchnie';
import { plyta } from './kondygnacje3d';
import { KOLORY_LINIOWE, type NazwaKoloru } from './materialy';
import type { BudowniczySiatki, CzescSiatki, NazwaCzesci, SiatkaObiektu } from './siatka';

/**
 * Budynek „na dzień X” w scenie (E16-03b, ADR-041): scena dostaje `WidokBudowy | null` (z
 * `src/budowa`, czysta funkcja czasu) i przebudowuje siatkę budynku — filtr części, kondygnacje murów
 * i stropów, kolor „surowy” ścian — oraz dokłada fundament (nowa część `fundamenty`). Bez widoku
 * (`null`) dom jest pełny, jak przed etapem 16. Spacer i eksport glTF zawsze bez filtra. Czyste.
 */

/** Parametry poglądowego fundamentu (kopia `fundament` z `dane/budowa/model-3d.json`; test pilnuje zgodności). */
export interface ParametryFundamentu {
  /** O ile ława wystaje poza lico muru (z każdej strony), mm. */
  odsadzkaMm: Mm;
  /** Wysokość wierzchu ławy nad terenem, mm. */
  wysokoscNadTerenemMm: Mm;
}

export const FUNDAMENT_DOMYSLNY: ParametryFundamentu = {
  odsadzkaMm: 200,
  wysokoscNadTerenemMm: 300,
};

/** Co scena wie o budowie: widok na dzień i parametry fundamentu. */
export interface BudowaSceny {
  widok: WidokBudowy;
  fundament?: ParametryFundamentu;
}

/** Typy obiektów rysowanych wg części widoku (jak dom); pozostałe — wg listy `widok.obiekty`. */
const TYPY_BUDYNKOW: ReadonlySet<string> = new Set([
  'house',
  'garage',
  'outbuilding',
  'carport',
  'gazebo',
]);

/** Części, które model budowy włącza i wyłącza; inne części siatki (słupy, przęsła…) rysujemy zawsze. */
export const CZESCI_BUDOWY: ReadonlySet<NazwaCzesci> = new Set<NazwaCzesci>([
  'fundamenty',
  'sciany',
  'stropy',
  'schody',
  'dach',
  'okna-dachowe',
  'szyby',
  'skrzydla',
  'posadzki',
  'sufity',
  'okladziny',
  'szczegoly',
  'meble',
]);

/** Klucz widoku (pamięć siatek): to, co wpływa na kształt siatki domu. */
export function kluczBudowy(b: BudowaSceny | null | undefined): string {
  if (!b) return '';
  const { widok, fundament = FUNDAMENT_DOMYSLNY } = b;
  return [
    widok.czesci.join(','),
    widok.kondygnacjeMurow,
    widok.kondygnacjeStropow,
    widok.wyglad.elewacja,
    widok.wyglad.wnetrze,
    fundament.odsadzkaMm,
    fundament.wysokoscNadTerenemMm,
  ].join('|');
}

/** Czy obiekt jest widoczny w widoku budowy: budynki wg części (zawsze), reszta wg `widok.obiekty`. */
export function czyObiektWidoczny(
  o: { id: string; type: string },
  b: BudowaSceny | null | undefined,
): boolean {
  if (!b || TYPY_BUDYNKOW.has(o.type)) return true;
  return b.widok.obiekty.includes(o.id);
}

/** Czy część ma być rysowana (części spoza modelu budowy — zawsze). */
export function czyCzescWidoczna(nazwa: string, b: BudowaSceny | null | undefined): boolean {
  if (!b || !CZESCI_BUDOWY.has(nazwa as NazwaCzesci)) return true;
  return b.widok.czesci.includes(nazwa);
}

/**
 * Ława fundamentowa pod ścianami zewnętrznymi: pierścień między obrysem odsuniętym na zewnątrz o
 * odsadzkę a linią wewnętrzną ścian odsuniętą w głąb o odsadzkę, od terenu (h = 0) do wierzchu na
 * `wysokoscNadTerenemMm`. Przy wąskim skrzydle (brak linii wewnętrznej / odsunięcie nieprosty) — płyta
 * pełna albo sam obrys. Część `fundamenty` — zamknięta bryła, poza rzutem budynku (nie liczy się do obwiedni).
 */
export function dodajFundamenty(
  bld: BudowniczySiatki,
  b: Budynek,
  param: ParametryFundamentu = FUNDAMENT_DOMYSLNY,
  grubosc?: Mm,
): void {
  const obrys = obrysLokalny(b);
  const t = grubosc ?? (b.type === 'house' ? b.wallThickness : 250);
  const zewn = odsunWielokat(obrys, param.odsadzkaMm);
  const zewnetrzny = czyProsty(zewn) ? zewn : obrys;
  const wewn = liniaWewnetrzna(obrys, t + param.odsadzkaMm);
  const obszar: Punkt[][] = wewn && czyProsty(wewn) ? [zewnetrzny, wewn] : [zewnetrzny];
  plyta(bld, [obszar], 0, param.wysokoscNadTerenemMm, 'fundamenty', KOLORY_LINIOWE.fundament);
}

/** Siatka z częściami spełniającymi `zostaw` (trójkąty innych znikają; `czesci` przeliczone). */
export function filtrujCzesci(
  siatka: SiatkaObiektu,
  zostaw: (nazwa: NazwaCzesci) => boolean,
): SiatkaObiektu {
  const wybrane = siatka.czesci.filter((c) => zostaw(c.nazwa));
  if (wybrane.length === siatka.czesci.length) return siatka;
  const liczba = wybrane.reduce((suma, c) => suma + c.liczba, 0);
  const pozycje = new Float32Array(liczba * 9);
  const kolory = new Float32Array(liczba * 9);
  const powierzchnie = new Float32Array(liczba * 3);
  const czesci: CzescSiatki[] = [];
  let od = 0;
  for (const c of wybrane) {
    pozycje.set(siatka.pozycje.subarray(c.od * 9, (c.od + c.liczba) * 9), od * 9);
    kolory.set(siatka.kolory.subarray(c.od * 9, (c.od + c.liczba) * 9), od * 9);
    powierzchnie.set(siatka.powierzchnie.subarray(c.od * 3, (c.od + c.liczba) * 3), od * 3);
    czesci.push({ nazwa: c.nazwa, od, liczba: c.liczba });
    od += c.liczba;
  }
  return { ...siatka, pozycje, kolory, powierzchnie, czesci };
}

/** Wymienia kolor wierzchołków części `sciany` (`z` → `na`) wraz z rodzajem powierzchni. */
function przemalujSciany(
  siatka: SiatkaObiektu,
  zamiany: readonly (readonly [NazwaKoloru, NazwaKoloru])[],
): SiatkaObiektu {
  const czesc = siatka.czesci.find((c) => c.nazwa === 'sciany');
  if (!czesc || zamiany.length === 0) return siatka;
  const kolory = siatka.kolory.slice();
  const powierzchnie = siatka.powierzchnie.slice();
  const tabela = zamiany.map(([z, na]) => ({
    z: KOLORY_LINIOWE[z].map(Math.fround),
    na: KOLORY_LINIOWE[na],
    rodzaj: powierzchniaKoloru(na),
  }));
  for (let w = czesc.od * 3; w < (czesc.od + czesc.liczba) * 3; w++) {
    for (const t of tabela) {
      if (
        kolory[3 * w] === t.z[0] &&
        kolory[3 * w + 1] === t.z[1] &&
        kolory[3 * w + 2] === t.z[2]
      ) {
        kolory.set(t.na, 3 * w);
        powierzchnie[w] = t.rodzaj;
        break;
      }
    }
  }
  return { ...siatka, kolory, powierzchnie };
}

/**
 * Siatka budynku w widoku budowy: tylko części z `widok.czesci` (części spoza modelu budowy zostają) i
 * mur „surowy” — elewacja `surowa` przemalowuje lico zewnętrzne, wnętrze `surowe` — wewnętrzne (od
 * wnętrza `tynk` jest neutralne, jak zawsze; `gotowe` dodają okładziny z części `okladziny`).
 */
export function zastosujBudowe(siatka: SiatkaObiektu, b: BudowaSceny): SiatkaObiektu {
  const filtr = filtrujCzesci(siatka, (n) => czyCzescWidoczna(n, b));
  const zamiany: [NazwaKoloru, NazwaKoloru][] = [];
  if (b.widok.wyglad.elewacja === 'surowa') zamiany.push(['sciana', 'scianaSurowa']);
  if (b.widok.wyglad.wnetrze === 'surowe') zamiany.push(['scianaWewnatrz', 'scianaWnetrzaSurowa']);
  return przemalujSciany(filtr, zamiany);
}

/**
 * Indeks (w `floors`) k-tej od dołu kondygnacji nadziemnej (0-based; piwnice się nie liczą — model budowy
 * liczy „parter, piętro…”); null — nie ma takiej (wszystkie już stoją).
 */
export function indeksKondygnacjiNadziemnej(
  floors: readonly { kind: string }[],
  k: number,
): number | null {
  const nadziemne = floors.flatMap((f, i) => (f.kind === 'basement' ? [] : [i]));
  return nadziemne[k] ?? null;
}

/**
 * Indeks kondygnacji, do której stoją mury (ostatnia wzniesiona), null — wszystkie (albo żadna, gdy
 * `kondygnacjeMurow` = 0 — wtedy część `sciany` jest i tak odfiltrowana).
 */
export function indeksMurow(
  widok: WidokBudowy,
  floors: readonly { kind: string }[],
): number | null {
  return widok.kondygnacjeMurow <= 0
    ? null
    : indeksKondygnacjiNadziemnej(floors, widok.kondygnacjeMurow - 1) === null ||
        widok.kondygnacjeMurow >= floors.filter((f) => f.kind !== 'basement').length
      ? null
      : indeksKondygnacjiNadziemnej(floors, widok.kondygnacjeMurow - 1);
}

/**
 * Stropy budowy jako `doIndeksu` dla `dodajStropy`: stropy nad `kondygnacjeStropow` pierwszymi kondygnacjami
 * nadziemnymi (kondygnacje o indeksie mniejszym niż zwrócony); undefined — wszystkie.
 */
export function stropyDoIndeksu(
  widok: WidokBudowy,
  floors: readonly { kind: string }[],
): number | undefined {
  return indeksKondygnacjiNadziemnej(floors, widok.kondygnacjeStropow) ?? undefined;
}
