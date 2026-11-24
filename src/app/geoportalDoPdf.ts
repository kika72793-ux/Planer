import { utworzKlienta } from '@/gis/klient';
import { dataPobrania } from '@/gis/pamiec';
import { wczytajUslugi, wczytajZrodla, zrodloPoId, type ZrodlaGis } from '@/gis/uslugi';
import type { PlanMozaiki } from '@/gis/ortofoto';
import type { Warstwica } from '@/gis/warstwice';
import type { DzialkaTerenu } from '@/gis/spadki';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { GeoportalPdf } from '@/widok2d/eksportPdf';
import uslugiDane from '@dane/gis/uslugi.json';
import zrodlaDane from '@dane/gis/zrodla.json';
export { geoportalWlaczony } from './geoportalFlaga';
import { zlozObrazMozaiki } from './geoportalMozaika';
import { pobierzGeoportal } from './geoportalPobieranie';
import { uslugiGis } from './uslugiGis';

/**
 * Dane geoportalu do eksportu PDF (E11-06b, ADR-045): wyłącznie z pamięci przeglądarki — klient
 * „bez sieci” nie wysyła żadnych zapytań, więc eksport działa offline i nigdy nie pobiera danych
 * w tle. Brak zapisanych danych → komunikat zamiast opcji.
 */

/** Teksty źródeł z `dane/gis/zrodla.json` (zła struktura pliku wykrywa test, nie zapasowy literał). */
export const ZRODLA_GEOPORTALU = wczytajZrodla(zrodlaDane);
const zrodlaDanych = (): ZrodlaGis | null =>
  ZRODLA_GEOPORTALU.ok ? ZRODLA_GEOPORTALU.wartosc : null;

export const OPIS_BRAK_POLOZENIA =
  'Zaimportuj granicę z ULDK, żeby dołączyć zdjęcie i warstwice do PDF.';
export const OPIS_NIE_ZLOZONO =
  'Nie udało się złożyć zdjęcia z pamięci — wyłącz opcję „Dołącz zdjęcie i warstwice” albo pobierz dane geoportalu ponownie.';
export const OPIS_BRAK_DANYCH =
  'Brak zapisanych danych geoportalu — pobierz je najpierw w panelu „Zdjęcie i teren z geoportalu”.';

export interface DanePdfGeoportalu {
  readonly plan: PlanMozaiki | null;
  /** JPEG mozaiki; `null`, gdy nie składano obrazu albo się nie udało. */
  readonly jpeg: Uint8Array | null;
  readonly linie: readonly Warstwica[] | null;
  /** Data pobrania, RRRR-MM-DD. */
  readonly dataPobrania: string;
}

/** Czy da się złożyć obraz z pamięci (`zlozObraz`) i odczytać jego bajty. */
async function bajtyObrazu(adres: string): Promise<Uint8Array | null> {
  try {
    const odp = await fetch(adres);
    return new Uint8Array(await odp.arrayBuffer());
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(adres);
  }
}

/**
 * Odczyt z pamięci. `zObrazem` = false: tylko sprawdzenie dostępności (bez składania zdjęcia).
 */
export async function danePdfZPamieci(
  site: DzialkaTerenu,
  zObrazem: boolean,
  sygnal: AbortSignal = new AbortController().signal,
): Promise<Wynik<DanePdfGeoportalu, string>> {
  if (site.origin2180 === undefined) return porazka(OPIS_BRAK_POLOZENIA);
  const macierz = wczytajUslugi(uslugiDane);
  if (!macierz.ok) return porazka(OPIS_BRAK_DANYCH);
  const klient = utworzKlienta({
    pobierz: () => Promise.reject(new Error('eksport PDF nie pobiera danych')),
    pamiec: uslugiGis().pamiec,
    czyOnline: () => false,
  });
  let adres: string | null = null;
  const w = await pobierzGeoportal({
    site,
    obrys: null,
    klient,
    macierz: macierz.wartosc,
    zlozObraz: async (plan, bufory) => {
      if (!zObrazem) return null;
      adres = await zlozObrazMozaiki(plan, bufory);
      return adres;
    },
    sygnal,
    postep: () => undefined,
  });
  if (!w.ok) return porazka(OPIS_BRAK_DANYCH);
  const d = w.wartosc;
  const linie = d.linie && d.linie.length > 0 ? d.linie : null; // pusta lista = brak warstwic
  // Zdjęcie bez obrazu (nie złożono) nie trafia do PDF; same warstwice mogą.
  const jpeg = adres === null ? null : await bajtyObrazu(adres);
  if (zObrazem && d.plan !== null && jpeg === null) {
    // zdjęcie jest w pamięci, ale nie złożyło się: nie eksportujemy po cichu bez niego
    return porazka(OPIS_NIE_ZLOZONO);
  }
  if (d.plan === null && linie === null) return porazka(OPIS_BRAK_DANYCH);
  return sukces({
    plan: d.plan,
    jpeg,
    linie,
    dataPobrania: dataPobrania(d.pobrano),
  });
}

/**
 * Zdjęcie i warstwice dla `opisRysunku` (jak `przygotujGeoportalPdf` z `widok2d/geoportalPdf.ts`, te same
 * teksty z `dane/gis/zrodla.json`): zbudowane tu, żeby eksport nie tworzył wspólnego kawałka z warstwą rzutu
 * (budżet JS startowego — lista kawałków w `index`). Null, gdy nie ma ani zdjęcia, ani warstwic.
 */
export function geoportalDlaPdf(d: DanePdfGeoportalu): GeoportalPdf | null {
  const mozaika = d.plan && d.jpeg ? { plan: d.plan, jpeg: d.jpeg } : null;
  const warstwice = d.linie && d.linie.length > 0 ? d.linie : null;
  const z = zrodlaDanych();
  if ((!mozaika && !warstwice) || !z) return null;
  const teksty = [
    mozaika ? zrodloPoId(z, 'orto')?.atrybucja : undefined,
    warstwice ? zrodloPoId(z, 'nmt')?.atrybucja : undefined,
  ].flatMap((t) => (t === undefined ? [] : [t.replaceAll('{dataPobrania}', d.dataPobrania)]));
  return {
    mozaika,
    warstwice,
    atrybucje: teksty,
    zastrzezenia: z.zastrzezeniaPdf,
  };
}
