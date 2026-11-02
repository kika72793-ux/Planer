/**
 * Czekanie na asynchronicznie wczytywane obrazy (E9-03): `SMAANode` z three przypisuje `src`
 * obrazów szukania i powierzchni, a teksturę oznacza do wysłania na GPU dopiero w `onload`. Przy
 * rysowaniu na żądanie (`frameloop="demand"`) nic nie zamówiłoby wtedy kolejnej klatki, więc
 * statyczny obraz zostałby bez antyaliasingu aż do ruchu kamery. Czysty plik: bez Reacta i Three.js.
 */

/** Fragment `HTMLImageElement`, którego potrzebujemy (bez typów DOM — warstwa czysta). */
export interface ObrazWczytywany {
  readonly complete: boolean;
  addEventListener(typ: 'load', nasluch: () => void): void;
  removeEventListener(typ: 'load', nasluch: () => void): void;
}

/** Czy wartość wygląda na obraz, który wczytuje się asynchronicznie (ma `complete` i zdarzenia). */
export function czyObraz(wartosc: unknown): wartosc is ObrazWczytywany {
  if (typeof wartosc !== 'object' || wartosc === null) return false;
  const o = wartosc as Partial<ObrazWczytywany>;
  return (
    typeof o.complete === 'boolean' &&
    typeof o.addEventListener === 'function' &&
    typeof o.removeEventListener === 'function'
  );
}

/**
 * Wywołuje `naGotowe`, gdy wszystkie obrazy są wczytane: od razu, jeśli już są (np. z pamięci
 * podręcznej przeglądarki — zdarzenie `load` bywa wtedy jeszcze w kolejce, więc po nim wołamy
 * ponownie; dodatkowa klatka jest tania), albo po ostatnim zdarzeniu `load`. Zwraca funkcję
 * odpinającą nasłuch (po zwolnieniu łańcucha efektów nie zamawiamy już klatek).
 */
export function poWczytaniuObrazow(
  obrazy: readonly ObrazWczytywany[],
  naGotowe: () => void,
): () => void {
  const sprawdz = () => {
    if (obrazy.every((o) => o.complete)) naGotowe();
  };
  for (const o of obrazy) o.addEventListener('load', sprawdz);
  sprawdz();
  return () => {
    for (const o of obrazy) o.removeEventListener('load', sprawdz);
  };
}
