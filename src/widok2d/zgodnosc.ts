import type { Punkt } from '@/geometria/odcinki';
import { boki, orientacja, type Wielokat } from '@/geometria/wielokat';
import { normalnaDoWnetrza } from '@/projekt/odleglosci';
import { jestBudynkiem, NAZWA_TYPU } from '@/projekt/obiekty';
import type { Obiekt } from '@/projekt/schemat';
import { scianyDomu } from '@/projekt/sciany';
import type { StatusOceny, WynikOceny } from '@/reguly/ocena';
import { regulyNaDzien } from '@/reguly/naDzien';
import type { Zestaw } from '@/reguly/schemat';
import { formatujM } from '@/wspolne/jednostki';

/** Zgodność z przepisami w rzucie (E4-07, ADR-032): pasy stref, mapowanie wyniku → rysunek, komunikaty. */

/**
 * Szerokości pasów stref zakazu (mm, malejąco, bez powtórzeń): progi „odleglosc” reguł
 * „ściana od granicy” obowiązujących w dniu. Zestaw bez takich reguł — brak pasów.
 */
export function szerokosciStref(zestaw: Zestaw, dzien: string): number[] {
  const szer = regulyNaDzien(zestaw, dzien)
    .filter((r) => r.rodzaj === 'sciana-od-granicy')
    .flatMap((r) => r.progi.filter((p) => p.nazwa === 'odleglosc').map((p) => p.wartosc))
    .filter((w) => w > 0);
  return [...new Set(szer)].sort((a, b) => b - a);
}

type Opis = Pick<Obiekt, 'id' | 'type'>;

/**
 * Nazwa obiektu dla człowieka (E23-26): rodzaj, a numer (kolejność wśród obiektów tego rodzaju)
 * tylko gdy takich obiektów jest kilka — „dom”, „garaż 2”. Identyfikatora nie pokazujemy;
 * nieznany id zostaje bez zmian.
 */
export function nazwaObiektu(obiekty: readonly Opis[], id: string): string {
  const o = obiekty.find((x) => x.id === id);
  if (!o) return id;
  const rodzaj = obiekty.filter((x) => x.type === o.type);
  const nazwa = NAZWA_TYPU[o.type];
  return rodzaj.length > 1 ? `${nazwa} ${rodzaj.indexOf(o) + 1}` : nazwa;
}

/** Element wyniku oceny („dom-1/2”, „dom-1/okap”) → „ściana 3”, „okap”; spoza obiektu bez zmian. */
export function nazwaElementu(obiektId: string | null, element: string): string {
  if (obiektId === null || !element.startsWith(`${obiektId}/`)) return element;
  const reszta = element.slice(obiektId.length + 1);
  return /^\d+$/.test(reszta) ? `ściana ${Number(reszta) + 1}` : reszta;
}

const BOKI_KOLA = 24;

/**
 * Pasy wzdłuż boków granicy, wewnątrz działki, o danej szerokości (czworokąty, mm); przy
 * wierzchołkach wklęsłych dodatkowo wielokąt opisany na kole o promieniu `szerokosc` (strefa
 * nie jest mniejsza niż w rzeczywistości; nadmiar przycina się do działki).
 */
export function pasyStref(granica: Wielokat, szerokosc: number): Punkt[][] {
  const pasy = boki(granica).map(([a, b]) => {
    const n = normalnaDoWnetrza(granica, [a, b]);
    const dx = n[0] * szerokosc;
    const dy = n[1] * szerokosc;
    return [a, b, [b[0] + dx, b[1] + dy], [a[0] + dx, a[1] + dy]] as Punkt[];
  });
  const znak = orientacja(granica) === 'zgodnie' ? -1 : 1;
  const r = szerokosc / Math.cos(Math.PI / BOKI_KOLA);
  granica.forEach((v, i) => {
    const p = granica[(i + granica.length - 1) % granica.length] as Punkt;
    const n = granica[(i + 1) % granica.length] as Punkt;
    const iloczyn = (v[0] - p[0]) * (n[1] - v[1]) - (v[1] - p[1]) * (n[0] - v[0]);
    if (iloczyn * znak >= 0) return;
    pasy.push(
      Array.from({ length: BOKI_KOLA }, (_, k) => {
        const f = ((k + 0.5) / BOKI_KOLA) * 2 * Math.PI;
        return [v[0] + r * Math.cos(f), v[1] + r * Math.sin(f)] as Punkt;
      }),
    );
  });
  return pasy;
}

export type StylNaruszenia = 'naruszenie' | 'sprawdzenie';

