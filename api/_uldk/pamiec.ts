/** Limit zapytań i pamięć podręczna w pamięci instancji (ADR-027: nie są współdzielone). */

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

export function utworzPamiec<T>(ttlMs: number, maks: number, teraz: () => number = Date.now) {
  const mapa = new Map<string, { do: number; wartosc: T }>();
  return {
    pobierz(klucz: string): T | undefined {
      const w = mapa.get(klucz);
      if (!w) return undefined;
      if (w.do <= teraz()) {
        mapa.delete(klucz);
        return undefined;
      }
      return w.wartosc;
    },
    zapisz(klucz: string, wartosc: T): void {
      if (mapa.size >= maks && !mapa.has(klucz)) {
        const pierwszy = mapa.keys().next().value;
        if (pierwszy !== undefined) mapa.delete(pierwszy);
      }
      mapa.set(klucz, { do: teraz() + ttlMs, wartosc });
    },
  };
}
