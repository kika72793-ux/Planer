import type { Projekt } from '@/projekt/schemat';
import { type FormyLiczebnika, PUNKTY, zLiczba } from '@/wspolne/liczebniki';
import { ASYSTENT_WLACZONY, POMOC_WLACZONA } from './asystentFlaga';
import { BUDOWA_WLACZONA } from './budowaFlaga';
import { CENY_WLACZONE } from './cenyFlaga';
import { type FunkcjaId, KOSZTORYS_WLACZONY, nowePoza, wyl as wylPamiec } from './funkcje';
import { GEOPORTAL_WLACZONY } from './geoportalFlaga';
import { GOTOWCE_WLACZONE } from './gotowceFlaga';
import { PORADNIKI_WLACZONE } from './poradnikiFlaga';

/**
 * Zestawy funkcji i opisy okna „Ustawienia → Funkcje” (ADR-049 p. 3–6). Moduł leniwy — poza JS
 * startowym (budżet, ADR-021). Preferencja: `{ v: 1, f: 2, z, wyl, p, zz }` w `localStorage` (per urządzenie).
 */

export type IdZestawu = 'prosty' | 'pelny' | 'ekspert';
export type Zestaw = IdZestawu | 'wlasny';
export type Poziom = IdZestawu;

export const KLUCZ_FUNKCJI = 'planer-dzialki:funkcje';

export interface OpisFunkcji {
  id: FunkcjaId;
  nazwa: string;
  /** Opis: co funkcja pokazuje (przy „Warianty” — co ukryje wyłączenie). */
  znika: string;
  /** Funkcja wymagana do działania tej (ADR-049 p. 5). */
  wymaga?: FunkcjaId;
}

export const FUNKCJE: readonly OpisFunkcji[] = [
  {
    id: 'plan-budowy',
    nazwa: 'Plan budowy',
    znika: 'Pokazuje: harmonogram, oś czasu, suwak budowy w 3D i notatnik budowy.',
  },
  {
    id: 'listy',
    nazwa: 'Listy kontrolne',
    znika: 'Pokazuje: listy kontrolne etapów budowy i kartę „Co teraz”.',
  },
  {
    id: 'kosztorys',
    nazwa: 'Kosztorys i wydatki',
    znika: 'Pokazuje: kosztorys, budżet i wydatki (ceny też są od niego zależne).',
  },
  {
    id: 'ceny',
    nazwa: 'Ceny, sklepy i lista zakupów',
    znika: 'Pokazuje: ceny, sklepy i listę zakupów.',
    wymaga: 'kosztorys',
  },
  {
    id: 'poradniki',
    nazwa: 'Poradniki i słownik',
    znika:
      'Pokazuje: przycisk Poradniki i objaśnienia trudnych słów (kliknięcie podkreślonego słowa).',
  },
  {
    id: 'asystent',
    nazwa: 'Asystent „krok po kroku”',
    znika: 'Pokazuje: przycisk asystenta prowadzącego.',
  },
  {
    id: 'podpowiedzi',
    nazwa: 'Podpowiedzi',
    znika: 'Pokazuje: przyciski pomocy w panelach oraz karty „Co teraz” i „Co dalej?”.',
  },
  {
    id: 'gotowce',
    nazwa: 'Kreator domu i gotowe układy',
    znika: 'Pokazuje: kreator domu i gotowe układy.',
  },
  {
    id: 'meble',
    nazwa: 'Meble i wnętrza',
    znika: 'Pokazuje: paletę mebli, sekcję mebli i karty stylów (meble w rzucie i 3D zostają).',
  },
  {
    id: 'geoportal',
    nazwa: 'Geoportal',
    znika: 'Pokazuje: zdjęcie i teren z geoportalu.',
  },
  {
    id: 'przerwy',
    nazwa: 'Przerwy technologiczne',
    znika: 'Pokazuje: przerwy technologiczne i rezerwę pogodową w harmonogramie.',
    wymaga: 'plan-budowy',
  },
  {
    id: 'finanse-budowy',
    nazwa: 'Finanse budowy (transze i kredyt)',
    znika: 'Pokazuje: transze kredytu, harmonogram rzeczowo-finansowy i ratę informacyjną.',
    wymaga: 'kosztorys',
  },
  {
    id: 'zmiany',
    nazwa: 'Zmiany zakresu (aneksy)',
    znika: 'Pokazuje: rejestr zmian zakresu i ich wpływ na koszt.',
    wymaga: 'kosztorys',
  },
  {
    id: 'protokoly',
    nazwa: 'Protokoły prób i przypomnienia',
    znika: 'Pokazuje: protokoły prób i okresowe przypomnienia przy punktach list.',
    wymaga: 'listy',
  },
  {
    id: 'wpisy-kierownika',
    nazwa: 'Wpisy dla kierownika budowy',
    znika: 'Pokazuje: zestawienie wpisów dla kierownika budowy i jego eksport.',
    wymaga: 'plan-budowy',
  },
  {
    id: 'energia',
    nazwa: 'Ciepło ścian i okien (współczynnik U)',
    znika: 'Pokazuje: sprawdzenie współczynnika U ścian, dachu, podłogi, okien i drzwi.',
  },
  {
    id: 'wskazniki',
    nazwa: 'Wskaźniki kosztów',
    znika: 'Pokazuje: wskaźniki kosztów zł/m² do porównania.',
    wymaga: 'kosztorys',
  },
  {
    id: 'raport-postepu',
    nazwa: 'Raport postępu',
    znika: 'Pokazuje: raport postępu (PDF) i zdjęcia „przed i po”.',
  },
  {
    id: 'eksport-cad',
    nazwa: 'Eksport do CAD (DXF)',
    znika: 'Pokazuje: eksport rzutu do pliku DXF.',
  },
  {
    id: 'rysunek-pro',
    nazwa: 'Rysunek dla profesjonalisty',
    znika: 'Pokazuje: wymiary wewnętrzne i warstwy rzutu.',
  },
  {
    id: 'warianty',
    nazwa: 'Warianty projektu',
    znika: 'Ukryje sekcję wariantów (zapisane warianty zostają).',
  },
];

