import type { Projekt } from '@/projekt/schemat';
import { numerDnia, poprawnaData } from './daty';
import { harmonogram, type OpcjeHarmonogramu, type StanKroku } from './harmonogram';
import {
  ELEWACJE,
  WNETRZA,
  type Elewacja,
  type KrokModelu,
  type Model3d,
  type Wnetrze,
} from './model3d';
import type { WidokList } from './postepList';
import type { Proces } from './proces';

/**
 * Budynek „na dzień X” (E16-03a, ADR-041): z procesu, mapowania na części i stanu budowy
 * wylicza, co widać w modelu 3D. Czysta funkcja — scena dostaje `WidokBudowy | null`.
 */

/**
 * `wg-list` (E22-08a, ADR-051 p. 9): krok jest „zbudowany”, gdy krok planu jest `done` albo wszystkie
 * obowiązujące punkty list z tym `krok` są zrobione (≥ 1); działa także bez planu budowy.
 */
export type TrybBudowy = 'plan' | 'faktyczny' | 'wg-list';

export interface WidokBudowy {
  /** Bieżący etap: pierwszy, w którym coś jeszcze nie jest zrobione (po wszystkim — ostatni). */
  etapId: string;
  /** Części siatki (bez powtórzeń, w kolejności budowy). */
  czesci: string[];
  /** Ile kondygnacji murów / stropów widać (od dołu). */
  kondygnacjeMurow: number;
  kondygnacjeStropow: number;
  wyglad: { elewacja: Elewacja; wnetrze: Wnetrze };
  /** Obiekty (spoza budynków „razem z domem”) widoczne na ten dzień. */
  obiekty: string[];
}

/** Kolejność budowy części — wynik jest w tej kolejności. */
const KOLEJNOSC_CZESCI = [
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
];

type Faza = 'nie' | 'w-toku' | 'gotowy';

const nr = (d: string | null): number | null => (d === null ? null : numerDnia(d));

interface Stan {
  faza: Faza;
  /** Postęp w toku jako ułamek [licznik, mianownik] (mianownik > 0). */
  postep: readonly [number, number];
}

function stanKroku(s: StanKroku, dzien: number, tryb: TrybBudowy, czasMax: number): Stan {
  const GOTOWY: Stan = { faza: 'gotowy', postep: [1, 1] };
  const NIE: Stan = { faza: 'nie', postep: [0, 1] };
  if (tryb === 'plan') {
    const start = nr(s.plan?.start ?? null);
    const koniec = nr(s.plan?.koniec ?? null);
    if (start === null || koniec === null || s.status === 'skipped') return NIE;
    if (dzien >= koniec) return GOTOWY;
    return dzien >= start ? { faza: 'w-toku', postep: [dzien - start, koniec - start] } : NIE;
  }
  if (s.status === 'todo' || s.status === 'skipped') return NIE;
  const start = nr(s.start);
  const koniec = nr(s.koniec);
  if (s.status === 'done') {
    if (koniec === null || koniec <= dzien) return GOTOWY;
    if (start === null || start > dzien) return NIE;
  } else if (start === null || start > dzien) return NIE;
  const planStart = nr(s.plan?.start ?? null);
  const planKoniec = nr(s.plan?.koniec ?? null);
  const czas = planStart !== null && planKoniec !== null ? planKoniec - planStart : czasMax;
  return czas <= 0
    ? GOTOWY
    : { faza: 'w-toku', postep: [Math.min(dzien - (start as number), czas), czas] };
}

/** Ile kondygnacji z zakresu kroku daje stan (całe po zakończeniu, ⌈p · m⌉ w toku). */
function kondygnacjeKroku(k: KrokModelu, st: Stan, wszystkie: number): number {
  const zakres =
    k.kondygnacje === 'parter'
      ? Math.min(1, wszystkie)
      : k.kondygnacje === 'wyzsze'
        ? Math.max(0, wszystkie - 1)
        : wszystkie;
  if (st.faza === 'gotowy') return zakres;
  if (st.faza === 'nie' || k.przyrost === undefined) return 0;
  return Math.ceil((zakres * st.postep[0]) / st.postep[1]);
}

