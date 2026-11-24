import type { Mm } from '@/wspolne/jednostki';

/**
 * Łańcuch wymiarów ściany zewnętrznej (E23-09a, UX p. 27): odcinki kolejno wzdłuż ściany —
 * przerwa, otwór, przerwa, otwór… — w mm całkowitych, a ich suma to długość ściany
 * (zaokrąglona do 1 mm; ściana ukośna ma długość niecałkowitą). Geometria czysta, bez rysowania.
 */

export interface OtworWLancuchu {
  /** Odległość od początku ściany do krawędzi otworu (mm). */
  at: Mm;
  width: Mm;
}

/**
 * Odcinki łańcucha: przerwy (> 0) i otwory na przemian, od początku ściany. Otwory są sortowane;
 * część wystająca poza ścianę albo nachodząca na poprzedni otwór jest odcinana (schemat takich
 * otworów nie dopuszcza — to zabezpieczenie). Bez otworów: jeden odcinek = cała ściana.
 */
export function lancuchWymiarow(sciana: { dlugosc: Mm }, otwory: readonly OtworWLancuchu[]): Mm[] {
  const calosc = Math.round(sciana.dlugosc);
  const odcinki: Mm[] = [];
  let kursor = 0;
  for (const o of [...otwory].sort((a, b) => a.at - b.at)) {
    const od = Math.max(Math.round(o.at), kursor);
    const koniec = Math.min(Math.round(o.at + o.width), calosc);
    if (koniec <= od) continue;
    if (od > kursor) odcinki.push(od - kursor);
    odcinki.push(koniec - od);
    kursor = koniec;
  }
  if (calosc > kursor) odcinki.push(calosc - kursor);
  return odcinki;
}

/** Pozycje (od początku ściany) znaczników łańcucha: 0, sumy częściowe, całość. */
export function znacznikiLancucha(odcinki: readonly Mm[]): Mm[] {
  const wynik: Mm[] = [0];
  for (const o of odcinki) wynik.push((wynik[wynik.length - 1] as Mm) + o);
  return wynik;
}
