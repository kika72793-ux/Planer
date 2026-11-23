import type { Projekt } from '@/projekt/schemat';
import { type FormyLiczebnika, PUNKTY, zLiczba } from '@/wspolne/liczebniki';
import { ASYSTENT_WLACZONY, POMOC_WLACZONA } from './asystentFlaga';
import { BUDOWA_WLACZONA } from './budowaFlaga';
import { CENY_WLACZONE } from './cenyFlaga';
import { type FunkcjaId, KOSZTORYS_WLACZONY, ustawWylaczone } from './funkcje';
import { GEOPORTAL_WLACZONY } from './geoportalFlaga';
import { GOTOWCE_WLACZONE } from './gotowceFlaga';
import { PORADNIKI_WLACZONE } from './poradnikiFlaga';

/**
 * Zestawy funkcji i opisy okna „Ustawienia → Funkcje” (ADR-049 p. 3–6). Moduł leniwy — poza JS
 * startowym (budżet, ADR-021). Preferencja: `{ v: 1, z, wyl, p, zz }` w `localStorage` (per urządzenie).
 */

export type IdZestawu = 'prosty' | 'pelny' | 'ekspert';
export type Zestaw = IdZestawu | 'wlasny';
export type Poziom = IdZestawu;

export const KLUCZ_FUNKCJI = 'planer-dzialki:funkcje';

export interface OpisFunkcji {
  id: FunkcjaId;
  nazwa: string;
  /** „Co zniknie” po wyłączeniu. */
  znika: string;
  /** Funkcja wymagana do działania tej (ADR-049 p. 5). */
  wymaga?: FunkcjaId;
}

export const FUNKCJE: readonly OpisFunkcji[] = [
  {
    id: 'plan-budowy',
    nazwa: 'Plan budowy',
    znika: 'Zniknie harmonogram, oś czasu, suwak budowy w 3D i notatnik budowy.',
  },
  {
    id: 'listy',
    nazwa: 'Listy kontrolne',
    znika: 'Zniknią listy kontrolne etapów budowy i karta „Co teraz”.',
  },
  {
    id: 'kosztorys',
    nazwa: 'Kosztorys i wydatki',
    znika: 'Zniknie kosztorys, budżet i wydatki (razem z nimi także ceny).',
  },
  {
    id: 'ceny',
    nazwa: 'Ceny, sklepy i lista zakupów',
    znika: 'Znikną ceny, sklepy i lista zakupów.',
    wymaga: 'kosztorys',
  },
  {
    id: 'poradniki',
    nazwa: 'Poradniki i słownik',
    znika:
      'Zniknie przycisk Poradniki i objaśnienia trudnych słów (kliknięcie podkreślonego słowa).',
  },
  {
    id: 'asystent',
    nazwa: 'Asystent „krok po kroku”',
    znika: 'Zniknie przycisk asystenta prowadzącego.',
  },
  {
    id: 'podpowiedzi',
    nazwa: 'Podpowiedzi',
    znika: 'Znikną przyciski pomocy w panelach oraz karty „Co teraz” i „Co dalej?”.',
  },
  {
    id: 'gotowce',
    nazwa: 'Kreator domu i gotowe układy',
    znika: 'Zniknie kreator domu i gotowe układy.',
  },
  {
    id: 'meble',
    nazwa: 'Meble i wnętrza',
    znika: 'Zniknie paleta mebli, sekcja mebli i karty stylów (meble w rzucie i 3D zostają).',
  },
  {
    id: 'geoportal',
    nazwa: 'Geoportal',
    znika: 'Zniknie zdjęcie i teren z geoportalu.',
  },
];

export interface OpisZestawu {
  id: IdZestawu;
  nazwa: string;
  dlaKogo: string;
  wyl: readonly FunkcjaId[];
  zz: boolean;
}

/** Tabela zestawów z ADR-049 p. 6. */
export const ZESTAWY: readonly OpisZestawu[] = [
  {
    id: 'prosty',
    nazwa: 'Prosty',
    dlaKogo:
      'Dla osoby, która dopiero zaczyna: mniej punktów, objaśnienia i karta „Co teraz”. Bez cen sklepów.',
    wyl: ['ceny'],
    zz: false,
  },
  {
    id: 'pelny',
    nazwa: 'Pełny',
    dlaKogo: 'Dla większości osób — cała aplikacja z podpowiedziami.',
    wyl: [],
    zz: false,
  },
  {
    id: 'ekspert',
    nazwa: 'Ekspert',
    dlaKogo: 'Dla kierownika budowy i fachowca — bez asystenta i pomocy.',
    wyl: ['asystent', 'podpowiedzi'],
    zz: true,
  },
];

/** Czy funkcja istnieje w tej wersji (wdrożenie, ADR-049 p. 1). */
export function funkcjaWdrozona(id: FunkcjaId): boolean {
  switch (id) {
    case 'plan-budowy':
      return BUDOWA_WLACZONA;
    case 'kosztorys':
      return KOSZTORYS_WLACZONY;
    case 'ceny':
      return CENY_WLACZONE;
    case 'poradniki':
      return PORADNIKI_WLACZONE;
    case 'asystent':
      return ASYSTENT_WLACZONY;
    case 'podpowiedzi':
      return POMOC_WLACZONA;
    case 'gotowce':
      return GOTOWCE_WLACZONE;
    case 'geoportal':
      return GEOPORTAL_WLACZONY || import.meta.env.DEV || import.meta.env.MODE === 'e2e';
    default:
      return true;
  }
}

