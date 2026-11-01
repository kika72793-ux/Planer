// Service worker (E5-03, ADR-035). Wtyczka w vite.config.ts dokleja logika.js i podstawia listę
// precache oraz wersję w poniższych stałych; plik wynikowy: dist/sw.js.
import { decyzja } from './logika.js';

const PRECACHE = '__PRECACHE__';
const NAZWA = 'planer-' + '__WERSJA__';
const ZESTAW = new Set(PRECACHE);

self.addEventListener('install', (e) => {
  // Bez skipWaiting: nowa wersja czeka, aż użytkownik kliknie „odśwież” (komunikat w UI).
  e.waitUntil(caches.open(NAZWA).then((c) => c.addAll(PRECACHE)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((k) =>
        Promise.all(
          k.filter((n) => n.startsWith('planer-') && n !== NAZWA).map((n) => caches.delete(n)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
});

async function zCache(zadanie, sciezka) {
  const c = await caches.open(NAZWA);
  return c.match(sciezka);
}

async function nawigacja(zadanie) {
  try {
    return await fetch(zadanie);
  } catch (blad) {
    const powloka = await zCache(zadanie, '/index.html');
    if (powloka) return powloka;
    throw blad;
  }
}

async function runtime(zadanie, sciezka) {
  const trafienie = await zCache(zadanie, sciezka);
  if (trafienie) return trafienie;
  const odp = await fetch(zadanie);
  if (odp.ok) (await caches.open(NAZWA)).put(sciezka, odp.clone());
  return odp;
}

self.addEventListener('fetch', (e) => {
  const z = e.request;
  const u = new URL(z.url);
  const d = decyzja({
    sciezka: u.pathname,
    wlasnyOrigin: u.origin === self.location.origin,
    metoda: z.method,
    nawigacja: z.mode === 'navigate',
    precache: ZESTAW,
  });
  if (d === 'siec') return;
  if (d === 'nawigacja') e.respondWith(nawigacja(z));
  else e.respondWith(runtime(z, u.pathname));
});
