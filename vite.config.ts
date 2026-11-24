import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { hasheSkryptow, konfiguracjaVercel, plikHeaders, wczytajNaglowki } from './naglowki.js';
import { STRONY, decyzjaAdresu, metaTagi, robots, sitemap, stronaHtml } from './strony.js';
import { listaDocache, listaPrecache, wersjaPrecache } from './sw/logika.js';

/** Service worker (E5-03, ADR-035): dist/sw.js = sw/logika.js + sw/sw.js z listą precache z paczki. */
function serviceWorker(): Plugin {
  return {
    name: 'planer-sw',
    apply: 'build',
    generateBundle(_opcje, paczka) {
      const pliki = Object.values(paczka).map((p) => ({
        nazwa: p.fileName,
        rozmiar: p.type === 'chunk' ? p.code.length : 0,
        bajty: Buffer.byteLength(p.type === 'chunk' ? p.code : p.source),
        dynamiczny: p.type === 'chunk' && p.isDynamicEntry,
      }));
      const adresy = listaPrecache(pliki);
      const docache = listaDocache(pliki);
      const wczytaj = (n: string) => readFileSync(new URL(`./sw/${n}`, import.meta.url), 'utf8');
      const zrodlo =
        wczytaj('logika.js').replace(/^export /gm, '') +
        wczytaj('sw.js')
          .replace(/^import .*$/m, '')
          .replace("'__PRECACHE__'", JSON.stringify(adresy))
          .replace("'__DOCACHE__'", JSON.stringify(docache))
          .replace("'__WERSJA__'", JSON.stringify(wersjaPrecache(adresy)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: zrodlo });
    },
  };
}

/**
 * Odchudzenie Zod w paczce (E15-06): klasyczne typy Zod 4 wiążą generator schematu JSON
 * (`toJSONSchema`, procesory — ok. 18 kB), którego Planer nie używa (walidujemy tylko dane).
 * Dla `zod/v4/classic/schemas.js` podmieniamy dwa importy na atrapy; walidacja (`parse`,
 * `safeParse`, komunikaty błędów) się nie zmienia. Użycie wyciętych części (`toJSONSchema`, pola
 * pochodne `minLength`, `isInt`, `format`…) rzuca błąd. Gdy wzorce nie pasują (inna wersja Zod),
 * build jest przerywany.
 */
function zodBezJsonSchema(): Plugin {
  // Każde użycie procesorów JSON Schema (także pól pochodnych `minLength`, `isInt`… liczonych przez
  // `aggregateChecks`) rzuca błąd — żeby build nigdy nie dawał po cichu innych wyników niż dev i testy.
  const atrapaProcesorow =
    'const processors = new Proxy({}, { get: (_, k) => () => { throw new Error("Zod: " + String(k) + " jest wylaczone w paczce (zodBezJsonSchema)"); } });';
  const atrapaMetod =
    'const nieUzywane = () => () => { throw new Error("toJSONSchema jest wylaczone w paczce"); };' +
    'const createStandardJSONSchemaMethod = nieUzywane, createToJSONSchemaMethod = nieUzywane;';
  return {
    name: 'planer-zod-bez-json-schema',
    apply: 'build',
    enforce: 'pre',
    transform(kod, id) {
      if (!/zod[\\/]v4[\\/]classic[\\/]schemas\.js$/.test(id.split('?')[0] ?? '')) return null;
      const nowy = kod
        .replace(
          /import \* as processors from "[^"]*json-schema-processors\.js";/,
          atrapaProcesorow,
        )
        // Domyślny angielski komunikaty: aplikacja zawsze ustawia polski (`z.config(z.locales.pl())`
        // w `projekt/schemat.ts` i `reguly/schemat.ts`), więc angielski (ok. 2,7 kB) jest zbędny.
        .replace(/import en from "[^"]*locales\/en\.js";/, 'const en = () => ({});')
        .replace(
          /import \{ createStandardJSONSchemaMethod, createToJSONSchemaMethod \} from "[^"]*to-json-schema\.js";/,
          atrapaMetod,
        );
      // Obie podmiany muszą się udać — inaczej (nowa wersja Zod) przerywamy build, zamiast po cichu
      // wrócić do pełnej paczki i stracić zapas budżetu JS startowego.
      const zmiany = [nowy.includes(atrapaProcesorow), nowy.includes('const nieUzywane')];
      if (!zmiany.every(Boolean)) {
        throw new Error('zodBezJsonSchema: wzorce importów Zod nie pasują — sprawdź wersję zod');
      }
      return { code: nowy, map: null };
    },
  };
}

