import { porazka, sukces, type Wynik } from '@/wspolne/wynik';

/**
 * Linki „sprawdź w sklepie” z szablonu (E18-02a, ADR-047). Tylko budowanie adresu do otwarcia
 * przez użytkownika — żadnego pobierania stron. Szablon: `https:`, dokładnie jeden znacznik
 * `{q}` w ścieżce lub zapytaniu (nie w hoście, nie we fragmencie), bez danych logowania.
 */

export const ZNACZNIK_ZAPYTANIA = '{q}';
export const MAKS_DLUGOSC_LINKU = 2000;

/** https://<host>[/ścieżka lub ?zapytanie] — host bez `@`, `\`, białych znaków; bez fragmentu. */
const SZABLON = /^https:\/\/([^/?#@\\\s{}]+)([/?][^#\s]*)?$/;

export function linkSprawdz(szablon: string, fraza: string): Wynik<string> {
  const m = SZABLON.exec(szablon);
  if (!m)
    return porazka('Szablon musi mieć postać https://host/… bez danych logowania i fragmentu.');
  const reszta = m[2] ?? '';
  if (szablon.split(ZNACZNIK_ZAPYTANIA).length !== 2) {
    return porazka('Szablon musi zawierać dokładnie jeden znacznik {q}.');
  }
  if (!reszta.includes(ZNACZNIK_ZAPYTANIA)) {
    return porazka('Znacznik {q} musi być w ścieżce lub zapytaniu, nie w nazwie hosta.');
  }
  const szukana = fraza.trim();
  if (szukana === '') return porazka('Fraza wyszukiwania jest pusta.');
  const wynik = szablon.replace(ZNACZNIK_ZAPYTANIA, encodeURIComponent(szukana));
  if (wynik.length > MAKS_DLUGOSC_LINKU) {
    return porazka(`Link jest dłuższy niż ${MAKS_DLUGOSC_LINKU} znaków.`);
  }
  let url: URL;
  let wzor: URL;
  try {
    url = new URL(wynik);
    wzor = new URL(`https://${m[1] ?? ''}`);
  } catch {
    return porazka('Szablon nie tworzy poprawnego adresu.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username !== '' ||
    url.password !== '' ||
    url.host !== wzor.host
  ) {
    return porazka('Adres wyniku musi prowadzić do hosta z szablonu.');
  }
  return sukces(wynik);
}
