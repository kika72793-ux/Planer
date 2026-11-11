import { z } from 'zod';
import { wartoscRekordu } from '@/wspolne/rekord';
import { porazka, sukces, type Wynik } from '@/wspolne/wynik';
import type { Zestaw } from '@/reguly/schemat';
import type { Projekt } from '@/projekt/schemat';
import type { Cennik } from './cennik';
import { RODZAJE_ELEMENTOW } from './jednostki';
import { kosztorys, type GrupaWariantow, type OpcjeKosztorysu } from './kosztorys';
import type { PozycjaPrzedmiaru } from './przedmiar';

/**
 * Warianty materiałowe (E17-04a, ADR-042): `dane/ceny/warianty.json`. Grupa dotyczy jednego
 * elementu przedmiaru (np. ściany zewnętrzne); wariant wskazuje pozycje cennika, które go
 * realizują. Kształt `GrupaWariantow` z `kosztorys()` (`id`, `element`, `warianty[].id/pozycje/
 * domyslny`) jest podzbiorem tego schematu — dane można przekazać wprost jako `opcje.warianty`.
 *
 * Plusy, minusy, czas i trwałość to tezy o materiale: każda wymaga źródła z adresem `https`
 * i datą dostępu, a streszczenie ma być własnymi słowami. Bez źródła grupa zostaje bez tez
 * i ma wpis w `doUzupelnienia` (`plusy-minusy-<id grupy>`) — nigdy teza „z pamięci”.
 * Koszt wariantu nie jest zapisany w danych: liczy się go dla konkretnego domu z kosztorysu.
 */

const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const id = z.string().regex(ID, 'Oczekiwano identyfikatora małymi literami z łącznikami.');
const tekst = z.string().trim().min(1);

export const schematZrodlaTezy = z.strictObject({
  opis: tekst,
  url: z.url({ protocol: /^https$/ }),
  dostep: z.iso.date(),
});

export const schematTezy = z.strictObject({ tekst, zrodlo: schematZrodlaTezy });

export const schematWariantu = z.strictObject({
  id,
  nazwa: tekst,
  /** Pozycje cennika (id) realizujące wariant. */
  pozycje: z.array(id).min(1),
  domyslny: z.boolean().optional(),
  plusy: z.array(schematTezy),
  minusy: z.array(schematTezy),
  /** Tylko ze źródłem — inaczej brak pola („brak danych”). */
  czasDni: z
    .strictObject({
      min: z.int().min(0),
      max: z.int().min(0),
      zrodlo: schematZrodlaTezy,
    })
    .refine((c) => c.min <= c.max, { message: 'Czas: min musi być ≤ max.' })
    .optional(),
  trwalosc: z.strictObject({ opis: tekst, zrodlo: schematZrodlaTezy }).optional(),
});

export const schematGrupyWariantow = z.strictObject({
  id,
  nazwa: tekst,
  element: z.enum(RODZAJE_ELEMENTOW),
  warianty: z.array(schematWariantu).min(2),
});

export const schematWariantow = z.strictObject({
  id,
  nazwa: tekst,
  wersja: z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/),
  zweryfikowane: z.boolean(),
  opis: tekst,
  grupy: z.array(schematGrupyWariantow),
  doUzupelnienia: z.array(z.strictObject({ klucz: id, opis: tekst })),
});

export type Teza = z.infer<typeof schematTezy>;
export type Wariant = z.infer<typeof schematWariantu>;
export type GrupaWariantowDanych = z.infer<typeof schematGrupyWariantow>;
export type DaneWariantow = z.infer<typeof schematWariantow>;

/** Klucz wpisu `doUzupelnienia` dla grupy bez tez. */
export const kluczUzupelnieniaGrupy = (grupaId: string) => `plusy-minusy-${grupaId}`;

/**
 * Spójność: unikalne id grup i wariantów, pozycje istnieją w cenniku, nie są wycofane i mają
 * element grupy, dokładnie jeden wariant domyślny, a grupa bez żadnej tezy (plus, minus, czas,
 * trwałość) ma wpis w `doUzupelnienia`.
 */
export function bledyWariantow(dane: DaneWariantow, cennik: Cennik): string[] {
  const bledy: string[] = [];
  const pozycje = new Map(cennik.pozycje.map((p) => [p.id, p]));
  const grupy = new Set<string>();
  const doUzup = new Set(dane.doUzupelnienia.map((d) => d.klucz));
  for (const g of dane.grupy) {
    if (grupy.has(g.id)) bledy.push(`Powtórzona grupa „${g.id}”.`);
    grupy.add(g.id);
    const warianty = new Set<string>();
    const domyslnych = g.warianty.filter((w) => w.domyslny === true).length;
    if (domyslnych !== 1)
      bledy.push(`Grupa „${g.id}”: ${domyslnych} wariantów domyślnych (ma być 1).`);
    for (const w of g.warianty) {
      if (warianty.has(w.id)) bledy.push(`Grupa „${g.id}”: powtórzony wariant „${w.id}”.`);
      warianty.add(w.id);
      for (const pid of w.pozycje) {
        const p = pozycje.get(pid);
        if (!p) bledy.push(`Wariant „${w.id}”: nieznana pozycja cennika „${pid}”.`);
        else if (p.element !== g.element) {
          bledy.push(
            `Wariant „${w.id}”: pozycja „${pid}” dotyczy „${p.element}”, nie „${g.element}”.`,
          );
        } else if (p.wycofana === true)
          bledy.push(`Wariant „${w.id}”: pozycja „${pid}” jest wycofana.`);
      }
    }
    const maTezy = g.warianty.some(
      (w) =>
        w.plusy.length + w.minusy.length > 0 || w.czasDni !== undefined || w.trwalosc !== undefined,
    );
    if (!maTezy && !doUzup.has(kluczUzupelnieniaGrupy(g.id))) {
      bledy.push(
        `Grupa „${g.id}” bez tez wymaga wpisu „${kluczUzupelnieniaGrupy(g.id)}” w doUzupelnienia.`,
      );
    }
  }
  return bledy;
}

