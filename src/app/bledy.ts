import type { BladOperacji } from '@/projekt/operacje';

/** Komunikat schematu bez ścieżki pola („site.boundary: …”) — dla użytkownika. */
export const bezSciezki = (komunikat: string) => komunikat.replace(/^[\w.[\]]+: /, '');

/** Opis odrzuconej operacji dla użytkownika. */
export const opisBledu = (b: BladOperacji) => b.komunikaty.map(bezSciezki).join('; ');
