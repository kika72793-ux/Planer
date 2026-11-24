/**
 * Zapis daty po polsku (E22-14f2), jak na suwaku budowy: „19 czerwca 2027”. Wejście: RRRR-MM-DD
 * (dane w projekcie zostają w tym zapisie, zmienia się tylko tekst w interfejsie); inny napis wraca bez zmian.
 * Tylko w leniwych panelach (poza JS startowym).
 */
const FORMAT = new Intl.DateTimeFormat('pl-PL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});

export function dataPl(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return FORMAT.format(new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))));
}
