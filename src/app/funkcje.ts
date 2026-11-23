/** Preferencje funkcji (ADR-049 p. 3–4): jednorazowy odczyt `wyl` z `localStorage`; reszta (zestawy, zapis, okno) — leniwie. */
export type FunkcjaId =
  | 'plan-budowy'
  | 'listy'
  | 'kosztorys'
  | 'ceny'
  | 'poradniki'
  | 'asystent'
  | 'podpowiedzi'
  | 'gotowce'
  | 'meble'
  | 'geoportal'
  | 'przerwy'
  | 'finanse-budowy'
  | 'zmiany'
  | 'protokoly'
  | 'wpisy-kierownika'
  | 'energia'
  | 'wskazniki'
  | 'raport-postepu'
  | 'eksport-cad'
  | 'rysunek-pro'
  | 'warianty';

/** Wyłącznik wdrożenia kosztorysu (`false` — brak panelu „Kosztorys”; dane w pliku projektu nadal się wczytują). */
export const KOSZTORYS_WLACZONY = true;

const K = 'planer-dzialki:funkcje';
/**
 * Nowe funkcje etapu 22 przy preferencji bez `f: 2` (ADR-051 p. 11): „Prosty” — wszystkie poza
 * `raport-postepu`, „Ekspert” — żadna, reszta (Pełny, Własny, brak) — tylko `energia`.
 */
export const nowePoza = (z?: unknown, f?: unknown): FunkcjaId[] =>
  (f === 2 || z === 'ekspert'
    ? []
    : (
        'energia' +
        (z === 'prosty'
          ? ' przerwy finanse-budowy zmiany protokoly wpisy-kierownika wskazniki eksport-cad rysunek-pro warianty'
          : '')
      ).split(' ')) as FunkcjaId[];

/** Lista wyłączonych w pamięci — zmieniana w miejscu przez `zapiszPreferencje` (moduł leniwy). */
export const wyl: unknown[] = nowePoza();
try {
  const p = JSON.parse(localStorage.getItem(K) ?? '{}');
  // `wyl` nie będące listą (np. napis) daje śmieciowe elementy, które i tak nie są id funkcji
  if (p.v === 1) wyl.splice(0, 99, ...(p.wyl ?? []), ...nowePoza(p.z, p.f));
} catch {
  /* brak magazynu albo zły JSON — wszystko włączone */
}

export const funkcjaWlaczona = (id: FunkcjaId): boolean => !wyl.includes(id);
