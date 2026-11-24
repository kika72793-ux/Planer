import { describe, expect, it } from 'vitest';
import { OPIS_POWODU } from '@/app/HistoriaWersji';

describe('Historia wersji — etykiety powodów migawek', () => {
  it('migawka „przed-importem-cen” ma etykietę „Przed importem cen”', () => {
    expect(OPIS_POWODU['przed-importem-cen']).toBe('Przed importem cen');
  });

  it('migawka „przed-wyczyszczeniem-list” ma etykietę „Przed wyczyszczeniem list”', () => {
    expect(OPIS_POWODU['przed-wyczyszczeniem-list']).toBe('Przed wyczyszczeniem list');
  });

  it('migawka „przed-przywroceniem-wariantu” ma etykietę „Przed przywróceniem wariantu”', () => {
    expect(OPIS_POWODU['przed-przywroceniem-wariantu']).toBe('Przed przywróceniem wariantu');
  });

  it('migawka „przed-asystentem” zachowuje etykietę', () => {
    expect(OPIS_POWODU['przed-asystentem']).toBe('przed zmianą przez asystenta');
  });
});
