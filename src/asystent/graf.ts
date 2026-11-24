/**
 * Sprawdzenie grafu scenariusza (reguły niewyrażalne w Zod). Zwraca listę komunikatów; pusta = poprawny.
 * Liczenie pytań: każdy krok poza `koniec` to 1 ekran z pytaniem, `kreator-domu` — tyle, ile pytań
 * ma kreator (`pytaniaKreatora`). Pominięcia (`pomin`) ignorujemy: liczymy najgorszy przypadek.
 */
import type { Krok, Scenariusz } from './scenariusz';

export const MAKS_PYTAN = 10;

export interface OpcjeSprawdzenia {
  readonly pytaniaKreatora: number;
}

/** Id następników kroku: `nastepny` opcji, a gdy go brak — `nastepny` kroku. */
export function nastepniki(k: Krok): string[] {
  if (k.rodzaj === 'koniec') return [];
  if (k.opcje !== undefined) {
    const w: string[] = [];
    for (const o of k.opcje) {
      const n = o.nastepny ?? k.nastepny;
      if (n !== undefined) w.push(n);
    }
    return w;
  }
  return k.nastepny === undefined ? [] : [k.nastepny];
}

/** Ile ekranów z pytaniem to ten krok (kreator — tyle, ile pytań ma kreator). */
export function pytania(k: Krok, kreator: number): number {
  if (k.rodzaj === 'koniec') return 0;
  return k.rodzaj === 'kreator-domu' ? kreator : 1;
}

export function sprawdzScenariusz(s: Scenariusz, opcje: OpcjeSprawdzenia): string[] {
  const bledy: string[] = [];
  const kroki = new Map<string, Krok>();
  for (const k of s.kroki) {
    if (kroki.has(k.id)) bledy.push(`duplikat id kroku: ${k.id}`);
    else kroki.set(k.id, k);
  }
  if (!kroki.has(s.start)) bledy.push(`start wskazuje nieistniejący krok: ${s.start}`);

  for (const k of kroki.values()) {
    if (k.rodzaj === 'wybor') {
      if (k.opcje === undefined) bledy.push(`krok ${k.id}: wybór bez opcji`);
      else {
        const ids = new Set<string>();
        for (const o of k.opcje) {
          if (ids.has(o.id)) bledy.push(`krok ${k.id}: duplikat id opcji ${o.id}`);
          ids.add(o.id);
          if (o.nastepny === undefined && k.nastepny === undefined) {
            bledy.push(`krok ${k.id}: opcja ${o.id} nie ma następnego kroku`);
          }
        }
      }
    } else if (k.rodzaj !== 'koniec' && k.nastepny === undefined && k.opcje === undefined) {
      bledy.push(`krok ${k.id}: martwy koniec (brak następnego kroku)`);
    }
    for (const n of nastepniki(k)) {
      if (!kroki.has(n)) bledy.push(`krok ${k.id}: następny krok nie istnieje: ${n}`);
    }
  }
  if (bledy.length > 0 || !kroki.has(s.start)) return bledy;

  // Osiągalność ze startu.
  const osiagniete = new Set<string>();
  const stos = [s.start];
  while (stos.length > 0) {
    const id = stos.pop();
    if (id === undefined || osiagniete.has(id)) continue;
    osiagniete.add(id);
    const k = kroki.get(id);
    if (k !== undefined) stos.push(...nastepniki(k));
  }
  for (const id of kroki.keys()) {
    if (!osiagniete.has(id)) bledy.push(`krok nieosiągalny ze startu: ${id}`);
  }

  // Z każdego kroku osiągalny koniec (odwrotne przejście od kroków `koniec`).
  const wstecz = new Map<string, string[]>();
  for (const k of kroki.values()) {
    for (const n of nastepniki(k)) wstecz.set(n, [...(wstecz.get(n) ?? []), k.id]);
  }
  const dochodzace = new Set<string>();
  const s2 = [...kroki.values()].filter((k) => k.rodzaj === 'koniec').map((k) => k.id);
  if (s2.length === 0) bledy.push('brak kroku „koniec”');
  while (s2.length > 0) {
    const id = s2.pop();
    if (id === undefined || dochodzace.has(id)) continue;
    dochodzace.add(id);
    s2.push(...(wstecz.get(id) ?? []));
  }
  for (const id of kroki.keys()) {
    if (!dochodzace.has(id)) bledy.push(`z kroku ${id} nie da się dojść do końca`);
  }

  // Cykle (DFS z kolorowaniem) i najdłuższa ścieżka (pamięć na grafie acyklicznym).
  const stan = new Map<string, 1 | 2>();
  const najdl = new Map<string, number>();
  let cykl = false;
  const idz = (id: string): number => {
    const st = stan.get(id);
    if (st === 2) return najdl.get(id) ?? 0;
    if (st === 1) {
      if (!cykl) bledy.push(`cykl w scenariuszu przy kroku ${id}`);
      cykl = true;
      return 0;
    }
    stan.set(id, 1);
    const k = kroki.get(id);
    let dalej = 0;
    if (k !== undefined) for (const n of nastepniki(k)) dalej = Math.max(dalej, idz(n));
    const w = (k === undefined ? 0 : pytania(k, opcje.pytaniaKreatora)) + dalej;
    stan.set(id, 2);
    najdl.set(id, w);
    return w;
  };
  const dlugosc = idz(s.start);
  if (!cykl && dlugosc > MAKS_PYTAN) {
    bledy.push(`najdłuższa ścieżka ma ${String(dlugosc)} pytań (najwyżej ${String(MAKS_PYTAN)})`);
  }
  return bledy;
}

/** Długość najdłuższej ścieżki od kroku `od` (domyślnie od startu) w pytaniach albo `null` przy cyklu / błędnych odwołaniach. */
export function najdluzszaSciezka(
  s: Scenariusz,
  opcje: OpcjeSprawdzenia,
  od: string = s.start,
): number | null {
  const kroki = new Map(s.kroki.map((k) => [k.id, k] as const));
  const stan = new Map<string, number | 'w-toku'>();
  const idz = (id: string): number | null => {
    const st = stan.get(id);
    if (st === 'w-toku') return null;
    if (st !== undefined) return st;
    const k = kroki.get(id);
    if (k === undefined) return null;
    stan.set(id, 'w-toku');
    let dalej = 0;
    for (const n of nastepniki(k)) {
      const d = idz(n);
      if (d === null) return null;
      dalej = Math.max(dalej, d);
    }
    const w = pytania(k, opcje.pytaniaKreatora) + dalej;
    stan.set(id, w);
    return w;
  };
  return idz(od);
}
