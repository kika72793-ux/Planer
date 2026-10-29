export interface ProfilJakosci {
  dpr: [number, number];
  rozmiarCieni: number;
}

/** Profil jakości (ADR-021): telefon (wskaźnik dotykowy) — lżejszy niż komputer. */
export function profilJakosci(dotyk: boolean): ProfilJakosci {
  return dotyk ? { dpr: [1, 1.5], rozmiarCieni: 1024 } : { dpr: [1, 2], rozmiarCieni: 2048 };
}
