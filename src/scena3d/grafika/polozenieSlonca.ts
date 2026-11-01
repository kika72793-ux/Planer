import { stopnie1992 } from '@/geometria/uklad1992';

/**
 * Położenie słońca na niebie (E9-02): algorytm NOAA (J. Meeus, „Astronomical Algorithms”;
 * arkusz NOAA Global Monitoring Laboratory „Solar Calculation Details”). Dokładność ok. 0,01°
 * dla lat 1900–2100 — daleko lepiej niż ±1° wymagane do planowania cienia. Czysty: bez Reacta
 * i Three.js. Refrakcji atmosferycznej nie doliczamy (wysokość geometryczna).
 *
 * Czas lokalny — strefa Europe/Warsaw: UTC+1 (CET), od ostatniej niedzieli marca (02:00)
 * do ostatniej niedzieli października (03:00) UTC+2 (CEST).
 */

export interface PolozenieSlonca {
  /** Azymut w stopniach od północy w kierunku wschodu (0° = N, 90° = E, 180° = S, 270° = W). */
  azymut: number;
  /** Wysokość nad horyzontem w stopniach (ujemna — słońce pod horyzontem). */
  wysokosc: number;
  /** Deklinacja słońca, stopnie. */
  deklinacja: number;
}

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/** Środek Polski (WGS84) — położenie zapasowe, gdy działka nie ma `origin2180`. */
export const SRODEK_POLSKI = { szerokosc: 52.0, dlugosc: 19.0 } as const;

/** Dzień miesiąca ostatniej niedzieli (`miesiac0` — styczeń = 0). */
function ostatniaNiedziela(rok: number, miesiac0: number): number {
  const ostatni = new Date(Date.UTC(rok, miesiac0 + 1, 0));
  return ostatni.getUTCDate() - ostatni.getUTCDay();
}

/** Rozbiór daty ISO „RRRR-MM-DD”; `null`, gdy zapis nieprawidłowy. */
export function rozbierzDate(
  dataIso: string,
): { rok: number; miesiac: number; dzien: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataIso);
  if (!m) return null;
  const rok = Number(m[1]);
  const miesiac = Number(m[2]);
  const dzien = Number(m[3]);
  const d = new Date(Date.UTC(rok, miesiac - 1, dzien));
  if (d.getUTCFullYear() !== rok || d.getUTCMonth() !== miesiac - 1 || d.getUTCDate() !== dzien) {
    return null;
  }
  return { rok, miesiac, dzien };
}

/**
 * Przesunięcie czasu lokalnego Europe/Warsaw względem UTC w minutach (60 zimą, 120 latem)
 * dla zegarowej daty i godziny. Godzinę nieistniejącą (02:xx w dniu przejścia na letni) traktuje
 * jak letnią, a powtórzoną (02:xx w dniu powrotu) jak letnią (pierwsze wystąpienie).
 */
export function przesuniecieWarszawaMin(dataIso: string, minuty: number): 60 | 120 {
  const d = rozbierzDate(dataIso);
  if (!d) return 60;
  const lokalnie = Date.UTC(d.rok, d.miesiac - 1, d.dzien, 0, minuty);
  const start = Date.UTC(d.rok, 2, ostatniaNiedziela(d.rok, 2), 2, 0);
  const koniec = Date.UTC(d.rok, 9, ostatniaNiedziela(d.rok, 9), 3, 0);
  return lokalnie >= start && lokalnie < koniec ? 120 : 60;
}

/** Dzień juliański dla chwili UTC (ms od 1970). */
function dzienJulianski(utcMs: number): number {
  return utcMs / 86_400_000 + 2_440_587.5;
}

/**
 * Położenie słońca dla chwili UTC (ms od epoki Uniksa) i miejsca (WGS84, stopnie; długość
 * dodatnia na wschód).
 */
export function polozenieSlonca(
  utcMs: number,
  szerokosc: number,
  dlugosc: number,
): PolozenieSlonca {
  const jd = dzienJulianski(utcMs);
  const t = (jd - 2_451_545.0) / 36_525;

  const l0 = (((280.46646 + t * (36_000.76983 + t * 0.0003032)) % 360) + 360) % 360;
  const m = 357.52911 + t * (35_999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const mr = m * RAD;
  const c =
    Math.sin(mr) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * mr) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * mr) * 0.000289;
  const dlugoscPrawdziwa = l0 + c;
  const omega = 125.04 - 1934.136 * t;
  const dlugoscPozorna = dlugoscPrawdziwa - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const nachylenieSrednie =
    23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60;
  const nachylenie = nachylenieSrednie + 0.00256 * Math.cos(omega * RAD);
  const deklinacja = Math.asin(Math.sin(nachylenie * RAD) * Math.sin(dlugoscPozorna * RAD));

  const y = Math.tan((nachylenie * RAD) / 2) ** 2;
  const l0r = l0 * RAD;
  const rownanieCzasuMin =
    4 *
    DEG *
    (y * Math.sin(2 * l0r) -
      2 * e * Math.sin(mr) +
      4 * e * y * Math.sin(mr) * Math.cos(2 * l0r) -
      0.5 * y * y * Math.sin(4 * l0r) -
      1.25 * e * e * Math.sin(2 * mr));

  const minutyUtc = (((utcMs / 60_000) % 1440) + 1440) % 1440;
  const czasSloneczny = (((minutyUtc + rownanieCzasuMin + 4 * dlugosc) % 1440) + 1440) % 1440;
  const kat = (czasSloneczny / 4 - 180) * RAD;
  const fi = szerokosc * RAD;

  const cosZenit =
    Math.sin(fi) * Math.sin(deklinacja) + Math.cos(fi) * Math.cos(deklinacja) * Math.cos(kat);
  const zenit = Math.acos(Math.max(-1, Math.min(1, cosZenit)));
  const sinZenit = Math.sin(zenit);
  let azymut: number;
  if (sinZenit < 1e-9) {
    azymut = 180;
  } else {
    const a =
      Math.acos(
        Math.max(
          -1,
          Math.min(1, (Math.sin(fi) * cosZenit - Math.sin(deklinacja)) / (Math.cos(fi) * sinZenit)),
        ),
      ) * DEG;
    azymut = kat > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  return { azymut, wysokosc: 90 - zenit * DEG, deklinacja: deklinacja * DEG };
}

/**
 * Położenie słońca dla daty ISO i godziny zegarowej w Warszawie (minuty od północy, 0–1439).
 * Nieprawidłowa data → `null`.
 */
export function polozenieSloncaWarszawa(
  dataIso: string,
  minuty: number,
  szerokosc: number,
  dlugosc: number,
): PolozenieSlonca | null {
  const d = rozbierzDate(dataIso);
  if (!d) return null;
  const przesuniecie = przesuniecieWarszawaMin(dataIso, minuty);
  const utcMs = Date.UTC(d.rok, d.miesiac - 1, d.dzien, 0, minuty - przesuniecie);
  return polozenieSlonca(utcMs, szerokosc, dlugosc);
}

/** Szerokość i długość działki (WGS84) — z `origin2180` (mm, PL-1992) albo środek Polski. */
export function polozenieDzialki(site: { origin2180?: readonly [number, number] }): {
  szerokosc: number;
  dlugosc: number;
} {
  if (!site.origin2180) return { ...SRODEK_POLSKI };
  const { szerokosc, dlugosc } = stopnie1992(site.origin2180[0] / 1000, site.origin2180[1] / 1000);
  return Number.isFinite(szerokosc) && Number.isFinite(dlugosc)
    ? { szerokosc, dlugosc }
    : { ...SRODEK_POLSKI };
}
