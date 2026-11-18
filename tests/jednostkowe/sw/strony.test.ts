import { describe, expect, it } from 'vitest';
import { ADRES_DOMYSLNY, metaTagi, robots, sitemap, STRONY, stronaHtml } from '../../../strony';

// E23-08: strony.ts (statyczne strony produktu, ADR-036) w pomiarze pokrycia.
const ADRES = 'https://przyklad.pl';

describe('strony produktu', () => {
  it('ścieżki są unikalne, kończą się ukośnikiem i nie wskazują katalogów technicznych', () => {
    const sciezki = STRONY.map((s) => s.sciezka);
    expect(new Set(sciezki).size).toBe(sciezki.length);
    expect(sciezki).toEqual(
      expect.arrayContaining(['/o-planerze/', '/prywatnosc/', '/regulamin/']),
    );
    for (const s of sciezki) expect(s).toMatch(/^\/[a-z0-9-]+\/$/);
  });

  it('każda strona ma tytuł, opis i treść z jednym nagłówkiem h1', () => {
    for (const s of STRONY) {
      expect(s.tytul.length).toBeGreaterThan(0);
      expect(s.opis.length).toBeGreaterThan(0);
      expect(s.tresc.match(/<h1[ >]/g)?.length).toBe(1);
    }
  });

  it('metaTagi: canonical z adresem i ścieżką, znaki specjalne w opisie zakodowane', () => {
    const meta = metaTagi(ADRES, { tytul: 'A "B"', opis: 'x & "y"', sciezka: '/a/' });
    expect(meta).toContain('<link rel="canonical" href="https://przyklad.pl/a/" />');
    expect(meta).toContain('content="x &amp; &quot;y&quot;"');
    expect(meta).toContain('<meta property="og:title" content="A &quot;B&quot;" />');
    expect(meta).toContain('<meta property="og:url" content="https://przyklad.pl/a/" />');
  });

  it('stronaHtml: dokument po polsku z tytułem, meta, nawigacją i treścią', () => {
    for (const s of STRONY) {
      const html = stronaHtml(ADRES, s);
      expect(html.startsWith('<!doctype html>')).toBe(true);
      expect(html).toContain('<html lang="pl">');
      expect(html).toContain(`<title>${s.tytul}</title>`);
      expect(html).toContain(`href="${ADRES}${s.sciezka}"`);
      expect(html).toContain(s.tresc);
      expect(html).toContain('href="/prywatnosc/"');
      expect(html).toContain('href="/regulamin/"');
    }
  });

  it('robots: zezwala na indeksowanie i wskazuje mapę strony', () => {
    expect(robots(ADRES)).toBe(`User-agent: *\nAllow: /\n\nSitemap: ${ADRES}/sitemap.xml\n`);
  });

  it('sitemap: strona główna i wszystkie strony produktu, każda raz', () => {
    const xml = sitemap(ADRES, '2026-11-18');
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    const adresy = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    expect(adresy).toEqual([`${ADRES}/`, ...STRONY.map((s) => `${ADRES}${s.sciezka}`)]);
  });

  it('adres domyślny jest jawnym placeholderem (https)', () => {
    expect(ADRES_DOMYSLNY).toMatch(/^https:\/\//);
  });
});
