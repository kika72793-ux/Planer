import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { serializuj, wczytajTekst } from '@/zapis/plik';

// Każdy projekt wzorcowy musi się wczytać aktualną wersją aplikacji (z migracją), a zapis
// i ponowny odczyt nie mogą niczego zmienić. Jeśli obok leży <nazwa>.oczekiwane.json,
// wczytany projekt musi być mu równy.
const KATALOG = fileURLToPath(new URL('../wzorcowe/', import.meta.url));
const pliki = readdirSync(KATALOG).filter((p) => p.endsWith('.planer.json'));

describe('projekty wzorcowe', () => {
  it('katalog nie jest pusty', () => {
    expect(pliki.length).toBeGreaterThan(0);
  });

  it.each(pliki)('%s', (plik) => {
    const w = wczytajTekst(readFileSync(KATALOG + plik, 'utf8'));
    if (!w.ok) throw new Error(`${w.blad.komunikat}\n${w.blad.szczegoly.join('\n')}`);
    const ponownie = wczytajTekst(serializuj(w.wartosc.projekt));
    expect(ponownie.ok && ponownie.wartosc.projekt).toEqual(w.wartosc.projekt);
    const oczekiwane = KATALOG + plik.replace('.planer.json', '.oczekiwane.json');
    if (existsSync(oczekiwane)) {
      expect(w.wartosc.projekt).toEqual(JSON.parse(readFileSync(oczekiwane, 'utf8')));
    }
  });
});