export interface Preferencja {
  z: Zestaw;
  wyl: FunkcjaId[];
  p: Poziom;
  zz: boolean;
}

const ID_FUNKCJI = new Set<string>(FUNKCJE.map((f) => f.id));
const ID_ZESTAWOW = new Set<string>(ZESTAWY.map((z) => z.id));

function odczytaj(): Record<string, unknown> {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(KLUCZ_FUNKCJI) ?? '{}');
    if (p && typeof p === 'object' && (p as { v?: unknown }).v === 1)
      return p as Record<string, unknown>;
  } catch {
    /* brak magazynu albo zły JSON */
  }
  return {};
}

/** Pełna preferencja z `localStorage`; braki i błędy → zestaw „Pełny”. */
export function wczytajPreferencje(): Preferencja {
  const p = odczytaj();
  const wyl = (Array.isArray(p.wyl) ? p.wyl : []).filter(
    (x): x is FunkcjaId => typeof x === 'string' && ID_FUNKCJI.has(x),
  );
  const z = typeof p.z === 'string' && (p.z === 'wlasny' || ID_ZESTAWOW.has(p.z)) ? p.z : 'pelny';
  const poz = typeof p.p === 'string' && ID_ZESTAWOW.has(p.p) ? p.p : 'pelny';
  return { z: z as Zestaw, wyl, p: poz as Poziom, zz: p.zz === true };
}

/** Czy zestaw jest zapisany w preferencji urządzenia (a nie domyślny, bo nic nie zapisano). */
export function zestawZapisany(): boolean {
  const z = odczytaj().z;
  return typeof z === 'string' && (z === 'wlasny' || ID_ZESTAWOW.has(z));
}

/** Poziom szczegółów dla paneli (ADR-049 p. 6): prosty / pełny / ekspert. */
export const poziomSzczegolow = (): Poziom => wczytajPreferencje().p;

/** „Odbiory: wymagaj zdjęcia przed zakryciem”. */
export const wymagajZdjeciaPrzedZakryciem = (): boolean => wczytajPreferencje().zz;

/** Zapis preferencji: lista wyłączonych trafia też do pamięci (`ustawWylaczone`), reszta pól do klucza. */
export function zapiszPreferencje(pref: Preferencja): void {
  ustawWylaczone(pref.wyl);
  try {
    localStorage.setItem(
      KLUCZ_FUNKCJI,
      JSON.stringify({ ...odczytaj(), v: 1, z: pref.z, wyl: pref.wyl, p: pref.p, zz: pref.zz }),
    );
  } catch {
    /* tylko pamięć */
  }
}

export const preferencjaZestawu = (id: IdZestawu): Preferencja => {
  const z = ZESTAWY.find((x) => x.id === id);
  return { z: id, wyl: [...(z?.wyl ?? [])], p: id, zz: z?.zz ?? false };
};

/** Wyłączenie `kosztorys` wyłącza też `ceny` (ADR-049 p. 5). Zwraca nową listę wyłączonych. */
export function przelaczFunkcje(wyl: readonly FunkcjaId[], id: FunkcjaId, wlacz: boolean) {
  const reszta = wyl.filter((x) => x !== id);
  if (wlacz) return reszta;
  const lista = [...reszta, id];
  if (id === 'kosztorys' && !lista.includes('ceny')) lista.push('ceny');
  return lista;
}

const WPISY: FormyLiczebnika = ['wpis', 'wpisy', 'wpisów'];
const MEBLE: FormyLiczebnika = ['mebel', 'meble', 'mebli'];

/** Plakietka „w tym projekcie są dane” (np. „12 wydatków”) albo `null`. */
export function danePrzyFunkcji(id: FunkcjaId, p: Projekt): string | null {
  const c = p.costs;
  switch (id) {
    case 'kosztorys': {
      const n = c ? c.expenses.length + c.items.length : 0;
      return n > 0 ? `${zLiczba(n, WPISY)} (wydatki i pozycje własne)` : null;
    }
    case 'ceny': {
      const n = (c?.shops?.length ?? 0) + (c?.quotes?.length ?? 0);
      return n > 0 ? `${zLiczba(n, WPISY)} (sklepy i notowania)` : null;
    }
    case 'plan-budowy': {
      const b = p.construction;
      const n = b ? Object.keys(b.steps).length + b.journal.length : 0;
      return n > 0 ? `${zLiczba(n, WPISY)} (kroki i notatnik)` : null;
    }
    case 'listy': {
      const k = p.checks;
      const n = k ? Object.keys(k.state).length + k.custom.length : 0;
      return n > 0 ? `${zLiczba(n, PUNKTY)} z odhaczeniami` : null;
    }
    case 'meble': {
      let n = 0;
      for (const o of p.objects)
        if (o.type === 'house') for (const f of o.floors) n += f.furniture.length;
      return n > 0 ? zLiczba(n, MEBLE) : null;
    }
    default:
      return null;
  }
}
