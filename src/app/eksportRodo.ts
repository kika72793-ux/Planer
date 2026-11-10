import type { Projekt } from '@/projekt/schemat';

/**
 * Ostrzeżenie przy eksporcie pliku (RODO): kontakty wykonawców są w pliku, zdjęcia nie (tylko ich
 * id — zostają w tej przeglądarce). Brak kontaktów i zdjęć → `null`.
 */
export function ostrzezenieEksportu(projekt: Pick<Projekt, 'construction'>): string | null {
  const b = projekt.construction;
  if (!b) return null;
  const czesci: string[] = [];
  if (b.contractors.some((w) => w.contact)) {
    czesci.push(
      'Plik zawiera dane kontaktowe wykonawców (dane osobowe) — przed udostępnieniem pliku pamiętaj o RODO.',
    );
  }
  const zdjecia = b.journal.reduce((s, w) => s + w.photos.length, 0);
  if (zdjecia > 0) {
    czesci.push(
      `Wpisy notatnika odwołują się do ${zdjecia} zdjęć, które zostają w tej przeglądarce i nie są w pliku.`,
    );
  }
  return czesci.length > 0 ? czesci.join(' ') : null;
}
