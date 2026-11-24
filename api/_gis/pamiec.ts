/** Limit zapytań w pamięci instancji (ADR-027/045: miękki, nie współdzielony między instancjami). */

export interface LimitWynik {
  dozwolone: boolean;
  retryAfterS: number;
}

export function utworzLimiter(maks: number, oknoMs: number, teraz: () => number = Date.now) {
  const wpisy = new Map<string, number[]>();
  return (klucz: string): LimitWynik => {
    const t = teraz();
    const zlicz = (wpisy.get(klucz) ?? []).filter((c) => t - c < oknoMs);
    if (zlicz.length >= maks) {
      wpisy.set(klucz, zlicz);
      const najstarszy = zlicz[0] ?? t;
      return {
        dozwolone: false,
        retryAfterS: Math.max(1, Math.ceil((najstarszy + oknoMs - t) / 1000)),
      };
    }
    zlicz.push(t);
    wpisy.set(klucz, zlicz);
    if (wpisy.size > 5000) {
      for (const [k, v] of wpisy) if (v.every((c) => t - c >= oknoMs)) wpisy.delete(k);
    }
    return { dozwolone: true, retryAfterS: 0 };
  };
}
