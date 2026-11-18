/**
 * Sterowanie kamerą orbity z klawiatury i przycisków (E23-04b; WCAG 2.1.1, 2.5.7): czyste funkcje
 * bez Reacta i Three.js. `akcjaZKlawisza` zamienia klawisz na akcję, `zastosujAkcje` liczy nową
 * pozę kamery (pozycja i cel w metrach, układ sceny: y — w górę). Przyciski wołają te same akcje.
 */

/** Krok obrotu strzałką i przyciskiem, stopnie (azymut i nachylenie). */
export const KROK_OBROTU_STOPNIE = 15;
/** Mnożnik odległości przy „Przybliż” (`+`); „Oddal” dzieli przez ten sam mnożnik. */
export const MNOZNIK_PRZYBLIZENIA = 0.8;
/** Krok przesuwu (Shift + strzałka) jako ułamek odległości kamery od celu. */
export const KROK_PRZESUWU = 0.1;
/** Nachylenie „Z góry”: kąt od pionu, stopnie (nie 0 — unikamy osobliwości kamery). */
export const KAT_Z_GORY_STOPNIE = 2;
/** Nachylenie „Z boku”: kąt od pionu, stopnie (poniżej granicy 85° orbity). */
export const KAT_Z_BOKU_STOPNIE = 80;
/** Najmniejszy kąt od pionu przy obrocie w górę, stopnie. */
export const MIN_KAT_STOPNIE = 1;
/** Największy kąt od pionu (kamera nie schodzi pod teren), stopnie — zgodnie z `MAKS_KAT_BIEGUNOWY`. */
export const MAKS_KAT_STOPNIE = 85;

export type AkcjaOrbity =
  | { typ: 'obrot'; azymut: -1 | 0 | 1; nachylenie: -1 | 0 | 1 }
  | { typ: 'zoom'; kierunek: 1 | -1 }
  | { typ: 'przesuw'; prawo: -1 | 0 | 1; przod: -1 | 0 | 1 }
  | { typ: 'dopasuj' }
  | { typ: 'widok'; widok: 'gora' | 'bok' };

export interface KlawiszOrbity {
  key: string;
  shiftKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

/**
 * Klawisz → akcja orbity albo `null` (klawisz nie dotyczy kamery). Strzałki obracają (w prawo — kamera
 * okrąża cel w prawo; w górę — kamera unosi się), Shift + strzałki przesuwają cel, `+`/`=` przybliża,
 * `−`/`-` oddala, `Home` dopasowuje widok. Z Ctrl/Alt/Meta — `null` (skróty przeglądarki).
 */
export function akcjaZKlawisza(e: KlawiszOrbity): AkcjaOrbity | null {
  if (e.ctrlKey || e.altKey || e.metaKey) return null;
  const przesuw = e.shiftKey === true;
  switch (e.key) {
    case 'ArrowLeft':
      return przesuw
        ? { typ: 'przesuw', prawo: -1, przod: 0 }
        : { typ: 'obrot', azymut: -1, nachylenie: 0 };
    case 'ArrowRight':
      return przesuw
        ? { typ: 'przesuw', prawo: 1, przod: 0 }
        : { typ: 'obrot', azymut: 1, nachylenie: 0 };
    case 'ArrowUp':
      return przesuw
        ? { typ: 'przesuw', prawo: 0, przod: 1 }
        : { typ: 'obrot', azymut: 0, nachylenie: -1 };
    case 'ArrowDown':
      return przesuw
        ? { typ: 'przesuw', prawo: 0, przod: -1 }
        : { typ: 'obrot', azymut: 0, nachylenie: 1 };
    case '+':
    case '=':
      return { typ: 'zoom', kierunek: 1 };
    case '-':
    case '−':
    case '_':
      return { typ: 'zoom', kierunek: -1 };
    case 'Home':
      return { typ: 'dopasuj' };
    default:
      return null;
  }
}

export interface PozaKamery {
  pozycja: readonly [number, number, number];
  cel: readonly [number, number, number];
}

export interface GraniceOdleglosci {
  min: number;
  max: number;
}

const naRadiany = (stopnie: number) => (stopnie * Math.PI) / 180;
const przytnij = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x));

