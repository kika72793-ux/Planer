import styleDane from '@dane/wnetrza/style.json';
import { z } from 'zod';
import type { Dom, Mebel, Operacja, Pomieszczenie } from '@/projekt/schemat';
import { PomieszczenieSchemat, MAKS_OPERACJI_ZBIORCZEJ } from '@/projekt/schemat';
import type { FunkcjaPomieszczenia } from './funkcje';
import { ROLE_KOLORU, type PozycjaMebla } from './katalogMebli';

/**
 * Style wnętrz (E15-03a, ADR-040): wykończenia i kolory ról mebli jako dane. Styl zapisany w domu
 * (`interiorStyle`) zmienia kolejność rozstrzygania: wykończenie — nadpisanie pokoju → styl →
 * domyślne wg funkcji; kolor mebla — `color` → styl → kolor katalogu. Zgodność materiałów
 * z katalogiem wykończeń sprawdza test danych (ten moduł nie importuje katalogu wykończeń).
 */

const Id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const Kolor = z.string().regex(/^#[0-9a-f]{6}$/, 'Kolor w zapisie #rrggbb (małe litery)');
const FUNKCJE = PomieszczenieSchemat.shape.use.unwrap().options as readonly FunkcjaPomieszczenia[];
type Pw = 'floor' | 'wall' | 'ceiling';

const TrzyPowierzchnie = z.strictObject({ floor: Id, wall: Id, ceiling: Id });
const CzescPowierzchni = z.strictObject({
  floor: Id.optional(),
  wall: Id.optional(),
  ceiling: Id.optional(),
});

export const StylSchemat = z.strictObject({
  id: Id,
  nazwa: z.string().min(1).max(40),
  opis: z.string().min(1),
  wykonczenia: z.strictObject({
    domyslne: TrzyPowierzchnie,
    wgFunkcji: z
      .strictObject(
        Object.fromEntries(FUNKCJE.map((f) => [f, CzescPowierzchni.optional()])) as Record<
          FunkcjaPomieszczenia,
          z.ZodOptional<typeof CzescPowierzchni>
        >,
      )
      .optional(),
  }),
  kolory: z.strictObject(
    Object.fromEntries(ROLE_KOLORU.map((r) => [r, Kolor])) as Record<
      (typeof ROLE_KOLORU)[number],
      typeof Kolor
    >,
  ),
});
export type Styl = z.infer<typeof StylSchemat>;

export const KatalogStylowSchemat = z
  .strictObject({ opis: z.string(), style: z.array(StylSchemat).min(1) })
  .superRefine((k, ctx) => {
    const widziane = new Set<string>();
    k.style.forEach((s, i) => {
      if (widziane.has(s.id)) {
        ctx.addIssue({
          code: 'custom',
          message: `Powtórzone id ${s.id}`,
          path: ['style', i, 'id'],
        });
      }
      widziane.add(s.id);
    });
  });

export const KATALOG_STYLOW = KatalogStylowSchemat.parse(styleDane);

/** Styl po id albo undefined (nieznany — wywołujący traktuje jak brak stylu i ostrzega). */
export function stylPoId(id: string | undefined): Styl | undefined {
  return id === undefined ? undefined : KATALOG_STYLOW.style.find((s) => s.id === id);
}

/** Ostrzeżenie o nieznanym stylu domu (plik projektu nie zależy od wersji katalogu). */
export const ostrzezenieNieznanegoStylu = (id: string): string =>
  `Nieznany styl wnętrza „${id}” — pokazano wygląd bez stylu`;

/** Id materiału stylu dla powierzchni i funkcji pokoju (wg funkcji, a potem domyślny stylu). */
export function materialStylu(styl: Styl, pw: Pw, funkcja: Pomieszczenie['use']): string {
  return (
    (funkcja ? styl.wykonczenia.wgFunkcji?.[funkcja]?.[pw] : undefined) ??
    styl.wykonczenia.domyslne[pw]
  );
}

export interface KolorMebla {
  kolor: string;
  /** Skąd pochodzi: własny kolor mebla, styl domu albo katalog. */
  zrodlo: 'mebel' | 'styl' | 'katalog';
  ostrzezenie?: string;
}

/** Kolor neutralny nieznanej pozycji katalogu bez własnego koloru. */
export const KOLOR_NIEZNANEGO_MEBLA = '#9a9a9a';

/**
 * Kolor mebla: własny `color` → kolor roli ze stylu domu → `kolorDomyslny` pozycji katalogu
 * (nieznana pozycja — neutralny szary). Nieznany styl = bez stylu + ostrzeżenie.
 */
export function kolorMebla(
  mebel: Pick<Mebel, 'color'>,
  pozycja: Pick<PozycjaMebla, 'kolorDomyslny' | 'rolaKoloru'> | undefined,
  stylId?: string,
): KolorMebla {
  if (mebel.color !== undefined) return { kolor: mebel.color, zrodlo: 'mebel' };
  const styl = stylPoId(stylId);
  const ostrzezenie =
    stylId !== undefined && !styl ? { ostrzezenie: ostrzezenieNieznanegoStylu(stylId) } : {};
  if (styl && pozycja) return { kolor: styl.kolory[pozycja.rolaKoloru], zrodlo: 'styl' };
  if (pozycja) return { kolor: pozycja.kolorDomyslny, zrodlo: 'katalog', ...ostrzezenie };
  return { kolor: KOLOR_NIEZNANEGO_MEBLA, zrodlo: 'katalog', ...ostrzezenie };
}

export interface OpcjeStylu {
  /** „Zastosuj też do nadpisanych”: usuń wykończenia pokoi i kolory mebli domu. */
  wyczyscNadpisania?: boolean;
}

/**
 * Operacje ustawienia stylu domu (`null` — bez stylu). Bez czyszczenia — jedna `setInteriorStyle`.
 * Z czyszczeniem — `batch` ze `setInteriorStyle` i operacjami usuwającymi wykończenia pokoi
 * (`setRoom`) oraz kolory mebli (`setFurniture`) tylko tam, gdzie są; jedno „cofnij”. Limit
 * `batch` (1000) przekroczony → kolejne paczki (pierwsza zawiera zmianę stylu); w praktyce lista
 * ma jeden element.
 */
export function operacjeStylu(
  dom: Pick<Dom, 'id' | 'floors'>,
  styl: string | null,
  opcje: OpcjeStylu = {},
): Operacja[] {
  const ustaw: Operacja = { type: 'setInteriorStyle', objectId: dom.id, style: styl };
  if (!opcje.wyczyscNadpisania) return [ustaw];
  const czyszczace: Operacja[] = [];
  for (const k of dom.floors) {
    for (const room of k.rooms) {
      if (!room.floorFinish && !room.wallFinish && !room.ceilingFinish) continue;
      const { floorFinish: _f, wallFinish: _w, ceilingFinish: _c, ...bez } = room;
      czyszczace.push({ type: 'setRoom', objectId: dom.id, floorId: k.id, room: bez });
    }
    for (const m of k.furniture) {
      if (m.color === undefined) continue;
      const { color: _k, ...bez } = m;
      czyszczace.push({ type: 'setFurniture', objectId: dom.id, floorId: k.id, furniture: bez });
    }
  }
  if (czyszczace.length === 0) return [ustaw];
  const wszystkie = [ustaw, ...czyszczace];
  const paczki: Operacja[] = [];
  for (let i = 0; i < wszystkie.length; i += MAKS_OPERACJI_ZBIORCZEJ) {
    const ops = wszystkie.slice(i, i + MAKS_OPERACJI_ZBIORCZEJ);
    paczki.push({ type: 'batch', ops: ops as Extract<Operacja, { type: 'batch' }>['ops'] });
  }
  return paczki;
}
