import { createStore, del, get, getMany, keys, set, type UseStore } from 'idb-keyval';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { StanHistorii } from '@/projekt/historia';
import type { Projekt } from '@/projekt/schemat';
import { magazynAutozapisu } from '@/zapis/autozapis';

/**
 * Magazyn zdjęć notatnika budowy (ADR-041, wzór: podklady.ts z E8-02). Zdjęcia żyją w IndexedDB
 * przeglądarki, a w pliku projektu jest tylko ich id (`zdj-…`). Zdjęcie jest zmniejszane do
 * `MAKS_BOK_PX`, obok powstaje miniatura. Wszystkie funkcje zwracają `Wynik` i nie rzucają
 * (tryb prywatny, brak miejsca, uszkodzony wpis). Moduł ładować tylko leniwie.
 */

export const MAKS_BOK_PX = 2048;
export const BOK_MINIATURY_PX = 320;
/** Zdjęcia młodsze niż to nie są sprzątane (wpis mógł jeszcze nie trafić do projektu). */
export const MIN_WIEK_SPRZATANIA_MS = 60 * 60 * 1000;

const TYPY = ['image/jpeg', 'image/png', 'image/webp'] as const;
const WZORZEC_ID = /zdj-[a-z0-9]{12,32}/g;
const DOKLADNY_ID = /^zdj-[a-z0-9]{12,32}$/;

export interface MetadaneZdjecia {
  id: string;
  /** Wymiary zdjęcia po zmniejszeniu. */
  szerokoscPx: number;
  wysokoscPx: number;
  miniaturaSzerokoscPx: number;
  miniaturaWysokoscPx: number;
  typ: string;
  bajty: number;
  /** Czas dodania, ISO 8601. */
  dodano: string;
}

interface WpisZdjecia extends MetadaneZdjecia {
  obraz: Blob;
  miniatura: Blob;
}

export interface ZdjecieBudowy {
  meta: MetadaneZdjecia;
  obraz: Blob;
  miniatura: Blob;
}

/** Dekodowanie i rysowanie obrazu — wstrzykiwane, bo w Node nie ma canvas. */
export interface Przetwarzacz {
  wymiary(zrodlo: Blob): Promise<{ szerokosc: number; wysokosc: number }>;
  zmniejsz(zrodlo: Blob, szerokosc: number, wysokosc: number, typ: string): Promise<Blob>;
  /** Zamyka zdekodowany obraz po przetworzeniu (opcjonalne — fałszywe przetwarzacze go nie mają). */
  zwolnij?(): Promise<void>;
}

let magazyn: UseStore | undefined;
const domyslny = (): UseStore => (magazyn ??= createStore('planer-dzialki-zdjecia', 'zdjecia'));

const liczbaDodatnia = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x) && x > 0;

const komunikat = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Wymiary po zmniejszeniu tak, by dłuższy bok ≤ `maks`; nigdy nie powiększa. */
export function wymiaryPoZmniejszeniu(
  szerokosc: number,
  wysokosc: number,
  maks: number,
): { szerokosc: number; wysokosc: number } {
  const k = Math.min(1, maks / Math.max(szerokosc, wysokosc));
  return {
    szerokosc: Math.max(1, Math.round(szerokosc * k)),
    wysokosc: Math.max(1, Math.round(wysokosc * k)),
  };
}

export function nowyIdZdjecia(): string {
  const znaki = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const losowe = new Uint8Array(16);
  globalThis.crypto.getRandomValues(losowe);
  return `zdj-${Array.from(losowe, (b) => znaki[b % znaki.length]).join('')}`;
}

/** Zdekodowany obraz: wymiary, rysowanie na płótnie i zwolnienie zasobów. */
interface Zdekodowany {
  szerokosc: number;
  wysokosc: number;
  rysuj(
    ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    w: number,
    h: number,
  ): void;
  zamknij(): void;
}

