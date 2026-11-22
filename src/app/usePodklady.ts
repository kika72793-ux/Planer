import { useCallback, useEffect, useRef, useState } from 'react';
import type { StanGeoportalu } from './geoportalStan';
import type { Punkt } from '@/geometria/odcinki';
import type { StanPodkladow } from '@/ui/podklad';

const wczytajModul = () => import('./podklady'); // jedno wywołanie `import()` (E21-00)

/**
 * Stan podkładów (lokalny, poza projektem): odczyt przy starcie, zapis z opóźnieniem po
 * zmianie. Kalibracja skali: `kalibracja` to kliknięte dotąd punkty (mm świata) albo null.
 */
export function usePodklady(gotowe: boolean) {
  const [podklady, ustawStan] = useState<StanPodkladow>(() => ({ rzut: null, zdjecie: null })); // bez importu `ui/podklad` w starcie;
  const [kalibracja, ustawKalibracje] = useState<Punkt[] | null>(null);
  const zmieniono = useRef(false);
  const [geo, ustawGeo] = useState<StanGeoportalu | null>(null); // E11-02c

  useEffect(() => {
    if (!gotowe) return;
    let aktywny = true;
    // Moduł magazynu doczytujemy dopiero po starcie (budżet pakietu startowego).
    void wczytajModul().then(async (m) => {
      const s = await m.wczytajPodklady();
      if (aktywny && !zmieniono.current) ustawStan(s);
    });
    return () => {
      aktywny = false;
    };
  }, [gotowe]);

  useEffect(() => {
    if (!zmieniono.current) return;
    const t = setTimeout(() => void wczytajModul().then((m) => m.zapiszPodklady(podklady)), 300);
    return () => clearTimeout(t);
  }, [podklady]);

  const zmien = useCallback((f: (s: StanPodkladow) => StanPodkladow) => {
    zmieniono.current = true;
    ustawStan(f);
  }, []);

  const dodajPunktKalibracji = useCallback((p: Punkt) => {
    ustawKalibracje((k) => (k && k.length < 2 ? [...k, p] : k));
  }, []);

  return {
    podklady,
    zmien,
    kalibracja,
    ustawKalibracje,
    dodajPunktKalibracji,
    geo,
    ustawGeo,
  };
}

export type StanUsePodklady = ReturnType<typeof usePodklady>;
