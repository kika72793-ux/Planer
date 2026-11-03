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
  // Pomiary wydajności (`wydajnosc.spec.ts`) liczą klatki w stałym czasie — biegną po wszystkich
  // innych testach, jeden naraz, żeby równoległe ciężkie testy na SwiftShader nie zaniżały próbek.
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: /wydajnosc\.spec\.ts/ },
    { name: 'telefon', use: { ...devices['Pixel 7'] }, testIgnore: /wydajnosc\.spec\.ts/ },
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
  ],
  webServer: {
    command: `npm run build -- --mode e2e && npm run preview -- --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
});