export interface RysunekWyniku {
  klucz: string;
  styl: StylNaruszenia;
  /** Podświetlony odcinek elementu (ściana) albo null. */
  element: [Punkt, Punkt] | null;
  /** Linia wymiaru (najbliższa para punktów) i jej etykieta. */
  wymiar: [Punkt, Punkt] | null;
  etykieta: string;
  komunikat: string;
}

/** Wyniki do narysowania: tylko niespełnione i wymagające sprawdzenia. */
export function rysunkiWynikow(
  wyniki: readonly WynikOceny[],
  obiekty: readonly Obiekt[],
): RysunekWyniku[] {
  const rysunki: RysunekWyniku[] = [];
  for (const [i, w] of wyniki.entries()) {
    if (w.status !== 'nie-spelnia' && w.status !== 'wymaga-sprawdzenia') continue;
    let element: [Punkt, Punkt] | null = null;
    const budynek = obiekty.find((o) => o.id === w.obiektId);
    if (budynek && jestBudynkiem(budynek) && w.element !== null) {
      const s = scianyDomu(budynek).find((c) => c.id === w.element);
      if (s) element = [s.od, s.do];
    }
    rysunki.push({
      klucz: `${w.regulaId}/${w.element ?? w.obiektId ?? ''}/${w.bok ?? ''}/${i}`,
      styl: w.status === 'nie-spelnia' ? 'naruszenie' : 'sprawdzenie',
      element,
      wymiar: w.punkty ? [w.punkty.od, w.punkty.do] : null,
      etykieta: w.wartosc === null ? '' : formatujM(w.wartosc),
      komunikat: komunikatWyniku(w, obiekty),
    });
  }
  return rysunki;
}

export const NAZWA_STATUSU: Record<StatusOceny, string> = {
  spelnia: 'Spełnia',
  'nie-spelnia': 'Nie spełnia',
  'wymaga-sprawdzenia': 'Wymaga sprawdzenia',
  'brak-danych': 'Brak danych',
};

const PODMIOT: Partial<Record<WynikOceny['rodzaj'], string>> = {
  'sciana-od-granicy': 'Ściana',
  'sciana-nierownolegla-od-granicy': 'Ściana nierównoległa',
  'budynek-przy-granicy': 'Budynek przy granicy',
  'okno-dachowe-od-granicy': 'Okno dachowe',
  'okap-od-granicy': 'Okap',
};

const MIARA: Record<WynikOceny['miara'], string> = {
  odleglosc: '',
  dlugosc: 'długości',
  wysokosc: 'wysokości',
  szerokosc: 'szerokości',
};

/**
 * Np. „Ściana 3 (dom) — 3,52 m od granicy — wymagane 4,00 m (§ 12 ust. 1 (Dz.U. 2000 poz. 1))”.
 * Z `obiekty` nazwy dla ludzi (E23-26); bez nich — identyfikatory („Ściana dom-1/2”).
 */
export function komunikatWyniku(w: WynikOceny, obiekty?: readonly Obiekt[]): string {
  const nazwa = PODMIOT[w.rodzaj] ?? (w.obiektId === null ? w.podstawa.nazwaReguly : 'Obiekt');
  const nazwaObj = (id: string) => (obiekty ? nazwaObiektu(obiekty, id) : id);
  const numer =
    obiekty && w.element !== null && /^ściana (\d+)$/.exec(nazwaElementu(w.obiektId, w.element));
  const podmiot = (
    obiekty
      ? `${nazwa}${numer ? ` ${numer[1]}` : ''}${w.obiektId === null ? '' : ` (${nazwaObj(w.obiektId)})`}`
      : `${nazwa} ${w.element ?? w.obiektId ?? ''}`
  ).trim();
  const wartosc = w.wartosc === null ? 'brak wartości' : formatujM(w.wartosc);
  const dokad =
    w.miara !== 'odleglosc'
      ? ` (${MIARA[w.miara]})`
      : w.obiektDrugiId
        ? ` od obiektu ${nazwaObj(w.obiektDrugiId)}`
        : ' od granicy';
  const wym =
    w.wymagane === null
      ? ''
      : ` — ${w.porownanie === 'min' ? 'wymagane' : 'dopuszczalne najwyżej'} ${formatujM(w.wymagane)}`;
  const status = w.status === 'nie-spelnia' ? '' : ` [${NAZWA_STATUSU[w.status].toLowerCase()}]`;
  return `${podmiot} — ${wartosc}${dokad}${wym} (${w.podstawa.opis})${status}`;
}
