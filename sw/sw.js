// Service worker (E5-03, ADR-035). Wtyczka w vite.config.ts dokleja logika.js i podstawia listę
// precache oraz wersję w poniższych stałych; plik wynikowy: dist/sw.js.
import { decyzja, doCachePoAktywacji, sumaBajtow } from './logika.js';

const PRECACHE = '__PRECACHE__';
const DOCACHE = '__DOCACHE__';
const NAZWA = 'planer-' + '__WERSJA__';
const ZESTAW = new Set(PRECACHE);

self.addEventListener('install', (e) => {
  // Bez skipWaiting: nowa wersja czeka, aż użytkownik kliknie „odśwież” (komunikat w UI).
  // cache: 'reload' — pomija cache HTTP przeglądarki, żeby nie zapisać starego index.html
  // wskazującego kawałki spoza nowej listy (recenzja E5-03).
  e.waitUntil(
    caches
      .open(NAZWA)
      .then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  );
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
      .then(() => self.clients.claim())
      // Cache poprzedniej wersji skasowany — zapytaj klientów, czy zapamiętali wybór docache.
      .then(() => self.clients.matchAll())
      .then((k) => k.forEach((c) => c.postMessage({ typ: 'DOCACHE_ZAPYTAJ' }))),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  const typ = e.data && e.data.typ;
  if (typ === 'DOCACHE') e.waitUntil(docache(e.source));
  // Zapytanie klienta o rozmiar listy (E20-03c): suma bajtów i czy wszystko już jest w cache.
  if (typ === 'DOCACHE_ROZMIAR') e.waitUntil(rozmiarDocache(e.source));
  // Wiadomość od klienta po starcie: docache po aktywacji tylko przy zapamiętanym wyborze.
  if (typ === 'DOCACHE_WYBOR' && doCachePoAktywacji(e.data.wybor)) e.waitUntil(docache(e.source));
});

async function rozmiarDocache(klient) {
  const c = await caches.open(NAZWA);
  const brak = [];
  for (const p of DOCACHE) if (!(await c.match(p.adres))) brak.push(p);
  if (klient) {
    klient.postMessage({
      typ: 'DOCACHE_ROZMIAR',
      razem: DOCACHE.length,
      suma: sumaBajtow(DOCACHE),
      // Bajty jeszcze niepobrane (po częściowym docache mniej niż `suma`).
      brakuje: sumaBajtow(brak),
      gotowe: brak.length === 0,
    });
  }
}

// Jedna pętla pobierania naraz: kolejny komunikat DOCACHE dołącza się do trwającej (dostaje postęp i koniec).
const odbiorcy = new Set();
let wToku = false;

// Pobiera listę „na zapas” po jednym pliku; odpowiada postępem i sumą bajtów.
async function docache(klient) {
  if (klient) odbiorcy.add(klient);
  if (wToku) return;
  wToku = true;
  const wyslij = (m) => odbiorcy.forEach((k) => k.postMessage(m));
  try {
    const suma = sumaBajtow(DOCACHE);
    const c = await caches.open(NAZWA);
    let bajty = 0;
    let zrobione = 0;
    let blad = false;
    for (const p of DOCACHE) {
      try {
        if (!(await c.match(p.adres))) {
          const odp = await fetch(new Request(p.adres, { cache: 'reload' }));
          if (!odp.ok) throw new Error(String(odp.status));
          await c.put(p.adres, odp);
        }
      } catch {
        blad = true;
      }
      bajty += p.bajty;
      zrobione += 1;
      wyslij({ typ: 'DOCACHE_POSTEP', zrobione, razem: DOCACHE.length, bajty, suma });
    }
    wyslij({ typ: 'DOCACHE_KONIEC', razem: DOCACHE.length, suma, blad });
  } finally {
    wToku = false;
    odbiorcy.clear();
  }
}

// Otwarty cache wersji — jeden na życie SW, nie przy każdym zapytaniu (start z SW to ~50 plików JS).
let otwarty;
const cacheWersji = () => (otwarty ??= caches.open(NAZWA));

async function zCache(sciezka) {
  return (await cacheWersji()).match(sciezka);
}

async function nawigacja(zadanie) {
  try {
    return await fetch(zadanie);
  } catch (blad) {
    const powloka = await zCache('/index.html');
    if (powloka) return powloka;
    throw blad;
  }
}

async function runtime(zadanie, sciezka, czekaj) {
  const trafienie = await zCache(sciezka);
  if (trafienie) return trafienie;
  const odp = await fetch(zadanie);
  if (odp.ok) {
    const kopia = odp.clone();
    // waitUntil — zapis do cache nie zostanie przerwany po wysłaniu odpowiedzi.
    czekaj(cacheWersji().then((c) => c.put(sciezka, kopia)));
  }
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
  // Aplikacja z powłoki w cache (bez czekania na sieć); nowa wersja przychodzi przez SW + „odśwież”.
  if (d === 'powloka') e.respondWith(zCache('/index.html').then((p) => p || nawigacja(z)));
  else if (d === 'nawigacja') e.respondWith(nawigacja(z));
  else e.respondWith(runtime(z, u.pathname, (p) => e.waitUntil(p)));
});
