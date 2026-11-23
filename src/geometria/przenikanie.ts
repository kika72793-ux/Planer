/**
 * Współczynnik przenikania ciepła U na liczbach całkowitych (E22-06a, ADR-051 p. 10).
 *
 * Jednostki: grubość w mm, λ w mW/(m·K), opór przejmowania `rs` (Rsi + Rse) w 10⁻⁴ m²·K/W,
 * U w mW/(m²·K). Ponieważ mm / (mW/(m·K)) = m²·K/W, opór warstwy d/λ jest ułamkiem liczb
 * całkowitych; sumujemy w arytmetyce wymiernej (`bigint`) i zaokrąglamy jeden raz, połówkowo
 * w górę. Żadnych wartości normowych w kodzie — `rs` podaje wywołujący (z projektu).
 */

/** Ułamek nieskracalny: mianownik > 0, NWD(|licznik|, mianownik) = 1. */
export interface Ulamek {
  readonly licznik: bigint;
  readonly mianownik: bigint;
}

/** Warstwa przegrody: grubość (mm) i przewodność cieplna λ (mW/(m·K)). */
export interface WarstwaU {
  readonly gruboscMm: number;
  readonly lambdaMW: number;
}

export interface WynikU {
  /** U w mW/(m²·K), całkowite, zaokrąglone połówkowo w górę. */
  readonly uMW: number;
  /** Całkowity opór R = Σ d/λ + rs w 10⁻⁴ m²·K/W, zaokrąglony połówkowo w górę. */
  readonly rDziesiecioTysiecznych: number;
}

/** NWD dla liczb nieujemnych (wszystkie opory są dodatnie). */
function nwd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

function ulamek(licznik: bigint, mianownik: bigint): Ulamek {
  const n = nwd(licznik, mianownik);
  return { licznik: licznik / n, mianownik: mianownik / n };
}

function dodaj(a: Ulamek, b: Ulamek): Ulamek {
  return ulamek(a.licznik * b.mianownik + b.licznik * a.mianownik, a.mianownik * b.mianownik);
}

/** Dzielenie całkowite z zaokrągleniem połówkowo w górę; licznik ≥ 0, mianownik > 0. */
function dzielPolowkowo(licznik: bigint, mianownik: bigint): bigint {
  return (2n * licznik + mianownik) / (2n * mianownik);
}

function dodatniaCalkowita(x: number, nazwa: string): bigint {
  if (!Number.isSafeInteger(x) || x <= 0) {
    throw new RangeError(`${nazwa} musi być dodatnią liczbą całkowitą (otrzymano ${String(x)}).`);
  }
  return BigInt(x);
}

/** Opór warstwy d/λ w m²·K/W jako ułamek nieskracalny. */
export function oporWarstwy(gruboscMm: number, lambdaMW: number): Ulamek {
  return ulamek(dodatniaCalkowita(gruboscMm, 'Grubość'), dodatniaCalkowita(lambdaMW, 'λ'));
}

/** Suma oporów warstw Σ d/λ w m²·K/W (0/1 dla pustej listy). Kolejność nie ma znaczenia. */
export function sumaOporow(warstwy: readonly WarstwaU[]): Ulamek {
  let suma: Ulamek = { licznik: 0n, mianownik: 1n };
  for (const w of warstwy) suma = dodaj(suma, oporWarstwy(w.gruboscMm, w.lambdaMW));
  return suma;
}

/**
 * U = 1000 / (Σ d/λ + rs/10⁴) w mW/(m²·K) oraz całkowity opór R w 10⁻⁴ m²·K/W.
 * Bez `rs` zwraca `null` (nie zgadujemy oporów przejmowania); sumę R warstw daje `sumaOporow`.
 * Dane spoza zakresu (nieskończone, ułamkowe, ≤ 0) to błąd programisty — `RangeError`;
 * zakresy z pliku projektu pilnuje schemat.
 */
export function wspolczynnikU(warstwy: readonly WarstwaU[], rs?: number): WynikU | null {
  if (rs === undefined) return null;
  const rsBig = dodatniaCalkowita(rs, 'Opór rs');
  const r = dodaj(sumaOporow(warstwy), { licznik: rsBig, mianownik: 10_000n }); // m²·K/W
  const u = dzielPolowkowo(1000n * r.mianownik, r.licznik);
  const rDt = dzielPolowkowo(10_000n * r.licznik, r.mianownik);
  return { uMW: Number(u), rDziesiecioTysiecznych: Number(rDt) };
}