/** Dekodowanie raz: `createImageBitmap`, a bez niego (albo przy błędzie) — element `<img>`. */
async function dekoduj(zrodlo: Blob): Promise<Zdekodowany> {
  try {
    const bmp = await createImageBitmap(zrodlo);
    return {
      szerokosc: bmp.width,
      wysokosc: bmp.height,
      rysuj: (ctx, w, h) => ctx.drawImage(bmp, 0, 0, w, h),
      zamknij: () => bmp.close(),
    };
  } catch {
    const url = URL.createObjectURL(zrodlo);
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch (e) {
      URL.revokeObjectURL(url);
      throw e;
    }
    return {
      szerokosc: img.naturalWidth,
      wysokosc: img.naturalHeight,
      rysuj: (ctx, w, h) => ctx.drawImage(img, 0, 0, w, h),
      zamknij: () => URL.revokeObjectURL(url),
    };
  }
}

/** Płótno do zmniejszania: `OffscreenCanvas`, a bez niego zwykłe `<canvas>`. */
async function zmniejszNaPlotnie(
  obraz: Zdekodowany,
  szerokosc: number,
  wysokosc: number,
  typ: string,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const plotno = new OffscreenCanvas(szerokosc, wysokosc);
    const ctx = plotno.getContext('2d');
    if (!ctx) throw new Error('Brak kontekstu rysowania');
    obraz.rysuj(ctx, szerokosc, wysokosc);
    return plotno.convertToBlob({ type: typ, quality: 0.85 });
  }
  const plotno = document.createElement('canvas');
  plotno.width = szerokosc;
  plotno.height = wysokosc;
  const ctx = plotno.getContext('2d');
  if (!ctx) throw new Error('Brak kontekstu rysowania');
  obraz.rysuj(ctx, szerokosc, wysokosc);
  return new Promise((ok, blad) =>
    plotno.toBlob((b) => (b ? ok(b) : blad(new Error('Nie udało się zapisać obrazu'))), typ, 0.85),
  );
}

/**
 * Przetwarzacz przeglądarkowy (canvas); w testach zastępowany. Obraz jest dekodowany jeden raz
 * (wymiary, zdjęcie i miniatura korzystają z tego samego dekodowania); `zwolnij` je zamyka.
 */
export function przetwarzaczPrzegladarki(): Przetwarzacz {
  let zrodloObrazu: Blob | null = null;
  let obraz: Promise<Zdekodowany> | null = null;
  const dekodowany = (zrodlo: Blob) => {
    if (zrodloObrazu !== zrodlo || !obraz) {
      zrodloObrazu = zrodlo;
      obraz = dekoduj(zrodlo);
    }
    return obraz;
  };
  return {
    async wymiary(zrodlo) {
      const o = await dekodowany(zrodlo);
      return { szerokosc: o.szerokosc, wysokosc: o.wysokosc };
    },
    async zmniejsz(zrodlo, szerokosc, wysokosc, typ) {
      return zmniejszNaPlotnie(await dekodowany(zrodlo), szerokosc, wysokosc, typ);
    },
    async zwolnij() {
      const biezacy = obraz;
      zrodloObrazu = null;
      obraz = null;
      if (biezacy) (await biezacy.catch(() => null))?.zamknij();
    },
  };
}

function sprawdzWpis(x: unknown, id: string): WpisZdjecia | null {
  const o = x as Partial<WpisZdjecia> | null;
  if (!o || typeof o !== 'object') return null;
  if (
    o.id !== id ||
    !liczbaDodatnia(o.szerokoscPx) ||
    !liczbaDodatnia(o.wysokoscPx) ||
    !liczbaDodatnia(o.miniaturaSzerokoscPx) ||
    !liczbaDodatnia(o.miniaturaWysokoscPx) ||
    typeof o.typ !== 'string' ||
    typeof o.bajty !== 'number' ||
    typeof o.dodano !== 'string' ||
    !(o.obraz instanceof Blob) ||
    !(o.miniatura instanceof Blob)
  )
    return null;
  return o as WpisZdjecia;
}

