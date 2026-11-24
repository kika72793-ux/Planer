/** Data RRRR-MM-DD w zapisie z interfejsu („19 czerwca 2027”) — niezależnie od kodu aplikacji (Intl). */
export const dataPl = (iso: string): string =>
  new Intl.DateTimeFormat('pl-PL', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`));
