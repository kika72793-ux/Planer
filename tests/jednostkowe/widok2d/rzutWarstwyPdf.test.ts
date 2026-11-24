import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Dom, Projekt } from '@/projekt/schemat';
import { stronaKondygnacji } from '@/widok2d/rzutKondygnacjiPdf';
import { wczytajTekst } from '@/zapis/plik';

// E22-10a: warstwy, wymiary wewnętrzne, kreskowanie i legenda w PDF rzutu kondygnacji.

function wzorzec(nazwa: string): Projekt {
  const w = wczytajTekst(
    readFileSync(new URL(`../../wzorcowe/${nazwa}.planer.json`, import.meta.url), 'utf8'),
  );
  if (!w.ok) throw new Error(nazwa);
  return w.wartosc.projekt;
}
const projekt = wzorzec('dom-pietrowy-pokoje-schody');
const dom = projekt.objects.find((o) => o.type === 'house') as Dom;
const strona = (opcje?: Parameters<typeof stronaKondygnacji>[4]) => {
  const s = stronaKondygnacji(projekt, dom, 'dom-1-parter', undefined, opcje);
  if (!s) throw new Error('strona');
  return s.strona;
};
const teksty = (s: ReturnType<typeof strona>) =>
  s.prymitywy.flatMap((p) => (p.rodzaj === 'tekst' ? [p.tekst] : []));
const WSZYSTKIE = new Set(['meble', 'wymiary', 'siatka', 'strefy', 'podklad', 'opisy'] as const);

describe('PDF rzutu: opcje', () => {
  it('bez opcji = opcje puste = domyślne warstwy (rzut dotychczasowy)', () => {
    expect(strona({})).toEqual(strona());
    expect(strona({ warstwy: WSZYSTKIE })).toEqual(strona());
  });
  it('wymiary wewnętrzne: wymiar pokoju (4,55 m) i łańcuch z otworami; bez warstwy — brak', () => {
    const bez = strona();
    const z = strona({ warstwy: new Set([...WSZYSTKIE, 'wymiary-wewnetrzne']) });
    expect(z.prymitywy.length).toBeGreaterThan(bez.prymitywy.length);
    // LB: 3950 × 4550 w świetle (opis z opisu wzorca); formatujM → „3,95 m”
    expect(teksty(z).filter((t) => t === '3,95 m').length).toBeGreaterThan(
      teksty(bez).filter((t) => t === '3,95 m').length,
    );
    expect(teksty(z)).toContain('4,55 m');
  });
  it('ukrycie warstw: bez wymiarów zewnętrznych, stref i opisów', () => {
    const bez = strona({ warstwy: new Set(['meble']) });
    const pelny = strona();
    expect(bez.prymitywy.length).toBeLessThan(pelny.prymitywy.length);
    // wymiar całkowity ściany zewnętrznej (10 m) znika
    expect(teksty(pelny)).toContain('10,00 m');
    expect(teksty(bez)).not.toContain('10,00 m');
    // nazwy pokoi (opisy) znikają
    expect(teksty(bez).some((t) => t === 'Salon')).toBe(false);
  });
  it('kreskowanie: kreski i legenda z obu rodzajów ścian; bez opcji brak legendy', () => {
    const z = strona({ kreskowanie: true });
    const t = teksty(z);
    expect(t).toContain('Legenda');
    expect(t).toContain('Ściana zewnętrzna (nośna)');
    expect(t).toContain('Ściana działowa');
    expect(teksty(strona())).not.toContain('Legenda');
    const cienkie = z.prymitywy.filter((p) => p.rodzaj === 'linia' && p.grubosc === 0.08);
    expect(cienkie.length).toBeGreaterThan(100);
  });
  it('wymiary wewnętrzne ukryte przy braku warstwy (opcja warstw bez nich)', () => {
    const z = strona({ warstwy: WSZYSTKIE });
    expect(z.prymitywy.length).toBe(strona().prymitywy.length);
  });
});