/**
 * Wczytanie wariantów ze wstrzykniętego źródła (np. `() => import('@dane/ceny/warianty.json')`);
 * z `cennik` sprawdza też spójność z cennikiem. Błędy → `porazka` z listą komunikatów.
 */
export async function wczytajWarianty(
  zrodlo: () => Promise<unknown>,
  cennik?: Cennik,
): Promise<Wynik<DaneWariantow, string[]>> {
  let surowe: unknown;
  try {
    surowe = await zrodlo();
  } catch {
    return porazka(['Nie udało się wczytać: warianty.']);
  }
  const dane =
    typeof surowe === 'object' && surowe !== null && 'default' in surowe
      ? (surowe as { default: unknown }).default
      : surowe;
  const w = schematWariantow.safeParse(dane);
  if (!w.success) {
    return porazka(w.error.issues.map((i) => `${i.path.join('.') || '(warianty)'}: ${i.message}`));
  }
  const bledy = cennik ? bledyWariantow(w.data, cennik) : [];
  return bledy.length > 0 ? porazka(bledy) : sukces(w.data);
}

export interface KosztWariantu {
  wariantId: string;
  nazwa: string;
  domyslny: boolean;
  wybrany: boolean;
  /** Brutto elementu grupy dla tego domu; `null` — brak ceny (nie 0!). */
  bruttoGr: number | null;
  nettoGr: number | null;
  /** Pozycje elementu bez ceny (przy `bruttoGr === null`; wariant bez pozycji w przedmiarze ma 0 i `brakPozycji`). */
  bezCeny: number;
  /** W przedmiarze nie ma pozycji tego elementu albo cennik nie ma dla nich pozycji wariantu. */
  brakPozycji: boolean;
  /** Pozycje elementu bez stawki VAT (netto, bez VAT). */
  bezStawki: number;
  /** Koszt − koszt wybranego; `null`, gdy któregoś nie da się policzyć. */
  roznicaDoWybranegoGr: number | null;
}

/**
 * Koszt brutto elementu grupy dla **tego** domu przy każdym wariancie: dla każdego wariantu
 * liczony jest pełny kosztorys z tym wariantem w tej grupie (pozostałe grupy bez zmian), a do
 * wyniku wchodzą pozycje elementu grupy. Wybrany = `costs.variants[grupa]`, a bez wyboru
 * — wariant domyślny. Wariant bez cen ma koszt `null` („brak ceny”), nie 0.
 */
export function porownajWarianty(
  grupa: GrupaWariantowDanych,
  przedmiar: readonly PozycjaPrzedmiaru[],
  cennik: Cennik,
  projekt: Pick<Projekt, 'costs'>,
  vat: Zestaw | null,
  dzien: string,
  inneGrupy: readonly GrupaWariantow[] = [],
): KosztWariantu[] {
  const costs = projekt.costs ?? {
    priceSetId: cennik.id,
    region: 'PL' as const,
    prices: {},
    vatRates: {},
    variants: {},
    budget: {},
    items: [],
    expenses: [],
  };
  const wybranyId =
    grupa.warianty.find((w) => w.id === wartoscRekordu(costs.variants, grupa.id))?.id ??
    (grupa.warianty.find((w) => w.domyslny === true) ?? grupa.warianty[0])?.id;
  const opcje: OpcjeKosztorysu = {
    warianty: [...inneGrupy.filter((g) => g.id !== grupa.id), grupa],
  };
  const wyniki = grupa.warianty.map((w) => {
    const k = kosztorys(
      przedmiar,
      cennik,
      { costs: { ...costs, variants: { ...costs.variants, [grupa.id]: w.id } } },
      vat,
      dzien,
      opcje,
    );
    const poz = k.pozycje.filter((p) => p.zrodlo === 'przedmiar' && p.element === grupa.element);
    const bezCeny = poz.filter((p) => p.cena === null).length;
    const brakPozycji = poz.length === 0;
    const policzalny = !brakPozycji && bezCeny === 0;
    return {
      wariantId: w.id,
      nazwa: w.nazwa,
      domyslny: w.domyslny === true,
      wybrany: w.id === wybranyId,
      bruttoGr: policzalny ? poz.reduce((s, p) => s + p.bruttoGr, 0) : null,
      nettoGr: policzalny ? poz.reduce((s, p) => s + p.nettoGr, 0) : null,
      bezCeny,
      brakPozycji,
      bezStawki: poz.filter((p) => p.cena !== null && p.stawka.bp === null).length,
    };
  });
  const wybrany = wyniki.find((w) => w.wybrany)?.bruttoGr ?? null;
  return wyniki.map((w) => ({
    ...w,
    roznicaDoWybranegoGr: w.bruttoGr === null || wybrany === null ? null : w.bruttoGr - wybrany,
  }));
}