/** Strona produktu i SEO (E5-04, ADR-036): strony statyczne, robots.txt, sitemap.xml, meta w index.html. */
function stronyProduktu(adres: string, dataIso: string, wersja: string): Plugin {
  return {
    name: 'planer-strony',
    transformIndexHtml(html) {
      const meta = metaTagi(adres, {
        tytul: 'Planer Działki',
        opis: 'Planer Działki — zaplanuj zabudowę działki z dokładnością do centymetra.',
        sciezka: '/',
      });
      return html.replace(/<meta\s+name="description"[\s\S]*?\/>/, meta);
    },
    generateBundle() {
      const pliki: Record<string, string> = {
        'robots.txt': robots(adres),
        'sitemap.xml': sitemap(adres, dataIso),
      };
      for (const s of STRONY) {
        pliki[`${s.sciezka.slice(1)}index.html`] = stronaHtml(adres, s, { wersja, data: dataIso });
      }
      for (const [fileName, source] of Object.entries(pliki)) {
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

/**
 * Nagłówki i mapy źródeł (E23-07, ADR-050 p. 7): po zapisaniu paczki liczy hashe skryptów
 * wbudowanych z `dist/index.html`, zapisuje `dist/_headers` (Netlify) z `naglowki.json`, sprawdza,
 * czy `vercel.json` ma te same nagłówki (inaczej przerywa budowanie), i wyprowadza mapy `*.map`
 * z `dist/` do `dist-mapy/` (artefakt CI, nie publikowany).
 */
function naglowkiBezpieczenstwa(katalogMap = 'dist-mapy'): Plugin {
  let wyjscie = 'dist';
  return {
    name: 'planer-naglowki',
    apply: 'build',
    configResolved(c) {
      wyjscie = c.build.outDir;
    },
    buildStart() {
      rmSync(katalogMap, { recursive: true, force: true });
    },
    closeBundle() {
      const html = readFileSync(join(wyjscie, 'index.html'), 'utf8');
      const hashe = hasheSkryptow(html);
      const n = wczytajNaglowki();
      writeFileSync(join(wyjscie, '_headers'), plikHeaders(n, hashe));
      const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as unknown;
      const oczekiwany = JSON.parse(JSON.stringify(konfiguracjaVercel(n, hashe))) as unknown;
      if (JSON.stringify(vercel) !== JSON.stringify(oczekiwany)) {
        throw new Error(
          'vercel.json różni się od naglowki.json / hashy skryptów z index.html — uruchom `npm run naglowki:vercel`',
        );
      }
      const przenies = (katalog: string) => {
        for (const wpis of readdirSync(katalog, { withFileTypes: true })) {
          const sciezka = join(katalog, wpis.name);
          if (wpis.isDirectory()) przenies(sciezka);
          else if (wpis.name.endsWith('.map')) {
            const cel = join(katalogMap, sciezka.slice(wyjscie.length + 1));
            mkdirSync(join(cel, '..'), { recursive: true });
            renameSync(sciezka, cel);
          }
        }
      };
      przenies(wyjscie);
    },
  };
}

/**
 * E21-00: listy preładowania przy `import()` (`__vite__mapDeps`) bez modułów, które są już w statycznym grafie
 * wejścia — i tak są załadowane przy starcie, a ich nazwy kosztowały ~4 kB JS startowego. Zachowanie bez zmian.
 */
function preloadBezStatycznych() {
  let pakiet: Record<string, { type: string; isEntry?: boolean; imports?: string[] }> | null = null;
  let statyczne: Set<string> | null = null;
  const wyznacz = () => {
    if (statyczne || !pakiet) return statyczne;
    const wynik = new Set<string>();
    const stos = Object.values(pakiet)
      .filter((c) => c.type === 'chunk' && c.isEntry)
      .flatMap((c) => c.imports ?? []);
    while (stos.length) {
      const plik = stos.pop() as string;
      if (wynik.has(plik)) continue;
      wynik.add(plik);
      stos.push(...(pakiet[plik]?.imports ?? []));
    }
    return (statyczne = wynik);
  };
  return {
    plugin: {
      name: 'planer-preload-bez-statycznych',
      apply: 'build' as const,
      generateBundle: {
        order: 'pre' as const,
        handler(_o: unknown, b: typeof pakiet) {
          pakiet = b;
          statyczne = null;
        },
      },
    },
    resolveDependencies: (_f: string, deps: string[], ctx: { hostType: 'html' | 'js' }) => {
      const s = ctx.hostType === 'js' ? wyznacz() : null;
      return s ? deps.filter((d) => !s.has(d)) : deps;
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const decyzja = decyzjaAdresu(
    loadEnv(mode, process.cwd(), 'VITE_').VITE_ADRES_STRONY,
    process.env,
  );
  if (decyzja.blad && command === 'build') throw new Error(decyzja.blad);
  if (decyzja.ostrzezenie && command === 'build') console.warn(`[planer] ${decyzja.ostrzezenie}`);
  const wersja = (JSON.parse(readFileSync('package.json', 'utf8')) as { version: string }).version;
  const dataBudowania = new Date().toISOString().slice(0, 10);
  const preload = preloadBezStatycznych();
  return {
    // E23-10a: numer wersji (z package.json) i data budowania — `src/wspolne/wersja.ts`.
    define: {
      __WERSJA__: JSON.stringify(wersja),
      __DATA_BUDOWANIA__: JSON.stringify(dataBudowania),
    },
    plugins: [
      react(),
      tailwindcss(),
      serviceWorker(),
      zodBezJsonSchema(),
      stronyProduktu(decyzja.adres, dataBudowania, wersja),
      naglowkiBezpieczenstwa(),
      preload.plugin,
    ],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // Dane reguł prawnych (ADR-029) — kod w src/ nie importuje przez „../”.
        '@reguly-dane': fileURLToPath(new URL('./reguly', import.meta.url)),
        // Dane wnętrz, budowy, cen, poradników (PLAN-V2) — pliki danych ze schematem Zod.
        '@dane': fileURLToPath(new URL('./dane', import.meta.url)),
      },
    },
    build: {
      // Mapy bez odnośnika w plikach JS; wtyczka `planer-naglowki` wyprowadza je z dist/ do dist-mapy/.
      sourcemap: 'hidden',
      modulePreload: { resolveDependencies: preload.resolveDependencies },
    },
  };
});
