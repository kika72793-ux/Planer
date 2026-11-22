import {
  wczytajIndeksList,
  wczytajWszystkieListy,
  type IndeksList,
  type ListaEtapu,
  type ZrodlaList,
} from '@/budowa/listy';
import type { Proces } from '@/budowa/proces';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import { wczytajProcesBudowy } from './daneBudowy';

/**
 * Dane list kontrolnych (E21-05a, ADR-049 p. 8): indeks i plik punktów na etap — każdy osobnym
 * kawałkiem (`import()` z leniwego panelu, nic nie wchodzi do JS startowego) — oraz proces budowy.
 * Udane wczytanie jest pamiętane, nieudane nie (ponowienie ładuje od nowa). W trybie e2e test może
 * podstawić listy przez `window.__PLANER_LISTY__ = { listy: ListaEtapu[] }` — wtedy indeks obejmuje
 * tylko te etapy (w kolejności indeksu), a ich punkty pochodzą z podstawionych list.
 */

export interface DaneList {
  indeks: IndeksList;
  listy: ListaEtapu[];
  proces: Proces;
}

const ZRODLA: ZrodlaList = {
  finanse: () => import('@dane/budowa/listy/finanse.json'),
  'dzialka-formalnosci': () => import('@dane/budowa/listy/dzialka-formalnosci.json'),
  projekt: () => import('@dane/budowa/listy/projekt.json'),
  'pozwolenie-zgloszenie': () => import('@dane/budowa/listy/pozwolenie-zgloszenie.json'),
  przylacza: () => import('@dane/budowa/listy/przylacza.json'),
  'stan-zero': () => import('@dane/budowa/listy/stan-zero.json'),
  'stan-surowy-otwarty': () => import('@dane/budowa/listy/stan-surowy-otwarty.json'),
  dach: () => import('@dane/budowa/listy/dach.json'),
  'stan-surowy-zamkniety': () => import('@dane/budowa/listy/stan-surowy-zamkniety.json'),
  instalacje: () => import('@dane/budowa/listy/instalacje.json'),
  'tynki-wylewki': () => import('@dane/budowa/listy/tynki-wylewki.json'),
  elewacja: () => import('@dane/budowa/listy/elewacja.json'),
  wykonczenie: () => import('@dane/budowa/listy/wykonczenie.json'),
  zagospodarowanie: () => import('@dane/budowa/listy/zagospodarowanie.json'),
  odbior: () => import('@dane/budowa/listy/odbior.json'),
  'przeprowadzka-meble': () => import('@dane/budowa/listy/przeprowadzka-meble.json'),
  'po-budowie': () => import('@dane/budowa/listy/po-budowie.json'),
};

const podmiana = (): unknown[] | undefined =>
  import.meta.env.MODE === 'e2e'
    ? (window as unknown as { __PLANER_LISTY__?: { listy?: unknown[] } }).__PLANER_LISTY__?.listy
    : undefined;

async function zaladuj(): Promise<Wynik<DaneList, string[]>> {
  const proces = await wczytajProcesBudowy();
  if (!proces.ok) return proces;
  const indeks = await wczytajIndeksList(() => import('@dane/budowa/listy/indeks.json'));
  if (!indeks.ok) return indeks;
  const p = podmiana();
  let zrodla = ZRODLA;
  let etapy = indeks.wartosc.etapy;
  if (p !== undefined) {
    const mapa = new Map(p.map((l) => [(l as { etap: string }).etap, l] as const));
    zrodla = {
      ...ZRODLA,
      ...Object.fromEntries([...mapa].map(([k, l]) => [k, () => Promise.resolve(l)])),
    };
    etapy = etapy.filter((e) => mapa.has(e.id));
  }
  const wynik = { ...indeks.wartosc, etapy };
  const listy = await wczytajWszystkieListy(wynik, zrodla);
  if (!listy.ok) return porazka(listy.blad);
  return sukces({ indeks: wynik, listy: listy.wartosc, proces: proces.wartosc });
}

let pamiec: Promise<Wynik<DaneList, string[]>> | null = null;

/** Indeks, listy wszystkich etapów i proces (jedno wczytanie na sesję, jeśli się udało). */
export function wczytajDaneList(): Promise<Wynik<DaneList, string[]>> {
  const w = (pamiec ??= zaladuj());
  void w.then((r) => {
    if (!r.ok && pamiec === w) pamiec = null;
  });
  return w;
}
