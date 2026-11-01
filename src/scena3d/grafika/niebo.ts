/**
 * Parametry oświetlenia sceny zależne od wysokości słońca (E9-02): kolor i natężenie słońca,
 * światła półkuli (niebo/grunt) i oświetlenia obrazem (`environmentIntensity`). Czysty: bez
 * Reacta i Three.js. Noc (słońce pod horyzontem) = słabe niebieskie światło księżyca i
 * otoczenia, bez ostrych cieni.
 */

export interface ParametrySwiatla {
  /** Słońce pod horyzontem: scena oświetlona tylko słabym światłem księżyca. */
  noc: boolean;
  /** Czy słońce rzuca wyraźny cień (wysokość ≥ `PROG_CIENIA`). */
  cien: boolean;
  slonce: { kolor: string; natezenie: number };
  hemisfera: { niebo: string; grunt: string; natezenie: number };
  /** `scene.environmentIntensity` (oświetlenie obrazem z nieba). */
  srodowisko: number;
}

/** Od tej wysokości (°) słońce rzuca cień; niżej cienie byłyby dłuższe niż mapa. */
export const PROG_CIENIA = 3;

/** Wysokość światła (°) użyta do ustawienia kamery cienia; księżyc stoi wysoko i słabo świeci. */
export const WYSOKOSC_KSIEZYCA = 35;
/** Najniższe położenie światła słonecznego (°) — niżej cień jest dłuższy niż obszar mapy. */
export const MIN_WYSOKOSC_SWIATLA = 5;

/** Wysokość (°), na której ustawiamy światło kierunkowe dla rzeczywistej wysokości słońca. */
export function wysokoscSwiatla(wysokosc: number): number {
  if (wysokosc <= 0) return WYSOKOSC_KSIEZYCA;
  return Math.max(wysokosc, MIN_WYSOKOSC_SWIATLA);
}

const gladko = (od: number, doo: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - od) / (doo - od)));
  return t * t * (3 - 2 * t);
};

function skladniki(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/** Mieszanie kolorów „#rrggbb” (t = 0 → a, t = 1 → b). */
export function mieszajKolory(a: string, b: string, t: number): string {
  const [ar, ag, ab] = skladniki(a);
  const [br, bg, bb] = skladniki(b);
  const k = (x: number, y: number) => Math.round(x + (y - x) * t);
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${hex(k(ar, br))}${hex(k(ag, bg))}${hex(k(ab, bb))}`;
}

const DZIEN = { slonce: 2.2, hemisfera: 0.5, srodowisko: 0.2 } as const;
const NOC = { slonce: 0.5, hemisfera: 0.9, srodowisko: 0.2 } as const;

export function parametrySwiatla(wysokosc: number): ParametrySwiatla {
  // 0 — noc, 1 — pełny dzień (od ok. 12° nad horyzontem); zmierzch płynnie pomiędzy.
  const dzien = gladko(-4, 12, wysokosc);
  const cieplo = gladko(0, 28, wysokosc);
  const mieszaj = (n: number, d: number) => n + (d - n) * dzien;
  const kolorSlonca = mieszajKolory('#ff9a52', '#fff6e8', cieplo);
  return {
    noc: wysokosc < 0,
    cien: wysokosc >= PROG_CIENIA,
    slonce: {
      kolor: mieszajKolory('#9db4ff', kolorSlonca, dzien),
      natezenie: mieszaj(NOC.slonce, DZIEN.slonce),
    },
    hemisfera: {
      niebo: mieszajKolory('#3a4f8a', mieszajKolory('#ffd2a6', '#dbeafe', cieplo), dzien),
      grunt: mieszajKolory('#1a2238', '#6b7280', dzien),
      natezenie: mieszaj(NOC.hemisfera, DZIEN.hemisfera),
    },
    srodowisko: mieszaj(NOC.srodowisko, DZIEN.srodowisko),
  };
}

/** Kolor tła (poziom bez nieba i noc głęboka) wg wysokości słońca. */
export function kolorTla(wysokosc: number): string {
  const dzien = gladko(-6, 10, wysokosc);
  return mieszajKolory('#0a1226', '#dbeafe', dzien);
}

/** Poniżej tej wysokości (°) niebo fizyczne jest czarne — tło zastępuje granatowy kolor nocy. */
export const WYSOKOSC_NOCNEGO_TLA = -8;
