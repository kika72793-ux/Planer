import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { listaPrecache, wersjaPrecache } from './sw/logika.js';

/** Service worker (E5-03, ADR-035): dist/sw.js = sw/logika.js + sw/sw.js z listą precache z paczki. */
function serviceWorker(): Plugin {
  return {
    name: 'planer-sw',
    apply: 'build',
    generateBundle(_opcje, paczka) {
      const pliki = Object.values(paczka).map((p) => ({
        nazwa: p.fileName,
        rozmiar: p.type === 'chunk' ? p.code.length : 0,
        dynamiczny: p.type === 'chunk' && p.isDynamicEntry,
      }));
      const adresy = listaPrecache(pliki);
      const wczytaj = (n: string) => readFileSync(new URL(`./sw/${n}`, import.meta.url), 'utf8');
      const zrodlo =
        wczytaj('logika.js').replace(/^export /gm, '') +
        wczytaj('sw.js')
          .replace(/^import .*$/m, '')
          .replace("'__PRECACHE__'", JSON.stringify(adresy))
          .replace("'__WERSJA__'", JSON.stringify(wersjaPrecache(adresy)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: zrodlo });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Dane reguł prawnych (ADR-029) — kod w src/ nie importuje przez „../”.
      '@reguly-dane': fileURLToPath(new URL('./reguly', import.meta.url)),
    },
  },
  build: {
    sourcemap: true,
  },
});
