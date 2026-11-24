import type { Punkt } from '@/geometria/odcinki';
import { kondygnacjaSciany, parterKondygnacji } from '@/projekt/kondygnacje';
import { scianyDomu } from '@/projekt/sciany';
import { drzwiScianyDzialowej } from '@/projekt/scianyDzialowe';
import type { Dom, Projekt } from '@/projekt/schemat';
import type { Mm } from '@/wspolne/jednostki';
import { lancuchWymiarow } from './lancuchWymiarow';

/**
 * Łańcuchy wymiarów wewnętrznych pomieszczeń (E22-10a, ADR-051 p. 14): dla każdego boku obrysu
 * pomieszczenia — od lica do lica (obrys pomieszczenia leży na licach ścian, więc długość boku to
 * wymiar „w świetle”) — odcinki kolejno wzdłuż boku: przerwa, otwór, przerwa… Liczone z modelu,
 * nie zapisywane w `dimensions`. Czysta geometria w mm (układ działki), bez rysowania i bez
 * ciężkich zależności (dane pomieszczeń podaje wywołujący).
 */

/** Otwór (okno, drzwi) jako odcinek w układzie działki i jego odsunięcie od lica pomieszczenia. */
export interface OtworWewnetrzny {
  od: Punkt;
  do: Punkt;
  /**
   * Odległość odcinka od linii lica pomieszczenia, na zewnątrz pomieszczenia (mm): dla otworu
   * w ścianie zewnętrznej (rysowanego na jej zewnętrznym licu) — grubość ściany, dla drzwi
   * ściany działowej (na jej osi) — połowa grubości.
   */
  odsuniecie: Mm;
}

export interface LancuchWewnetrzny {
  /** Klucz pomieszczenia (`PomieszczenieKondygnacji.klucz`). */
  pomieszczenie: string;
  /** Początek i koniec boku (lico), obieg przeciwny do ruchu wskazówek: wnętrze po lewej. */
  od: Punkt;
  do: Punkt;
  /** Jednostkowa normalna do wnętrza pomieszczenia. */
  normalna: Punkt;
  /** Wymiar wewnętrzny boku (mm całkowite) = suma `odcinki`. */
  dlugosc: Mm;
  /** Przerwy i otwory na przemian od `od`; dla boku bez otworów jeden odcinek. */
  odcinki: Mm[];
}

/** Tolerancja dopasowania otworu do boku (mm) — obroty domu dają ułamki mm. */
const TOLERANCJA = 2;

const polePodpisane = (w: readonly Punkt[]): number => {
  let s = 0;
  w.forEach((p, i) => {
    const q = w[(i + 1) % w.length] as Punkt;
    s += p[0] * q[1] - q[0] * p[1];
  });
  return s / 2;
};

export function lancuchyWewnetrzne(
  pomieszczenia: readonly { klucz: string; wielokat: readonly Punkt[] }[],
  otwory: readonly OtworWewnetrzny[],
): LancuchWewnetrzny[] {
  const wynik: LancuchWewnetrzny[] = [];
  for (const p of pomieszczenia) {
    // Obieg przeciwny do ruchu wskazówek (wnętrze po lewej) — niezależnie od układu wejścia.
    const w = polePodpisane(p.wielokat) < 0 ? [...p.wielokat].reverse() : p.wielokat;
    w.forEach((a, i) => {
      const b = w[(i + 1) % w.length] as Punkt;
      const dl = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const dlugosc = Math.round(dl);
      if (dlugosc < 1) return;
      const u: Punkt = [(b[0] - a[0]) / dl, (b[1] - a[1]) / dl];
      // Normalna na zewnątrz (w prawo od kierunku); wnętrze — przeciwna.
      const n: Punkt = [u[1], -u[0]];
      const naBoku: { at: Mm; width: Mm }[] = [];
      for (const o of otwory) {
        const t0 = (o.od[0] - a[0]) * u[0] + (o.od[1] - a[1]) * u[1];
        const t1 = (o.do[0] - a[0]) * u[0] + (o.do[1] - a[1]) * u[1];
        const d0 = (o.od[0] - a[0]) * n[0] + (o.od[1] - a[1]) * n[1];
        const d1 = (o.do[0] - a[0]) * n[0] + (o.do[1] - a[1]) * n[1];
        if (Math.abs(d0 - o.odsuniecie) > TOLERANCJA || Math.abs(d1 - o.odsuniecie) > TOLERANCJA) {
          continue;
        }
        const od = Math.max(0, Math.min(t0, t1));
        const koniec = Math.min(dl, Math.max(t0, t1));
        if (koniec - od >= 1) naBoku.push({ at: od, width: koniec - od });
      }
      wynik.push({
        pomieszczenie: p.klucz,
        od: a,
        do: b,
        normalna: [-n[0] + 0, -n[1] + 0],
        dlugosc,
        odcinki: lancuchWymiarow({ dlugosc: dl }, naBoku),
      });
    });
  }
  return wynik;
}

/**
 * Otwory kondygnacji `floorId` domu do łańcuchów: okna i drzwi ścian zewnętrznych tej kondygnacji
 * (brak `floor` w otworze — parter) oraz drzwi jej ścian działowych.
 */
export function otworyKondygnacji(projekt: Projekt, dom: Dom, floorId: string): OtworWewnetrzny[] {
  const parter = parterKondygnacji(dom)?.id;
  const wynik: OtworWewnetrzny[] = [];
  for (const s of scianyDomu(dom)) {
    for (const x of s.otwory) {
      if ((x.otwor.floor ?? parter) === floorId) {
        wynik.push({ od: x.od, do: x.do, odsuniecie: dom.wallThickness });
      }
    }
  }
  for (const o of projekt.objects) {
    if (o.type !== 'partition' || kondygnacjaSciany(o, projekt.objects) !== floorId) continue;
    for (const d of drzwiScianyDzialowej(o)) {
      wynik.push({ od: d.od, do: d.do, odsuniecie: o.thickness / 2 });
    }
  }
  return wynik;
}
