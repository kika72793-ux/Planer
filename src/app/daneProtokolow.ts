import kc from '@reguly-dane/KC.json';
import { wczytajProtokoly, type DaneProtokolow } from '@/budowa/protokoly';
import type { Zestaw } from '@/reguly/schemat';
import { wczytajZestaw } from '@/reguly/zestaw';
import type { Wynik } from '@/wspolne/wynik';
import { zestawProcedur } from './zestawAplikacji';

/**
 * Dane protokołów prób i zestawy okresów (E22-04c, ADR-051 p. 8). Moduł tylko dla kawałków
 * leniwych — nie importować ze startu (budżet JS). Rodzaje protokołów to osobny `import()`;
 * udane wczytanie jest pamiętane, nieudane nie.
 */

let pamiec: Promise<Wynik<DaneProtokolow, string[]>> | null = null;

export function wczytajDaneProtokolow(): Promise<Wynik<DaneProtokolow, string[]>> {
  const w = (pamiec ??= wczytajProtokoly(() => import('@dane/budowa/protokoly.json')));
  void w.then((r) => {
    if (!r.ok && pamiec === w) pamiec = null;
  });
  return w;
}

/** Zestawy, do których odwołują się `okres` punktów list (KC, PB-PROCEDURY), po id zestawu. */
export function zestawyOkresow(): ReadonlyMap<string, Zestaw> {
  const wynik = new Map<string, Zestaw>();
  const k = wczytajZestaw(kc);
  if (k.ok) wynik.set(k.wartosc.id, k.wartosc);
  const pb = zestawProcedur();
  wynik.set(pb.id, pb);
  return wynik;
}
