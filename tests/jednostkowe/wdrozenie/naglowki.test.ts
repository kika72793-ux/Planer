// E23-07 (ADR-050 p. 7): nagłówki z jednego źródła, zgodność vercel.json, decyzja o adresie strony,
// strona 404, og:image, JSON-LD, sitemap z lastmod, opakowania funkcji Netlify.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  hasheSkryptow,
  konfiguracjaVercel,
  naglowkiBezpieczenstwa,
  plikHeaders,
  skryptyWbudowane,
  wczytajNaglowki,
  zbudujCsp,
  ZNACZNIK_HASHY,
} from '../../../naglowki';
import {
  ADRES_DOMYSLNY,
  OBRAZ_OG,
  STRONY,
  decyzjaAdresu,
  jsonLd,
  metaTagi,
  sitemap,
  stronaHtml,
} from '../../../strony';

const odczyt = (sciezka: string) => readFileSync(sciezka, 'utf8');
const INDEX = odczyt('index.html');
const naglowki = wczytajNaglowki();
const hashe = hasheSkryptow(INDEX);

describe('hashe skryptów wbudowanych', () => {
  it('index.html ma dokładnie dwa skrypty wykonywane: motyw i wysokość widoku', () => {
    const skrypty = skryptyWbudowane(INDEX);
    expect(skrypty).toHaveLength(2);
    expect(skrypty.some((s) => s.includes('planer-dzialki-motyw'))).toBe(true);
    expect(skrypty.some((s) => s.includes('__wysokoscWidoku'))).toBe(true);
    expect(hashe).toHaveLength(2);
    for (const h of hashe) expect(h).toMatch(/^'sha256-[A-Za-z0-9+/]{43}='$/);
  });
  it('hash to SHA-256 (base64) dokładnej treści skryptu', () => {
    const [s] = skryptyWbudowane('<script>a=1</script>');
    expect(hasheSkryptow('<script>a=1</script>')).toEqual([
      `'sha256-${createHash('sha256')
        .update(s ?? '')
        .digest('base64')}'`,
    ]);
  });
  it('pomija skrypty z src i bloki danych (JSON-LD), liczy moduły i klasyczne', () => {
    const html =
      '<script src="/a.js"></script><script type="application/ld+json">{"a":1}</script>' +
      '<script type="module">b()</script><script>c()</script><script>c()</script>';
    expect(skryptyWbudowane(html)).toEqual(['b()', 'c()', 'c()']);
    expect(hasheSkryptow(html)).toHaveLength(2);
  });
});