const meta = ({ obraz: _o, miniatura: _m, ...m }: WpisZdjecia): MetadaneZdjecia => m;

export interface OpcjeMagazynu {
  sklep?: UseStore;
  przetwarzacz?: Przetwarzacz;
  czas?: Date;
  id?: string;
}

/** Zmniejsza zdjęcie (2048 px), robi miniaturę (320 px) i zapisuje. */
export async function dodajZdjecie(
  plik: Blob,
  opcje: OpcjeMagazynu = {},
): Promise<Wynik<MetadaneZdjecia>> {
  if (!(TYPY as readonly string[]).includes(plik.type))
    return porazka('Obsługiwane są zdjęcia JPG, PNG i WebP');
  let wpis: WpisZdjecia;
  const p = opcje.przetwarzacz ?? przetwarzaczPrzegladarki();
  try {
    const zrodlo = await p.wymiary(plik);
    if (!liczbaDodatnia(zrodlo.szerokosc) || !liczbaDodatnia(zrodlo.wysokosc))
      return porazka('Nie udało się odczytać zdjęcia');
    const duze = wymiaryPoZmniejszeniu(zrodlo.szerokosc, zrodlo.wysokosc, MAKS_BOK_PX);
    const male = wymiaryPoZmniejszeniu(zrodlo.szerokosc, zrodlo.wysokosc, BOK_MINIATURY_PX);
    const typ = plik.type === 'image/png' ? 'image/png' : 'image/jpeg';
    const obraz = await p.zmniejsz(plik, duze.szerokosc, duze.wysokosc, typ);
    const miniatura = await p.zmniejsz(plik, male.szerokosc, male.wysokosc, 'image/jpeg');
    wpis = {
      id: opcje.id ?? nowyIdZdjecia(),
      szerokoscPx: duze.szerokosc,
      wysokoscPx: duze.wysokosc,
      miniaturaSzerokoscPx: male.szerokosc,
      miniaturaWysokoscPx: male.wysokosc,
      typ,
      bajty: obraz.size + miniatura.size,
      dodano: (opcje.czas ?? new Date()).toISOString(),
      obraz,
      miniatura,
    };
  } catch (e) {
    return porazka(`Nie udało się przetworzyć zdjęcia: ${komunikat(e)}`);
  } finally {
    await p.zwolnij?.().catch(() => undefined);
  }
  try {
    await set(wpis.id, wpis, opcje.sklep ?? domyslny());
    return sukces(meta(wpis));
  } catch (e) {
    return porazka(`Nie udało się zapisać zdjęcia (brak miejsca?): ${komunikat(e)}`);
  }
}

/** Zdjęcie z magazynu; brak albo uszkodzony wpis → `sukces(null)`. */
export async function wczytajZdjecie(
  id: string,
  sklep?: UseStore,
): Promise<Wynik<ZdjecieBudowy | null>> {
  if (!DOKLADNY_ID.test(id)) return sukces(null);
  try {
    const wpis = sprawdzWpis(await get(id, sklep ?? domyslny()), id);
    return sukces(wpis ? { meta: meta(wpis), obraz: wpis.obraz, miniatura: wpis.miniatura } : null);
  } catch (e) {
    return porazka(`Pamięć zdjęć jest niedostępna: ${komunikat(e)}`);
  }
}

export async function usunZdjecie(id: string, sklep?: UseStore): Promise<Wynik<true>> {
  try {
    await del(id, sklep ?? domyslny());
    return sukces(true);
  } catch (e) {
    return porazka(`Nie udało się usunąć zdjęcia: ${komunikat(e)}`);
  }
}

/** Prosi przeglądarkę o trwały magazyn; `false` = odmowa lub brak obsługi. */
export async function zadajTrwalosc(): Promise<Wynik<boolean>> {
  try {
    const s = globalThis.navigator?.storage;
    if (!s?.persist) return sukces(false);
    return sukces(await s.persist());
  } catch (e) {
    return porazka(`Nie udało się poprosić o trwały magazyn: ${komunikat(e)}`);
  }
}

