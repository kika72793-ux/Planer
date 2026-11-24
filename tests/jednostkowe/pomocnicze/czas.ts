/**
 * Odporny pomiar czasu dla testów wydajnościowych.
 *
 * Pojedynczy pomiar pada sporadycznie pod `test:pokrycie` (instrumentacja, wiele procesów,
 * obciążenie maszyny). Pomiar odporny: rozgrzewki (JIT, pamięć podręczna), potem
 * NAJLEPSZY z kilku przebiegów. Limit w teście zostaje bez zmian — mierzymy tylko stabilniej:
 * wolny przebieg wynika z zakłóceń, a nie z kodu, natomiast kod faktycznie wolniejszy
 * niż limit nie zmieści się w nim w żadnym przebiegu.
 */
export function najlepszyCzasMs(
  praca: () => void,
  opcje: { readonly rozgrzewka?: number; readonly powtorzenia?: number } = {},
): number {
  const { rozgrzewka = 1, powtorzenia = 5 } = opcje;
  for (let i = 0; i < rozgrzewka; i++) praca();
  let min = Infinity;
  for (let i = 0; i < powtorzenia; i++) {
    const t0 = performance.now();
    praca();
    min = Math.min(min, performance.now() - t0);
  }
  return min;
}
