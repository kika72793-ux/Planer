import { describe, expect, it } from 'vitest';
import { przedmiar } from '@/koszty/przedmiar';
import { wczytajOczekiwany, wczytajWzorzec, ZALOZENIA } from './pomocnicze';

/**
 * Przedmiar wzorców = ręczne `<wzorzec>.przedmiar.json` (E17-01c), policzone niezależnym skryptem
 * `tests/wzorcowe/przedmiar-licz.py` — nie kodem aplikacji.
 */
const WZORCE = [
  'budowa-dom-pietrowy',
  'dachy-jednospadowy-dwuspadowy-altana',
  'dom-garaz-i-budynek-gospodarczy',
  'ogrodzenie-z-brama-i-furtka',
];

describe.each(WZORCE)('przedmiar wzorca %s', (nazwa) => {
  const projekt = wczytajWzorzec(nazwa);
  const oczekiwany = wczytajOczekiwany(nazwa);
  const wynik = przedmiar(projekt, null, ZALOZENIA);

  it('założenia testu zgadzają się z założeniami skryptu', () => {
    expect(oczekiwany.zalozenia).toEqual(ZALOZENIA);
  });

  it('te same pozycje (klucze, elementy) co w pliku ręcznym', () => {
    expect(wynik.map((p) => [p.klucz, p.element]).sort()).toEqual(
      oczekiwany.pozycje.map((p) => [p.klucz, p.element]).sort(),
    );
  });

  it.each(oczekiwany.pozycje.map((p) => [p.klucz, p] as const))('%s', (klucz, oczek) => {
    const p = wynik.find((x) => x.klucz === klucz);
    expect(p?.miary, oczek.rachunek).toEqual(oczek.miary);
  });
});