export interface Zajetosc {
  uzyteBajty: number;
  limitBajtow: number;
}

/** Zajętość magazynu przeglądarki; `null`, gdy przeglądarka jej nie podaje. */
export async function zajetosc(): Promise<Wynik<Zajetosc | null>> {
  try {
    const s = globalThis.navigator?.storage;
    if (!s?.estimate) return sukces(null);
    const e = await s.estimate();
    if (typeof e.usage !== 'number' || typeof e.quota !== 'number') return sukces(null);
    return sukces({ uzyteBajty: e.usage, limitBajtow: e.quota });
  } catch (e) {
    return porazka(`Nie udało się odczytać zajętości: ${komunikat(e)}`);
  }
}

export interface OpcjeSprzatania {
  projekt: Projekt;
  /** Stosy cofnij/ponów — wpisy dostępne przez cofnij też chronią zdjęcia. */
  historia?: Pick<StanHistorii, 'cofnij' | 'ponow'>;
  sklep?: UseStore;
  sklepAutozapisu?: UseStore;
  teraz?: Date;
  minWiekMs?: number;
}

export interface WynikSprzatania {
  usuniete: number;
  zachowane: number;
}

const idZTekstu = (tekst: string, do_: Set<string>) => {
  for (const m of tekst.matchAll(WZORZEC_ID)) do_.add(m[0]);
};

/**
 * „Sprzątanie zdjęć”: usuwa tylko zdjęcia, których nie używa projekt, żadna migawka ani
 * autozapis, ani żaden krok cofnij/ponów. Gdy czegokolwiek nie da się odczytać — nic nie usuwa.
 * Użycie wykrywane po id w tekście (odporne na zmiany schematu i na uszkodzone migawki).
 */
export async function sprzatnijZdjecia(opcje: OpcjeSprzatania): Promise<Wynik<WynikSprzatania>> {
  const uzywane = new Set<string>();
  try {
    // `history` (dziennik operacji) pomijamy: wpisy dostępne przez cofnij chroni stos cofania.
    const { history: _h, ...bezDziennika } = opcje.projekt;
    idZTekstu(JSON.stringify(bezDziennika), uzywane);
    if (opcje.historia)
      idZTekstu(JSON.stringify([opcje.historia.cofnij, opcje.historia.ponow]), uzywane);
  } catch (e) {
    return porazka(`Nie udało się przejrzeć projektu: ${komunikat(e)}`);
  }
  try {
    const autozapis = opcje.sklepAutozapisu ?? magazynAutozapisu();
    const [migawki, biezacy] = await getMany(['migawki', 'biezacy'], autozapis);
    idZTekstu(JSON.stringify([migawki ?? null, biezacy ?? null]), uzywane);
  } catch (e) {
    return porazka(`Pamięć migawek jest niedostępna, nic nie usunięto: ${komunikat(e)}`);
  }
  try {
    const sklep = opcje.sklep ?? domyslny();
    const teraz = (opcje.teraz ?? new Date()).getTime();
    const minWiek = opcje.minWiekMs ?? MIN_WIEK_SPRZATANIA_MS;
    let usuniete = 0;
    let zachowane = 0;
    for (const klucz of await keys(sklep)) {
      const id = String(klucz);
      if (uzywane.has(id)) {
        zachowane++;
        continue;
      }
      const wpis = sprawdzWpis(await get(id, sklep), id);
      const wiek = wpis ? teraz - Date.parse(wpis.dodano) : Infinity;
      if (wiek < minWiek) {
        zachowane++;
        continue;
      }
      await del(id, sklep);
      usuniete++;
    }
    return sukces({ usuniete, zachowane });
  } catch (e) {
    return porazka(`Sprzątanie zdjęć nie powiodło się: ${komunikat(e)}`);
  }
}
