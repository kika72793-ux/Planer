import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import indeksSurowy from '@dane/poradniki/indeks.json';
import { wczytajIndeksPoradnikow, wczytajPoradnik } from '@/wiedza/wczytaj';

function el<T>(t: readonly T[], i: number): T {
  const w = t[i];
  if (w === undefined) throw new Error('brak elementu');
  return w;
}
const poprawny: unknown = JSON.parse(
  readFileSync('tests/wzorcowe/poradniki-fikcyjne/poprawny.json', 'utf8'),
);
const zrodla = (o: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, () => Promise.resolve(v)]));

describe('wczytajIndeksPoradnikow', () => {
  it('obecny indeks, także w opakowaniu modułu (default)', async () => {
    expect((await wczytajIndeksPoradnikow(() => Promise.resolve(indeksSurowy))).ok).toBe(true);
    expect(
      (await wczytajIndeksPoradnikow(() => Promise.resolve({ default: indeksSurowy }))).ok,
    ).toBe(true);
  });
  it('uszkodzony indeks i błąd źródła → Wynik, nie wyjątek', async () => {
    const a = await wczytajIndeksPoradnikow(() => Promise.resolve({ wersja: 1 }));
    expect(a.ok).toBe(false);
    const b = await wczytajIndeksPoradnikow(() => Promise.reject(new Error('x')));
    expect(b).toEqual({ ok: false, blad: ['Nie udało się wczytać: indeks poradników.'] });
    const c = await wczytajIndeksPoradnikow(() => Promise.resolve([]));
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.blad[0]).toMatch(/^\(indeks\)|^wersja/);
  });
});

describe('wczytajPoradnik', () => {
  it('poprawny poradnik (klucz jako ścieżka, default)', async () => {
    const w = await wczytajPoradnik(
      'przyklad',
      zrodla({ '/dane/poradniki/przyklad.json': { default: poprawny } }),
    );
    expect(w.ok).toBe(true);
  });
  it('nieznany slug, zły format, indeks i słownik, prototyp → błąd', async () => {
    const z = zrodla({
      '/dane/poradniki/przyklad.json': poprawny,
      '/dane/poradniki/indeks.json': {},
    });
    for (const s of [
      'nie-ma',
      'Zly Slug',
      'indeks',
      'slownik',
      'constructor',
      '__proto__',
      'toString',
    ]) {
      const w = await wczytajPoradnik(s, z);
      expect(w.ok, s).toBe(false);
    }
  });
  it('uszkodzony plik, błąd reguł treści i błąd źródła', async () => {
    expect((await wczytajPoradnik('przyklad', zrodla({ 'przyklad.json': { x: 1 } }))).ok).toBe(
      false,
    );
    const zl = structuredClone(poprawny) as { sekcje: { co: { tekst: string }[] } };
    Object.assign(el(zl.sekcje.co, 0), { tekst: 'Kosztuje 5 zł.' });
    const w = await wczytajPoradnik('przyklad', zrodla({ 'przyklad.json': zl }));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad.join()).toMatch(/kwota/);
    const e = await wczytajPoradnik('przyklad', {
      'przyklad.json': () => Promise.reject(new Error('x')),
    });
    expect(e.ok).toBe(false);
  });
  it('slug w pliku ≠ nazwa pliku → błąd', async () => {
    const w = await wczytajPoradnik('inny', zrodla({ 'inny.json': poprawny }));
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.blad[0]).toMatch(/nie zgadza się/);
  });
});
