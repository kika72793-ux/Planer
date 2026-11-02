import { useEffect } from 'react';
import { useThree } from '@react-three/fiber';
import { SWIATLO_NOCNE } from './materialPowierzchni';

/**
 * Noc w modelach budynków (E9-10): ustawia wspólny uniform `SWIATLO_NOCNE` (1 — okna i lampa świecą,
 * 0 — dzień) i zamawia klatkę (`frameloop="demand"`). Sprzątanie zeruje uniform, więc nowy `Canvas`
 * (utrata kontekstu) nie dziedziczy stanu po poprzednim. Samo światło dają rodzaje powierzchni z `emisja`
 * (`powierzchnie.ts`) — nie ma świateł punktowych.
 */
export function SwiatloNocne({ aktywne }: { aktywne: boolean }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    SWIATLO_NOCNE.value = aktywne ? 1 : 0;
    invalidate();
    return () => {
      SWIATLO_NOCNE.value = 0;
    };
  }, [aktywne, invalidate]);
  return null;
}
