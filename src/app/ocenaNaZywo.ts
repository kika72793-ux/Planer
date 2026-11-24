import type { OcenaProjektu } from '@/reguly/ocena';

/**
 * Mały magazyn oceny z podglądu przeciągania (E4-07): zmiana co klatkę odświeża tylko panel
 * zgodności, nie całą aplikację.
 */
export interface MagazynOceny {
  pobierz(): OcenaProjektu | null;
  ustaw(ocena: OcenaProjektu | null): void;
  subskrybuj(naZmiane: () => void): () => void;
}

export function utworzMagazynOceny(): MagazynOceny {
  let ocena: OcenaProjektu | null = null;
  const sluchacze = new Set<() => void>();
  return {
    pobierz: () => ocena,
    ustaw(nowa) {
      if (nowa === ocena) return;
      ocena = nowa;
      sluchacze.forEach((s) => s());
    },
    subskrybuj(naZmiane) {
      sluchacze.add(naZmiane);
      return () => void sluchacze.delete(naZmiane);
    },
  };
}
