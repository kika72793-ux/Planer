import type { Proces } from '@/budowa/proces';
import { wartoscRekordu } from '@/wspolne/rekord';
import type { IndeksPoradnikow, Poradnik, WpisPoradnika } from './poradnik';

/**
 * Powiązania poradników z procesem budowy, wariantami i regułami (E19-01b, ADR-044).
 * Odnośnik pokazujemy od statusu `do-recenzji`; `planowany` (brak treści) → brak odnośnika.
 */

const WIDOCZNE: ReadonlySet<string> = new Set(['do-recenzji', 'gotowy']);

function widoczny(indeks: IndeksPoradnikow, slug: string | undefined): string | null {
  if (slug === undefined) return null;
  const wpis = indeks.poradniki.find((p) => p.slug === slug);
  return wpis !== undefined && WIDOCZNE.has(wpis.status) ? slug : null;
}

/** Slug poradnika etapu (tylko widoczny) albo `null`. Nieznany etap → `null`. */
export function poradnikEtapu(
  proces: Proces,
  indeks: IndeksPoradnikow,
  etapId: string,
): string | null {
  const etap = proces.etapy.find((e) => e.id === etapId);
  return widoczny(indeks, etap?.poradnik);
}

/** Slug poradnika kroku, a gdy krok go nie ma — poradnika jego etapu; tylko widoczne. */
export function poradnikKroku(
  proces: Proces,
  indeks: IndeksPoradnikow,
  krokId: string,
): string | null {
  const mapa = new Map<string, string | undefined>();
  for (const e of proces.etapy) for (const k of e.kroki) mapa.set(k.id, k.poradnik ?? e.poradnik);
  return widoczny(indeks, mapa.get(krokId));
}

/** Widoczne poradniki, które wskazują daną grupę wariantów materiałowych. */
export function poradnikiWariantu(indeks: IndeksPoradnikow, grupaId: string): WpisPoradnika[] {
  return indeks.poradniki.filter(
    (p) => WIDOCZNE.has(p.status) && (p.warianty ?? []).includes(grupaId),
  );
}

/** Zestaw reguł w minimalnym kształcie: do sprawdzenia kluczy, bez treści prawnych. */
export interface ZestawKluczy {
  reguly: readonly { klucz: string; nazwa?: string; progi: readonly { nazwa: string }[] }[];
  doUzupelnienia: readonly { klucz: string; opis?: string }[];
}

/** Zestawy po id (`PB-PROCEDURY`…); dostęp przez `wartoscRekordu`. */
export type ZestawyKluczy = Readonly<Record<string, ZestawKluczy>>;

/**
 * Czytelna nazwa odwołania do przepisu: opis wpisu `doUzupelnienia`, a gdy go nie ma — nazwa
 * reguły; `null`, gdy zestawu lub klucza brak. Interfejs pokazuje ją zamiast surowego klucza.
 */
export function opisOdwolania(
  zestawy: ZestawyKluczy,
  odwolanie: { zestaw: string; klucz: string },
): string | null {
  const z = wartoscRekordu(zestawy, odwolanie.zestaw);
  if (z === undefined) return null;
  const opis = z.doUzupelnienia.find((d) => d.klucz === odwolanie.klucz)?.opis;
  if (opis !== undefined) return opis;
  return z.reguly.find((r) => r.klucz === odwolanie.klucz)?.nazwa ?? null;
}

/**
 * Ostrzeżenia o powiązaniach poradnika z procesem (nieznany etap, krok spoza etapu) i z regułami
 * (nieznany zestaw, klucz, próg). To ostrzeżenia, nie wyjątki — dane procesu mogą się zmienić.
 */
export function ostrzezeniaPowiazan(
  poradnik: Poradnik,
  proces: Proces,
  zestawy: ZestawyKluczy,
  grupyWariantow?: readonly string[],
): string[] {
  const o: string[] = [];
  const etap = proces.etapy.find((e) => e.id === poradnik.etap);
  if (etap === undefined) o.push(`Nieznany etap „${poradnik.etap}”.`);
  const wszystkie = new Set(proces.etapy.flatMap((e) => e.kroki.map((k) => k.id)));
  const wEtapie = new Set(etap?.kroki.map((k) => k.id));
  for (const k of poradnik.kroki ?? []) {
    if (!wszystkie.has(k)) o.push(`Nieznany krok „${k}”.`);
    else if (etap !== undefined && !wEtapie.has(k))
      o.push(`Krok „${k}” nie należy do etapu „${poradnik.etap}”.`);
  }
  for (const od of poradnik.odwolania ?? []) {
    const z = wartoscRekordu(zestawy, od.zestaw);
    if (z === undefined) {
      o.push(`Nieznany zestaw reguł „${od.zestaw}”.`);
      continue;
    }
    const regula = z.reguly.find((r) => r.klucz === od.klucz);
    const planowana = z.doUzupelnienia.some((d) => d.klucz === od.klucz);
    if (regula === undefined && !planowana)
      o.push(`Reguła „${od.zestaw}/${od.klucz}” nie istnieje ani nie czeka w doUzupelnienia.`);
    else if (
      od.prog !== undefined &&
      regula !== undefined &&
      !regula.progi.some((p) => p.nazwa === od.prog)
    )
      o.push(`Reguła „${od.zestaw}/${od.klucz}” nie ma progu „${od.prog}”.`);
  }
  if (grupyWariantow !== undefined)
    for (const g of poradnik.sekcje.plusyMinusy.warianty ?? [])
      if (!grupyWariantow.includes(g)) o.push(`Nieznana grupa wariantów „${g}”.`);
  return o;
}
