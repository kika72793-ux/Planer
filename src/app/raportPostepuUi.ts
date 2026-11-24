import type { GaleriaEtapu } from '@/budowa/model3dWCzasie';

/**
 * Pomocnicze „Raportu postępu” w oknie „Eksport” (E22-08d, ADR-051 p. 9): wybór zdjęć do raportu
 * (kolejność i limit jak w `raportPostepuPdf`) i zmniejszanie zdjęć do JPEG na płótnie. Zdjęcia
 * z magazynu (`zdjeciaBudowy`) są dekodowane tu, w interfejsie — moduł PDF dostaje tylko bajty.
 */

/** Limity raportu — te same liczby co w `src/widok2d/raportPostepuPdf.ts` (tam: `MAKS_*`). */
export const MAKS_ZDJEC = 24;
export const MAKS_BAJTOW_MINIATURY = 100_000;

export type Wersja = 'dla-rodziny' | 'dla-banku';

/**
 * Id zdjęć trafiających do raportu: etapy w podanej kolejności, w etapie „przed” przed „po”,
 * najwyżej `maks` wystąpień (jak w PDF). `zdjec` — ile wystąpień wybrano, `pominiete` — ile ponad limit.
 */
export function zdjeciaRaportu(
  galerie: Readonly<Record<string, GaleriaEtapu>>,
  etapy: readonly string[],
  maks: number = MAKS_ZDJEC,
): { idy: string[]; zdjec: number; pominiete: number } {
  const wystapienia: string[] = [];
  for (const e of etapy) {
    const g = galerie[e];
    if (!g) continue;
    for (const z of [...g.przed, ...g.po]) wystapienia.push(z.id);
  }
  const wziete = wystapienia.slice(0, maks);
  return {
    idy: [...new Set(wziete)],
    zdjec: wziete.length,
    pominiete: Math.max(0, wystapienia.length - maks),
  };
}

/** Wymiary po zmniejszeniu tak, by dłuższy bok ≤ `maks` (nie powiększa). */
export function wymiaryMiniatury(
  szer: number,
  wys: number,
  maks: number,
): { szer: number; wys: number } {
  const k = Math.min(1, maks / Math.max(szer, wys));
  return { szer: Math.max(1, Math.round(szer * k)), wys: Math.max(1, Math.round(wys * k)) };
}

/** Kolejne próby: dłuższy bok (px) i jakość JPEG — od najlepszej do najlżejszej. */
const PROBY: readonly (readonly [number, number])[] = [
  [640, 0.8],
  [640, 0.6],
  [480, 0.6],
  [480, 0.45],
  [320, 0.4],
];

async function dekoduj(zrodlo: Blob): Promise<{
  szer: number;
  wys: number;
  rysuj: (
    c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    w: number,
    h: number,
  ) => void;
  zamknij: () => void;
}> {
  try {
    const bmp = await createImageBitmap(zrodlo);
    return {
      szer: bmp.width,
      wys: bmp.height,
      rysuj: (c, w, h) => c.drawImage(bmp, 0, 0, w, h),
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
      szer: img.naturalWidth,
      wys: img.naturalHeight,
      rysuj: (c, w, h) => c.drawImage(img, 0, 0, w, h),
      zamknij: () => URL.revokeObjectURL(url),
    };
  }
}

async function doJpeg(
  rysuj: (
    c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    w: number,
    h: number,
  ) => void,
  szer: number,
  wys: number,
  jakosc: number,
): Promise<Blob> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const p = new OffscreenCanvas(szer, wys);
    const c = p.getContext('2d');
    if (!c) throw new Error('Brak kontekstu rysowania');
    c.fillStyle = '#fff';
    c.fillRect(0, 0, szer, wys);
    rysuj(c, szer, wys);
    return p.convertToBlob({ type: 'image/jpeg', quality: jakosc });
  }
  const p = document.createElement('canvas');
  p.width = szer;
  p.height = wys;
  const c = p.getContext('2d');
  if (!c) throw new Error('Brak kontekstu rysowania');
  c.fillStyle = '#fff';
  c.fillRect(0, 0, szer, wys);
  rysuj(c, szer, wys);
  return new Promise((ok, blad) =>
    p.toBlob(
      (b) => (b ? ok(b) : blad(new Error('Nie udało się zapisać obrazu'))),
      'image/jpeg',
      jakosc,
    ),
  );
}

/**
 * Zmniejsza zdjęcie do JPEG ≤ `MAKS_BAJTOW_MINIATURY` (płótno, białe tło pod przezroczystością).
 * Brak dekodera albo zbyt duży wynik nawet po ostatniej próbie → `null` (w PDF ramka zastępcza).
 */
export async function zmniejszDoJpeg(zrodlo: Blob): Promise<Uint8Array | null> {
  let obraz: Awaited<ReturnType<typeof dekoduj>>;
  try {
    obraz = await dekoduj(zrodlo);
  } catch {
    return null;
  }
  try {
    for (const [bok, jakosc] of PROBY) {
      const w = wymiaryMiniatury(obraz.szer, obraz.wys, bok);
      const blob = await doJpeg(obraz.rysuj, w.szer, w.wys, jakosc);
      if (blob.size <= MAKS_BAJTOW_MINIATURY) return new Uint8Array(await blob.arrayBuffer());
    }
    return null;
  } catch {
    return null;
  } finally {
    obraz.zamknij();
  }
}

/** Skutki udostępnienia raportu dla danych osobowych i finansowych (okno potwierdzenia). */
export function ostrzezeniaRaportu(o: {
  wersja: Wersja;
  zgodaNaDane: boolean;
  zdjec: number;
}): string[] {
  const pozycje: string[] = [];
  if (o.zdjec > 0) {
    pozycje.push(
      `Zdjęcia z budowy (${o.zdjec}) mogą pokazywać osoby, tablice informacyjne i numery działek — dane osobowe.`,
    );
  }
  if (o.zgodaNaDane) {
    pozycje.push(
      'Nazwa projektu i adres inwestycji — dane osobowe — trafią do pliku i jego nazwy.',
    );
  }
  if (o.wersja === 'dla-banku') {
    pozycje.push(
      'Kwoty: plan i wydatki wg etapów, transze kredytu i braki dowodów — dane finansowe.',
    );
  }
  return pozycje;
}
