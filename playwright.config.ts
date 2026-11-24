import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'on-first-retry',
    // Chromium wycofuje automatyczny programowy WebGL — scena 3D w testach jawnie przez SwiftShader.
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
  },
  // Pomiary wydajności (`wydajnosc.spec.ts`) liczą klatki w stałym czasie, a `roslinnosc.spec.ts`
  // przełącza poziomy jakości (przebudowa shaderów na SwiftShader) — biegną po wszystkich innych
  // testach, jeden naraz, żeby równoległe ciężkie testy nie zaniżały próbek ani nie opóźniały klatek.
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
      testIgnore: /(wydajnosc|roslinnosc|dymne)\.spec\.ts/,
    },
    {
      name: 'telefon',
      use: { ...devices['Pixel 7'] },
      testIgnore: /(wydajnosc|roslinnosc|dymne)\.spec\.ts/,
    },
    // E20-00b (ADR-048): tablet (Galaxy Tab S4, Chromium) tylko dla wybranych spec — nie rośnie czas CI.
    {
      name: 'tablet',
      use: { ...devices['Galaxy Tab S4'] },
      testMatch:
        /(dotyk-pomocnik|mobilne-.*|uklad|przeciaganie-dotyk|joystick|offline|akceptacja-etap20)\.spec\.ts/,
      // E20-05: pomiary wydajności biegną w osobnym, serialnym `tablet-wydajnosc`.
      testIgnore: /wydajnosc\.spec\.ts/,
    },
    // E23-08: testy dymne w innych silnikach (WebKit — iPhone 15, Firefox). Jeden plik, bez łańcucha
    // wydajności. Argumenty startowe Chromium (SwiftShader) nie dotyczą tych silników.
    // Tylko w CI (job „dymne” instaluje WebKit i Firefox) albo z PLANER_DYMNE=1 — lokalnie jest sam Chromium,
    // a `npm run e2e` nie może padać na braku przeglądarki.
    ...(process.env.CI || process.env.PLANER_DYMNE
      ? [
          {
            name: 'webkit-telefon',
            use: { ...devices['iPhone 15'], launchOptions: {} },
            testMatch: /dymne\.spec\.ts/,
          },
          {
            name: 'firefox',
            use: { ...devices['Desktop Firefox'], launchOptions: {} },
            testMatch: /dymne\.spec\.ts/,
          },
        ]
      : []),
    {
      name: 'desktop-wydajnosc',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /wydajnosc\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['desktop', 'telefon'],
    },
    {
      name: 'telefon-wydajnosc',
      use: { ...devices['Pixel 7'] },
      testMatch: /wydajnosc\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['desktop-wydajnosc'],
    },
    // Po jednym pliku na projekt i łańcuch zależności: w danej chwili biegnie jeden z tych plików.
    {
      name: 'desktop-roslinnosc',
      use: { ...devices['Desktop Chrome'] },
      testMatch: /roslinnosc\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['telefon-wydajnosc'],
    },
    {
      name: 'telefon-roslinnosc',
      use: { ...devices['Pixel 7'] },
      testMatch: /roslinnosc\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['desktop-roslinnosc'],
    },
    // E20-05: tablet (Galaxy Tab S4) — pomiar bazowy i progi mobilne; po `telefon-roslinnosc`.
    {
      name: 'tablet-wydajnosc',
      use: { ...devices['Galaxy Tab S4'] },
      testMatch: /(baza|mobilne)-wydajnosc\.spec\.ts/,
      fullyParallel: false,
      dependencies: ['telefon-roslinnosc'],
    },
  ],
  webServer: {
    command: `npm run build -- --mode e2e && npm run preview -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