/** Kroki, których wszystkie obowiązujące punkty list (≥ 1) są zrobione. */
function krokiZrobionePunktami(widok: WidokList | undefined): Set<string> {
  const wszystkie = new Map<string, boolean>();
  for (const p of widok?.punkty ?? []) {
    if (p.krok === null || !p.obowiazuje) continue;
    wszystkie.set(p.krok, (wszystkie.get(p.krok) ?? true) && p.status === 'done');
  }
  return new Set([...wszystkie].filter(([, ok]) => ok).map(([krok]) => krok));
}

const liczbaKondygnacji = (projekt: Projekt): number => {
  const dom = projekt.objects.find((o) => o.type === 'house');
  return dom && 'floors' in dom ? Math.max(1, dom.floors?.length ?? 1) : 1;
};

/**
 * Widok budowy na dzień `dzien` (RRRR-MM-DD). Tryb `wg-list` (z `widokList` z `punktyEtapu`) nie wymaga
 * planu budowy; liczy się stan list, nie daty. Brak planu budowy w projekcie albo zła data → `null`
 * (pełny dom, jak bez funkcji). „Plan” — wg dat planu; „faktyczny” — kroki zrobione z `end ≤ dzień`
 * i rozpoczęte z `start ≤ dzień`. Kolejne dni nigdy nie odbierają części (monotoniczność).
 */
export function widokBudowyNaDzien(
  proces: Proces,
  model: Model3d,
  projekt: Projekt,
  dzien: string,
  tryb: TrybBudowy,
  widokList?: WidokList,
  opcje: OpcjeHarmonogramu = {},
): WidokBudowy | null {
  if ((tryb !== 'wg-list' && !projekt.construction) || !poprawnaData(dzien)) return null;
  const d = numerDnia(dzien) as number;
  const h = harmonogram(proces, projekt, dzien, opcje);
  const stany = new Map(h.kroki.map((s) => [s.id, s]));
  const czasMax = new Map(
    proces.etapy.flatMap((e) => e.kroki.map((k) => [k.id, k.czasTypowyDni.max] as const)),
  );
  const zrobionePunktami = krokiZrobionePunktami(widokList);
  const faza = (id: string): Stan => {
    const s = stany.get(id);
    if (tryb === 'wg-list') {
      return s?.status === 'done' || zrobionePunktami.has(id)
        ? { faza: 'gotowy', postep: [1, 1] }
        : { faza: 'nie', postep: [0, 1] };
    }
    return s ? stanKroku(s, d, tryb, czasMax.get(id) ?? 0) : { faza: 'nie', postep: [0, 1] };
  };
  const n = liczbaKondygnacji(projekt);

  const czesci = new Set<string>();
  let mury = 0;
  let stropy = 0;
  let elewacja: Elewacja = 'surowa';
  let wnetrze: Wnetrze = 'surowe';
  for (const k of model.kroki) {
    const st = faza(k.krok);
    const ile = kondygnacjeKroku(k, st, n);
    if (k.czesci.includes('sciany')) mury += ile;
    if (k.czesci.includes('stropy')) stropy += ile;
    const widoczny = k.przyrost === undefined ? st.faza === 'gotowy' : ile > 0;
    if (widoczny) for (const c of k.czesci) czesci.add(c);
    if (st.faza !== 'gotowy') continue;
    if (k.wyglad?.elewacja && ELEWACJE.indexOf(k.wyglad.elewacja) > ELEWACJE.indexOf(elewacja)) {
      elewacja = k.wyglad.elewacja;
    }
    if (k.wyglad?.wnetrze && WNETRZA.indexOf(k.wyglad.wnetrze) > WNETRZA.indexOf(wnetrze)) {
      wnetrze = k.wyglad.wnetrze;
    }
  }
  const widoczneTypy = new Set(
    Object.entries(model.obiekty).flatMap(([typ, krok]) =>
      faza(krok).faza === 'gotowy' ? [typ] : [],
    ),
  );

  // Bieżący etap: pierwszy, w którym jest krok jeszcze niezrobiony (pominięte się nie liczą).
  const niezrobione = (etapId: string) =>
    h.kroki.some(
      (s) => s.etapId === etapId && s.status !== 'skipped' && faza(s.id).faza !== 'gotowy',
    );
  const etapId =
    proces.etapy.find((e) => niezrobione(e.id))?.id ?? (proces.etapy.at(-1)?.id as string);

  return {
    etapId,
    czesci: [...czesci].sort(
      (a, b) => (KOLEJNOSC_CZESCI.indexOf(a) + 1 || 99) - (KOLEJNOSC_CZESCI.indexOf(b) + 1 || 99),
    ),
    kondygnacjeMurow: Math.min(mury, n),
    kondygnacjeStropow: Math.min(stropy, n),
    wyglad: { elewacja, wnetrze },
    obiekty: projekt.objects.filter((o) => widoczneTypy.has(o.type)).map((o) => o.id),
  };
}

