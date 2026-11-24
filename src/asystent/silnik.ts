/**
 * Silnik rozmowy (ADR-046): przejścia między krokami z pominięciem kroków, których warunki `pomin`
 * są spełnione w projekcie. Bez stanu rozmowy — wznowienie wylicza się z projektu (`krokStartowy`).
 * „Wstecz” nie cofa zmian projektu, więc nie ma tu żadnej operacji cofania.
 */
import type { Projekt } from '@/projekt/schemat';
import { najdluzszaSciezka, pytania, type OpcjeSprawdzenia } from './graf';
import { mapaKrokow, type Krok, type Scenariusz } from './scenariusz';
import { BEZ_KONTEKSTU, spelniony, type KontekstWarunkow } from './warunki';

/** Krok jest pomijany, gdy ma `pomin` i wszystkie jego warunki są spełnione; `koniec` nigdy. */
export function pominiety(krok: Krok, projekt: Projekt, kontekst: KontekstWarunkow): boolean {
  const w = krok.pomin;
  return (
    krok.rodzaj !== 'koniec' &&
    w !== undefined &&
    w.length > 0 &&
    w.every((x) => spelniony(x, projekt, kontekst))
  );
}

/** Następnik na ścieżce domyślnej: `nastepny` kroku, a dla wyboru bez niego — następny pierwszej opcji. */
export function domyslnyNastepny(krok: Krok): string | undefined {
  if (krok.nastepny !== undefined) return krok.nastepny;
  return krok.opcje?.[0]?.nastepny;
}

/** Od kroku `id` w dół ścieżki domyślnej do pierwszego niepominiętego; `null` — brak kroku albo pętla. */
function pierwszyNiepominiety(
  s: Scenariusz,
  id: string | undefined,
  projekt: Projekt,
  kontekst: KontekstWarunkow,
): string | null {
  const kroki = mapaKrokow(s);
  const byly = new Set<string>();
  let biezacy = id;
  while (biezacy !== undefined) {
    const k = kroki.get(biezacy);
    if (k === undefined || byly.has(biezacy)) return null;
    if (!pominiety(k, projekt, kontekst)) return biezacy;
    byly.add(biezacy);
    biezacy = domyslnyNastepny(k);
  }
  return null;
}

/** Pierwszy krok ścieżki domyślnej, którego `pomin` nie jest spełnione (wznowienie z projektu). */
export function krokStartowy(
  s: Scenariusz,
  projekt: Projekt,
  kontekst: KontekstWarunkow = BEZ_KONTEKSTU,
): string | null {
  return pierwszyNiepominiety(s, s.start, projekt, kontekst);
}

/**
 * Id następnego (niepominiętego) kroku po odpowiedzi `opcjaId`. Krok `koniec` zwracany jest jak
 * każdy inny (jego `rodzaj` mówi, że to koniec). `null` — nieznany krok lub opcja, koniec bez
 * następnika albo pętla w danych. Dla kroków bez opcji `opcjaId` jest pomijane.
 */
export function nastepnyKrok(
  s: Scenariusz,
  krokId: string,
  opcjaId: string | undefined,
  projekt: Projekt,
  kontekst: KontekstWarunkow = BEZ_KONTEKSTU,
): string | null {
  const krok = mapaKrokow(s).get(krokId);
  if (krok === undefined || krok.rodzaj === 'koniec') return null;
  let cel = krok.nastepny;
  if (krok.rodzaj === 'wybor' || krok.opcje !== undefined) {
    const o = krok.opcje?.find((x) => x.id === opcjaId);
    if (o === undefined) return null;
    cel = o.nastepny ?? krok.nastepny;
  }
  return pierwszyNiepominiety(s, cel, projekt, kontekst);
}

/**
 * „Pytanie N”: numer pytania w kroku będącym ostatnim na ścieżce `sciezka` (id kroków od startu);
 * pytania kroków wcześniejszych liczą się jak w grafie (kreator — wszystkie jego pytania).
 * `null` dla kroku `koniec` i nieznanego id.
 */
export function numerPytania(
  s: Scenariusz,
  sciezka: readonly string[],
  opcje: OpcjeSprawdzenia,
): number | null {
  const kroki = mapaKrokow(s);
  const ostatni = kroki.get(sciezka[sciezka.length - 1] ?? '');
  if (ostatni === undefined || ostatni.rodzaj === 'koniec') return null;
  let przed = 0;
  for (const id of sciezka.slice(0, -1)) {
    const k = kroki.get(id);
    if (k === undefined) return null;
    przed += pytania(k, opcje.pytaniaKreatora);
  }
  return przed + 1;
}

/** „Zostało najwyżej K”: najdłuższa ścieżka od kroku minus bieżące pytanie; pominięcia ignorujemy. */
export function zostaloNajwyzej(
  s: Scenariusz,
  krokId: string,
  opcje: OpcjeSprawdzenia,
): number | null {
  const k = mapaKrokow(s).get(krokId);
  if (k === undefined) return null;
  if (k.rodzaj === 'koniec') return 0;
  const d = najdluzszaSciezka(s, opcje, krokId);
  return d === null ? null : d - 1;
}
