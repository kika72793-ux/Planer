import { kondygnacjaSciany, parterKondygnacji } from '@/projekt/kondygnacje';
import type { Obiekt, Operacja } from '@/projekt/schemat';

/**
 * Aktywna kondygnacja w rzucie 2D (E13-01c, ADR-039) to stan widoku: id kondygnacji. Dom, który
 * jej nie ma (inny dom, usunięta kondygnacja), pokazuje swój parter.
 */

type Dom = Obiekt & { type: 'house' };
const jestDomem = (o: Obiekt): o is Dom => o.type === 'house';

/** Kondygnacja domu pokazywana przy aktywnej `aktywna`: ta o tym id, a gdy jej brak — parter. */
export function kondygnacjaDomu(dom: Dom, aktywna: string | null): string | null {
  if (aktywna === null) return null;
  return (dom.floors.find((f) => f.id === aktywna) ?? parterKondygnacji(dom))?.id ?? null;
}

/** Kondygnacje do przełącznika: nazwy domu, którego dotyczy przełącznik. */
export interface DanePrzelacznika {
  domId: string;
  kondygnacje: { id: string; nazwa: string }[];
  /** Id aktywnej kondygnacji tego domu. */
  aktywna: string;
}

/**
 * Przełącznik dotyczy zaznaczonego domu, a gdy zaznaczono coś innego albo nic — pierwszego domu
 * z więcej niż jedną kondygnacją. Brak takiego domu — brak przełącznika (null).
 */
export function danePrzelacznika(
  obiekty: readonly Obiekt[],
  zaznaczony: string | null,
  aktywna: string | null,
): DanePrzelacznika | null {
  const domy = obiekty.filter(jestDomem).filter((d) => d.floors.length > 1);
  const dom = domy.find((d) => d.id === zaznaczony) ?? domy[0];
  if (!dom) return null;
  const id = kondygnacjaDomu(dom, aktywna ?? '');
  if (id === null) return null;
  return {
    domId: dom.id,
    kondygnacje: dom.floors.map((f) => ({ id: f.id, nazwa: f.name })),
    aktywna: id,
  };
}

/** Które kondygnacje rysować: aktywne (pełne) i bezpośrednio niższe (blady podkład). */
export interface WidocznoscKondygnacji {
  aktywne: ReadonlySet<string>;
  nizej: ReadonlySet<string>;
}

export function widocznoscKondygnacji(
  obiekty: readonly Obiekt[],
  aktywna: string,
): WidocznoscKondygnacji {
  const aktywne = new Set<string>();
  const nizej = new Set<string>();
  for (const d of obiekty.filter(jestDomem)) {
    const id = kondygnacjaDomu(d, aktywna);
    if (id === null) continue;
    aktywne.add(id);
    const i = d.floors.findIndex((f) => f.id === id);
    // Podkład tylko w domu, który ma aktywną kondygnację (nie w domach z parterem „z braku”).
    const nizsza = i > 0 && id === aktywna ? d.floors[i - 1] : undefined;
    if (nizsza) nizej.add(nizsza.id);
  }
  return { aktywne, nizej };
}

/**
 * Obiekty do pokazania na aktywnej kondygnacji: ściany działowe tylko z aktywnej (ściana
 * „luźna”, poza domem, zawsze); reszta bez zmian.
 */
export function obiektyKondygnacji(
  obiekty: readonly Obiekt[],
  aktywna: string | null,
): readonly Obiekt[] {
  if (aktywna === null) return obiekty;
  const { aktywne } = widocznoscKondygnacji(obiekty, aktywna);
  return obiekty.filter((o) => {
    if (o.type !== 'partition') return true;
    const k = kondygnacjaSciany(o, obiekty);
    return k === null || aktywne.has(k);
  });
}

/** Ściany działowe kondygnacji położonej niżej — blady podkład. */
export function podkladKondygnacji(
  obiekty: readonly Obiekt[],
  aktywna: string | null,
): readonly Obiekt[] {
  if (aktywna === null) return [];
  const { nizej } = widocznoscKondygnacji(obiekty, aktywna);
  if (nizej.size === 0) return [];
  return obiekty.filter((o) => {
    if (o.type !== 'partition') return false;
    const k = kondygnacjaSciany(o, obiekty);
    return k !== null && nizej.has(k);
  });
}

/**
 * Nowa ściana działowa z palety leży na aktywnej kondygnacji: gdy wpada w obrys domu, który ją
 * ma, dostaje jej `floor` (parter — bez pola, jak dotąd). Inne operacje bez zmian.
 */
export function naAktywnejKondygnacji(
  op: Operacja,
  obiekty: readonly Obiekt[],
  aktywna: string | null,
): Operacja {
  if (aktywna === null || op.type !== 'addObject' || op.object.type !== 'partition') return op;
  const dom = obiekty.filter(jestDomem).find((d) => d.floors.some((f) => f.id === aktywna));
  const domyslna = kondygnacjaSciany(op.object, obiekty);
  if (!dom || domyslna === null || !dom.floors.some((f) => f.id === domyslna)) return op;
  if (domyslna === aktywna) return op;
  return { ...op, object: { ...op.object, floor: aktywna } };
}