describe('polityka CSP i nagłówki', () => {
  const csp = naglowkiBezpieczenstwa(naglowki, hashe)['Content-Security-Policy'] ?? '';
  const dyrektywa = (nazwa: string) =>
    csp
      .split('; ')
      .find((d) => d.startsWith(nazwa + ' '))
      ?.split(' ')
      .slice(1);

  it('CSP: skrypty tylko własne i z hashami, bez unsafe-inline i unsafe-eval', () => {
    expect(dyrektywa('script-src')).toEqual(["'self'", ...hashe]);
    expect(csp).not.toContain('unsafe-eval');
    expect(dyrektywa('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(csp).not.toContain(ZNACZNIK_HASHY);
  });
  it('CSP: wymagane dyrektywy', () => {
    expect(dyrektywa('default-src')).toEqual(["'self'"]);
    expect(dyrektywa('worker-src')).toEqual(["'self'", 'blob:']);
    expect(dyrektywa('img-src')).toEqual(["'self'", 'data:', 'blob:']);
    expect(dyrektywa('connect-src')).toEqual(["'self'"]);
    expect(dyrektywa('frame-ancestors')).toEqual(["'none'"]);
    expect(dyrektywa('base-uri')).toEqual(["'none'"]);
    expect(dyrektywa('form-action')).toEqual(["'self'"]);
    expect(dyrektywa('object-src')).toEqual(["'none'"]);
    expect(dyrektywa('manifest-src')).toEqual(["'self'"]);
  });
  it('pozostałe nagłówki: HSTS bez preload, nosniff, Referrer-Policy, Permissions-Policy', () => {
    expect(naglowki.naglowki['Strict-Transport-Security']).toBe('max-age=63072000');
    expect(naglowki.naglowki['X-Content-Type-Options']).toBe('nosniff');
    expect(naglowki.naglowki['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    const pp = naglowki.naglowki['Permissions-Policy'] ?? '';
    expect(pp).toContain('camera=(self)');
    expect(pp).toContain('microphone=()');
    expect(pp).toContain('geolocation=()');
  });
  it('pamięć podręczna: sw.js no-cache, assets niezmienne', () => {
    expect(naglowki.pamiec).toEqual([
      { sciezka: '/sw.js', wartosc: 'no-cache' },
      { sciezka: '/assets/*', wartosc: 'public, max-age=31536000, immutable' },
    ]);
  });
  it('zbudujCsp rozwija znacznik hashy w miejscu', () => {
    expect(
      zbudujCsp({ 'script-src': ["'self'", ZNACZNIK_HASHY], 'x-y': ['a'] }, ['H1', 'H2']),
    ).toBe("script-src 'self' H1 H2; x-y a");
  });
});

describe('zgodność źródeł nagłówków', () => {
  it('vercel.json = naglowki.json + hashe index.html (przepisz: npm run naglowki:vercel)', () => {
    const vercel = JSON.parse(odczyt('vercel.json')) as unknown;
    expect(vercel).toEqual(JSON.parse(JSON.stringify(konfiguracjaVercel(naglowki, hashe))));
  });
  it('vercel.json: każdy nagłówek z naglowki.json, blokada *.map, brak map i 404 w regułach', () => {
    const v = JSON.parse(odczyt('vercel.json')) as {
      headers: { source: string; headers: { key: string; value: string }[] }[];
      rewrites: { source: string; destination: string }[];
    };
    const wszedzie = Object.fromEntries(v.headers[0]?.headers.map((h) => [h.key, h.value]) ?? []);
    for (const [k, w] of Object.entries(naglowki.naglowki)) expect(wszedzie[k]).toBe(w);
    expect(wszedzie['Content-Security-Policy']).toBe(
      naglowkiBezpieczenstwa(naglowki, hashe)['Content-Security-Policy'],
    );
    expect(v.headers.map((h) => h.source)).toEqual(['/(.*)', '/sw.js', '/assets/(.*)']);
    expect(v.rewrites).toEqual([{ source: '/:sciezka*.map', destination: '/404.html' }]);
  });
  it('dist/_headers: blok /* z nagłówkami bezpieczeństwa, potem pamięć podręczna', () => {
    const tekst = plikHeaders(naglowki, hashe);
    expect(tekst.startsWith('/*\n  Strict-Transport-Security: max-age=63072000\n')).toBe(true);
    expect(tekst).toContain(
      `  Content-Security-Policy: ${naglowkiBezpieczenstwa(naglowki, hashe)['Content-Security-Policy']}\n`,
    );
    expect(tekst).toContain('\n/sw.js\n  Cache-Control: no-cache\n');
    expect(tekst).toContain('\n/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n');
  });
  it('netlify.toml: bez własnych [[headers]] (źródło: naglowki.json), build i publikacja dist', () => {
    const toml = odczyt('netlify.toml');
    expect(toml).not.toMatch(/^\[\[headers\]\]/m);
    expect(toml).toMatch(/^\s*command = "npm run build"/m);
    expect(toml).toMatch(/^\s*publish = "dist"/m);
    expect(toml).toMatch(/^\s*directory = "netlify\/functions"/m);
    expect(toml).not.toMatch(/from = "\/\*"/); // reguła SPA ukryłaby 404 i błędy /api
  });
});

describe('opakowania funkcji Netlify', () => {
  const funkcje = readdirSync('api')
    .filter((n) => n.endsWith('.ts'))
    .map((n) => n.replace(/\.ts$/, ''));
  it('każda funkcja api/*.ts ma opakowanie ze ścieżką /api/<nazwa>', () => {
    expect(funkcje.sort()).toEqual(['gis', 'statystyki', 'uldk', 'zdarzenie', 'zgloszenie']);
    for (const n of funkcje) {
      const kod = odczyt(`netlify/functions/${n}.ts`);
      expect(kod).toContain(`from '../../api/${n}.ts'`);
      expect(kod).toContain(`path: '/api/${n}'`);
    }
    expect(readdirSync('netlify/functions').sort()).toEqual(funkcje.map((n) => `${n}.ts`).sort());
  });
});

describe('decyzja o adresie strony (build na hostingu)', () => {
  const ADRES = 'https://planer.pl/';
  it('poprawny adres: bez błędu i ostrzeżenia, bez końcowego ukośnika', () => {
    for (const env of [{}, { VERCEL: '1' }, { NETLIFY: 'true' }]) {
      expect(decyzjaAdresu(ADRES, env)).toEqual({ adres: 'https://planer.pl' });
    }
  });
  it.each([{ VERCEL: '1' }, { NETLIFY: 'true' }, { VERCEL: '1', VERCEL_ENV: 'production' }])(
    'hosting bez VITE_ADRES_STRONY → błąd (%j)',
    (env) => {
      const d = decyzjaAdresu(undefined, env);
      expect(d.blad).toMatch(/VITE_ADRES_STRONY/);
      expect(decyzjaAdresu('', env).blad).toBeDefined();
    },
  );
  it('hosting z adresem .example → błąd', () => {
    const d = decyzjaAdresu(ADRES_DOMYSLNY, { VERCEL: '1' });
    expect(d.blad).toMatch(/\.example/);
    expect(decyzjaAdresu('https://x.example/', { NETLIFY: 'true' }).blad).toBeDefined();
  });
  it('lokalnie i w CI → tylko ostrzeżenie z adresem zastępczym', () => {
    for (const env of [{}, { CI: 'true' }, { CI: 'true', GITHUB_ACTIONS: 'true' }]) {
      const d = decyzjaAdresu(undefined, env);
      expect(d.blad).toBeUndefined();
      expect(d.ostrzezenie).toMatch(/VITE_ADRES_STRONY/);
      expect(d.adres).toBe(ADRES_DOMYSLNY);
    }
    expect(decyzjaAdresu(ADRES_DOMYSLNY, {}).ostrzezenie).toMatch(/\.example/);
  });
  it('bez VITE_ADRES_STRONY na hostingu: adres z platformy (podgląd i produkcja), z ostrzeżeniem', () => {
    expect(
      decyzjaAdresu(undefined, {
        NETLIFY: 'true',
        CONTEXT: 'deploy-preview',
        DEPLOY_PRIME_URL: 'https://deploy-preview-3--p.netlify.app/',
      }),
    ).toMatchObject({ adres: 'https://deploy-preview-3--p.netlify.app' });
    expect(
      decyzjaAdresu(undefined, {
        VERCEL: '1',
        VERCEL_ENV: 'preview',
        VERCEL_URL: 'planer-abc.vercel.app',
      }),
    ).toMatchObject({ adres: 'https://planer-abc.vercel.app' });
    // produkcja bez VITE_ADRES_STRONY: główny adres nadany przez platformę (z ostrzeżeniem)…
    const netlify = decyzjaAdresu(undefined, {
      NETLIFY: 'true',
      CONTEXT: 'production',
      URL: 'https://planer-x.netlify.app',
    });
    expect(netlify).toMatchObject({ adres: 'https://planer-x.netlify.app' });
    expect(netlify.ostrzezenie).toMatch(/VITE_ADRES_STRONY/);
    expect(
      decyzjaAdresu(undefined, {
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VERCEL_PROJECT_PRODUCTION_URL: 'planer.vercel.app',
      }),
    ).toMatchObject({ adres: 'https://planer.vercel.app' });
    // …a gdy platforma go nie podaje — błąd (adres podglądu nie zastępuje produkcyjnego)
    expect(
      decyzjaAdresu(undefined, {
        NETLIFY: 'true',
        CONTEXT: 'production',
        DEPLOY_PRIME_URL: 'https://x.netlify.app',
      }).blad,
    ).toBeDefined();
  });
});

describe('strona produktu: og:image, JSON-LD, sitemap, 404', () => {
  const ADRES = 'https://planer.pl';
  it('og:image 1200×630 istnieje i ma wymiary z metadanych', () => {
    const png = readFileSync(`public${OBRAZ_OG.sciezka}`);
    expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
    expect([OBRAZ_OG.szerokosc, OBRAZ_OG.wysokosc]).toEqual([1200, 630]);
  });
  it('metaTagi: og:image z pełnym adresem, wymiary, twitter:card', () => {
    const m = metaTagi(ADRES, { tytul: 'T', opis: 'O', sciezka: '/' });
    expect(m).toContain(`<meta property="og:image" content="${ADRES}/og-obraz.png" />`);
    expect(m).toContain('<meta property="og:image:width" content="1200" />');
    expect(m).toContain('<meta property="og:image:height" content="630" />');
    expect(m).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });
  it('/o-planerze/ ma JSON-LD SoftwareApplication; strony prawne go nie mają', () => {
    for (const s of STRONY) {
      const html = stronaHtml(ADRES, s);
      const blok = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
      if (s.sciezka === '/o-planerze/') {
        const dane = JSON.parse(blok?.[1] ?? 'null') as Record<string, unknown>;
        expect(dane).toMatchObject({
          '@context': 'https://schema.org',
          '@type': 'SoftwareApplication',
          name: 'Planer Działki',
          url: `${ADRES}/`,
          image: `${ADRES}/og-obraz.png`,
        });
        expect(hasheSkryptow(html)).toEqual([]); // blok danych nie jest skryptem dla CSP
      } else {
        expect(blok).toBeNull();
      }
    }
  });
  it('JSON-LD nie może zamknąć znacznika script', () => {
    expect(jsonLd('https://a.pl/</script>')).not.toContain('</script>');
  });
  it('sitemap: lastmod przy każdym adresie', () => {
    const xml = sitemap(ADRES, '2026-11-18');
    const wpisy = [...xml.matchAll(/<url>.*?<\/url>/g)];
    expect(wpisy).toHaveLength(1 + STRONY.length);
    for (const w of wpisy) expect(w[0]).toMatch(/<lastmod>2026-11-18<\/lastmod><\/url>$/);
  });
  it('public/404.html: po polsku, noindex, odnośnik do aplikacji, bez skryptów', () => {
    const html = odczyt('public/404.html');
    expect(html).toContain('<html lang="pl">');
    expect(html).toContain('name="robots" content="noindex"');
    expect(html).toContain('href="/"');
    expect(html).toContain('Nie znaleziono strony');
    expect(skryptyWbudowane(html)).toEqual([]);
    expect(html).not.toMatch(/<script/i);
  });
  it('panel statystyk bez skryptu wbudowanego (CSP) — kod w panel.js', () => {
    expect(skryptyWbudowane(odczyt('public/panel/index.html'))).toEqual([]);
    expect(odczyt('public/panel/index.html')).toContain('<script src="/panel/panel.js">');
  });
});
