import { useEffect, useState } from 'react';

/** Etykiety pojęć ze słownika (osobny kawałek danych, doczytywany przy kroku z pojęciami). */
export function useEtykietyPojec(ids: readonly string[] | undefined): ReadonlyMap<string, string> {
  const [mapa, ustawMape] = useState<ReadonlyMap<string, string>>(new Map());
  const klucz = ids?.join(',') ?? '';
  useEffect(() => {
    if (klucz === '') return;
    let zywy = true;
    void import('@dane/poradniki/slownik.json').then(
      (m) => {
        const hasla = (m.default as { hasla: { id: string; termin: string }[] }).hasla;
        if (zywy) ustawMape(new Map(hasla.map((h) => [h.id, h.termin] as const)));
      },
      () => undefined, // bez słownika pojęcia po prostu nie są pokazane
    );
    return () => {
      zywy = false;
    };
  }, [klucz]);
  return mapa;
}
