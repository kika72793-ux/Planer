/** Preferencje funkcji (ADR-049 p. 3–4): jednorazowy odczyt `wyl` z `localStorage`; reszta (zestawy, okno) — leniwie. */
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
  | 'geoportal';

/** Wyłącznik wdrożenia kosztorysu (`false` — brak panelu „Kosztorys”; dane w pliku projektu nadal się wczytują). */
export const KOSZTORYS_WLACZONY = true;

const K = 'planer-dzialki:funkcje';
let wyl: unknown[] = [];
try {
  const p = JSON.parse(localStorage.getItem(K) ?? '{}');
  if (p.v === 1 && Array.isArray(p.wyl)) wyl = p.wyl;
} catch {
  /* brak magazynu albo zły JSON — wszystko włączone */
}

export const funkcjaWlaczona = (id: FunkcjaId): boolean => !wyl.includes(id);

/** Zapisuje listę wyłączonych (pamięć + `localStorage`); reszta preferencji (zestaw, poziom) zostaje. */
export function ustawWylaczone(lista: FunkcjaId[]): void {
  wyl = lista;
  try {
    const p = JSON.parse(localStorage.getItem(K) ?? '{}');
    localStorage.setItem(K, JSON.stringify({ ...(p.v === 1 ? p : {}), v: 1, wyl: lista }));
  } catch {
    /* tylko pamięć */
  }
}