/** Kamera na sferze wokół celu: odległość, kąt od pionu (0 — z góry) i azymut (0 — z +z, rośnie ku +x). */
export function wspolrzedneSferyczne(poza: PozaKamery): {
  odleglosc: number;
  nachylenie: number;
  azymut: number;
} {
  const dx = poza.pozycja[0] - poza.cel[0];
  const dy = poza.pozycja[1] - poza.cel[1];
  const dz = poza.pozycja[2] - poza.cel[2];
  const odleglosc = Math.hypot(dx, dy, dz);
  return {
    odleglosc,
    nachylenie: odleglosc === 0 ? 0 : Math.acos(przytnij(dy / odleglosc, -1, 1)),
    azymut: Math.atan2(dx, dz),
  };
}

/** Poza z współrzędnych sferycznych wokół `cel`. */
export function pozaZeSfery(
  cel: readonly [number, number, number],
  odleglosc: number,
  nachylenie: number,
  azymut: number,
): PozaKamery {
  const poziomo = odleglosc * Math.sin(nachylenie);
  return {
    cel,
    pozycja: [
      cel[0] + poziomo * Math.sin(azymut),
      cel[1] + odleglosc * Math.cos(nachylenie),
      cel[2] + poziomo * Math.cos(azymut),
    ],
  };
}

/**
 * Nowa poza kamery po akcji (`dopasuj` obsługuje wywołujący — tu zwraca `poza` bez zmian). Odległość
 * zostaje w `granice`, nachylenie w [`MIN_KAT_STOPNIE`, `MAKS_KAT_STOPNIE`]. Przesuw działa w płaszczyźnie
 * terenu, względem kierunku patrzenia.
 */
export function zastosujAkcje(
  poza: PozaKamery,
  akcja: AkcjaOrbity,
  granice: GraniceOdleglosci,
): PozaKamery {
  const s = wspolrzedneSferyczne(poza);
  const maksKat = naRadiany(MAKS_KAT_STOPNIE);
  const minKat = naRadiany(MIN_KAT_STOPNIE);
  switch (akcja.typ) {
    case 'obrot':
      return pozaZeSfery(
        poza.cel,
        s.odleglosc,
        przytnij(s.nachylenie + naRadiany(KROK_OBROTU_STOPNIE) * akcja.nachylenie, minKat, maksKat),
        s.azymut + naRadiany(KROK_OBROTU_STOPNIE) * akcja.azymut,
      );
    case 'zoom': {
      const mnoznik = akcja.kierunek === 1 ? MNOZNIK_PRZYBLIZENIA : 1 / MNOZNIK_PRZYBLIZENIA;
      return pozaZeSfery(
        poza.cel,
        przytnij(s.odleglosc * mnoznik, granice.min, granice.max),
        s.nachylenie,
        s.azymut,
      );
    }
    case 'przesuw': {
      const krok = s.odleglosc * KROK_PRZESUWU;
      // Kamera patrzy w −offset; „prawo” = (cos a, 0, −sin a), „przód” po terenie = (−sin a, 0, −cos a).
      const dx = krok * (akcja.prawo * Math.cos(s.azymut) - akcja.przod * Math.sin(s.azymut));
      const dz = krok * (-akcja.prawo * Math.sin(s.azymut) - akcja.przod * Math.cos(s.azymut));
      return {
        pozycja: [poza.pozycja[0] + dx, poza.pozycja[1], poza.pozycja[2] + dz],
        cel: [poza.cel[0] + dx, poza.cel[1], poza.cel[2] + dz],
      };
    }
    case 'widok':
      return pozaZeSfery(
        poza.cel,
        s.odleglosc,
        naRadiany(akcja.widok === 'gora' ? KAT_Z_GORY_STOPNIE : KAT_Z_BOKU_STOPNIE),
        s.azymut,
      );
    case 'dopasuj':
      return poza;
  }
}

/** Opis akcji po polsku (komunikat dla czytnika ekranu, `aria-live`). */
export function opisAkcji(akcja: AkcjaOrbity): string {
  switch (akcja.typ) {
    case 'obrot':
      if (akcja.azymut !== 0) return akcja.azymut > 0 ? 'Obrócono w prawo' : 'Obrócono w lewo';
      return akcja.nachylenie < 0 ? 'Podniesiono kamerę' : 'Obniżono kamerę';
    case 'zoom':
      return akcja.kierunek === 1 ? 'Przybliżono' : 'Oddalono';
    case 'przesuw':
      if (akcja.prawo !== 0) return akcja.prawo > 0 ? 'Przesunięto w prawo' : 'Przesunięto w lewo';
      return akcja.przod > 0 ? 'Przesunięto do przodu' : 'Przesunięto do tyłu';
    case 'dopasuj':
      return 'Dopasowano widok do działki';
    case 'widok':
      return akcja.widok === 'gora' ? 'Widok z góry' : 'Widok z boku';
  }
}
