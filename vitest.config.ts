import { readFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

export default defineConfig({
  define: {
    __WERSJA__: JSON.stringify(pkg.version),
    __DATA_BUDOWANIA__: JSON.stringify('2026-01-01'),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Dane reguł prawnych (ADR-029) — kod w src/ nie importuje przez „../”.
      '@reguly-dane': fileURLToPath(new URL('./reguly', import.meta.url)),
      // Dane wnętrz, budowy, cen, poradników (PLAN-V2) — pliki danych ze schematem Zod.
      '@dane': fileURLToPath(new URL('./dane', import.meta.url)),
    },
  },
  test: {
    include: ['tests/jednostkowe/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Źródło migracji dla `wczytajTekstLeniwie` (w aplikacji ustawia je `src/app/start.ts`).
    setupFiles: ['tests/ustawienia-vitest.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}', 'api/**/*.ts', 'sw/**/*.js', 'strony.ts'],
      exclude: ['src/app/main.tsx', 'src/**/*.d.ts'],
      reporter: ['text', 'html', 'json-summary'],
      // Warstwy rdzenia muszą być w pełni przetestowane (PLAN.md, zasady).
      thresholds: {
        // Proxy ULDK (E4-01, ADR-027).
        'api/_uldk/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'api/_gis/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        // Analityka i zgłoszenia (E5-05, ADR-037).
        'api/_analityka/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        // Service worker i strony produktu (E23-08, ADR-035/036): logika SW i strony — wysoki próg;
        // `sw/sw.js` ćwiczony w piaskownicy z atrapami API (v8 nie zlicza gałęzi `??=`/zdarzeń precyzyjnie).
        'sw/logika.js': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'sw/sw.js': { lines: 90, functions: 85, branches: 50, statements: 90 },
        'strony.ts': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'src/wspolne/**': { lines: 100, functions: 100, branches: 100, statements: 100 },
        'src/geometria/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'src/projekt/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'src/zapis/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        // Format reguł i silnik (E4-04, ADR-029).
        'src/reguly/**': { lines: 95, functions: 95, branches: 90, statements: 95 },
        'src/scena3d/{uklad,teren,kamera,oswietlenie,jakosc,model}.ts': {
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Modele proceduralne (E3-02, ADR-022): czyste pliki sceny bez Reacta i WebGL.
        'src/scena3d/{materialy,siatka,wielokaty2d,lico,budynki,dachy,zadaszenia,ogrodzenia,modele}.ts':
          { lines: 95, functions: 95, branches: 90, statements: 95 },
        // Nawierzchnie, instalacje, zieleń i samochód (E3-03, ADR-023): progi na każdy plik.
        'src/scena3d/{nawierzchnie,instalacje,zielen,samochod}.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Pomieszczenia (E13-02, ADR-039): warstwa wnetrza, progi na każdy plik.
        // Proces budowy (etap 16, ADR-041).
        'src/budowa/**': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Gotowe układy domów (etap 14, ADR-043).
        // Asystent (etap 12, ADR-046).
        'src/asystent/**/*.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Geoportal (etap 11, ADR-045).
        'src/gis/**/*.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Poradniki i słownik (etap 19, ADR-044).
        'src/wiedza/**/*.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        'src/gotowce/**/*.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Kosztorys i budżet (etap 17, ADR-042).
        'src/koszty/**': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        'src/wnetrza/**': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Spacer (E3-04, ADR-024): przeszkody i pieszy — czyste pliki, progi na każdy plik.
        'src/scena3d/{przeszkody,spacer}.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Wydajność (E3-05, ADR-025): pomiar klatek, instancje zieleni i poziomy jakości.
        'src/scena3d/{pomiar,instancje,jakosc,meble3d}.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Grafika (E9): czyste pliki sceny i grafiki, progi na każdy plik.
        'src/scena3d/{kaskady,trybJakosci,cienie,znaczniki,prezentacja,fotorealizm,eksportGltf,terenNmt}.ts':
          {
            perFile: true,
            lines: 95,
            functions: 95,
            branches: 90,
            statements: 95,
          },
        'src/scena3d/grafika/{polozenieSlonca,niebo,tekstury,powierzchnie,roslinnosc,trawa,obrzeze}.ts':
          {
            perFile: true,
            lines: 95,
            functions: 95,
            branches: 90,
            statements: 95,
          },
        // Szczegóły architektury budynków (E9-10): czyste pliki, progi na każdy plik.
        'src/scena3d/{szczegoly,szczegolyBryly,szczegolyOkna,szczegolyDach,szczegolyCokol}.ts': {
          perFile: true,
          lines: 95,
          functions: 95,
          branches: 90,
          statements: 95,
        },
        // Zaznaczanie i podział widoków (E3-06, ADR-026): czyste pliki, progi na każdy plik.
        'src/{scena3d/zaznaczanie,ui/rozdzielacz,ui/useOknoModalne,ui/udostepnianie,app/preferencje}.ts':
          {
            perFile: true,
            lines: 95,
            functions: 95,
            branches: 90,
            statements: 95,
          },
      },
    },
  },
});
