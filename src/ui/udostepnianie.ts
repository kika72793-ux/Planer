import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/** Pobranie pliku przez `<a download>` (Firefox wymaga elementu w dokumencie). Nazwa i typ z pliku. */
export function pobierzPlik(plik: File): void {
  const adres = URL.createObjectURL(plik);
  const a = document.createElement('a');
  a.href = adres;
  a.download = plik.name;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  // Pobieranie startuje synchronicznie z kliknięcia; adres zwalniamy z zapasem.
  setTimeout(() => URL.revokeObjectURL(adres), 30_000);
}

/** Czy przeglądarka udostępni ten plik przez Web Share API (`canShare({ files })`). */
export function czyMoznaUdostepnic(plik: File): boolean {
  if (typeof navigator === 'undefined') return false;
  if (typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files: [plik] });
  } catch {
    return false;
  }
}

/**
 * Udostępnia plik arkuszem systemowym; bez Web Share (albo po `NotAllowedError`, np. wygasła
 * aktywacja użytkownika) pobiera go. Anulowanie przez użytkownika nie jest błędem.
 */
export async function udostepnijPlik(
  plik: File,
  tytul: string,
): Promise<Wynik<'udostepniono' | 'pobrano' | 'anulowano'>> {
  if (!czyMoznaUdostepnic(plik)) {
    pobierzPlik(plik);
    return sukces('pobrano');
  }
  try {
    await navigator.share({ files: [plik], title: tytul });
    return sukces('udostepniono');
  } catch (blad) {
    const nazwa = blad instanceof Error || blad instanceof DOMException ? blad.name : '';
    if (nazwa === 'AbortError') return sukces('anulowano');
    if (nazwa === 'NotAllowedError') {
      pobierzPlik(plik);
      return sukces('pobrano');
    }
    return porazka('Nie udało się udostępnić pliku.');
  }
}