/** Funkcje dodane w etapie 22 — okno „Funkcje” pokazuje je w osobnej grupie (zwiniętej w „Prostym”). */
export const DLA_FACHOWCA: readonly FunkcjaId[] = [
  'przerwy',
  'finanse-budowy',
  'zmiany',
  'protokoly',
  'wpisy-kierownika',
  'energia',
  'wskazniki',
  'raport-postepu',
  'eksport-cad',
  'rysunek-pro',
  'warianty',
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
    wyl: ['ceny', ...nowePoza('prosty')],
    zz: false,
  },
  {
    id: 'pelny',
    nazwa: 'Pełny',
    dlaKogo: 'Dla większości osób — cała aplikacja z podpowiedziami.',
    wyl: nowePoza('pelny'),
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

/** Pełna preferencja z `localStorage`; braki i błędy → zestaw „Pełny”. Bez `f: 2` nowe funkcje
 * dostają domyślną wartość zestawu (ADR-051 p. 11). */
export function wczytajPreferencje(): Preferencja {
  const p = odczytaj();
  const z = typeof p.z === 'string' && (p.z === 'wlasny' || ID_ZESTAWOW.has(p.z)) ? p.z : 'pelny';
  const wyl = [...(Array.isArray(p.wyl) ? p.wyl : []), ...nowePoza(z, p.f)].filter(
    (x, i, t): x is FunkcjaId => typeof x === 'string' && ID_FUNKCJI.has(x) && t.indexOf(x) === i,
  );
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

/** Zapis preferencji: lista wyłączonych trafia też do pamięci (`wyl` z `funkcje.ts`), reszta pól do klucza. */
export function zapiszPreferencje(pref: Preferencja): void {
  wylPamiec.splice(0, wylPamiec.length, ...pref.wyl);
  try {
    localStorage.setItem(
      KLUCZ_FUNKCJI,
      JSON.stringify({
        ...odczytaj(),
        v: 1,
        f: 2,
        z: pref.z,
        wyl: pref.wyl,
        p: pref.p,
        zz: pref.zz,
      }),
    );
  } catch {
    /* tylko pamięć */
  }
}

export const preferencjaZestawu = (id: IdZestawu): Preferencja => {
  const z = ZESTAWY.find((x) => x.id === id);
  return { z: id, wyl: [...(z?.wyl ?? [])], p: id, zz: z?.zz ?? false };
};

/** Funkcje wyłączone razem z `id` (zależne od niego, jeszcze włączone). */
export const wylaczoneRazem = (wyl: readonly FunkcjaId[], id: FunkcjaId): OpisFunkcji[] =>
  FUNKCJE.filter((f) => f.wymaga === id && !wyl.includes(f.id));

/** Wyłączenie funkcji wyłącza też zależne (ADR-049 p. 5). Zwraca nową listę wyłączonych. */
export function przelaczFunkcje(wyl: readonly FunkcjaId[], id: FunkcjaId, wlacz: boolean) {
  const reszta = wyl.filter((x) => x !== id);
  if (wlacz) return reszta;
  return [...reszta, id, ...wylaczoneRazem(reszta, id).map((f) => f.id)];
}

const WPISY: FormyLiczebnika = ['wpis', 'wpisy', 'wpisów'];
const PRZEGRODY: FormyLiczebnika = ['przegroda', 'przegrody', 'przegród'];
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
    case 'finanse-budowy': {
      const n = (c?.tranches?.length ?? 0) + (c?.loan ? 1 : 0);
      return n > 0 ? `${zLiczba(n, WPISY)} (transze i kredyt)` : null;
    }
    case 'zmiany': {
      const n = c?.changes?.length ?? 0;
      return n > 0 ? `${zLiczba(n, WPISY)} (zmiany zakresu)` : null;
    }
    case 'przerwy': {
      const b = p.construction;
      const n = Object.keys(b?.gaps ?? {}).length + (b?.weatherReserve === undefined ? 0 : 1);
      return n > 0 ? `${zLiczba(n, WPISY)} (przerwy i rezerwa pogodowa)` : null;
    }
    case 'protokoly': {
      const n = Object.values(p.checks?.state ?? {}).reduce(
        (suma, s) => suma + (s.protocols?.length ?? 0),
        0,
      );
      return n > 0 ? `${zLiczba(n, WPISY)} (protokoły)` : null;
    }
    case 'energia': {
      const n = p.energy?.partitions.length ?? 0;
      return n > 0 ? zLiczba(n, PRZEGRODY) : null;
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
