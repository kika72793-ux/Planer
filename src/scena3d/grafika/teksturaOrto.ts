import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
} from 'three';
import { rozmiarTekstury, type UkladMozaiki } from './ortofoto';

/**
 * Tekstura zdjęcia terenu (E11-03c): sRGB, mipmapy, zwalniana przy zmianie działki / wyłączeniu. Licznik żywych
 * tekstur i rozmiar ostatniej służą hakowi testowemu (`__scena.terenNmt.tekstura`) i testom zwalniania.
 */

export interface ZasobOrto {
  readonly tekstura: CanvasTexture;
  readonly szerokoscPx: number;
  readonly wysokoscPx: number;
  /** Zwalnia teksturę GPU i płótno; wielokrotne wywołanie jest nieszkodliwe. */
  zwolnij(): void;
}

let zywych = 0;
let ostatni: { szerokoscPx: number; wysokoscPx: number } | null = null;

/** Liczba nie zwolnionych tekstur zdjęcia i rozmiar najnowszej (null — brak żywej). */
export function stanTeksturyOrto(): {
  zywych: number;
  szerokoscPx: number | null;
  wysokoscPx: number | null;
} {
  return {
    zywych,
    szerokoscPx: zywych > 0 && ostatni ? ostatni.szerokoscPx : null,
    wysokoscPx: zywych > 0 && ostatni ? ostatni.wysokoscPx : null,
  };
}

/** Tekstura ze źródła obrazu (płótno albo obiekt z `width`/`height`); wołający odpowiada za `zwolnij`. */
export function utworzTeksturaOrto(
  zrodlo: { width: number; height: number },
  anizotropia = 4,
): ZasobOrto {
  const tekstura = new CanvasTexture(zrodlo as unknown as HTMLCanvasElement);
  tekstura.colorSpace = SRGBColorSpace;
  tekstura.wrapS = tekstura.wrapT = ClampToEdgeWrapping;
  tekstura.magFilter = LinearFilter;
  tekstura.minFilter = LinearMipmapLinearFilter;
  tekstura.generateMipmaps = true;
  tekstura.anisotropy = anizotropia;
  tekstura.needsUpdate = true;
  zywych++;
  const wymiary = { szerokoscPx: zrodlo.width, wysokoscPx: zrodlo.height };
  ostatni = wymiary;
  let zwolniona = false;
  return {
    tekstura,
    ...wymiary,
    zwolnij: () => {
      if (zwolniona) return;
      zwolniona = true;
      zywych--;
      tekstura.dispose();
      const p = zrodlo as { width: number; height: number };
      if ('getContext' in zrodlo) p.width = p.height = 0; // zwolnienie pikseli płótna
    },
  };
}

/**
 * Wczytuje obraz z adresu i skaluje do rozmiaru wg poziomu jakości (`maksBok`; ≤ 0 — `null`).
 * Błąd wczytania daje `null` (scena zostaje z trawą), nigdy wyjątek.
 */
export async function wczytajTeksturaOrto(
  adres: string,
  plan: UkladMozaiki,
  maksBok: number,
): Promise<ZasobOrto | null> {
  const rozmiar = rozmiarTekstury(plan, maksBok);
  if (!rozmiar) return null;
  try {
    const obraz = new Image();
    obraz.src = adres;
    await obraz.decode();
    const plotno = document.createElement('canvas');
    plotno.width = rozmiar.szerokoscPx;
    plotno.height = rozmiar.wysokoscPx;
    const ctx = plotno.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(obraz, 0, 0, plotno.width, plotno.height);
    return utworzTeksturaOrto(plotno);
  } catch {
    return null;
  }
}
