/** Fragment nazwy pliku z dowolnego tekstu — spójnie z `nazwaDoPliku` w `src/app` (ADR-003: widok2d nie importuje app). */
const POLSKIE: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
  Ą: 'A',
  Ć: 'C',
  Ę: 'E',
  Ł: 'L',
  Ń: 'N',
  Ó: 'O',
  Ś: 'S',
  Ź: 'Z',
  Ż: 'Z',
};

/**
 * Polskie znaki → łacińskie, reszta spoza `[A-Za-z0-9.-]` → `_` (ciągi zlane), bez `_` na brzegach.
 * Brak tekstu albo nic z niego nie zostaje → `zapas`.
 */
export function fragmentNazwyPliku(tekst: string | null | undefined, zapas = 'projekt'): string {
  const slug = (tekst ?? '')
    .replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (z) => POLSKIE[z] ?? z)
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[^A-Za-z0-9.-]+/g, '_')
    .replace(/^[_.]+|_+$/g, '');
  return slug === '' ? zapas : slug;
}
