import katalogDane from '@dane/wnetrza/wykonczenia.json';
import { z } from 'zod';
import type { Pomieszczenie, Wykonczenie } from '@/projekt/schemat';
import type { FunkcjaPomieszczenia } from './funkcje';
import { materialStylu, ostrzezenieNieznanegoStylu, stylPoId } from './style';
import { NAZWY_FUNKCJI } from './funkcje';

/**
 * Katalog wykończeń pomieszczeń (E13-04a, ADR-039): materiały podłóg, ścian i sufitów z nazwami
 * rodzajowymi (bez producentów). `rodzaj` to nazwa rodzaju powierzchni PBR sceny 3D — warstwa
 * `wnetrza` nie importuje sceny, więc zgodność sprawdza test w `tests/`.
 */

export type Powierzchnia = 'floor' | 'wall' | 'ceiling';
const POWIERZCHNIE = ['floor', 'wall', 'ceiling'] as const;

const IdMaterialu = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

const PozycjaSchemat = z.strictObject({
  id: IdMaterialu,
  nazwa: z.string().min(1).max(60),
  powierzchnia: z.enum(POWIERZCHNIE),
  rodzaj: z.string().min(1),
  kolor: z.string().regex(/^#[0-9a-f]{6}$/, 'Kolor w zapisie #rrggbb (małe litery)'),
});

const DomyslneSchemat = z.strictObject({
  floor: IdMaterialu,
  wall: IdMaterialu,
  ceiling: IdMaterialu,
});

export type PozycjaKatalogu = z.infer<typeof PozycjaSchemat>;

/** Schemat `dane/wnetrza/wykonczenia.json`: unikalne id, domyślne dla każdej funkcji i powierzchni. */
export const KatalogWykonczenSchemat = z
  .strictObject({
    opis: z.string(),
    pozycje: z.array(PozycjaSchemat).min(1),
    domyslne: z.strictObject(
      Object.fromEntries(Object.keys(NAZWY_FUNKCJI).map((f) => [f, DomyslneSchemat])) as Record<
        FunkcjaPomieszczenia,
        typeof DomyslneSchemat
      >,
    ),
  })
  .superRefine((k, ctx) => {
    const wId = new Map<string, PozycjaKatalogu>();
    k.pozycje.forEach((p, i) => {
      if (wId.has(p.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzone id ${p.id}`,
          path: ['pozycje', i, 'id'],
        });
      }
      wId.set(p.id, p);
    });
    for (const [funkcja, d] of Object.entries(k.domyslne)) {
      for (const pw of POWIERZCHNIE) {
        const p = wId.get(d[pw]);
        if (p?.powierzchnia !== pw) {
          ctx.addIssue({
            code: 'custom',
            message: `Domyślne wykończenie „${pw}” dla ${funkcja}: ${d[pw]} nie istnieje lub jest na inną powierzchnię`,
            path: ['domyslne', funkcja, pw],
          });
        }
      }
    }
  });

export const KATALOG_WYKONCZEN = KatalogWykonczenSchemat.parse(katalogDane);

const POZYCJE = new Map(KATALOG_WYKONCZEN.pozycje.map((p) => [p.id, p]));

/** Pozycja katalogu po id albo undefined. */
export function pozycjaKatalogu(id: string): PozycjaKatalogu | undefined {
  return POZYCJE.get(id);
}

/** Pozycje katalogu dla danej powierzchni (w kolejności pliku). */
export function pozycjePowierzchni(pw: Powierzchnia): PozycjaKatalogu[] {
  return KATALOG_WYKONCZEN.pozycje.filter((p) => p.powierzchnia === pw);
}

/** Domyślne wykończenie powierzchni dla funkcji pomieszczenia (brak funkcji = „other”). */
export function domyslneWykonczenie(
  funkcja: FunkcjaPomieszczenia | undefined,
  pw: Powierzchnia,
): PozycjaKatalogu {
  const id = KATALOG_WYKONCZEN.domyslne[funkcja ?? 'other'][pw];
  return POZYCJE.get(id) as PozycjaKatalogu;
}

export interface WykonczenieWidoczne {
  /** Rodzaj PBR i kolor do narysowania. */
  rodzaj: string;
  kolor: string;
  /** Pozycja katalogu (brak przy nieznanym materiale — wygląd domyślny). */
  pozycja: PozycjaKatalogu | undefined;
  /** Ostrzeżenie dla użytkownika (nieznany materiał / materiał na inną powierzchnię). */
  ostrzezenie?: string;
}

const NAZWA_POWIERZCHNI: Readonly<Record<Powierzchnia, string>> = {
  floor: 'podłogi',
  wall: 'ścian',
  ceiling: 'sufitu',
};

/**
 * Wykończenie widoczne w kolejności: nadpisanie pokoju (`w`) → styl domu (`stylId`) → domyślne wg
 * funkcji pokoju. Nadpisanie z nieznanym materiałem albo materiałem na inną powierzchnię →
 * wartość ze stylu / domyślna + ostrzeżenie (plik projektu nie zależy od wersji katalogu, ADR-039).
 * Nieznany styl → jak bez stylu + ostrzeżenie. Kolor z projektu ma pierwszeństwo przed kolorem
 * pozycji. `stylId` opcjonalny: bez niego wynik jak przed E15-03a.
 */
export function rozstrzygnijWykonczenie(
  w: Wykonczenie | undefined,
  pw: Powierzchnia,
  funkcja: Pomieszczenie['use'],
  stylId?: string,
): WykonczenieWidoczne {
  const styl = stylPoId(stylId);
  const ostrzezenieStylu =
    stylId !== undefined && !styl ? ostrzezenieNieznanegoStylu(stylId) : undefined;
  const zeStylu = styl ? POZYCJE.get(materialStylu(styl, pw, funkcja)) : undefined;
  const bazowe = zeStylu?.powierzchnia === pw ? zeStylu : domyslneWykonczenie(funkcja, pw);
  const bez = (ostrzezenie: string | undefined): WykonczenieWidoczne => ({
    rodzaj: bazowe.rodzaj,
    kolor: bazowe.kolor,
    pozycja: bazowe,
    ...(ostrzezenie ? { ostrzezenie } : {}),
  });
  if (!w) return bez(ostrzezenieStylu);
  const p = POZYCJE.get(w.material);
  if (!p || p.powierzchnia !== pw) {
    return {
      ...bez(undefined),
      pozycja: undefined,
      ostrzezenie: p
        ? `Materiał „${p.nazwa}” nie jest przeznaczony na powierzchnię ${NAZWA_POWIERZCHNI[pw]} — pokazano wygląd domyślny`
        : `Nieznany materiał „${w.material}” (${NAZWA_POWIERZCHNI[pw]}) — pokazano wygląd domyślny`,
    };
  }
  return { rodzaj: p.rodzaj, kolor: w.color ?? p.kolor, pozycja: p };
}
