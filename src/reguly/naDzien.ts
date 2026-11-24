import type { Regula, Zestaw } from './schemat';

/**
 * Wersje reguł obowiązujące w dniu `RRRR-MM-DD` (ADR-029). Bez Zod (E15-06): rzut 2D jest w JS
 * startowym, więc nie może ciągnąć schematu reguł. Data musi być prawdziwym dniem kalendarza.
 */
export function regulyNaDzien(zestaw: Zestaw, dzien: string): Regula[] {
  const data = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dzien);
  const d = data ? new Date(Date.UTC(Number(data[1]), Number(data[2]) - 1, Number(data[3]))) : null;
  if (!data || !d || Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== dzien) {
    throw new Error(`Niepoprawna data: ${dzien}`);
  }
  return zestaw.reguly.filter(
    (r) => r.obowiazujeOd <= dzien && (r.obowiazujeDo === null || dzien <= r.obowiazujeDo),
  );
}
