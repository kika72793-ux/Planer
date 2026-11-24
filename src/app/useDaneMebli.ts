import { useEffect, useState } from 'react';
import type { DaneMebli } from '@/widok2d/mebleWidoku';

let obietnica: Promise<DaneMebli> | null = null;

/** Katalog mebli i odstępy ergonomiczne — jedno wczytanie (leniwy kawałek), wspólne dla palety i panelu. */
export function wczytajDane(): Promise<DaneMebli> {
  obietnica ??= import('@/widok2d/mebleWidoku')
    .then((m) => m.wczytajDaneMebli())
    .catch((e: unknown) => {
      obietnica = null; // następne użycie spróbuje ponownie
      throw e;
    });
  return obietnica;
}

/** Dane mebli: `null` do czasu wczytania, `'blad'` przy niepowodzeniu (brak sieci). */
export function useDaneMebli(): DaneMebli | null | 'blad' {
  const [dane, ustaw] = useState<DaneMebli | null | 'blad'>(null);
  useEffect(() => {
    let zywy = true;
    wczytajDane().then(
      (d) => zywy && ustaw(d),
      () => zywy && ustaw('blad'),
    );
    return () => {
      zywy = false;
    };
  }, []);
  return dane;
}
