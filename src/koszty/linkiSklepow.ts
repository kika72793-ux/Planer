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
    return porazka(
      'Szablon musi mieć postać https://host/… bez danych logowania, znaczników {} w hoście i fragmentu.',
    );
  if (szablon.split(ZNACZNIK_ZAPYTANIA).length !== 2) {
    return porazka('Szablon musi zawierać dokładnie jeden znacznik {q}.');
  }
  const szukana = fraza.trim();
  if (szukana === '') return porazka('Fraza wyszukiwania jest pusta.');
  const wynik = szablon.replace(ZNACZNIK_ZAPYTANIA, encodeURIComponent(szukana));
  if (wynik.length > MAKS_DLUGOSC_LINKU) {
    return porazka(`Link jest dłuższy niż ${MAKS_DLUGOSC_LINKU} znaków.`);
  }
  try {
    // Host wyniku = host szablonu z konstrukcji: wyrażenie wyklucza `@`, `\\`, białe znaki i
    // `{}` w hoście, a `{q}` jest tylko za nim; tu sprawdzamy już tylko poprawność adresu.
    new URL(wynik);
  } catch {
    return porazka('Szablon nie tworzy poprawnego adresu.');
  }
  return sukces(wynik);
}

/**
 * Czy szablon da się użyć w `linkSprawdz` (ta sama funkcja, więc te same reguły). Schemat pliku
 * projektu jest łagodniejszy (pliki v17 muszą się wczytywać), więc formularz i import sprawdzają
 * szablon tutaj. Porażka niesie komunikat dla użytkownika.
 */
export function szablonPoprawny(szablon: string): Wynik<string> {
  const w = linkSprawdz(szablon, 'a');
  return w.ok ? sukces(szablon) : w;
}