export interface Zdjecie {
  id: string;
  /** Dzień punktu (`on`) albo wpisu (`date`); `null` — punkt bez daty (na końcu). */
  data: string | null;
  zrodlo: 'punkt' | 'wpis';
  /** Id punktu listy albo wpisu notatnika. */
  zrodloId: string;
}

export interface GaleriaEtapu {
  przed: Zdjecie[];
  po: Zdjecie[];
}

/**
 * Galeria „przed/po” etapu (E22-08a): przed = `coveredPhotos` punktów i zdjęcia wpisów `acceptance`,
 * po = `photos` punktów i zdjęcia pozostałych wpisów. Kolejność: data rosnąco (bez daty na końcu),
 * potem punkty przed wpisami, potem kolejność źródła; to samo zdjęcie występuje w liście raz.
 */
export function galeriaEtapu(projekt: Projekt, widokList: WidokList, etapId: string): GaleriaEtapu {
  const stan = projekt.checks?.state ?? {};
  const przed: (Zdjecie & { poz: number })[] = [];
  const po: (Zdjecie & { poz: number })[] = [];
  let poz = 0;
  for (const p of [...widokList.punkty, ...widokList.wycofane]) {
    if (p.etapId !== etapId) continue;
    const s = stan[p.id];
    const data = s?.on ?? null;
    const dodaj = (cel: typeof po, ids: readonly string[] | undefined) => {
      for (const id of ids ?? [])
        cel.push({ id, data, zrodlo: 'punkt', zrodloId: p.id, poz: poz++ });
    };
    dodaj(przed, s?.coveredPhotos);
    dodaj(po, s?.photos);
  }
  for (const w of projekt.construction?.journal ?? []) {
    if (w.stageId !== etapId) continue;
    const cel = w.kind === 'acceptance' ? przed : po;
    for (const id of w.photos) {
      cel.push({ id, data: w.date, zrodlo: 'wpis', zrodloId: w.id, poz: poz++ });
    }
  }
  const porzadek = (a: Zdjecie & { poz: number }, b: Zdjecie & { poz: number }): number =>
    (a.data === null ? 1 : 0) - (b.data === null ? 1 : 0) ||
    (a.data ?? '').localeCompare(b.data ?? '') ||
    (a.zrodlo === b.zrodlo ? 0 : a.zrodlo === 'punkt' ? -1 : 1) ||
    a.poz - b.poz;
  const wynik = (l: (Zdjecie & { poz: number })[]): Zdjecie[] => {
    const widziane = new Set<string>();
    return l
      .sort(porzadek)
      .filter((z) => !widziane.has(z.id) && widziane.add(z.id))
      .map(({ id, data, zrodlo, zrodloId }) => ({ id, data, zrodlo, zrodloId }));
  };
  return { przed: wynik(przed), po: wynik(po) };
}
