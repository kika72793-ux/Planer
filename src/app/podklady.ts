import { del, get, set, type UseStore } from 'idb-keyval';
import { utworzMagazynZamykany } from '@/zapis/magazynIdb';
import type { Punkt } from '@/geometria/odcinki';
import type { Podklad, StanPodkladow, ZdjecieDomu } from '@/ui/podklad';
import { PUSTE_PODKLADY } from '@/ui/podklad';

/**
 * Podkłady jako stan lokalny przeglądarki (nie w pliku projektu, bez zmiany schematu): jeden
 * globalny zapis w osobnym magazynie IndexedDB. Odczyt jest odporny na uszkodzone dane
 * (zwraca pusty stan), a zapis i usunięcie nie rzucają wyjątków (tryb prywatny, brak miejsca).
 */

const KLUCZ = 'globalne';
const MAKS_BOK_PX = 2048;

let magazyn: UseStore | undefined;
const domyslny = (): UseStore =>
  (magazyn ??= utworzMagazynZamykany('planer-dzialki-podklady', 'podklady'));

const liczba = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const punkt = (x: unknown): x is Punkt => Array.isArray(x) && x.length === 2 && x.every(liczba);
const obraz = (x: unknown): x is string => typeof x === 'string' && x.startsWith('data:image/');

function rzut(x: unknown): Podklad | null {
  const o = x as Partial<Podklad> | null;
  if (!o || typeof o !== 'object') return null;
  if (
    typeof o.id !== 'string' ||
    !obraz(o.obraz) ||
    !liczba(o.szerokoscPx) ||
    !liczba(o.wysokoscPx) ||
    !punkt(o.pos) ||
    !liczba(o.rot) ||
    !liczba(o.skala) ||
    !liczba(o.przezroczystosc) ||
    typeof o.widoczny !== 'boolean' ||
    o.szerokoscPx <= 0 ||
    o.wysokoscPx <= 0 ||
    o.skala <= 0
  )
    return null;
  return { ...o, przezroczystosc: Math.min(1, Math.max(0, o.przezroczystosc)) } as Podklad;
}

function zdjecie(x: unknown): ZdjecieDomu | null {
  const o = x as Partial<ZdjecieDomu> | null;
  if (!o || typeof o !== 'object') return null;
  if (
    typeof o.id !== 'string' ||
    !obraz(o.obraz) ||
    !liczba(o.szerokoscPx) ||
    !liczba(o.wysokoscPx) ||
    !punkt(o.pos) ||
    !liczba(o.kierunek) ||
    !liczba(o.szerokosc) ||
    typeof o.widoczny !== 'boolean' ||
    o.szerokoscPx <= 0 ||
    o.wysokoscPx <= 0 ||
    o.szerokosc <= 0
  )
    return null;
  return o as ZdjecieDomu;
}

/** Sprawdza dane odczytane z magazynu; to, co uszkodzone, jest pomijane. */
export function sprawdzPodklady(x: unknown): StanPodkladow {
  const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
  return { rzut: rzut(o.rzut), zdjecie: zdjecie(o.zdjecie) };
}

export async function wczytajPodklady(sklep?: UseStore): Promise<StanPodkladow> {
  try {
    return sprawdzPodklady(await get(KLUCZ, sklep ?? domyslny()));
  } catch {
    return PUSTE_PODKLADY;
  }
}

/** Zapisuje stan; zwraca false, gdy się nie udało (np. brak miejsca). */
export async function zapiszPodklady(stan: StanPodkladow, sklep?: UseStore): Promise<boolean> {
  try {
    if (!stan.rzut && !stan.zdjecie) await del(KLUCZ, sklep ?? domyslny());
    else await set(KLUCZ, stan, sklep ?? domyslny());
    return true;
  } catch {
    return false;
  }
}

export interface WczytanyObraz {
  obraz: string;
  szerokoscPx: number;
  wysokoscPx: number;
}

/** Wczytuje JPG/PNG, zmniejsza do `MAKS_BOK_PX` i zwraca jako data URL. */
export async function wczytajObraz(plik: File): Promise<WczytanyObraz | null> {
  if (!/^image\/(png|jpeg)$/.test(plik.type)) return null;
  try {
    const adres = URL.createObjectURL(plik);
    try {
      const img = await new Promise<HTMLImageElement>((ok, blad) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = () => blad(new Error('obraz'));
        i.src = adres;
      });
      const w = img.naturalWidth;
      const h = img.naturalHeight;
      if (!w || !h) return null;
      const k = Math.min(1, MAKS_BOK_PX / Math.max(w, h));
      const sz = Math.max(1, Math.round(w * k));
      const wy = Math.max(1, Math.round(h * k));
      const plotno = document.createElement('canvas');
      plotno.width = sz;
      plotno.height = wy;
      const ctx = plotno.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(img, 0, 0, sz, wy);
      const dane = plotno.toDataURL(plik.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.9);
      return { obraz: dane, szerokoscPx: sz, wysokoscPx: wy };
    } finally {
      URL.revokeObjectURL(adres);
    }
  } catch {
    return null;
  }
}
