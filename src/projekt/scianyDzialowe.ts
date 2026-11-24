import type { Punkt } from '@/geometria/odcinki';
import type { Mm } from '@/wspolne/jednostki';
import type { ObiektTypu } from './obiekty';

/**
 * Ściana działowa (E8-01): kawałki wzdłuż odcinków łamanej o grubości `thickness`
 * i wysokości `height`, z przerwami na drzwi i nadprożem nad nimi — jedno źródło dla rzutu 2D,
 * modelu 3D i kolizji spaceru. Wszystko w mm w układzie działki.
 */

/** Wysokość przejścia drzwi wewnętrznych (mm) — założenie modelu, nie przepis. */
export const WYSOKOSC_DRZWI_WEWNETRZNYCH: Mm = 2100;

/** Kawałek ściany: oś od → do (mm, układ działki), od wysokości z0 do z1. */
export interface KawalekScianyDzialowej {
  od: Punkt;
  do: Punkt;
  z0: Mm;
  z1: Mm;
  /**
   * Kawałek nad drzwiami (nadproże od z0 do z1; gdy ściana nie jest wyższa niż przejście
   * drzwi — pusty, z0 = z1) albo zwykły kawałek od terenu.
   */
  nadproze: boolean;
  /** Szerokość drzwi pod nadprożem (mm); 0 dla zwykłego kawałka. */
  szerokoscDrzwi: Mm;
}

const ZERO = 1e-6;

/**
 * Kawałki ściany działowej: na każdym odcinku pełna wysokość poza drzwiami, nad drzwiami
 * nadproże od WYSOKOSC_DRZWI_WEWNETRZNYCH do `height` (puste, gdy ściana nie jest wyższa). Na
 * wewnętrznych wierzchołkach łamanej kawałki są przedłużone o pół grubości, żeby narożnik
 * był pełny. Drzwi leżą na jednym odcinku (schemat).
 */
export function kawalkiScianyDzialowej(o: ObiektTypu<'partition'>): KawalekScianyDzialowej[] {
  const pts = o.points as readonly Punkt[];
  const pol = o.thickness / 2;
  const wynik: KawalekScianyDzialowej[] = [];
  let poczatek = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const p = pts[i] as Punkt;
    const q = pts[i + 1] as Punkt;
    const dlugosc = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const u: Punkt = [(q[0] - p[0]) / dlugosc, (q[1] - p[1]) / dlugosc];
    const na = (t: number): Punkt => [p[0] + u[0] * t, p[1] + u[1] * t];
    const zapasPoczatku = i > 0 ? pol : 0;
    const zapasKonca = i + 2 < pts.length ? pol : 0;
    const drzwi = o.doors
      .filter((d) => {
        const srodek = d.at + d.width / 2;
        return srodek >= poczatek && srodek <= poczatek + dlugosc;
      })
      .map((d) => ({
        a: Math.max(0, d.at - poczatek),
        b: Math.min(dlugosc, d.at + d.width - poczatek),
      }))
      .sort((x, y) => x.a - y.a);
    let t = -zapasPoczatku;
    for (const d of drzwi) {
      if (d.a - t > ZERO) {
        wynik.push({
          od: na(t),
          do: na(d.a),
          z0: 0,
          z1: o.height,
          nadproze: false,
          szerokoscDrzwi: 0,
        });
      }
      if (d.b - d.a > ZERO) {
        wynik.push({
          od: na(d.a),
          do: na(d.b),
          z0: Math.min(WYSOKOSC_DRZWI_WEWNETRZNYCH, o.height),
          z1: o.height,
          nadproze: true,
          szerokoscDrzwi: d.b - d.a,
        });
      }
      t = Math.max(t, d.b);
    }
    const koniec = dlugosc + zapasKonca;
    if (koniec - t > ZERO) {
      wynik.push({
        od: na(t),
        do: na(koniec),
        z0: 0,
        z1: o.height,
        nadproze: false,
        szerokoscDrzwi: 0,
      });
    }
    poczatek += dlugosc;
  }
  return wynik;
}

/** Prostokąt o osi od → do i grubości `grubosc` (przeciwnie do ruchu wskazówek zegara). */
export function pasSciany(od: Punkt, doP: Punkt, grubosc: Mm): Punkt[] {
  const d = Math.hypot(doP[0] - od[0], doP[1] - od[1]);
  const nx = (-(doP[1] - od[1]) / d) * (grubosc / 2);
  const ny = ((doP[0] - od[0]) / d) * (grubosc / 2);
  return [
    [od[0] - nx, od[1] - ny],
    [doP[0] - nx, doP[1] - ny],
    [doP[0] + nx, doP[1] + ny],
    [od[0] + nx, od[1] + ny],
  ];
}

/** Drzwi ściany działowej jako odcinki osi (od → do, mm, układ działki). */
export function drzwiScianyDzialowej(o: ObiektTypu<'partition'>): { od: Punkt; do: Punkt }[] {
  return kawalkiScianyDzialowej(o)
    .filter((k) => k.nadproze)
    .map((k) => ({ od: k.od, do: k.do }));
}
